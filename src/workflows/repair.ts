import { AgentWorkflowRunner } from '@future-agi/omega-core';
import { AgentWorkflow, AgentWorkflowNode } from '@future-agi/omega-core/workflow';
import { runTirionTask } from '../adapters/tirion';

const workflow: AgentWorkflow = {
    id: 'repair-workflow',
    name: 'Repair Workflow',
    nodes: [
        {
            id: 'start',
            kind: 'input'
        },
        {
            id: 'repair',
            kind: 'tool',
            config: {
                tool: 'runTirionTask',
                arguments: { task: 'Fix the bug in src/fixtures/defective.js' }
            }
        },
        {
            id: 'verify',
            kind: 'tool',
            config: {
                tool: 'shell',
                arguments: { command: 'npm test src/fixtures/defective.test.js' }
            }
        }
    ],
    edges: [
        { id: 'e1', source: 'start', target: 'repair' },
        { id: 'e2', source: 'repair', target: 'verify' }
    ]
};

async function run() {
    const runner = new AgentWorkflowRunner({
        durability: 'sync'
    });
    await runner.run(workflow, {
        input: {},
        // Simulating a session id for checkpointing
        sessionId: 'repair-session-001'
    });
}
