import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { authorizeWorkspace, AUTHORIZATION_FILE, workspacePermissions } from '../execution/workspace';
import { processSucceeded, runProcess } from '../execution/process';
import { saveJson } from './storage';

export interface RepositoryPlan {
  workspace: string; sourceRevision: string; verificationCommand: string[]; allowedFiles: string[];
  protectedHashes?: Record<string, string>; purpose?: string;
}
export const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
async function checked(command: string[], cwd: string) {
  const result = await runProcess(command, cwd, 30000);
  if (!processSucceeded(result)) throw new Error(`Preparation command failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}
export async function validatePlan(plan: RepositoryPlan) {
  const authorization = await authorizeWorkspace(plan.workspace);
  if (JSON.stringify(authorization.allowedFiles) !== JSON.stringify(plan.allowedFiles)) throw new Error('Plan authorization mismatch');
  if (await checked(['git', 'rev-parse', 'HEAD'], plan.workspace) !== plan.sourceRevision) throw new Error('Baseline revision changed');
  if (!plan.protectedHashes || !Object.keys(plan.protectedHashes).length) throw new Error('Protected test hashes required');
  for (const [file, expected] of Object.entries(plan.protectedHashes)) {
    const target = path.resolve(plan.workspace, file);
    if (!target.startsWith(plan.workspace + path.sep) || await realpath(target) !== target || digest(await readFile(target)) !== expected) {
      throw new Error('Protected test integrity violation');
    }
  }
  const tests = Object.keys(plan.protectedHashes);
  if (JSON.stringify(plan.verificationCommand) !== JSON.stringify([process.execPath, '--test', ...tests])) throw new Error('Unexpected verification command');
}
export async function prepareRegressionDemo(repository: string, evidenceDirectory: string): Promise<RepositoryPlan> {
  const root = await realpath(repository);
  const workspace = path.join(root, '.nightops-runs', `repository-${randomUUID()}`);
  await mkdir(path.dirname(workspace), { recursive: true });
  await mkdir(evidenceDirectory, { recursive: true });
  await checked(['git', 'worktree', 'add', '--detach', workspace, 'HEAD'], root);
  const source = 'src/repository-sample/cart.cjs';
  const test = 'src/repository-sample/cart.test.cjs';
  await mkdir(path.dirname(path.join(workspace, source)), { recursive: true });
  await writeFile(path.join(workspace, source), 'exports.total = items => items.reduce((sum, item) => sum + item.price, 0);\n');
  await writeFile(path.join(workspace, test), "const { test } = require('node:test');\nconst assert = require('node:assert/strict');\nconst { total } = require('./cart.cjs');\ntest('cart includes quantities', () => assert.equal(total([{price: 4, quantity: 3}]), 12));\ntest('empty cart', () => assert.equal(total([]), 0));\n");
  await checked(['git', 'add', '--', source, test], workspace);
  await checked(['git', '-c', 'user.name=NightOps disposable fixture', '-c', 'user.email=nightops@example.invalid', 'commit', '-m', 'test: seed isolated cart regression'], workspace);
  const provider = process.env.TIRION_PROVIDER ?? 'google';
  const credentialEnv = process.env.TIRION_CREDENTIAL_ENV;
  await writeFile(path.join(workspace, AUTHORIZATION_FILE), JSON.stringify({ workspace, disposable: true, allowedFiles: [source], provider, credentialEnv }, null, 2));
  await writeFile(path.join(workspace, 'tirion-settings.toml'), workspacePermissions([source], provider, credentialEnv));
  const plan: RepositoryPlan = { workspace, sourceRevision: await checked(['git', 'rev-parse', 'HEAD'], workspace),
    verificationCommand: [process.execPath, '--test', test], allowedFiles: [source],
    protectedHashes: { [test]: digest(await readFile(path.join(workspace, test))) }, purpose: 'deliberately-defective-sample-not-production' };
  await validatePlan(plan);
  const before = await runProcess(plan.verificationCommand, workspace, 30000);
  await saveJson(evidenceDirectory, 'before.json', before);
  if (before.exitStatus !== 1 || before.error || before.timedOut || !/ERR_ASSERTION/.test(before.stdout) || !/# fail 1/.test(before.stdout)) throw new Error('Expected seeded assertion failure not observed');
  return plan;
}
