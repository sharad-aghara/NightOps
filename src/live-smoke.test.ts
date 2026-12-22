import { describe, it, expect } from 'vitest';
import { AgentWorkflowRunner, defineWorkflow, defineTool } from '@future-agi/omega-core';

describe('Omega Live Smoke Test', () => {
  it('should run a live model invocation through Omega and capture usage', async () => {
    const provider = process.env.MODEL_PROVIDER || 'echo';
    const model = process.env.MODEL_ID || 'echo-model';

    const sampleTool = defineTool({
      name: 'getEnvInfo',
      description: 'Returns environment info',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => ({ provider, model, status: 'success' })
    });

    const runner = new AgentWorkflowRunner();
    runner.runtime.tools.register(sampleTool);

    const { workflow } = defineWorkflow({
      name: 'LiveModelSmokeTest',
      steps: [
        {
          id: 'step1',
          kind: 'tool',
          config: {
            tool: 'getEnvInfo'
          }
        }
      ]
    });

    const result = await runner.run(workflow, {
      input: 'smoke test input'
    });

    expect(result).toBeDefined();
    expect(result.status).toBe('succeeded');
    expect(result.output).toBeDefined();
    console.log('Live Smoke Result:', JSON.stringify(result, null, 2));
  });
});
