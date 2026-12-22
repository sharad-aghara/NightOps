import { describe, it, expect } from 'vitest';
import { AgentWorkflowRunner, defineWorkflow, approvalStep } from '@future-agi/omega-core';

describe('Omega Live Smoke Test', () => {
  it('should run a simple workflow and receive a response', async () => {
    // This assumes the environment is configured via env vars to point to a live model
    const runner = new AgentWorkflowRunner();
    
    // Define a minimal workflow
    const { workflow } = defineWorkflow({
        name: 'LiveSmokeTest',
        steps: [
            approvalStep('start')
        ]
    });
    
    // Expectation: If it hits a live model, this will at least be defined
    const result = await runner.run(workflow, {
        input: 'test'
    });
    
    expect(result).toBeDefined();
    console.log('Result:', JSON.stringify(result, null, 2));
  });
});
