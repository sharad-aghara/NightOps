import { mkdir, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProcessResult } from '../execution/process';

// OFFLINE ONLY: Docker process and HTTP readiness boundaries are explicitly mocked.
// No Docker daemon, application deployment or production network is contacted.
const mocks = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../execution/process', async original => ({ ...await original<typeof import('../execution/process')>(), runProcess: mocks.run }));
import { DockerLaboratory } from './docker-lab';
let directory: string;
const success = (command: string[], stdout = ''): ProcessResult => ({ command, stdout, stderr: '', exitStatus: 0, signal: null, timedOut: false, cancelled: false });
const targets = (health = 'up', lastError = '') => ({ status: 'success', data: { activeTargets: [
  { labels: { job: 'order-service' }, health, lastError, lastScrape: new Date(Date.now() + 1).toISOString() },
] } });
const create = () => DockerLaboratory.create({ incidentId: 'inc-00000000-0000-4000-8000-000000000001', sourceRevision: 'a'.repeat(40),
  workspacePath: path.join(directory, 'pinned'), evidenceDirectory: path.join(directory, 'evidence'), orders: 200, itemsPerOrder: 2, readinessTimeoutMs: 20 });
beforeEach(async () => {
  vi.resetAllMocks();
  directory = await mkdtemp(path.join(os.tmpdir(), 'nops-offline-compose-'));
  await mkdir(path.join(directory, 'pinned'));
  mocks.run.mockImplementation(async (command: string[]) => {
    if (command.includes('inspect')) return success(command, 'healthy');
    if (command.includes('ps') && command.includes('postgres')) return success(command, 'a'.repeat(64));
    if (command.includes('port')) return success(command, command.includes('8080') ? '127.0.0.1:18080' : '127.0.0.1:19090');
    if (command.includes('exec')) return success(command, 'BEGIN\nTRUNCATE TABLE\nINSERT 0 200\nINSERT 0 400\nCOMMIT\n200,400');
    return success(command);
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/actuator/health') ? { status: 'UP' } : targets()), { status: 200 })));
});
afterEach(async () => { vi.unstubAllGlobals(); await rm(directory, { recursive: true, force: true }); });

describe('OFFLINE Docker Compose isolation contract', () => {
  it('creates distinct private projects, pinned build context, project volumes/network and loopback dynamic ports', async () => {
    const lab = await create();
    const second = await create();
    expect(lab.project).not.toBe(second.project);
    const compose = JSON.parse(await readFile(lab.composeFile, 'utf8'));
    expect(compose.services['order-service'].build.context).toBe(path.join(directory, 'pinned/demo/order-service'));
    expect(compose.services['order-service'].build.labels).toEqual({ 'org.opencontainers.image.revision': 'a'.repeat(40) });
    expect(compose.services['order-service'].ports).toEqual(['127.0.0.1::8080']);
    expect(compose.services.prometheus.ports).toEqual(['127.0.0.1::9090']);
    expect(compose.services.postgres.ports).toBeUndefined();
    expect(compose.services.postgres.image).toBe('postgres:15-alpine');
    expect(compose.services.prometheus.image).toBe('prom/prometheus:v2.49.0');
    expect(compose.volumes).toEqual({ pgdata: {}, prometheus_data: {} });
    expect(compose.networks).toEqual({ default: {} });
    expect(compose.services['order-service'].container_name).toBeUndefined();
    expect(lab.composeFile.startsWith(path.join(directory, 'evidence'))).toBe(true);
    expect(compose.services.prometheus.volumes[0]).not.toContain('/demo/');
  });

  it('rejects evidence paths resolving into the pinned source, including symlinks', async () => {
    await symlink(path.join(directory, 'pinned'), path.join(directory, 'alias'), 'dir');
    await expect(DockerLaboratory.create({ incidentId: 'inc-00000000-0000-4000-8000-000000000001', sourceRevision: 'a'.repeat(40),
      workspacePath: path.join(directory, 'pinned'), evidenceDirectory: path.join(directory, 'alias'),
      orders: 200, itemsPerOrder: 2, readinessTimeoutMs: 20 })).rejects.toThrow(/outside the source worktree/);
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it('refuses existing project resources before up/seed, including stopped containers', async () => {
    const lab = await create();
    mocks.run.mockImplementation(async (command: string[]) => success(command, command.includes('-aq') ? 'old-container' : ''));
    await expect(lab.start()).rejects.toThrow(/already has resources/);
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(mocks.run.mock.calls[0]![0]).toEqual(['docker', 'ps', '-aq', '--filter', `label=com.docker.compose.project=${lab.project}`]);
  });

  it('refuses name-colliding volumes even if they have no project labels', async () => {
    const original = mocks.run.getMockImplementation()!;
    mocks.run.mockImplementation(async (command: string[], ...args: unknown[]) =>
      command.includes('volume') && command.some(part => part.startsWith('name=')) ? success(command, 'orphan-volume') : original(command, ...args));
    const lab = await create();
    await expect(lab.start()).rejects.toThrow(/already has resources/);
    expect(mocks.run.mock.calls.some(call => call[0].includes('up'))).toBe(false);
  });

  it('checks DB/actuator/Prometheus readiness, seeds only owned DB and records requested versus actual counts', async () => {
    const lab = await create();
    expect(await lab.start()).toEqual({ applicationUrl: 'http://127.0.0.1:18080', prometheusUrl: 'http://127.0.0.1:19090',
      seed: { requested: { orders: 200, items: 400 }, actual: { orders: 200, items: 400 } } });
    const commands = mocks.run.mock.calls.map(call => call[0] as string[]);
    expect(commands.filter(command => command.includes('compose')).every(command => command.includes(lab.project) && command.includes(lab.composeFile))).toBe(true);
    const seed = commands.find(command => command.includes('psql'))!;
    expect(seed).toEqual(expect.arrayContaining(['exec', '-T', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1']));
    expect(seed.at(-1)).toContain('TRUNCATE TABLE order_items, orders RESTART IDENTITY');
    expect(seed.at(-1)).not.toMatch(/n\+1|defect|repair/i);
    expect(commands.some(command => command.includes('down'))).toBe(false);
    expect(commands.some(command => command.includes('inspect'))).toBe(true);
    expect(vi.mocked(fetch)).toHaveBeenCalledWith('http://127.0.0.1:18080/actuator/health', expect.anything());
    const journal = JSON.parse(await readFile(path.join(lab.artifactDirectory, 'commands.json'), 'utf8'));
    expect(journal.commands).toHaveLength(commands.length);
    expect(journal.checks).toContainEqual(expect.objectContaining({ check: 'seed row counts', result: expect.objectContaining({ actual: { orders: 200, items: 400 } }) }));
    expect(mocks.run.mock.calls.every(call => Number.isFinite(call[2]) && call[2] > 0)).toBe(true);
  });

  it('fails honestly on exporter HTTP406/up0 and retains failed target evidence', async () => {
    const lab = await create();
    vi.mocked(fetch).mockImplementation(async url => new Response(JSON.stringify(String(url).includes('/actuator/health') ? { status: 'UP' } : targets('down', 'HTTP 406 Not Acceptable'))));
    await expect(lab.start()).rejects.toThrow(/Prometheus.*timed out/);
    expect(await readFile(path.join(lab.artifactDirectory, 'commands.json'), 'utf8')).toContain('HTTP 406 Not Acceptable');
  });

  it('captures failed bounded command output with generated DB credentials redacted', async () => {
    const lab = await create();
    const compose = JSON.parse(await readFile(lab.composeFile, 'utf8'));
    const password = compose.services.postgres.environment.POSTGRES_PASSWORD;
    mocks.run.mockImplementation(async (command: string[]) => ({ ...success(command), exitStatus: 1, stderr: `failure ${password}` }));
    await expect(lab.start()).rejects.toThrow(/failure \[REDACTED\]/);
    const journal = await readFile(path.join(lab.artifactDirectory, 'commands.json'), 'utf8');
    expect(journal).not.toContain(password);
    expect(journal).toContain('[REDACTED]');
  });

  it('records and rejects incorrect seed counts rather than assuming requested fixture size', async () => {
    const original = mocks.run.getMockImplementation()!;
    mocks.run.mockImplementation(async (command: string[], ...args: unknown[]) => command.includes('psql') ? success(command, '199,398') : original(command, ...args));
    const lab = await create();
    await expect(lab.start()).rejects.toThrow(/seed row counts/);
    const journal = JSON.parse(await readFile(path.join(lab.artifactDirectory, 'commands.json'), 'utf8'));
    expect(journal.checks).toContainEqual(expect.objectContaining({ result: { requested: { orders: 200, items: 400 }, actual: { orders: 199, items: 398 } } }));
  });
});
