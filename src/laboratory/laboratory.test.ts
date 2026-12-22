import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IncidentRecord } from '../incidents/types';

// OFFLINE ONLY: worktree, Docker, load and Prometheus are mocked boundaries.
// These prove orchestration/evidence handling, NOT a live reproduction or Docker build.
const mocks = vi.hoisted(() => ({
  workspace: vi.fn(), start: vi.fn(), scrape: vi.fn(), create: vi.fn(), load: vi.fn(), observe: vi.fn(),
}));
vi.mock('./worktree', () => ({ createIncidentWorkspace: mocks.workspace }));
vi.mock('./load-generator', async original => ({ ...await original<typeof import('./load-generator')>(), runLoadGenerator: mocks.load }));
vi.mock('./docker-lab', () => ({ DockerLaboratory: { create: mocks.create } }));
vi.mock('../monitoring/prometheus-client', () => ({ PrometheusClient: class { observeApplicationLatency = mocks.observe; } }));
import { ReproductionLaboratory } from './laboratory';

const incident = {
  schemaVersion: 1, incidentId: 'inc-00000000-0000-4000-8000-000000000001', fingerprint: 'b'.repeat(64),
  detectionTimestamp: '2026-01-01T00:00:00.000Z', application: 'order-service', affectedEndpoint: '/api/orders',
  sourceRevision: 'a'.repeat(40), revisionProvenance: 'operator-attested',
  observedMetrics: [{ query: 'offline fixture', unit: 'seconds', value: 0.7, threshold: 0.3, sampleCount: 100,
    sampleTimestamp: '2026-01-01T00:00:00.000Z', evaluatedAt: '2026-01-01T00:00:00.000Z', raw: {} }],
} as IncidentRecord;
const metrics = { latencyUnit: 'milliseconds', requestCount: 100, successCount: 100, sampleCount: 100,
  errorCount: 0, errorRate: 0, mean: 600, p50: 500, p95: 800, durationMs: 5000 };
let directory: string;
let lab: ReproductionLaboratory;
beforeEach(async () => {
  vi.resetAllMocks();
  directory = await mkdtemp(path.join(os.tmpdir(), 'nops-offline-lab-'));
  mocks.workspace.mockResolvedValue({ workspacePath: '/isolated/pinned-worktree', commitSha: incident.sourceRevision, allowedFiles: ['demo/order-service/src/main/java/Order.java'] });
  mocks.start.mockResolvedValue({ applicationUrl: 'http://127.0.0.1:18080', prometheusUrl: 'http://127.0.0.1:19090',
    seed: { requested: { orders: 200, items: 400 }, actual: { orders: 200, items: 400 } } });
  mocks.scrape.mockResolvedValue(undefined);
  mocks.create.mockResolvedValue({ artifactDirectory: directory, project: 'offline-project', composeFile: path.join(directory, 'compose.json'),
    start: mocks.start, waitForScrapeAfter: mocks.scrape,
    compose: (...args: string[]) => ['docker', 'compose', '-p', 'offline-project', '-f', path.join(directory, 'compose.json'), ...args] });
  mocks.load.mockResolvedValueOnce({ ...metrics, requestCount: 1, successCount: 1, sampleCount: 1 }).mockResolvedValue(metrics);
  mocks.observe.mockResolvedValue({ ...incident.observedMetrics[0], value: 0.6 });
  lab = new ReproductionLaboratory({ repository: '/original/repo', evidenceDirectory: directory, workspaceRoot: '/original/repo/.nightops-runs/incident' });
});
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });
const report = async () => JSON.parse(await readFile(path.join(directory, 'baseline-report.json'), 'utf8'));

