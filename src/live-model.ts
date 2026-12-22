import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, createProviderFromModel, defineWorkflow,
  type TraceEvent, type ModelResponse,
} from '@future-agi/omega-core';

/** Exactly one real vendor dispatch; no echo fallback and no transport/runtime retries. */
export async function runLiveModelSmoke() {
  const provider = process.env.MODEL_PROVIDER;
  const model = process.env.MODEL_ID;
  if (!provider || !model || !['google', 'openai', 'anthropic', 'groq', 'openrouter'].includes(provider)) {
    throw new Error('Set MODEL_PROVIDER to a supported live vendor and MODEL_ID; echo/local stubs are not live evidence');
  }
  const timeoutMs = Number(process.env.LIVE_TIMEOUT_MS ?? 60000);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid LIVE_TIMEOUT_MS');
  const route = createProviderFromModel(`${provider}:${model}`, {
    retry: false, timeoutMs, totalTimeoutMs: timeoutMs,
  });
  const trace: TraceEvent[] = [];
  const modelResponses: ModelResponse[] = [];
  const runtime = new OmegaRuntime({
    providers: new ProviderRegistry().register(route),
    modelRetry: false, streaming: 'off', autoTracing: false,
    trace: { record: (event) => { trace.push(event); } },
    maxTurns: 1, maxModelCalls: 1, onTurnLimit: 'error',
    middleware: [{
      name: 'live-evidence',
      beforeModel: (request) => ({ ...request, maxOutputTokens: 1024 }),
      afterModel: (response) => { modelResponses.push(response); },
    }],
  });
  const runner = new AgentWorkflowRunner({ runtime });
  const { workflow } = defineWorkflow({
    name: 'NightOps genuine live model smoke',
    steps: [{ id: 'model', kind: 'agent', config: {
      agent: {
        id: 'live-smoke', name: 'Live smoke', model: route.id, tools: [],
        instructions: 'Return exactly the token requested by the user, without formatting or explanation.',
      },
    } }],
  });
  const result = await runner.run(workflow, {
    input: 'Reply with exactly NIGHTOPS_OMEGA_LIVE_OK', signal: AbortSignal.timeout(timeoutMs),
  });
  const step = result.steps.find((item) => item.nodeId === 'model');
  const output = step?.output as { content?: string; outputTruncation?: unknown } | undefined;
  const response = modelResponses[0];
  const evidence = {
    provider, model, result, trace,
    modelResponses: modelResponses.map(({ content, usage, decline, truncation }) => ({ content, usage, decline, truncation })),
    usage: response?.usage ?? null,
  };
  const completed = result.status === 'succeeded' && step?.status === 'succeeded' &&
    !!step.runtimeRunId && !!step.runtimeTraceId && modelResponses.length === 1 &&
    !response.decline && !response.truncation && !output?.outputTruncation &&
    output?.content?.trim() === 'NIGHTOPS_OMEGA_LIVE_OK';
  return { ...evidence, completed };
}
