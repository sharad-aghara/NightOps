import { mkdir, readFile, writeFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { AgentWorkflowRunner, OmegaRuntime, defineTool, defineWorkflow, type AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { runProcess, processSucceeded, redact, type ProcessResult } from '../execution/process';
import { snapshotWorkspace, unauthorizedChanges } from '../execution/workspace';
import { runRepairWorkflow } from '../workflows/repair';
import { investigateRegression } from './detective';
import { validatePlan, digest, type RepositoryPlan } from './fixture';
import { activity, readJson, saveJson } from './storage';
export { prepareRegressionDemo, type RepositoryPlan } from './fixture';

export interface RepositoryCapabilities {
  validate(): Promise<void>; monitor(): Promise<ProcessResult>; investigate(): Promise<unknown>;
  mechanic(): Promise<unknown>; verify(): Promise<ProcessResult>; evidence(): Promise<unknown>;
}
interface SavedCheckpoint { version: number; planHash: string; checkpoint: AgentWorkflowCheckpoint; context: { workflowRunId: string } }
export interface RepositoryRunOptions {
  onCheckpoint?: (completedNodeIds: readonly string[]) => Promise<void>;
  /** Explicit OFFLINE test boundary only. CLI never accepts injected capabilities. */
  offlineTestDoubles?: RepositoryCapabilities;
}
export function isRegressionFailure(result: ProcessResult) {
  const text = result.stdout + result.stderr;
  return result.exitStatus === 1 && !result.signal && !result.timedOut && !result.cancelled && !result.error &&
    /# tests [1-9]\d*/.test(text) && /# fail [1-9]\d*/.test(text) && /ERR_ASSERTION/.test(text);
}
export function isRegressionPass(result: ProcessResult) {
  return processSucceeded(result) && /# tests [1-9]\d*/.test(result.stdout) && /# fail 0(?:\s|$)/.test(result.stdout);
}
function claim(directory: string) {
  const database = new DatabaseSync(path.join(directory, 'workflow-lock.sqlite'));
  database.exec('CREATE TABLE IF NOT EXISTS lock (id INTEGER PRIMARY KEY CHECK(id=1), pid INTEGER NOT NULL, token TEXT NOT NULL)');
  const token = randomUUID();
  try {
    database.exec('BEGIN IMMEDIATE');
    const owner = database.prepare('SELECT pid FROM lock WHERE id=1').get() as { pid: number } | undefined;
    if (owner) {
      try { process.kill(owner.pid, 0); throw new Error('Another workflow process owns this incident'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
    }
    database.prepare('INSERT OR REPLACE INTO lock VALUES (1, ?, ?)').run(process.pid, token);
    database.exec('COMMIT');
  } catch (error) { database.exec('ROLLBACK'); database.close(); throw error; }
  return () => { database.prepare('DELETE FROM lock WHERE token=?').run(token); database.close(); };
}

/** Real Omega graph with synchronous, durable checkpoint snapshots and process-safe resume ownership. */
export async function runRepositoryIncident(plan: RepositoryPlan, evidenceDirectory: string, options: RepositoryRunOptions = {}) {
  await mkdir(evidenceDirectory, { recursive: true });
  const directory = await realpath(evidenceDirectory);
  if (directory === path.resolve(plan.workspace) || directory.startsWith(path.resolve(plan.workspace) + path.sep)) throw new Error('Evidence must be outside the repair workspace');
  const release = claim(directory);
  try {
    const planHash = digest(JSON.stringify(plan));
    const previous = await readJson<SavedCheckpoint>(directory, 'checkpoint.json');
    if (previous && (previous.version !== 1 || previous.planHash !== planHash)) throw new Error('Checkpoint belongs to a different plan or workflow version');
    const terminal = await readJson<{ status: string; [key: string]: unknown }>(directory, 'result.json');
    if (terminal) return terminal; // A failed terminal run is never silently retried.
    const save = (name: string, value: unknown) => saveJson(directory, name, value);
    const capabilities: RepositoryCapabilities = options.offlineTestDoubles ?? {
      validate: () => validatePlan(plan),
      monitor: async () => {
        await save('workspace-before.json', await snapshotWorkspace(plan.workspace));
        const result = await runProcess(plan.verificationCommand, plan.workspace, 30000);
        await save('monitor.json', result);
        if (!isRegressionFailure(result)) throw new Error('Monitor did not observe a genuine regression assertion failure');
        return result;
      },
      investigate: () => investigateRegression(plan, directory),
      mechanic: async () => {
        const completed = await readJson(directory, 'mechanic.json');
        if (completed) return completed;
        if (await readJson(directory, 'mechanic-started.json')) throw new Error('Repair was interrupted; review source and execution evidence before any new model invocation');
        const policy = await runProcess(['tirion', '--cd', plan.workspace, 'config', 'validate', '--strict', '--json'], plan.workspace, 15000);
        await save('repair-policy.json', policy);
        const validation = processSucceeded(policy) ? JSON.parse(policy.stdout) : null;
        if (validation?.data?.ok !== true || validation.data.dropped !== 0 || validation.data.unread_tiers?.length !== 0) throw new Error('Worktree permissions need normal operator trust review; no repair model invoked');
        await save('mechanic-started.json', { timestamp: new Date().toISOString(), pid: process.pid });
        const result = await runRepairWorkflow('Diagnose and repair the failed repository regression using this investigation evidence. Preserve tests and configuration.\n' +
          redact(JSON.stringify({ baseline: await readJson(directory, 'monitor.json'), investigation: await readJson(directory, 'detective.json') })),
          { workspace: plan.workspace, provider: 'google', model: 'gemini-3.5-flash-lite', verificationCommand: plan.verificationCommand });
        await save('repair-execution.json', result);
        if (result.status !== 'succeeded' || result.repairResult?.success !== true) throw new Error('Mechanic repair or independent workflow regression failed');
        await save('mechanic.json', result);
        return result;
      },
      verify: async () => {
        await validatePlan(plan);
        const result = await runProcess(plan.verificationCommand, plan.workspace, 30000);
        await save('verification.json', result);
        if (!isRegressionPass(result)) throw new Error('Independent regression did not pass with actual tests');
        const before = await readJson<Record<string, string>>(directory, 'workspace-before.json');
        if (!before || unauthorizedChanges(before, await snapshotWorkspace(plan.workspace), plan.allowedFiles).length) throw new Error('Unauthorized workspace changes');
        return result;
      },
      evidence: async () => {
        const diff = await runProcess(['git', 'diff', 'HEAD', '--', ...plan.allowedFiles], plan.workspace, 5000);
        if (!processSucceeded(diff) || !diff.stdout.trim()) throw new Error('No actual candidate Git diff');
        await writeFile(path.join(directory, 'candidate.diff'), redact(diff.stdout));
        return { sourceRevision: plan.sourceRevision, diffBytes: Buffer.byteLength(diff.stdout), purpose: plan.purpose };
      },
    };
    await capabilities.validate();
    const stages = ['monitor', 'detective', 'mechanic', 'verify', 'evidence'] as const;
    const operations = { monitor: capabilities.monitor, detective: capabilities.investigate, mechanic: capabilities.mechanic,
      verify: capabilities.verify, evidence: capabilities.evidence };
    const runtime = new OmegaRuntime({ autoTracing: false, modelRetry: false });
    for (const nodeId of stages) runtime.tools.register(defineTool({ name: `repository_${nodeId}`,
      description: `Run actual repository ${nodeId}`, inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { approval: { mode: 'never' } }, execute: async () => {
        await activity(directory, { kind: 'stage.started', nodeId });
        return JSON.parse(JSON.stringify(await operations[nodeId]()));
      } }));
    const { workflow } = defineWorkflow({ id: 'nightops-repository-v1', name: 'Repository regression repair',
      steps: stages.map(id => ({ id, kind: 'tool' as const, config: { tool: `repository_${id}`, arguments: {}, failOnError: true } })) });
    const runner = new AgentWorkflowRunner({ runtime, journal: false, durability: 'sync', maxSupersteps: 7,
      onEvent: event => activity(directory, { kind: 'omega.event', event }),
      onCheckpoint: async (checkpoint, context) => {
        await save('checkpoint.json', { version: 1, planHash, checkpoint, context });
        await activity(directory, { kind: 'checkpoint.persisted', completedNodeIds: checkpoint.completedNodeIds, checkpointId: checkpoint.id });
        await options.onCheckpoint?.(checkpoint.completedNodeIds);
      } });
    await activity(directory, { kind: previous ? 'workflow.resumed' : 'workflow.started', sourceRevision: plan.sourceRevision });
    const input = { input: { purpose: plan.purpose ?? 'repository-regression', sourceRevision: plan.sourceRevision } };
    const result = previous ? await runner.resume(workflow, input, { checkpoint: previous.checkpoint, runId: previous.context.workflowRunId }) : await runner.run(workflow, input);
    const record = { ...result, purpose: plan.purpose, evidenceDirectory: directory };
    await save('result.json', record);
    return record;
  } finally { release(); }
}
