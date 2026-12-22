import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runProcess, type ProcessResult } from '../execution/process';
import type { RepositoryPlan } from './incident';

// OFFLINE TEST DOUBLE: this suite never invokes Gemini, Tirion, or the live incident graph.
vi.mock('./incident', () => ({ runRepositoryIncident: vi.fn(() => { throw new Error('Unexpected live incident invocation in offline tests'); }) }));
import { DEFAULT_SHIFT_DURATION_MS, failureFingerprint, runRepositoryShift, saveJson, type ShiftState } from './shift';

const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))); });
async function fixture(script: string) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'nightops-offline-shift-'));
  directories.push(root);
  const program = path.join(root, 'regression.cjs');
  await writeFile(program, script);
  const plan: RepositoryPlan = { workspace: root, sourceRevision: 'offline-fixture-revision',
    verificationCommand: [process.execPath, program], allowedFiles: ['source.cjs'] };
  return { root, plan, evidenceDirectory: path.join(root, 'evidence') };
}
async function json(file: string) { return JSON.parse(await readFile(file, 'utf8')); }
async function checks(directory: string): Promise<any[]> {
  return (await readFile(path.join(directory, 'checks.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}
const failedOutput = (stdout: string): ProcessResult => ({ command: ['offline'], exitStatus: 1, signal: null,
  timedOut: false, cancelled: false, stdout, stderr: '' });

describe('OFFLINE repository shift: real temporary subprocesses, explicit incident doubles', () => {
  it('defaults to six hours fifteen minutes, not a compressed claimed overnight run', () => {
    expect(DEFAULT_SHIFT_DURATION_MS).toBe(6 * 60 * 60_000 + 15 * 60_000);
  });

  it('deduplicates the same actual assertion independently of TAP IDs, timestamps and elapsed time', () => {
    const a = failedOutput('TAP version 13\nnot ok 1 - adds numbers\n  duration_ms: 2.82\n  error: expected -1 to be 3\n# duration_ms 4.2\n');
    const b = failedOutput('TAP version 13\nnot ok 77 - adds numbers\n  duration_ms: 982.8\n  error: expected -1 to be 3\n# duration_ms 999\n');
    expect(failureFingerprint('same-revision', a)).toBe(failureFingerprint('same-revision', b));
    expect(failureFingerprint('different-revision', b)).not.toBe(failureFingerprint('same-revision', a));
    expect(failureFingerprint('same-revision', failedOutput('not ok 1 - adds numbers\nerror: expected 2 to be 3')))
      .not.toBe(failureFingerprint('same-revision', a));
  });

  it('actually checks repeatedly, repairs once, then continues checking without reinjecting a defect', async () => {
    const fixtureData = await fixture(`const fs = require('node:fs');
      const fixed = fs.existsSync('repaired.txt');
      console.log(fixed ? 'actual regression PASS' : 'not ok 1 - actual regression; error: expected 3');
      process.exitCode = fixed ? 0 : 1;`);
    const repairDouble = vi.fn(async () => {
      await writeFile(path.join(fixtureData.root, 'repaired.txt'), 'OFFLINE repair double');
      return { status: 'succeeded', offlineDouble: true };
    });
    const state = await runRepositoryShift(fixtureData.plan, { evidenceDirectory: fixtureData.evidenceDirectory,
      durationMs: 650, intervalMs: 80, incidentRunner: repairDouble });
    const records = await checks(fixtureData.evidenceDirectory);
    expect(state.status).toBe('completed');
    expect(state.checks).toBe(records.length);
    expect(state.checks).toBeGreaterThanOrEqual(3);
    expect(state.failedChecks).toBe(1);
    expect(state.passedChecks).toBeGreaterThanOrEqual(2);
    expect(repairDouble).toHaveBeenCalledTimes(1);
    expect(records[0].exitStatus).toBe(1);
    expect(records[0].stdout).toContain('actual regression');
    expect(records.slice(1).every((entry) => entry.exitStatus === 0 && entry.stdout.includes('actual regression PASS'))).toBe(true);
    expect(records.every((entry) => entry.scheduledAt && entry.startedAt && entry.finishedAt && entry.command.length)).toBe(true);
    const report = await json(path.join(fixtureData.evidenceDirectory, 'morning-report.json'));
    expect(report.requestedDurationMs).toBe(650);
    expect(report.actualElapsedMs).toBeGreaterThanOrEqual(650);
    expect(report.checks).toBe(records.length);
    expect(report.succeededIncidents).toBe(1);
    expect(report.unresolvedEpisodeId).toBeNull();
    expect(report.status).toBe('completed');
  });

  it('persists a failed repair and never blindly replays the same active failure episode', async () => {
    const data = await fixture(`console.log('not ok ' + Date.now() + ' - regression');
      console.log('duration_ms: ' + Math.random() * 100); console.error('error: expected 3, actual -1'); process.exitCode = 1;`);
    const repairDouble = vi.fn(async () => { throw new Error('OFFLINE credential/trust failure double'); });
    const state = await runRepositoryShift(data.plan, { evidenceDirectory: data.evidenceDirectory,
      durationMs: 500, intervalMs: 70, incidentRunner: repairDouble });
    expect(state.failedChecks).toBeGreaterThanOrEqual(2);
    expect(repairDouble).toHaveBeenCalledTimes(1);
    expect(state.episodes).toHaveLength(1);
    expect(state.episodes[0].status).toBe('failed');
    expect(state.episodes[0].error).toContain('credential/trust');
    expect(state.episodes[0].fingerprints).toHaveLength(1);
    const report = await json(path.join(data.evidenceDirectory, 'morning-report.json'));
    expect(report.status).toBe('completed_with_failures');
    expect(report.failedIncidents).toBe(1);
    const resumed = await runRepositoryShift(data.plan, { evidenceDirectory: data.evidenceDirectory,
      durationMs: 10_000, intervalMs: 1, incidentRunner: repairDouble });
    expect(resumed.deadline).toBe(state.deadline);
    expect(resumed.checks).toBe(state.checks);
    expect(repairDouble).toHaveBeenCalledTimes(1);
  });

  it('allows a new episode only after a real passing scheduled check', async () => {
    const data = await fixture(`const fs = require('node:fs'); let count = 0;
      try { count = Number(fs.readFileSync('count.txt', 'utf8')); } catch {}
      fs.writeFileSync('count.txt', String(++count));
      const failed = count === 1 || count >= 3;
      console.log(failed ? 'not ok 1 - recurrence; error: expected 3' : 'actual PASS'); process.exitCode = failed ? 1 : 0;`);
    const repairDouble = vi.fn(async () => ({ status: 'failed', offlineDouble: true }));
    const state = await runRepositoryShift(data.plan, { evidenceDirectory: data.evidenceDirectory,
      durationMs: 600, intervalMs: 80, incidentRunner: repairDouble });
    expect(state.passedChecks).toBe(1);
    expect(state.episodes).toHaveLength(2);
    expect(repairDouble).toHaveBeenCalledTimes(2);
    expect(state.episodes[0].fingerprint).toBe(state.episodes[1].fingerprint);
  });

  it('recovers persisted in-flight intent as failed, keeping its deadline and dedup without a second repair', async () => {
    const data = await fixture("console.error('error: regression unchanged'); process.exitCode = 1;");
    const repairDouble = vi.fn(async () => ({ status: 'succeeded', offlineDouble: true }));
    const original = await runRepositoryShift(data.plan, { evidenceDirectory: data.evidenceDirectory,
      durationMs: 150, intervalMs: 60, incidentRunner: repairDouble });
    // Explicit unit-only simulated persisted interruption; the live qualification separately uses actual SIGKILL.
    const interrupted: ShiftState = { ...original, status: 'running', deadline: new Date(Date.now() + 250).toISOString(),
      nextCheckAt: new Date().toISOString(), episodes: original.episodes.map((episode) => ({ ...episode, status: 'running' })) };
    await saveJson(path.join(data.evidenceDirectory, 'shift-state.json'), interrupted);
    repairDouble.mockClear();
    const resumed = await runRepositoryShift(data.plan, { evidenceDirectory: data.evidenceDirectory,
      durationMs: 10_000, intervalMs: 1, incidentRunner: repairDouble });
    expect(resumed.deadline).toBe(interrupted.deadline);
    expect(resumed.intervalMs).toBe(interrupted.intervalMs);
    expect(resumed.episodes[0].status).toBe('failed');
    expect(resumed.episodes[0].error).toContain('not automatically replaying');
    expect(repairDouble).not.toHaveBeenCalled();
  });

  it('excludes concurrent runners, releases its lease and rejects a different plan on restart', async () => {
    const data = await fixture("console.log('actual PASS');");
    const first = runRepositoryShift(data.plan, { evidenceDirectory: data.evidenceDirectory, durationMs: 350, intervalMs: 80 });
    for (let index = 0; index < 100; index++) {
      try { await readFile(path.join(data.evidenceDirectory, 'shift-state.json')); break; }
      catch { await new Promise((resolve) => setTimeout(resolve, 5)); }
    }
    await expect(runRepositoryShift(data.plan, { evidenceDirectory: data.evidenceDirectory, durationMs: 50 }))
      .rejects.toThrow('Another shift runner is active');
    await first;
    await expect(readFile(path.join(data.evidenceDirectory, 'shift.lock'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(runRepositoryShift({ ...data.plan, sourceRevision: 'different' }, { evidenceDirectory: data.evidenceDirectory }))
      .rejects.toThrow('different plan/version');
  });

  it('reclaims a genuine exited subprocess lease, never a live PID lease', async () => {
    const data = await fixture("console.log('actual PASS');");
    const exited = await runProcess([process.execPath, '-e', 'console.log(process.pid)'], data.root, 5000);
    const { mkdir } = await import('node:fs/promises');
    await mkdir(data.evidenceDirectory);
    await writeFile(path.join(data.evidenceDirectory, 'shift.lock'), JSON.stringify({
      pid: Number(exited.stdout.trim()), hostname: os.hostname(), token: 'offline-exited-owner',
    }));
    const state = await runRepositoryShift(data.plan, { evidenceDirectory: data.evidenceDirectory, durationMs: 100, intervalMs: 50 });
    expect(state.checks).toBeGreaterThan(0);
  });

  it('refuses original-checkout execution and invalid timing before a process is started', async () => {
    const data = await fixture("console.log('actual PASS');");
    await expect(runRepositoryShift(data.plan, { evidenceDirectory: data.evidenceDirectory, durationMs: 0 })).rejects.toThrow('positive');
    await expect(runRepositoryShift({ ...data.plan, workspace: process.cwd() }, { evidenceDirectory: data.evidenceDirectory }))
      .rejects.toThrow('original checkout');
  });
});
