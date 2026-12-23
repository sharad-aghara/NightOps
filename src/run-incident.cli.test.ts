import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { probeDeployment, readRunningRevision } from './monitoring/deployment';
import { runIncidentWorkflow } from './workflows/incident';
const doubles = vi.hoisted(() => ({ construct: vi.fn(), check: vi.fn(), list: vi.fn(), close: vi.fn() }));
vi.mock('node:fs/promises', () => ({ mkdir: vi.fn(), writeFile: vi.fn() }));
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));
vi.mock('./monitoring/deployment', () => ({ probeDeployment: vi.fn(), readRunningRevision: vi.fn() }));
vi.mock('./workflows/incident', () => ({ runIncidentWorkflow: vi.fn() }));
vi.mock('./execution/process', () => ({ redact: (value: string) => value }));
vi.mock('./monitoring/sentinel', () => ({ Sentinel: class {
  constructor(...args: unknown[]) { doubles.construct(...args); }
  checkOnce() { return doubles.check(); }
  listIncidents() { return doubles.list(); }
  close() { doubles.close(); }
} }));
const argv = process.argv;
const exitCode = process.exitCode;
let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
const revision = { sourceRevision: 'a'.repeat(40), imageId: 'offline-image' };
beforeEach(() => {
  vi.resetAllMocks(); vi.resetModules(); process.exitCode = undefined;
  process.argv = [process.execPath, 'run-incident.ts'];
  for (const name of ['ORDER_SERVICE_CONTAINER', 'ORDER_SERVICE_URL', 'PROMETHEUS_URL', 'INCIDENT_THRESHOLD_SECONDS', 'INCIDENT_MIN_SAMPLES', 'INCIDENT_CONSECUTIVE_BREACHES', 'INCIDENT_POLL_MS', 'INCIDENT_POLLS']) vi.stubEnv(name, undefined);
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(probeDeployment).mockResolvedValue({ ready: true } as Awaited<ReturnType<typeof probeDeployment>>);
  vi.mocked(readRunningRevision).mockResolvedValue(revision as Awaited<ReturnType<typeof readRunningRevision>>);
  doubles.check.mockResolvedValue(false); doubles.list.mockReturnValue([]);
  vi.mocked(runIncidentWorkflow).mockResolvedValue({ status: 'succeeded', disposition: 'candidate-only-not-audited' } as Awaited<ReturnType<typeof runIncidentWorkflow>>);
});
afterEach(() => { process.argv = argv; process.exitCode = exitCode; vi.restoreAllMocks(); vi.unstubAllEnvs(); });
async function run(args: string[] = []) {
  process.argv.push(...args); await import('./run-incident.js');
  await vi.waitFor(() => expect(error.mock.calls.length || log.mock.calls.some((call: unknown[]) => String(call[0]).includes('evidenceDirectory'))).toBeTruthy());
}
function dispatch() {
  doubles.check.mockImplementation(async () => {
    const callback = doubles.construct.mock.calls[0][1] as (record: { incidentId: string }, file: string) => Promise<void>;
    await callback({ incidentId: 'offline-incident' }, '/offline-record.json'); return true;
  });
}
describe('OFFLINE incident CLI with deployment, workflow and sentinel doubles', () => {
  it('checks health without creating a sentinel or dispatching repair', async () => {
    await run(['--health']); expect(JSON.parse(String(log.mock.calls[0][0])).status).toBe('healthy');
    expect(doubles.construct).not.toHaveBeenCalled(); expect(runIncidentWorkflow).not.toHaveBeenCalled();
  });
  it('polls finite defaults, saves records and always closes the sentinel', async () => {
    await run(); expect(doubles.check).toHaveBeenCalledTimes(3); expect(delay).toHaveBeenCalledTimes(2);
    expect(doubles.construct).toHaveBeenCalledWith(expect.objectContaining({ threshold: 2, minSamples: 20, sourceRevision: revision.sourceRevision }), expect.any(Function));
    expect(writeFile).toHaveBeenCalledWith(expect.stringContaining('-sentinel.json'), expect.stringContaining('"dispatched": 0'));
    expect(doubles.close).toHaveBeenCalledTimes(1);
  });
  it('honors explicit deployment and timing configuration and stops at one poll', async () => {
    vi.stubEnv('ORDER_SERVICE_CONTAINER', 'offline-container'); vi.stubEnv('ORDER_SERVICE_URL', 'http://offline.invalid'); vi.stubEnv('PROMETHEUS_URL', 'http://metrics.invalid');
    vi.stubEnv('INCIDENT_THRESHOLD_SECONDS', '4'); vi.stubEnv('INCIDENT_MIN_SAMPLES', '50'); vi.stubEnv('INCIDENT_CONSECUTIVE_BREACHES', '2'); vi.stubEnv('INCIDENT_POLL_MS', '10');
    await run(['--once']); expect(doubles.check).toHaveBeenCalledTimes(1); expect(delay).not.toHaveBeenCalled();
    expect(probeDeployment).toHaveBeenCalledWith(expect.objectContaining({ container: 'offline-container', applicationUrl: 'http://offline.invalid', prometheusUrl: 'http://metrics.invalid' }));
    expect(doubles.construct).toHaveBeenCalledWith(expect.objectContaining({ threshold: 4, minSamples: 50, consecutiveBreaches: 2, pollIntervalMs: 10 }), expect.any(Function));
  });
  it('dispatches a candidate without misrepresenting it as an audited fix', async () => {
    dispatch(); await run(); expect(doubles.check).toHaveBeenCalledTimes(1);
    expect(runIncidentWorkflow).toHaveBeenCalledWith('/offline-record.json', expect.objectContaining({ minSamples: 20 }));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('candidate-produced-not-audited'));
    expect(doubles.close).toHaveBeenCalledTimes(1);
  });
  it.each(['workflow', 'revision', 'probe'])('fails honestly on %s without leaving the sentinel open', async failure => {
    if (failure === 'workflow') { dispatch(); vi.mocked(runIncidentWorkflow).mockResolvedValue({ status: 'failed' } as Awaited<ReturnType<typeof runIncidentWorkflow>>); }
    if (failure === 'revision') vi.mocked(readRunningRevision).mockResolvedValueOnce(revision as Awaited<ReturnType<typeof readRunningRevision>>).mockResolvedValue({ ...revision, imageId: 'changed' } as Awaited<ReturnType<typeof readRunningRevision>>);
    if (failure === 'probe') vi.mocked(probeDeployment).mockResolvedValue({ ready: false } as Awaited<ReturnType<typeof probeDeployment>>);
    await run(); expect(error).toHaveBeenCalled(); expect(process.exitCode).toBe(1);
    if (failure !== 'probe') { expect(doubles.close).toHaveBeenCalledTimes(1); expect(writeFile).toHaveBeenCalledWith(expect.stringContaining('-failure.json'), expect.any(String)); }
    else expect(doubles.construct).not.toHaveBeenCalled();
  });
  it.each(['0', '13', '1.5'])('rejects invalid poll count %s before probing', async value => {
    vi.stubEnv('INCIDENT_POLLS', value); await run(); expect(probeDeployment).not.toHaveBeenCalled(); expect(process.exitCode).toBe(1);
  });
  it.each(['0', '60001', 'NaN'])('rejects invalid polling interval %s', async value => {
    vi.stubEnv('INCIDENT_POLL_MS', value); await run(); expect(probeDeployment).not.toHaveBeenCalled(); expect(process.exitCode).toBe(1);
  });
  it('rejects unknown flags before probing', async () => { await run(['--unknown']); expect(probeDeployment).not.toHaveBeenCalled(); expect(process.exitCode).toBe(1); });
});
