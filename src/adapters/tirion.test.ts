import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runTirionTask } from './tirion';
import { runProcess, type ProcessResult } from '../execution/process';
import { authorizeWorkspace, snapshotWorkspace } from '../execution/workspace';

vi.mock('../execution/process', async (original) => ({
  ...await original<typeof import('../execution/process')>(), runProcess: vi.fn(),
}));
vi.mock('../execution/workspace', async (original) => ({
  ...await original<typeof import('../execution/workspace')>(),
  authorizeWorkspace: vi.fn(), snapshotWorkspace: vi.fn(),
}));
const aggregate = {
  schema_version: 1, session_id: 'offline-unit-session', model_steps: 2,
  exit_code: 0, exit_classification: 'success', outcome: { status: 'completed' },
  provider: 'google', effective_model: 'unit-model', tools: { succeeded: 2 },
};
const options = { provider: 'google', model: 'unit-model', workspace: '/disposable', timeoutMs: 2000 };
function execution(overrides: Partial<ProcessResult> = {}): ProcessResult {
  return { command: [], exitStatus: 0, signal: null, timedOut: false, cancelled: false,
    stdout: JSON.stringify(aggregate), stderr: '', ...overrides };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(authorizeWorkspace).mockResolvedValue({ root: '/disposable', allowedFiles: ['src/fixture.js'] });
  vi.mocked(snapshotWorkspace).mockResolvedValue({ 'src/fixture.js': 'hash' });
});

describe('Tirion adapter offline subprocess contract', () => {
  it('uses documented headless flags, cwd, provider/model, and actual result evidence', async () => {
    vi.mocked(runProcess).mockResolvedValue(execution());
    const result = await runTirionTask('Diagnose and repair', options);
    expect(result.success).toBe(true);
    expect(result.sessionId).toBe(aggregate.session_id);
    expect(result.model).toBe(aggregate.effective_model);
    expect(result.toolExecutionEvidence).toEqual(aggregate.tools);
    const [command, cwd, timeout] = vi.mocked(runProcess).mock.calls[0];
    expect(cwd).toBe('/disposable');
    expect(timeout).toBe(7000);
    expect(command).toEqual(expect.arrayContaining([
      '--prompt', '--format', 'result-json', '--build-provider-profile', 'google',
      '--build-base-model', 'unit-model', '--timeout', '2', '--prompt-permission-mode', 'fail-on-ask',
    ]));
    expect(command).not.toContain('--allow-network');
  });

  it.each([
    { exitStatus: 1 }, { signal: 'SIGTERM' as const }, { timedOut: true },
    { cancelled: true }, { error: 'spawn failed' }, { stdout: 'not JSON' },
    { stdout: JSON.stringify({ ...aggregate, exit_code: 1 }) },
    { stdout: JSON.stringify({ ...aggregate, exit_classification: 'incomplete' }) },
    { stdout: JSON.stringify({ ...aggregate, model_steps: 0 }) },
    { stdout: JSON.stringify({ ...aggregate, session_id: '' }) },
    { stdout: JSON.stringify({ ...aggregate, schema_version: 2 }) },
  ])('rejects incomplete/invalid/unsuccessful evidence: %j', async (override) => {
    vi.mocked(runProcess).mockResolvedValue(execution(override));
    expect((await runTirionTask('Repair', options)).success).toBe(false);
  });

  it('fails on any regression test or other unauthorized file modification', async () => {
    vi.mocked(runProcess).mockResolvedValue(execution());
    vi.mocked(snapshotWorkspace).mockResolvedValueOnce({ 'src/fixture.test.js': 'before' })
      .mockResolvedValueOnce({ 'src/fixture.test.js': 'after' });
    const result = await runTirionTask('Repair', options);
    expect(result.success).toBe(false);
    expect(result.unauthorizedChanges).toEqual(['src/fixture.test.js']);
  });

  it('does not launch Tirion when workspace authorization fails', async () => {
    vi.mocked(authorizeWorkspace).mockRejectedValue(new Error('Primary checkout forbidden'));
    await expect(runTirionTask('Repair', options)).rejects.toThrow('Primary checkout forbidden');
    expect(runProcess).not.toHaveBeenCalled();
  });
});
