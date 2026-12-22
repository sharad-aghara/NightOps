import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readRunningRevision, probeDeployment } from './deployment';
import { runProcess } from '../execution/process';
import { PrometheusClient } from './prometheus-client';

vi.mock('../execution/process', async (original) => ({ ...await original<typeof import('../execution/process')>(), runProcess: vi.fn() }));
const revision = 'a'.repeat(40);
const image = `sha256:${'b'.repeat(64)}`;
const options = { container: 'offline-container', repository: '/offline-repository', applicationUrl: 'http://offline-app', prometheusUrl: 'http://offline-prometheus' };
let label: string;
let resolved: string;
let targets: unknown;
beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(runProcess).mockReset();
  label = revision;
  resolved = revision;
  targets = { data: { activeTargets: [{ labels: { job: 'order-service' }, health: 'up', lastError: '' }] } };
  vi.mocked(runProcess).mockImplementation(async (command) => ({
    command: [...command], exitStatus: 0, signal: null, timedOut: false, cancelled: false, stderr: '',
    stdout: command[0] === 'git' ? resolved : command[1] === 'image' ? label :
      command.includes('{{json .State}}') ? JSON.stringify({ Running: true, Health: { Status: 'healthy' } }) : image,
  }));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url.includes('/health') ? JSON.stringify({ status: 'UP' }) : 'ready')));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// The following setup uses method spies on explicitly OFFLINE telemetry doubles only.
function telemetryDoubles() {
  vi.spyOn(PrometheusClient.prototype, 'getTargets').mockImplementation(async () => targets as Awaited<ReturnType<PrometheusClient['getTargets']>>);
  vi.spyOn(PrometheusClient.prototype, 'getMetadata').mockResolvedValue({ status: 'success', data: { http_server_requests_seconds: [{ type: 'summary', unit: 'seconds' }] } });
  vi.spyOn(PrometheusClient.prototype, 'queryMetric').mockResolvedValue({ status: 'success', data: { resultType: 'vector', result: [{ metric: {}, value: [1, '1'] }] } });
}

describe('Deployment provenance and health with explicit OFFLINE Docker/HTTP doubles', () => {
  it('uses the running immutable image label and exact Git object, never HEAD as a fallback', async () => {
    const result = await readRunningRevision(options.container, options.repository);
    expect(result).toMatchObject({ imageId: image, sourceRevision: revision, revisionProvenance: 'image-label' });
    expect(vi.mocked(runProcess).mock.calls[1][0]).toContain(image);
    expect(JSON.stringify(vi.mocked(runProcess).mock.calls)).not.toContain('HEAD');
  });
  it.each(['', '<no value>', 'main', 'abc123'])('rejects an unverified image label: %s', async (invalid) => {
    label = invalid;
    await expect(readRunningRevision(options.container, options.repository)).rejects.toThrow();
  });
  it('rejects a repository/image revision mismatch', async () => {
    resolved = 'c'.repeat(40);
    await expect(readRunningRevision(options.container, options.repository)).rejects.toThrow('exact repository commit');
  });
  it('rejects injected container arguments before launching Docker', async () => {
    await expect(readRunningRevision('--privileged', options.repository)).rejects.toThrow('Invalid Docker container');
    expect(runProcess).not.toHaveBeenCalled();
  });
  it('requires actual healthy Docker/application/Prometheus and validated provenance', async () => {
    telemetryDoubles();
    expect((await probeDeployment(options)).ready).toBe(true);
    label = '';
    expect((await probeDeployment(options)).ready).toBe(false);
  });
  it('retains malformed/unhealthy target evidence and never declares telemetry ready', async () => {
    telemetryDoubles();
    targets = { data: { activeTargets: [null] } };
    const malformed = await probeDeployment(options);
    expect(malformed.ready).toBe(false);
    expect(malformed.telemetryValidationError).toBeTruthy();
    targets = { data: { activeTargets: [{ labels: { job: 'order-service' }, health: 'down', lastError: 'HTTP 406' }] } };
    expect((await probeDeployment(options)).ready).toBe(false);
  });
});
