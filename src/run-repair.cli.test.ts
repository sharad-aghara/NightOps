import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import { runRepairWorkflow } from './workflows/repair';
vi.mock('node:fs/promises', () => ({ mkdir: vi.fn(), writeFile: vi.fn() }));
vi.mock('./workflows/repair', () => ({ runRepairWorkflow: vi.fn() }));
vi.mock('./execution/process', () => ({ redact: (text: string) => text.replaceAll('offline-sensitive', '[REDACTED]') }));
const argv = process.argv;
const exitCode = process.exitCode;
let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetAllMocks(); vi.resetModules(); process.exitCode = undefined;
  process.argv = [process.execPath, 'run-repair.ts', 'offline repair task'];
  vi.stubEnv('REPAIR_WORKSPACE', '/offline-worktree');
  vi.stubEnv('VERIFY_COMMAND_JSON', '["offline-verifier","argument with spaces"]');
  vi.stubEnv('NIGHTOPS_EVIDENCE_DIR', 'artifacts/offline-cli');
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(runRepairWorkflow).mockResolvedValue({ status: 'succeeded', repairResult: { sessionId: 'offline-session' } } as Awaited<ReturnType<typeof runRepairWorkflow>>);
});
afterEach(() => { process.argv = argv; process.exitCode = exitCode; vi.restoreAllMocks(); vi.unstubAllEnvs(); });
async function run() {
  await import('./run-repair.js');
  await vi.waitFor(() => expect(log.mock.calls.length + error.mock.calls.length).toBeGreaterThan(0));
}
describe('OFFLINE repair CLI with workflow and filesystem doubles', () => {
  it('preserves argv boundaries and persists redacted workflow evidence', async () => {
    await run();
    expect(runRepairWorkflow).toHaveBeenCalledWith('offline repair task', { workspace: '/offline-worktree', verificationCommand: ['offline-verifier', 'argument with spaces'] });
    expect(writeFile).toHaveBeenCalledWith(expect.stringContaining('omega-repair.json'), expect.stringContaining('offline-session'));
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ status: 'succeeded', sessionId: 'offline-session' });
    expect(process.exitCode).toBeUndefined();
  });
  it('uses the default evidence directory without calling a live model', async () => {
    vi.stubEnv('NIGHTOPS_EVIDENCE_DIR', undefined);
    await run();
    expect(mkdir).toHaveBeenCalledWith(expect.stringContaining('artifacts/nops006a/repair'), { recursive: true });
  });
  it('returns a nonzero exit status for a failed workflow', async () => {
    vi.mocked(runRepairWorkflow).mockResolvedValue({ status: 'failed' } as Awaited<ReturnType<typeof runRepairWorkflow>>);
    await run(); expect(process.exitCode).toBe(1);
  });
  it.each(['null', '[]', '[1]', '{}', 'not-json'])('rejects invalid verification input %s before dispatch', async input => {
    vi.stubEnv('VERIFY_COMMAND_JSON', input); await run();
    expect(runRepairWorkflow).not.toHaveBeenCalled(); expect(process.exitCode).toBe(1);
  });
  it.each(['workspace', 'task'])('rejects missing %s', async missing => {
    if (missing === 'workspace') vi.stubEnv('REPAIR_WORKSPACE', undefined);
    else process.argv = process.argv.slice(0, 2);
    await run(); expect(runRepairWorkflow).not.toHaveBeenCalled(); expect(process.exitCode).toBe(1);
  });
  it('redacts and surfaces dispatch and persistence errors', async () => {
    vi.mocked(writeFile).mockRejectedValue(new Error('offline-sensitive disk error'));
    await run(); expect(error).toHaveBeenCalledWith('Error: [REDACTED] disk error'); expect(process.exitCode).toBe(1);
  });
});
