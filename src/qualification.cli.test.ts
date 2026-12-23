import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { open, readFile } from 'node:fs/promises';
import { prepareRegressionDemo, runRepositoryIncident } from './repository/incident';
import { saveJson } from './repository/shift';
import { runProcess } from './execution/process';
vi.mock('node:child_process', () => ({ spawn: vi.fn() }));
vi.mock('node:fs/promises', () => ({ open: vi.fn(), mkdir: vi.fn(), readFile: vi.fn() }));
vi.mock('./repository/incident', () => ({ prepareRegressionDemo: vi.fn(), runRepositoryIncident: vi.fn() }));
vi.mock('./repository/shift', () => ({ saveJson: vi.fn() }));
vi.mock('./execution/process', () => ({ runProcess: vi.fn(), processSucceeded: (value: { exitStatus: number }) => value.exitStatus === 0, redact: (value: string) => value }));
const argv = process.argv;
const exitCode = process.exitCode;
const required = ['monitor', 'detective', 'mechanic', 'verify', 'evidence'];
const plan = { workspace: '/explicit-offline-worktree', verificationCommand: ['offline-verifier'], allowedFiles: ['src/offline.cjs'] };
let scenario: string;
let launches: number;
let markerReads: number;
let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
const missing = () => Object.assign(new Error('offline file absent'), { code: 'ENOENT' });
beforeEach(() => {
  vi.resetAllMocks(); vi.resetModules(); scenario = ''; launches = 0; markerReads = 0; process.exitCode = undefined;
  log = vi.spyOn(console, 'log').mockImplementation(() => {}); error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(open).mockResolvedValue({ fd: 1, close: vi.fn() } as unknown as Awaited<ReturnType<typeof open>>);
  vi.mocked(prepareRegressionDemo).mockResolvedValue(plan as Awaited<ReturnType<typeof prepareRegressionDemo>>);
  vi.mocked(runRepositoryIncident).mockImplementation(async (_plan, _directory, options) => {
    await options?.onCheckpoint?.(['detective']);
    return { status: scenario === 'child-failed' ? 'failed' : 'succeeded' } as Awaited<ReturnType<typeof runRepositoryIncident>>;
  });
  vi.mocked(readFile).mockImplementation(async filename => {
    const file = String(filename);
    if (file.endsWith('plan.json') || file.endsWith('offline.json')) return JSON.stringify(plan);
    if (file.endsWith('monitor-ready.json')) {
      markerReads++;
      if (scenario === 'existing-marker') return '{}';
      if (!launches || ['timeout', 'early-exit'].includes(scenario) || (scenario === 'marker-delay' && markerReads < 3)) throw missing();
      return JSON.stringify({ pid: scenario === 'marker-mismatch' ? 999 : 101, completedNodeIds: ['monitor'] });
    }
    if (file.endsWith('checkpoint.json')) {
      if (scenario === 'existing-checkpoint') return '{}';
      if (!launches) throw missing();
      return JSON.stringify({ nested: { completedNodeIds: scenario === 'bad-checkpoint' ? [42] : launches === 1 ? ['monitor'] : required }, ignored: null });
    }
    if (file.endsWith('activity.jsonl')) return [...(scenario === 'rerun-monitor' ? [{ pid: 102, event: { kind: 'stage.started', nodeId: 'monitor' } }] : []), ...required.map((nodeId, i) => ({ pid: i ? 102 : 101, event: { kind: 'stage.started', nodeId: scenario === 'missing-stage' && i === 2 ? 'other' : nodeId } }))].map(value => JSON.stringify(value)).join('\n') + '\n';
    if (file.endsWith('result.json')) return JSON.stringify({ status: scenario === 'failed-result' ? 'failed' : 'succeeded' });
    throw missing();
  });
  vi.mocked(spawn).mockImplementation(() => {
    const number = ++launches;
    const child = Object.assign(new EventEmitter(), { pid: 100 + number, kill: vi.fn(() => {
      queueMicrotask(() => child.emit('close', null, scenario === 'wrong-signal' ? 'SIGTERM' : 'SIGKILL'));
      return scenario !== 'kill-failed';
    }) });
    if (number === 2 && scenario !== 'resume-timeout') setImmediate(() => child.emit('close', scenario === 'resume-failed' ? 1 : 0, null));
    if (number === 1 && scenario === 'early-exit') setImmediate(() => { child.emit('error', new Error('offline spawn failure')); child.emit('close', 1, null); });
    return child as unknown as ReturnType<typeof spawn>;
  });
  vi.mocked(runProcess).mockImplementation(async command => ({ command: [...command], stdout: command[0] === 'git' ? scenario === 'empty-diff' ? '' : 'offline candidate diff' : 'offline verification', stderr: '', exitStatus: scenario === 'verify-failed' ? 1 : 0, timedOut: false, cancelled: false, signal: null }));
});
afterEach(() => { process.argv = argv; process.exitCode = exitCode; vi.restoreAllMocks(); });
async function run(args = ['--plan', 'offline.json']) {
  process.argv = [process.execPath, 'qualify-repository.ts', ...args];
  await import('../scripts/qualify-repository.js');
  await vi.waitFor(() => expect(process.exitCode === 1 || log.mock.calls.some((call: unknown[]) => /"qualified"|"status"|LIVE qualification/.test(String(call[0])))).toBe(true));
}
function qualification() { return vi.mocked(saveJson).mock.calls.find(([file]) => file.endsWith('qualification.json'))?.[1]; }
describe('OFFLINE qualification CLI: simulated children and in-memory evidence only, never live qualification', () => {
  it('prints help without spawning a child', async () => { await run(['--help']); expect(spawn).not.toHaveBeenCalled(); });
  it('checks exact child identity, checkpoint, SIGKILL, resume stages and independent verification', async () => {
    await run(); expect(qualification()).toMatchObject({ qualified: true, previousCompletedMonitorNotRerun: true, liveResumeStages: true, syntheticSample: false });
    expect(spawn).toHaveBeenCalledTimes(2); expect(runProcess).toHaveBeenCalledTimes(2);
    expect(spawn).toHaveBeenCalledWith(process.execPath, expect.arrayContaining(['--child']), expect.objectContaining({ shell: false }));
  });
  it('prepares a labelled synthetic plan only when none is supplied', async () => { await run([]); expect(prepareRegressionDemo).toHaveBeenCalledTimes(1); expect(qualification()).toMatchObject({ syntheticSample: true }); });
  it('waits for a newly persisted marker', async () => { scenario = 'marker-delay'; await run(); expect(markerReads).toBeGreaterThanOrEqual(3); expect(qualification()).toMatchObject({ qualified: true }); });
  it.each(['existing-marker', 'existing-checkpoint', 'marker-mismatch', 'bad-checkpoint', 'kill-failed', 'wrong-signal', 'early-exit'])('rejects invalid crash proof: %s', async value => {
    scenario = value; await run(); expect(process.exitCode).toBe(1); expect(qualification()).toBeUndefined();
    expect(saveJson).toHaveBeenCalledWith(expect.stringContaining('qualification-error.json'), expect.objectContaining({ qualified: false }));
  });
  it('times out and cleans up a child that never persists readiness', async () => {
    scenario = 'timeout'; let now = 0; vi.spyOn(Date, 'now').mockImplementation(() => now += 1000);
    await run(['--plan=offline.json', '--marker-timeout-ms=1']); expect(process.exitCode).toBe(1); expect(spawn).toHaveBeenCalledTimes(1);
  });
  it.each(['failed-result', 'resume-failed', 'missing-stage', 'rerun-monitor', 'verify-failed', 'empty-diff', 'resume-timeout'])('does not qualify incomplete evidence: %s', async value => {
    scenario = value; await run(['--plan', 'offline.json', '--resume-timeout-ms', '5']);
    expect(qualification()).toMatchObject({ qualified: false }); expect(process.exitCode).toBe(1);
  });
  it.each([[], ['--pause-after-monitor']])('executes only the injected incident runner in child mode %j', async (...extra: string[]) => {
    await run(['--child', '--plan', 'offline.json', ...extra]); expect(runRepositoryIncident).toHaveBeenCalledTimes(1); expect(spawn).not.toHaveBeenCalled();
    expect(saveJson).toHaveBeenCalledWith(expect.stringContaining('resumed-child-result.json'), expect.objectContaining({ status: 'succeeded' }));
  });
  it('propagates child workflow failure to its exit code', async () => { scenario = 'child-failed'; await run(['--child', '--plan', 'offline.json']); expect(process.exitCode).toBe(1); });
  it.each([['--child'], ['--unknown'], ['--plan'], ['--plan', 'offline.json', '--marker-timeout-ms', '-1'], ['--plan', 'offline.json', '--resume-timeout-ms', '1.5']])('rejects invalid invocation %j', async (...args: string[]) => { await run(args); expect(process.exitCode).toBe(1); });
});