describe('OFFLINE isolated laboratory orchestration', () => {
  it('uses pinned worktree and resolved isolated endpoints, real metric client boundary and build-only command', async () => {
    const result = await lab.runBaseline(incident, 2000, 3);
    expect(mocks.workspace).toHaveBeenCalledWith(incident, '/original/repo', '/original/repo/.nightops-runs/incident');
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ workspacePath: '/isolated/pinned-worktree', orders: 200, itemsPerOrder: 2 }));
    expect(mocks.load).toHaveBeenLastCalledWith({ url: 'http://127.0.0.1:18080/api/orders', durationMs: 2000, concurrency: 3 });
    expect(mocks.observe).toHaveBeenCalledWith({ threshold: 0.3, minSamples: 20, windowSeconds: 32, maxSampleAgeSeconds: 15 });
    expect(result).toMatchObject({ commitSha: incident.sourceRevision, workspacePath: '/isolated/pinned-worktree', baselineMetrics: metrics,
      metricObservation: { unit: 'seconds', value: 0.6 }, project: 'offline-project', allowedFiles: expect.any(Array) });
    expect(result.verificationCommand).toEqual(['docker', 'compose', '-p', 'offline-project', '-f', path.join(directory, 'compose.json'), 'build', 'order-service']);
    expect(await report()).toMatchObject({ status: 'reproduced', projectRetained: true, verificationScope: 'build-only; not full Auditor or performance proof' });
  });

  it('fails honestly when services are absent', async () => {
    mocks.start.mockRejectedValue(new Error('Docker unavailable'));
    await expect(lab.runBaseline(incident)).rejects.toThrow(/Docker unavailable/);
    expect(mocks.load).not.toHaveBeenCalled();
    expect(await report()).toMatchObject({ status: 'failed', error: 'Docker unavailable' });
  });

  it('persists actual client measurements before rejecting all-error or insufficient baselines', async () => {
    const failed = { ...metrics, requestCount: 4, successCount: 0, sampleCount: 0, errorCount: 4, errorRate: 1, mean: null, p50: null, p95: null };
    mocks.load.mockReset().mockResolvedValueOnce({ ...metrics, requestCount: 1, successCount: 1, sampleCount: 1 }).mockResolvedValue(failed);
    await expect(lab.runBaseline(incident)).rejects.toThrow(/insufficient successful samples/);
    expect(await report()).toMatchObject({ status: 'failed', baselineMetrics: failed });
    expect(mocks.observe).not.toHaveBeenCalled();
  });

  it('rejects a failed warmup and retains that real boundary result without fabricating baseline samples', async () => {
    const failedWarmup = { ...metrics, requestCount: 1, successCount: 0, sampleCount: 0, errorCount: 1, errorRate: 1, mean: null, p50: null, p95: null };
    mocks.load.mockReset().mockResolvedValue(failedWarmup);
    await expect(lab.runBaseline(incident)).rejects.toThrow(/warmup request failed/);
    expect(await report()).toMatchObject({ status: 'failed', warmupMetrics: failedWarmup });
    expect((await report()).baselineMetrics).toBeUndefined();
    expect(mocks.observe).not.toHaveBeenCalled();
  });

  it('rejects Prometheus failure without client-latency fallback and preserves measurements', async () => {
    mocks.observe.mockRejectedValue(new Error('order-service target HTTP 406 / up=0'));
    await expect(lab.runBaseline(incident)).rejects.toThrow(/HTTP 406/);
    expect(await report()).toMatchObject({ status: 'failed', baselineMetrics: metrics });
    expect((await report()).metricObservation).toBeUndefined();
  });

  it('persists below-threshold observed seconds and rejects non-reproduction', async () => {
    mocks.observe.mockResolvedValue({ ...incident.observedMetrics[0], value: 0.2 });
    await expect(lab.runBaseline(incident)).rejects.toThrow(/not reproduced/);
    expect(await report()).toMatchObject({ status: 'failed', metricObservation: { value: 0.2 }, baselineMetrics: metrics });
  });

  it('applies defaults when workflow forwards undefined optional values', async () => {
    const defaultLab = new ReproductionLaboratory({ evidenceDirectory: directory, workspaceRoot: '/isolated/workspace',
      minSamples: undefined, orders: undefined, itemsPerOrder: undefined, readinessTimeoutMs: undefined, maxErrorRate: undefined });
    await defaultLab.runBaseline(incident);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ orders: 200, itemsPerOrder: 2, readinessTimeoutMs: 90000 }));
    expect(mocks.observe).toHaveBeenCalledWith(expect.objectContaining({ minSamples: 20 }));
  });

  it('rejects mismatched pinned revisions and invalid options before starting Docker', async () => {
    mocks.workspace.mockResolvedValue({ workspacePath: '/wrong', commitSha: 'c'.repeat(40), allowedFiles: [] });
    await expect(lab.runBaseline(incident)).rejects.toThrow(/SHA/);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(() => new ReproductionLaboratory({ evidenceDirectory: directory, workspaceRoot: '/tmp/w', orders: 2001 })).toThrow(/orders/);
    await expect(lab.runBaseline(incident, 0)).rejects.toThrow(/durationMs/);
  });
});
