import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { runProcess, type ProcessResult } from './execution/process';
import { workspacePermissions, snapshotWorkspace, unauthorizedChanges } from './execution/workspace';
import { runRepairWorkflow } from './workflows/repair';
vi.mock('node:fs/promises', () => ({ mkdir: vi.fn(), readFile: vi.fn(), writeFile: vi.fn() }));
vi.mock('./execution/process', () => ({ runProcess: vi.fn(), processSucceeded: (result: ProcessResult) => result.exitStatus === 0 && !result.error && !result.timedOut && !result.cancelled, redact: (value: string) => value }));
vi.mock('./execution/workspace', () => ({ AUTHORIZATION_FILE: '.offline-authorization.json', workspacePermissions: vi.fn(() => 'offline permission double'), snapshotWorkspace: vi.fn(), unauthorizedChanges: vi.fn() }));
vi.mock('./workflows/repair', () => ({ runRepairWorkflow: vi.fn() }));
const argv = process.argv;
const exitCode = process.exitCode;
let scenario: string;
let verificationCalls: number;
let fileReads: number;
let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetAllMocks(); vi.resetModules(); scenario = ''; verificationCalls = 0; fileReads = 0; process.exitCode = undefined;
  process.argv = [process.execPath, 'demo-repair.ts'];
  for (const name of ['TIRION_PROVIDER', 'MODEL_PROVIDER', 'TIRION_CREDENTIAL_ENV', 'TIRION_MODEL', 'MODEL_ID', 'NIGHTOPS_EVIDENCE_DIR']) vi.stubEnv(name, undefined);
  log = vi.spyOn(console, 'log').mockImplementation(() => {}); error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(readFile).mockImplementation(async () => { fileReads++; return Buffer.from((scenario === 'baseline-test-changed' && fileReads === 2) || (scenario === 'final-test-changed' && fileReads === 3) ? 'changed test' : 'unchanged regression test'); });
  vi.mocked(snapshotWorkspace).mockResolvedValue({ 'src/fixtures/defective.test.js': 'protected' });
  vi.mocked(unauthorizedChanges).mockImplementation(() => scenario === 'unauthorized' ? ['protected-file'] : []);
  vi.mocked(workspacePermissions).mockReturnValue('offline permission double');
  vi.mocked(runRepairWorkflow).mockResolvedValue({ status: 'succeeded', repairResult: { success: true, sessionId: 'offline-session', provider: 'offline-provider', model: 'offline-model' }, trace: [], runtimeTrace: [] } as unknown as Awaited<ReturnType<typeof runRepairWorkflow>>);
  vi.mocked(runProcess).mockImplementation(async command => {
    const result: ProcessResult = { command: [...command], stdout: '', stderr: '', exitStatus: 0, signal: null, timedOut: false, cancelled: false };
    if (command[0] === 'tirion') { result.stdout = 'offline version'; if (scenario === 'version-failed') result.exitStatus = 1; }
    else if (command[0] === 'git') {
      if (command.includes('status') && scenario === 'dirty-baseline') result.stdout = ' M unauthorized';
      if (command.includes('rev-parse')) result.stdout = 'offline-baseline-sha';
      if (command.includes('diff')) result.stdout = scenario === 'missing-diff' ? '' : 'diff --git a/src/fixtures/defective.js b/src/fixtures/defective.js\n+offline patch';
    } else {
      verificationCalls++;
      if (verificationCalls === 1) {
        result.exitStatus = 1; result.stdout = '1 failed; expected -1 to be 3';
        if (scenario === 'baseline-status') result.exitStatus = 0;
        if (scenario === 'baseline-timeout') result.timedOut = true;
        if (scenario === 'baseline-cancelled') result.cancelled = true;
        if (scenario === 'baseline-error') result.error = 'offline verifier unavailable';
        if (scenario === 'baseline-no-failure') result.stdout = 'expected -1 to be 3';
        if (scenario === 'baseline-wrong-assertion') result.stdout = '1 failed; unrelated assertion';
      } else { result.stdout = scenario === 'no-passed-assertion' ? '' : '1 passed'; if (scenario === 'verify-failed') result.exitStatus = 1; }
    }
    return result;
  });
});
afterEach(() => { process.argv = argv; process.exitCode = exitCode; vi.restoreAllMocks(); vi.unstubAllEnvs(); });
async function run(prepareOnly = false) {
  if (prepareOnly) process.argv.push('--prepare-only');
  await import('../scripts/demo-repair.js');
  await vi.waitFor(() => expect(process.exitCode === 1 || vi.mocked(writeFile).mock.calls.some(([file]) => String(file).endsWith('summary.json')) || (prepareOnly && log.mock.calls.length > 0)).toBe(true));
}
function summary() { const text = vi.mocked(writeFile).mock.calls.find(([file]) => String(file).endsWith('summary.json'))?.[1]; return text ? JSON.parse(String(text)) : undefined; }
describe('OFFLINE demo orchestration: injected filesystem, process and model boundaries; no live repair', () => {
  it('requires failing baseline, separate host verification, authorized diff and unchanged test hashes', async () => {
    await run(); expect(summary()).toMatchObject({ passed: true, baselineExit: 1, afterExit: 0, unauthorizedChanges: [] });
    expect(verificationCalls).toBe(2); expect(runRepairWorkflow).toHaveBeenCalledTimes(1); expect(snapshotWorkspace).toHaveBeenCalledTimes(2);
    expect(summary().originalTestHash).toBe(summary().baselineTestHash); expect(summary().finalTestHash).toBe(summary().baselineTestHash);
  });
  it('prepares without dispatching repair and honors explicit provider settings', async () => {
    vi.stubEnv('TIRION_PROVIDER', 'offline-profile'); vi.stubEnv('TIRION_CREDENTIAL_ENV', 'OFFLINE_PLACEHOLDER'); vi.stubEnv('TIRION_MODEL', 'offline-model'); vi.stubEnv('NIGHTOPS_EVIDENCE_DIR', 'artifacts/offline-demo');
    await run(true); expect(runRepairWorkflow).not.toHaveBeenCalled(); expect(verificationCalls).toBe(1);
    expect(workspacePermissions).toHaveBeenCalledWith(['src/fixtures/defective.js'], 'offline-profile', 'OFFLINE_PLACEHOLDER');
  });
  it('uses generic model configuration when a Tirion-specific override is absent', async () => {
    vi.stubEnv('MODEL_PROVIDER', 'offline-provider'); vi.stubEnv('MODEL_ID', 'offline-model'); await run();
    expect(summary()).toMatchObject({ passed: true, provider: 'offline-provider', model: 'offline-model' });
  });
  it.each(['version-failed', 'dirty-baseline', 'baseline-test-changed', 'baseline-status', 'baseline-timeout', 'baseline-cancelled', 'baseline-error', 'baseline-no-failure', 'baseline-wrong-assertion'])('rejects invalid baseline %s before repair', async value => {
    scenario = value; await run(); expect(process.exitCode).toBe(1); expect(runRepairWorkflow).not.toHaveBeenCalled();
    expect(writeFile).toHaveBeenCalledWith(expect.stringContaining('error.json'), expect.any(String)); expect(error).toHaveBeenCalled();
  });
  it.each(['verify-failed', 'no-passed-assertion', 'missing-diff', 'final-test-changed', 'unauthorized', 'workflow-failed', 'missing-repair-result'])('does not claim a successful repair for %s', async value => {
    scenario = value;
    if (value === 'workflow-failed' || value === 'missing-repair-result') vi.mocked(runRepairWorkflow).mockResolvedValue({ status: value === 'workflow-failed' ? 'failed' : 'succeeded' } as Awaited<ReturnType<typeof runRepairWorkflow>>);
    await run(); expect(summary()).toMatchObject({ passed: false }); expect(process.exitCode).toBe(1);
  });
});
