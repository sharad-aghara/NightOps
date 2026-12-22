import { z } from 'zod';
import { runProcess, processSucceeded } from '../execution/process';
import { authorizeWorkspace, snapshotWorkspace, unauthorizedChanges } from '../execution/workspace';

export interface TirionOptions {
  provider?: string;
  model?: string;
  workspace?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const configSchema = z.object({
  provider: z.string().min(1), model: z.string().min(1), workspace: z.string().min(1),
  timeoutMs: z.number().int().min(1000).max(900000),
});

// Installed Tirion 0.5.0: versioned result-json aggregate, not model-authored success text.
const resultSchema = z.object({
  schema_version: z.literal(1),
  session_id: z.string().min(1),
  exit_code: z.number().int(),
  exit_classification: z.string(),
  outcome: z.object({ status: z.string() }).passthrough(),
  model_steps: z.number().int().nonnegative(),
  provider: z.string().optional(),
  configured_model: z.string().optional(),
  effective_model: z.string().optional(),
  tools: z.unknown().optional(),
}).passthrough();

export async function runTirionTask(task: string, options: TirionOptions = {}) {
  if (!task.trim()) throw new Error('Repair task cannot be empty');
  const config = configSchema.parse({
    provider: options.provider ?? process.env.TIRION_PROVIDER ?? process.env.MODEL_PROVIDER,
    model: options.model ?? process.env.TIRION_MODEL ?? process.env.MODEL_ID,
    workspace: options.workspace ?? process.env.REPAIR_WORKSPACE,
    timeoutMs: options.timeoutMs ?? Number(process.env.TIRION_TIMEOUT_MS ?? 180000),
  });
  const { root, allowedFiles } = await authorizeWorkspace(config.workspace);
  const before = await snapshotWorkspace(root);
  const command = [
    'tirion', '--cd', root, '--in-process', '--mode', 'build',
    '--build-provider-profile', config.provider, '--build-base-model', config.model,
    '--access', 'manual', '--prompt-permission-mode', 'fail-on-ask',
    '--shell-sandbox', 'required', '--no-subagents', '--no-memory-auto-save',
    '--max-model-requests', '8', '--timeout', String(Math.ceil(config.timeoutMs / 1000)),
    '--format', 'result-json',
  ];
  // No shell, network, delegates, settings or arbitrary invoker tools are exposed to the model.
  for (const name of ['read_slice', 'grep', 'glob', 'definition_search', 'apply_patch', 'write_file']) {
    command.push('--allow-tool', name);
  }
  command.push('--prompt', [
    `Repair only these authorized source files in this disposable worktree: ${allowedFiles.join(', ')}.`,
    'Inspect the source and existing regression tests; infer and fix the defect. Do not change tests,',
    'configuration, Git metadata, or any file outside this worktree. Do not run commands or use then_run.',
    'An independent host will run the tests. Make the source edit using apply_patch or write_file.',
    task,
  ].join('\n'));
  const execution = await runProcess(command, root, config.timeoutMs + 5000, options.signal);
  let output: z.infer<typeof resultSchema> | undefined;
  let resultJson: unknown = null;
  let parseError: string | undefined;
  try {
    resultJson = JSON.parse(execution.stdout);
    output = resultSchema.parse(resultJson);
  } catch {
    parseError = 'Tirion did not emit a valid v1 result-json aggregate';
  }
  const after = await snapshotWorkspace(root);
  const violations = unauthorizedChanges(before, after, allowedFiles);
  const success = processSucceeded(execution) && output !== undefined &&
    output.exit_code === 0 && output.exit_classification === 'success' &&
    output.outcome.status === 'completed' && output.model_steps > 0 && violations.length === 0;
  return {
    success, sessionId: output?.session_id ?? null,
    provider: output?.provider ?? null,
    model: output?.effective_model ?? output?.configured_model ?? null,
    requestedProvider: config.provider, requestedModel: config.model,
    ...execution, output: output ?? null, resultJson, parseError: parseError ?? null,
    unauthorizedChanges: violations,
    toolExecutionEvidence: output?.tools ?? null,
  };
}
