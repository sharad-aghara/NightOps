import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runRepositoryIncident, isRegressionFailure, isRegressionPass, type RepositoryCapabilities, type RepositoryPlan } from './incident';
import type { ProcessResult } from '../execution/process';

// Explicit OFFLINE capability doubles; real Omega graph, real SQLite ownership and actual disk checkpoints.
let directory: string;
let order: string[];
let capabilities: RepositoryCapabilities;
const plan: RepositoryPlan = { workspace: '/offline-workspace', sourceRevision: 'a'.repeat(40),
  verificationCommand: ['offline-test-double'], allowedFiles: ['src/offline.cjs'], protectedHashes: {},
  purpose: 'deliberately-defective-sample-not-production' };
const processResult = (passed: boolean): ProcessResult => ({ command: ['offline-labelled-test-double'], exitStatus: passed ? 0 : 1,
  signal: null, timedOut: false, cancelled: false, stdout: `# tests 2\n# fail ${passed ? 0 : 1}\n${passed ? '' : 'ERR_ASSERTION'}`,
  stderr: '', });
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'repository-omega-offline-'));
  order = [];
  capabilities = {
    validate: async () => {}, monitor: async () => { order.push('monitor'); return processResult(false); },
    investigate: async () => { order.push('detective'); return { offlineDouble: true }; },
    mechanic: async () => { order.push('mechanic'); return { offlineDouble: true }; },
    verify: async () => { order.push('verify'); return processResult(true); },
    evidence: async () => { order.push('evidence'); return { offlineDouble: true }; },
  };
});
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

describe('Repository Omega checkpoints with explicitly labelled OFFLINE capability doubles', () => {
  it('runs collaborators in order, persists actual Omega snapshots and deduplicates terminal runs', async () => {
    expect((await runRepositoryIncident(plan, directory, { offlineTestDoubles: capabilities })).status).toBe('succeeded');
    expect(order).toEqual(['monitor', 'detective', 'mechanic', 'verify', 'evidence']);
    const saved = JSON.parse(await readFile(path.join(directory, 'checkpoint.json'), 'utf8'));
    expect(saved.version).toBe(1);
    expect(saved.checkpoint.completedNodeIds).toEqual(expect.arrayContaining(order));
    expect(saved.checkpoint.state).toBeDefined();
    await runRepositoryIncident(plan, directory, { offlineTestDoubles: capabilities });
    expect(order).toHaveLength(5);
  });
  it.each(['monitor', 'investigate', 'mechanic', 'verify', 'evidence'] as const)('fails honestly at %s without running later stages', async stage => {
    Object.assign(capabilities, { [stage]: async () => { throw new Error('Explicit OFFLINE operation failure'); } });
    const result = await runRepositoryIncident(plan, directory, { offlineTestDoubles: capabilities });
    expect(result.status).toBe('failed');
    expect(JSON.parse(await readFile(path.join(directory, 'result.json'), 'utf8')).status).toBe('failed');
  });
  it('refuses a different incident plan when a persisted checkpoint exists', async () => {
    await runRepositoryIncident(plan, directory, { offlineTestDoubles: capabilities });
    await expect(runRepositoryIncident({ ...plan, sourceRevision: 'b'.repeat(40) }, directory,
      { offlineTestDoubles: capabilities })).rejects.toThrow('different plan');
  });
  it('recognizes assertion failures, rejects setup/timeout/cancellation and requires real passing tests', () => {
    expect(isRegressionFailure(processResult(false))).toBe(true);
    expect(isRegressionFailure({ ...processResult(false), stdout: 'Cannot find module' })).toBe(false);
    expect(isRegressionFailure({ ...processResult(false), cancelled: true })).toBe(false);
    expect(isRegressionFailure({ ...processResult(false), timedOut: true })).toBe(false);
    expect(isRegressionPass(processResult(true))).toBe(true);
    expect(isRegressionPass({ ...processResult(true), stdout: '# tests 0\n# fail 0\n' })).toBe(false);
  });
});
