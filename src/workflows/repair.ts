import {
  AgentWorkflowRunner, OmegaRuntime, defineWorkflow, defineTool,
  type AgentWorkflowStreamEvent, type TraceEvent,
} from '@future-agi/omega-core';
import { runTirionTask, type TirionOptions } from '../adapters/tirion';
import { runProcess, processSucceeded, type ProcessResult } from '../execution/process';
import { authorizeWorkspace } from '../execution/workspace';

export interface RepairOptions extends TirionOptions {
  workspace: string;
  verificationCommand: string[];
  verificationTimeoutMs?: number;
}

/** Tools close over host-authorized options: a model cannot select cwd or the verifier. */
export function createRepairWorkflow(task: string, options: RepairOptions) {
  const trace: AgentWorkflowStreamEvent[] = [];
  const runtimeTrace: TraceEvent[] = [];
  let repairResult: Awaited<ReturnType<typeof runTirionTask>> | null = null;
  let verificationResult: ProcessResult | null = null;
  const tirionTool = defineTool({
    name: 'runTirionTask', description: 'Repair authorized source using the installed Tirion CLI',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnly: false, approval: { mode: 'never' } },
    execute: async (_input, context) => {
      repairResult = await runTirionTask(task, { ...options, signal: context.signal });
      if (!repairResult.success) throw new Error('Tirion did not complete successfully; inspect repairResult evidence');
      return JSON.parse(JSON.stringify(repairResult));
    },
  });
  const verificationTool = defineTool({
    name: 'runVerification', description: 'Run the host-owned independent regression test',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnly: false, approval: { mode: 'never' } },
    execute: async (_input, context) => {
      const { root } = await authorizeWorkspace(options.workspace);
      verificationResult = await runProcess(options.verificationCommand, root,
        options.verificationTimeoutMs ?? 30000, context.signal);
      if (!processSucceeded(verificationResult)) throw new Error('Independent regression verification failed');
      return JSON.parse(JSON.stringify(verificationResult));
    },
  });
  const runtime = new OmegaRuntime({
    autoTracing: false, modelRetry: false,
    trace: { record: (event) => { runtimeTrace.push(event); } },
  });
  runtime.tools.register(tirionTool);
  runtime.tools.register(verificationTool);
  const runner = new AgentWorkflowRunner({
    runtime, journal: false, maxSupersteps: 4,
    onEvent: (event) => { trace.push(event); },
  });
  const { workflow } = defineWorkflow({
    id: 'nightops-genuine-repair', name: 'NightOps genuine Omega–Tirion repair',
    steps: [
      { id: 'repair', kind: 'tool', config: { tool: tirionTool.name, arguments: {}, failOnError: true } },
      { id: 'verify', kind: 'tool', config: { tool: verificationTool.name, arguments: {}, failOnError: true } },
    ],
  });
  return {
    workflow, runner,
    evidence: () => ({ repairResult, verificationResult, trace, runtimeTrace }),
  };
}

export async function runRepairWorkflow(task: string, options: RepairOptions) {
  await authorizeWorkspace(options.workspace);
  const execution = createRepairWorkflow(task, options);
  const result = await execution.runner.run(execution.workflow, {
    input: { task }, signal: options.signal,
  });
  return { ...result, ...execution.evidence() };
}
