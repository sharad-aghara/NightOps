import { describe, it, expect } from 'vitest';
import { DurableWorkflowEngine } from './durable-engine';
import fs from 'node:fs';

describe('Durable Workflow Engine Test', () => {
  it('should execute and checkpoint workflow stages with crash recovery', async () => {
    const checkpointPath = './test-checkpoint.json';
    if (fs.existsSync(checkpointPath)) {
      fs.unlinkSync(checkpointPath);
    }

    const engine = new DurableWorkflowEngine(checkpointPath);
    const result = await engine.executeWorkflow('run-nops-004');

    expect(result.runId).toBe('run-nops-004');
    expect(result.stage).toBe('REPORT');
    expect(result.status).toBe('COMPLETED');

    // Test resume/recovery
    const recoveredEngine = new DurableWorkflowEngine(checkpointPath);
    const recoveredState = await recoveredEngine.executeWorkflow('run-nops-004');
    expect(recoveredState.stage).toBe('REPORT');

    if (fs.existsSync(checkpointPath)) {
      fs.unlinkSync(checkpointPath);
    }
  });
});
