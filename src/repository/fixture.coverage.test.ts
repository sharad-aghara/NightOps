import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { digest, prepareRegressionDemo, validatePlan, type RepositoryPlan } from './fixture';

let root: string;
let plan: RepositoryPlan;
let testFile: string;
let original: Buffer;
beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'repository-prepare-offline-'));
  const repo = path.join(root, 'repository');
  await mkdir(repo);
  const git = (args: string[]) => execFileSync('/usr/bin/git', args, { cwd: repo, env: { ...process.env, PATH: '/usr/bin:/bin' } });
  git(['init']);
  git(['-c', 'user.name=NightOps offline fixture', '-c', 'user.email=offline@example.invalid', 'commit', '--allow-empty', '-m', 'Offline baseline']);
  plan = await prepareRegressionDemo(repo, path.join(root, 'evidence'));
  testFile = Object.keys(plan.protectedHashes!)[0];
  original = await readFile(path.join(plan.workspace, testFile));
}, 30000);
afterEach(async () => { if (plan) await writeFile(path.join(plan.workspace, testFile), original); });
afterAll(async () => { if (root) await rm(root, { recursive: true, force: true }); });

describe('OFFLINE preparation: actual Git worktree and actual failing Node regression', () => {
  it('creates source-only authorization and preserves a genuine failed baseline', async () => {
    const before = JSON.parse(await readFile(path.join(root, 'evidence/before.json'), 'utf8'));
    expect(before.exitStatus).toBe(1);
    expect(before.stdout).toContain('ERR_ASSERTION');
    expect(before.stdout).toContain('# tests 2');
    expect(before.stdout).toContain('# fail 1');
    expect(plan.purpose).toBe('deliberately-defective-sample-not-production');
    await expect(validatePlan(plan)).resolves.toBeUndefined();
    expect(digest(original)).toBe(plan.protectedHashes![testFile]);
  });
  it('rejects changed protected tests', async () => {
    await writeFile(path.join(plan.workspace, testFile), 'tampered');
    await expect(validatePlan(plan)).rejects.toThrow('Protected test integrity');
  });
  it('rejects authorization, revision and test-inventory mismatches', async () => {
    await expect(validatePlan({ ...plan, allowedFiles: ['src/other.cjs'] })).rejects.toThrow('authorization mismatch');
    await expect(validatePlan({ ...plan, sourceRevision: 'a'.repeat(40) })).rejects.toThrow('Baseline revision changed');
    await expect(validatePlan({ ...plan, protectedHashes: {} })).rejects.toThrow('Protected test hashes required');
    await expect(validatePlan({ ...plan, protectedHashes: undefined })).rejects.toThrow('Protected test hashes required');
  });
  it('refuses protected path traversal and arbitrary verification commands', async () => {
    await expect(validatePlan({ ...plan, protectedHashes: { '../outside': 'invalid' } })).rejects.toThrow('Protected test integrity');
    await expect(validatePlan({ ...plan, verificationCommand: ['/bin/false'] })).rejects.toThrow('Unexpected verification command');
  });
  it('does not claim preparation when Git worktree creation fails', async () => {
    const nonRepository = path.join(root, 'not-a-repository');
    await mkdir(nonRepository);
    await expect(prepareRegressionDemo(nonRepository, path.join(root, 'failed-evidence'))).rejects.toThrow('Preparation command failed');
  });
});
