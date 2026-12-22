import { describe, it, expect, vi } from 'vitest';
import { AgentWorkflowRunner, defineWorkflow, approvalStep } from '@future-agi/omega-core';

describe('Omega Smoke Test', () => {
  it('should run a simple workflow', async () => {
    const runner = new AgentWorkflowRunner();
    
    // Define a minimal workflow
    const { workflow } = defineWorkflow({
        name: 'SmokeTest',
        steps: [
            approvalStep('start')
        ]
    });
    
    const result = await runner.run(workflow, {
        input: 'test'
    });
    
    expect(result).toBeDefined();
  });
});
