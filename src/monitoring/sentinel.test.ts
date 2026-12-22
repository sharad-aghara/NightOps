import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrometheusClient } from './prometheus-client';
import { Sentinel, type IncidentCallback, type SentinelConfig } from './sentinel';
import { IncidentStore, type DetectionRule } from './incident-store';
import { incidentSchema, type MetricObservation } from '../incidents/types';

// OFFLINE ONLY: explicit measurement doubles + real temporary SQLite files. No LLM or service calls.
let directory: string;
const resources: Array<{ close(): void }> = [];
const measure = vi.spyOn(PrometheusClient.prototype, 'observeApplicationLatency');
beforeEach(() => { directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nightops-sentinel-offline-')); measure.mockReset(); });
afterEach(() => { for (const resource of resources.splice(0).reverse()) resource.close(); fs.rmSync(directory, { recursive: true, force: true }); vi.unstubAllEnvs(); });
function config(overrides: Partial<SentinelConfig> = {}): SentinelConfig {
  return {
    prometheusUrl: 'http://offline.invalid', threshold: 2, consecutiveBreaches: 2, pollIntervalMs: 100,
    sourceRevision: 'a'.repeat(40), revisionProvenance: 'operator-attested',
    statePath: path.join(directory, 'state.sqlite'), evidenceDirectory: path.join(directory, 'evidence'),
    ...overrides,
  };
}
function observation(scrape: number, value = 3): MetricObservation {
  return {
    query: 'OFFLINE TEST DOUBLE: mean seconds', unit: 'seconds', value, threshold: 2, sampleCount: 20,
    sampleTimestamp: new Date(1700000000000 + scrape * 1000).toISOString(),
    evaluatedAt: new Date(1700000001000 + scrape * 1000).toISOString(), raw: { offlineTestDouble: true, scrape },
  };
}
function sentinel(callback: IncidentCallback, overrides: Partial<SentinelConfig> = {}) {
  const instance = new Sentinel(config(overrides), callback); resources.push(instance); return instance;
}
function store() { const instance = new IncidentStore(config().statePath, config().evidenceDirectory); resources.push(instance); return instance; }
function rule(): DetectionRule {
  const c = config();
  return { threshold: c.threshold, consecutiveBreaches: c.consecutiveBreaches, sourceRevision: c.sourceRevision,
    revisionProvenance: c.revisionProvenance, minSamples: 20, windowSeconds: 60, maxSampleAgeSeconds: 30 };
}

describe('Sentinel offline durable incident detection', () => {
  it('persists consecutive breaches across restart and only returns true after callback success', async () => {
    const callback = vi.fn<IncidentCallback>(async (record, recordPath) => {
      expect(incidentSchema.parse(JSON.parse(fs.readFileSync(recordPath, 'utf8')))).toEqual(record);
      expect(JSON.parse(fs.readFileSync(`${recordPath}.workflow.json`, 'utf8')).status).toBe('dispatching');
    });
    measure.mockResolvedValueOnce(observation(1)).mockResolvedValueOnce(observation(2)).mockResolvedValueOnce(observation(3));
    const first = sentinel(callback);
    expect(await first.checkOnce()).toBe(false);
    first.close(); resources.splice(resources.indexOf(first), 1);
    const restarted = sentinel(callback);
    expect(await restarted.checkOnce()).toBe(true);
    expect(await restarted.checkOnce()).toBe(false);
    expect(callback).toHaveBeenCalledTimes(1);
    const [entry] = restarted.listIncidents();
    expect(entry!.record.incidentId).toMatch(/^inc-[0-9a-f-]{36}$/);
    expect(entry!.record.observedMetrics).toHaveLength(2);
    expect(entry!.workflow.status).toBe('succeeded');
    expect(JSON.parse(fs.readFileSync(`${entry!.recordPath}.workflow.json`, 'utf8')).status).toBe('succeeded');
  });

  it('defaults to 20 samples and passes the explicit default rule to measurement', async () => {
    const instance = sentinel(async () => {});
    measure.mockResolvedValue(observation(1));
    expect(await instance.checkOnce()).toBe(false);
    expect(measure).toHaveBeenCalledWith(expect.objectContaining({ minSamples: 20, windowSeconds: 60 }));
  });

  it.each([
    ['contradictory threshold', { threshold: 1 }, /threshold does not match/],
    ['insufficient samples', { sampleCount: 19 }, /sample count is below/],
  ] as const)('rejects %s before persistence and resets consecutive breach state', (_name, changes, message) => {
    const persistence = store();
    expect(persistence.observe(rule(), observation(1))).toBeNull();
    expect(() => persistence.observe(rule(), { ...observation(2), ...changes })).toThrow(message);
    expect(persistence.list()).toHaveLength(0);
    expect(persistence.observe(rule(), observation(3))).toBeNull();
    expect(persistence.observe(rule(), observation(4))!.record.observedMetrics.map(sample => sample.raw.scrape)).toEqual([3, 4]);
  });

  it('does not count the same source scrape twice; recovery at threshold rearms a new episode', async () => {
    const callback = vi.fn<IncidentCallback>(async () => {});
    const instance = sentinel(callback);
    for (const sample of [observation(1), observation(1), observation(2), observation(3, 2), observation(4), observation(5)]) measure.mockResolvedValueOnce(sample);
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await instance.checkOnce());
    expect(results).toEqual([false, false, true, false, false, true]);
    expect(callback).toHaveBeenCalledTimes(2);
    const incidents = instance.listIncidents();
    expect(incidents[0]!.resolvedAt).not.toBeNull();
    expect(incidents[1]!.resolvedAt).toBeNull();
    expect(incidents[0]!.record.incidentId).not.toBe(incidents[1]!.record.incidentId);
    expect(incidents[0]!.record.fingerprint).toBe(incidents[1]!.record.fingerprint);
  });

  it('resets consecutive counts on invalid telemetry, but preserves an active incident', async () => {
    const callback = vi.fn<IncidentCallback>(async () => {});
    const instance = sentinel(callback);
    measure.mockResolvedValueOnce(observation(1)).mockRejectedValueOnce(new Error('stale source'))
      .mockResolvedValueOnce(observation(2)).mockResolvedValueOnce(observation(3))
      .mockRejectedValueOnce(new Error('up=0: HTTP406')).mockResolvedValueOnce(observation(4));
    expect(await instance.checkOnce()).toBe(false);
    await expect(instance.checkOnce()).rejects.toThrow('stale source');
    expect(await instance.checkOnce()).toBe(false);
    expect(await instance.checkOnce()).toBe(true);
    await expect(instance.checkOnce()).rejects.toThrow('HTTP406');
    expect(await instance.checkOnce()).toBe(false);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(instance.listIncidents()[0]!.resolvedAt).toBeNull();
  });

  it('deduplicates overlapping checks through separate SQLite connections', async () => {
    const callback = vi.fn<IncidentCallback>(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    const first = sentinel(callback, { consecutiveBreaches: 1 });
    const second = sentinel(callback, { consecutiveBreaches: 1 });
    measure.mockResolvedValue(observation(1));
    expect((await Promise.all([first.checkOnce(), second.checkOnce()])).sort()).toEqual([false, true]);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(first.listIncidents()).toHaveLength(1);
  });

  it('persists callback failure, rejects it, and never blindly retries after restart', async () => {
    const callback = vi.fn<IncidentCallback>(async () => { throw new Error('offline workflow failed'); });
    measure.mockResolvedValueOnce(observation(1)).mockResolvedValueOnce(observation(2));
    const first = sentinel(callback, { consecutiveBreaches: 1 });
    await expect(first.checkOnce()).rejects.toThrow('offline workflow failed');
    const [failed] = first.listIncidents();
    expect(failed!.workflow).toMatchObject({ status: 'failed', error: 'Error: offline workflow failed' });
    expect(JSON.parse(fs.readFileSync(`${failed!.recordPath}.workflow.json`, 'utf8')).status).toBe('failed');
    first.close(); resources.splice(resources.indexOf(first), 1);
    const restarted = sentinel(callback, { consecutiveBreaches: 1 });
    expect(await restarted.checkOnce()).toBe(false);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('redacts known environment credential values before persisting workflow failures', async () => {
    const fakeCredential = 'offline-test-secret-123456789';
    vi.stubEnv('NIGHTOPS_OFFLINE_TEST_TOKEN', fakeCredential);
    const instance = sentinel(async () => { throw new Error(`offline provider failed with token ${fakeCredential}`); }, { consecutiveBreaches: 1 });
    measure.mockResolvedValue(observation(1));
    await expect(instance.checkOnce()).rejects.toThrow(/offline provider failed/);
    const entry = instance.listIncidents()[0]!;
    expect(entry.workflow.status).toBe('failed');
    expect(entry.workflow.error).toContain('offline provider failed');
    expect(entry.workflow.error).not.toContain(fakeCredential);
    expect(fs.readFileSync(`${entry.recordPath}.workflow.json`, 'utf8')).not.toContain(fakeCredential);
    // get/list do not redact on read: restarting confirms the SQLite value was already sanitized.
    instance.close(); resources.splice(resources.indexOf(instance), 1);
    expect(store().get(entry.record.incidentId).workflow.error).not.toContain(fakeCredential);
  });

  it.each(['pending', 'dispatching'] as const)('keeps interrupted %s visible without rerunning a workflow', async status => {
    const persistence = store();
    persistence.observe(rule(), observation(1));
    const incident = persistence.observe(rule(), observation(2))!;
    persistence.exportEvidence(incident.record.incidentId);
    if (status === 'dispatching') {
      expect(persistence.claim(incident.record.incidentId)).toBe(true);
      expect(persistence.claim(incident.record.incidentId)).toBe(false);
      persistence.exportEvidence(incident.record.incidentId);
    }
    persistence.close(); resources.splice(resources.indexOf(persistence), 1);
    const callback = vi.fn<IncidentCallback>(async () => {});
    const restarted = sentinel(callback);
    measure.mockResolvedValue(observation(3));
    expect(await restarted.checkOnce()).toBe(false);
    expect(callback).not.toHaveBeenCalled();
    expect(restarted.listIncidents()[0]!.workflow.status).toBe(status);
  });

  it('leaves pending work visible when incident evidence cannot be persisted', async () => {
    const callback = vi.fn<IncidentCallback>(async () => {});
    const instance = sentinel(callback, { consecutiveBreaches: 1 });
    fs.rmSync(config().evidenceDirectory, { recursive: true });
    fs.writeFileSync(config().evidenceDirectory, 'offline intentional non-directory');
    measure.mockResolvedValue(observation(1));
    await expect(instance.checkOnce()).rejects.toThrow();
    expect(callback).not.toHaveBeenCalled();
    expect(instance.listIncidents()[0]!.workflow.status).toBe('pending');
  });

  it.each([
    { threshold: 0 }, { threshold: Number.NaN }, { threshold: Infinity },
    { consecutiveBreaches: 0 }, { consecutiveBreaches: 1.5 }, { pollIntervalMs: 0 },
    { sourceRevision: 'main' }, { sourceRevision: 'A'.repeat(40) },
    { revisionProvenance: undefined }, { minSamples: 0 }, { minSamples: 1.5 }, { minSamples: Number.NaN },
    { minSamples: Infinity }, { minSamples: 1_000_000_001 }, { windowSeconds: 0 }, { windowSeconds: 1.5 },
    { windowSeconds: Number.NaN }, { windowSeconds: Infinity }, { windowSeconds: 86_401 }, { maxSampleAgeSeconds: -1 },
    { statePath: ':memory:' },
  ])('rejects invalid configuration %j', invalid => {
    expect(() => new Sentinel(config(invalid), async () => {})).toThrow();
  });

  it('requires an explicitly provided callback', () => {
    expect(() => new Sentinel(config(), undefined as unknown as IncidentCallback)).toThrow(/callback/);
  });
});
