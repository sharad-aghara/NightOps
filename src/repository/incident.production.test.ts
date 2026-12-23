import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runRepositoryIncident } from './incident';
import { validatePlan } from './fixture';
import { investigateRegression } from './detective';
import { runRepairWorkflow } from '../workflows/repair';
import { snapshotWorkspace } from '../execution/workspace';
import { runProcess, type ProcessResult } from '../execution/process';

// OFFLINE collaborators only: real Omega orchestration, SQLite lease and checkpoint files.
vi.mock('./fixture', async () => {
  const { createHash } = await import('node:crypto');
  return { validatePlan: vi.fn(), prepareRegressionDemo: vi.fn(), digest: (value: string) => createHash('sha256').update(value).digest('hex') };
});
vi.mock('./detective', () => ({ investigateRegression: vi.fn() }));
vi.mock('../workflows/repair', () => ({ runRepairWorkflow: vi.fn() }));
vi.mock('../execution/workspace', async original => ({ ...await original<typeof import('../execution/workspace')>(), snapshotWorkspace: vi.fn() }));
vi.mock('../execution/process', async original => ({ ...await original<typeof import('../execution/process')>(), runProcess: vi.fn() }));
let directory: string;
let failure: string;
let checks: number;
const plan = { workspace: '/explicit-offline-workspace', sourceRevision: 'a'.repeat(40), verificationCommand: ['offline-verifier'], allowedFiles: ['src/source.cjs'], protectedHashes: { 'src/regression.cjs': 'offline-hash' }, purpose: 'offline-test-double' };
const result = (stdout: string, exitStatus = 0): ProcessResult => ({ command: [], stdout, stderr: '', exitStatus, signal: null, timedOut: false, cancelled: false });
const successfulRepair = { status: 'succeeded', repairResult: { success: true } } as Awaited<ReturnType<typeof runRepairWorkflow>>;
beforeEach(async () => {
  vi.resetAllMocks();
  failure = ''; checks = 0;
  directory = await mkdtemp(path.join(os.tmpdir(), 'repository-production-offline-'));
  vi.mocked(validatePlan).mockResolvedValue(undefined);
  vi.mocked(investigateRegression).mockImplementation(async (_plan, evidenceDirectory) => {
    const diagnosis = { symptoms: ['offline'], hypotheses: [{ explanation: 'offline', evidence: ['regression'] }], recommendedRepair: 'offline investigation' };
    await writeFile(path.join(evidenceDirectory, 'detective.json'), JSON.stringify(diagnosis));
    return diagnosis;
  });
  vi.mocked(runRepairWorkflow).mockResolvedValue(successfulRepair);
  vi.mocked(snapshotWorkspace).mockImplementation(async () => ({ 'src/source.cjs': 'unchanged', 'src/regression.cjs': failure === 'unauthorized' && checks > 1 ? 'tampered' : 'protected' }));
  vi.mocked(runProcess).mockImplementation(async command => {
    if (command[0] === 'offline-verifier') {
      checks++;
      if (checks === 1) return failure === 'monitor' ? result('Module not found', 1) : result('# tests 2\n# fail 1\nERR_ASSERTION', 1);
      return failure === 'verify' ? result('# tests 2\n# fail 1\nERR_ASSERTION', 1) : result('# tests 2\n# fail 0\n');
    }
    if (command[0] === 'tirion') return result(JSON.stringify({ data: { ok: failure !== 'policy', dropped: 0, unread_tiers: [] } }));
    return result(failure === 'diff' ? '' : 'diff --git a/src/source.cjs b/src/source.cjs\n+repaired');
  });
});
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

describe('OFFLINE production repository capability wiring', () => {
  it('saves actual boundary evidence, verifies independently and deduplicates terminal execution', async () => {
    expect((await runRepositoryIncident(plan, directory)).status).toBe('succeeded');
    expect(checks).toBe(2);
    expect(runRepairWorkflow).toHaveBeenCalledWith(expect.stringContaining('offline investigation'), expect.objectContaining({ workspace: plan.workspace, verificationCommand: plan.verificationCommand }));
    expect(await readFile(path.join(directory, 'candidate.diff'), 'utf8')).toContain('+repaired');
    expect(JSON.parse(await readFile(path.join(directory, 'verification.json'), 'utf8')).exitStatus).toBe(0);
    expect((await runRepositoryIncident(plan, directory)).status).toBe('succeeded');
    expect(runRepairWorkflow).toHaveBeenCalledTimes(1);
    expect(checks).toBe(2);
  }, 15000);
  it.each(['monitor', 'policy', 'verify', 'diff', 'unauthorized'])('fails honestly at %s', async stage => {
    failure = stage;
    expect((await runRepositoryIncident(plan, directory)).status).toBe('failed');
    expect(JSON.parse(await readFile(path.join(directory, 'result.json'), 'utf8')).status).toBe('failed');
    if (stage === 'monitor' || stage === 'policy') expect(runRepairWorkflow).not.toHaveBeenCalled();
  });
  it('does not accept an unsuccessful mechanic outcome', async () => {
    vi.mocked(runRepairWorkflow).mockResolvedValue({ ...successfulRepair, status: 'failed' });
    expect((await runRepositoryIncident(plan, directory)).status).toBe('failed');
    expect(checks).toBe(1);
  });
  it('refuses to replay an interrupted mechanic', async () => {
    await writeFile(path.join(directory, 'mechanic-started.json'), JSON.stringify({ interrupted: true }));
    expect((await runRepositoryIncident(plan, directory)).status).toBe('failed');
    expect(runRepairWorkflow).not.toHaveBeenCalled();
  });
  it('reuses saved completed mechanic evidence without another provider call', async () => {
    await writeFile(path.join(directory, 'mechanic.json'), JSON.stringify(successfulRepair));
    expect((await runRepositoryIncident(plan, directory)).status).toBe('succeeded');
    expect(runRepairWorkflow).not.toHaveBeenCalled();
    expect(checks).toBe(2);
  });
  it('rejects changed plans, invalid checkpoint versions and evidence inside the worktree', async () => {
    await writeFile(path.join(directory, 'checkpoint.json'), JSON.stringify({ version: 2, planHash: 'wrong' }));
    await expect(runRepositoryIncident(plan, directory)).rejects.toThrow('different plan');
    await expect(runRepositoryIncident({ ...plan, workspace: directory }, path.join(directory, 'nested'))).rejects.toThrow('outside the repair workspace');
  });
  it('releases the incident lease after validation errors', async () => {
    vi.mocked(validatePlan).mockRejectedValueOnce(new Error('offline invalid plan'));
    await expect(runRepositoryIncident(plan, directory)).rejects.toThrow('offline invalid plan');
    expect((await runRepositoryIncident(plan, directory)).status).toBe('succeeded');
  });
});
