import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile, mkdir } from 'node:fs/promises';
import { prepareRegressionDemo } from './repository/incident';
import { runRepositoryShift, saveJson } from './repository/shift';

vi.mock('node:fs/promises', () => ({ readFile: vi.fn(), mkdir: vi.fn() }));
vi.mock('./repository/incident', () => ({ prepareRegressionDemo: vi.fn() }));
vi.mock('./repository/shift', () => ({ DEFAULT_SHIFT_DURATION_MS: 22500000, DEFAULT_SHIFT_INTERVAL_MS: 60000, runRepositoryShift: vi.fn(), saveJson: vi.fn() }));
vi.mock('./execution/process', () => ({ redact: (value: string) => value }));
const originalArgv = process.argv;
const originalExitCode = process.exitCode;
const plan = { workspace: '/offline-isolated', sourceRevision: 'offline', allowedFiles: ['src/offline.cjs'], verificationCommand: ['offline-verifier'] };
let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetAllMocks(); vi.resetModules();
  process.exitCode = undefined;
  vi.stubEnv('NIGHTOPS_EVIDENCE_DIR', undefined);
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(readFile).mockResolvedValue(JSON.stringify(plan));
  vi.mocked(prepareRegressionDemo).mockResolvedValue(plan);
  vi.mocked(runRepositoryShift).mockResolvedValue({ version: 1, planDigest: 'offline', startedAt: 'offline', deadline: 'offline', intervalMs: 60000, verificationTimeoutMs: 90000, nextCheckAt: 'offline', status: 'completed', checks: 3, passedChecks: 3, failedChecks: 0, skippedSlots: 0, episodes: [] });
});
afterEach(() => { process.argv = originalArgv; process.exitCode = originalExitCode; vi.restoreAllMocks(); vi.unstubAllEnvs(); });
async function run(args: string[]) {
  process.argv = [process.execPath, 'repository-shift.ts', ...args];
  await import('../scripts/repository-shift.js');
  await vi.waitFor(() => expect(log.mock.calls.length + error.mock.calls.length).toBeGreaterThan(0));
}

describe('OFFLINE repository shift CLI with explicit execution doubles', () => {
  it('prints help without preparing or invoking a shift', async () => {
    await run(['--help']);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Scheduled actual tests'));
    expect(runRepositoryShift).not.toHaveBeenCalled();
    expect(prepareRegressionDemo).not.toHaveBeenCalled();
  });
  it('prepares only an explicitly labelled isolated sample and saves its plan', async () => {
    await run(['--prepare-only', '--evidence-dir', 'artifacts/offline-prepare']);
    expect(mkdir).toHaveBeenCalled();
    expect(saveJson).toHaveBeenCalledWith(expect.stringContaining('plan.json'), plan);
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ prepared: true, syntheticSample: true });
    expect(runRepositoryShift).not.toHaveBeenCalled();
  });
  it('passes explicit argv timing options and the actual parsed plan to the runner', async () => {
    await run(['--plan=offline.json', '--duration-ms=100', '--interval-ms', '20', '--verification-timeout-ms', '50', '--evidence-dir', 'artifacts/offline-shift']);
    expect(runRepositoryShift).toHaveBeenCalledWith(plan, expect.objectContaining({ durationMs: 100, intervalMs: 20, verificationTimeoutMs: 50 }));
    expect(process.exitCode).toBeUndefined();
  });
  it('uses documented default timing and environment-selected evidence', async () => {
    vi.stubEnv('NIGHTOPS_EVIDENCE_DIR', 'artifacts/offline-env');
    await run(['--plan', 'offline.json']);
    expect(runRepositoryShift).toHaveBeenCalledWith(plan, expect.objectContaining({ durationMs: 22500000, intervalMs: 60000, verificationTimeoutMs: 90000, evidenceDirectory: expect.stringContaining('offline-env') }));
  });
  it.each([{ activeEpisodeId: 1, episodes: [] }, { episodes: [{ status: 'failed' }] }])('returns failure when the shift has unresolved or failed work %j', async state => {
    vi.mocked(runRepositoryShift).mockResolvedValue({ status: 'completed', ...state } as Awaited<ReturnType<typeof runRepositoryShift>>);
    await run(['--plan', 'offline.json']);
    expect(process.exitCode).toBe(1);
    expect(JSON.parse(String(log.mock.calls[0][0])).status).toBe('completed_with_failures');
  });
  it.each([
    [], ['--unknown'], ['--plan'], ['--prepare-only', '--plan', 'offline.json'],
    ['--plan', 'offline.json', '--duration-ms=0'], ['--plan', 'offline.json', '--interval-ms=-1'],
    ['--plan', 'offline.json', '--verification-timeout-ms=1.5'], ['--plan', 'offline.json', '--duration-ms=9007199254740992'],
  ])('rejects invalid arguments %j without starting a shift', async (...args: string[]) => {
    await run(args);
    expect(error).toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(runRepositoryShift).not.toHaveBeenCalled();
  });
  it('reports invalid plan JSON and runner errors as nonzero outcomes', async () => {
    vi.mocked(readFile).mockResolvedValue('not-json');
    await run(['--plan', 'offline.json']);
    expect(process.exitCode).toBe(1);
    expect(runRepositoryShift).not.toHaveBeenCalled();
  });
});
