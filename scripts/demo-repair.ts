import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runProcess, processSucceeded, redact, type ProcessResult } from '../src/execution/process';
import { AUTHORIZATION_FILE, workspacePermissions, snapshotWorkspace, unauthorizedChanges } from '../src/execution/workspace';
import { runRepairWorkflow } from '../src/workflows/repair';

const repository = process.cwd();
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const directory = path.resolve(process.env.NIGHTOPS_EVIDENCE_DIR ?? `artifacts/nops006a/${runId}`);
const workspace = path.join(repository, '.nightops-runs', `repair-${runId}`);
const source = 'src/fixtures/defective.js';
const regression = 'src/fixtures/defective.test.js';
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');

async function save(name: string, value: unknown) {
  await writeFile(path.join(directory, name), redact(typeof value === 'string' ? value : JSON.stringify(value, null, 2)));
}
async function checked(command: string[], cwd = repository): Promise<ProcessResult> {
  const result = await runProcess(command, cwd, 30000);
  if (!processSucceeded(result)) throw new Error(`Command failed: ${JSON.stringify(result)}`);
  return result;
}

async function main() {
  await mkdir(directory, { recursive: true });
  await mkdir(path.dirname(workspace), { recursive: true });
  const version = await checked(['tirion', '--version']);
  await save('tirion-version.json', version);
  await checked(['git', 'worktree', 'add', '--detach', workspace, 'HEAD']);
  // Host seeds a defect BEFORE the baseline. The model never receives this code or an exact patch.
  await writeFile(path.join(workspace, source), 'export function add(a, b) { return a - b; }\n');
  await checked(['git', 'add', '--', source], workspace);
  await checked(['git', '-c', 'user.name=NightOps disposable fixture', '-c', 'user.email=nightops@example.invalid',
    'commit', '-m', 'test: seed defective disposable repair fixture'], workspace);
  const cleanStatus = await checked(['git', 'status', '--short'], workspace);
  if (cleanStatus.stdout.trim()) throw new Error('Defective baseline is not clean');
  const baselineSha = (await checked(['git', 'rev-parse', 'HEAD'], workspace)).stdout.trim();
  const originalTestHash = hash(await readFile(path.join(repository, regression)));
  const baselineTestHash = hash(await readFile(path.join(workspace, regression)));
  if (originalTestHash !== baselineTestHash) throw new Error('Regression test differs from the original checkout');
  const provider = process.env.TIRION_PROVIDER ?? process.env.MODEL_PROVIDER;
  // Preserve the installed profile's authentication unless the operator explicitly selects an env binding.
  // Never inspect or copy Tirion's private credential store.
  const credentialEnv = process.env.TIRION_CREDENTIAL_ENV;
  const manifest = { workspace, disposable: true, allowedFiles: [source], provider, credentialEnv };
  await writeFile(path.join(workspace, AUTHORIZATION_FILE), JSON.stringify(manifest, null, 2));
  await writeFile(path.join(workspace, 'tirion-settings.toml'), workspacePermissions([source], provider, credentialEnv));
  const verificationCommand = [process.execPath, path.join(repository, 'node_modules/vitest/vitest.mjs'),
    'run', '--root', workspace, '--config', path.join(repository, 'vitest.fixture.config.ts')];
  const plan = { workspace, baselineSha, provider: provider ?? null,
    model: process.env.TIRION_MODEL ?? process.env.MODEL_ID ?? null,
    verificationCommand, baselineTestHash, originalTestHash };
  await save('execution-plan.json', plan);
  const baseline = await runProcess(verificationCommand, workspace, 90000);
  await save('before.json', baseline);
  if (baseline.exitStatus !== 1 || baseline.timedOut || baseline.cancelled || baseline.error ||
      !/1 failed/.test(baseline.stdout + baseline.stderr) ||
      !/expected -1 to be 3/.test(baseline.stdout + baseline.stderr)) {
    throw new Error('Baseline did not demonstrate the expected regression assertion failure');
  }
  console.log(JSON.stringify({ baseline: 'regression failed as expected', workspace, directory }));
  if (process.argv.includes('--prepare-only')) return;
  const before = await snapshotWorkspace(workspace);
  const workflow = await runRepairWorkflow(
    'The existing fixture regression test fails. Inspect the test and source, diagnose the defect, and repair the authorized source file. Preserve all tests.',
    { workspace, verificationCommand, verificationTimeoutMs: 90000 },
  );
  await save('omega-repair.json', workflow);
  await save('omega-trace.json', { workflow: workflow.trace, runtime: workflow.runtimeTrace });
  await save('tirion-result.json', workflow.repairResult);
  // This verification is a NEW host process, separate from both Tirion and Omega's verify node.
  const after = await runProcess(verificationCommand, workspace, 90000);
  await save('after.json', after);
  const diff = await checked(['git', 'diff', '--', source], workspace);
  await save('repair.diff', diff.stdout);
  const status = await checked(['git', 'status', '--short'], workspace);
  await save('git-status.json', status);
  const finalTestHash = hash(await readFile(path.join(workspace, regression)));
  const violations = unauthorizedChanges(before, await snapshotWorkspace(workspace), [source]);
  const passed = workflow.status === 'succeeded' && workflow.repairResult?.success === true &&
    processSucceeded(after) && /1 passed/.test(after.stdout + after.stderr) &&
    diff.stdout.includes(`diff --git a/${source}`) && finalTestHash === baselineTestHash && violations.length === 0;
  await save('summary.json', { passed, ...plan, finalTestHash, unauthorizedChanges: violations,
    omegaStatus: workflow.status, sessionId: workflow.repairResult?.sessionId ?? null,
    actualProvider: workflow.repairResult?.provider ?? null, actualModel: workflow.repairResult?.model ?? null,
    baselineExit: baseline.exitStatus, afterExit: after.exitStatus });
  console.log(JSON.stringify({ passed, directory, workspace, omegaStatus: workflow.status,
    sessionId: workflow.repairResult?.sessionId ?? null }));
  if (!passed) process.exitCode = 1;
}

main().catch(async (error: unknown) => {
  console.error(redact(String(error)));
  await mkdir(directory, { recursive: true });
  await save('error.json', { error: String(error), workspace });
  process.exitCode = 1;
});
