import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createIncidentWorkspace } from './worktree';
import { authorizeWorkspace, AUTHORIZATION_FILE, workspacePermissions } from '../execution/workspace';
import type { IncidentRecord } from '../incidents/types';

let repository: string;
let incident: IncidentRecord;
const source = 'demo/order-service/src/main/java/example/Orders.java';
const regression = 'demo/order-service/src/test/java/example/OrdersTest.java';
const git = (args: string[], cwd = repository) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
beforeAll(async () => {
  repository = await mkdtemp(path.join(os.tmpdir(), 'nightops-worktree-offline-'));
  await mkdir(path.dirname(path.join(repository, source)), { recursive: true });
  await mkdir(path.dirname(path.join(repository, regression)), { recursive: true });
  await writeFile(path.join(repository, source), 'class Orders { int version() { return 1; } }');
  await writeFile(path.join(repository, regression), 'protected regression test double');
  git(['init']);
  git(['add', '--', source, regression]);
  git(['-c', 'user.name=NightOps offline test', '-c', 'user.email=offline@example.invalid', 'commit', '-m', 'Offline version one']);
  const revision = git(['rev-parse', 'HEAD']);
  await writeFile(path.join(repository, source), 'class Orders { int version() { return 2; } }');
  git(['add', '--', source]);
  git(['-c', 'user.name=NightOps offline test', '-c', 'user.email=offline@example.invalid', 'commit', '-m', 'Offline version two']);
  incident = { schemaVersion: 1, incidentId: 'inc-33333333-3333-4333-8333-333333333333', fingerprint: 'explicit-offline-double',
    detectionTimestamp: new Date().toISOString(), application: 'order-service', affectedEndpoint: '/api/orders',
    sourceRevision: revision, revisionProvenance: 'operator-attested', observedMetrics: [{
      query: 'explicit offline metric double', unit: 'seconds', value: 3, threshold: 2, sampleCount: 30,
      sampleTimestamp: new Date().toISOString(), evaluatedAt: new Date().toISOString(), raw: {},
    }] };
});
afterAll(async () => { await rm(repository, { recursive: true, force: true }); });

describe('Incident Git worktree isolation (real local Git, explicit OFFLINE application fixture)', () => {
  it('pins the exact incident commit, preserves the original checkout, and reuses verified authorization', async () => {
    const original = git(['rev-parse', 'HEAD']);
    const result = await createIncidentWorkspace(incident, repository, path.join(repository, '.nightops-runs', 'application'));
    expect(result.commitSha).toBe(incident.sourceRevision);
    expect(git(['rev-parse', 'HEAD'], result.workspacePath)).toBe(incident.sourceRevision);
    expect(git(['rev-parse', 'HEAD'])).toBe(original);
    expect(await readFile(path.join(result.workspacePath, source), 'utf8')).toContain('return 1');
    expect(await readFile(path.join(repository, source), 'utf8')).toContain('return 2');
    expect(result.allowedFiles).toEqual([source]);
    expect((await authorizeWorkspace(result.workspacePath)).allowedFiles).toEqual([source]);
    expect(await readFile(path.join(result.workspacePath, regression), 'utf8')).toBe('protected regression test double');
  });

  it('refuses a workspace outside the authorized disposable directory', async () => {
    await expect(createIncidentWorkspace(incident, repository, path.join(repository, 'demo', 'forbidden'))).rejects.toThrow('authorized .nightops-runs');
  });

  it('requires the explicit application namespace and never authorizes regression-test edits', async () => {
    const result = await createIncidentWorkspace(incident, repository, path.join(repository, '.nightops-runs', 'authorization-negative'));
    const file = path.join(result.workspacePath, AUTHORIZATION_FILE);
    const manifest = JSON.parse(await readFile(file, 'utf8'));
    delete manifest.applicationRoot;
    await writeFile(file, JSON.stringify(manifest));
    await expect(authorizeWorkspace(result.workspacePath)).rejects.toThrow('Only explicitly authorized source files');
    manifest.applicationRoot = 'demo/order-service';
    manifest.allowedFiles = [regression];
    await writeFile(file, JSON.stringify(manifest));
    await writeFile(path.join(result.workspacePath, 'tirion-settings.toml'), workspacePermissions([regression], 'google'));
    await expect(authorizeWorkspace(result.workspacePath)).rejects.toThrow('tests are protected');
  });
});
