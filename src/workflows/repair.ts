import { AgentWorkflowRunner, defineWorkflow, defineTool } from '@future-agi/omega-core';
import { runTirionTask } from '../adapters/tirion';

const tirionTool = defineTool({
    name: 'runTirionTask',
    description: 'Executes Tirion task via adapter',
    inputSchema: {
        type: 'object',
        properties: {
            task: { type: 'string' }
        },
        required: ['task']
    },
    execute: async (input: { task: string }) => {
        const res = await runTirionTask(input.task);
        return JSON.parse(JSON.stringify(res));
    }
});

const verificationTool = defineTool({
    name: 'runVerification',
    description: 'Runs test verification',
    inputSchema: {
        type: 'object',
        properties: {
            command: { type: 'string' }
        },
        required: ['command']
    },
    execute: async (input: { command: string }) => {
        const { execSync } = require('child_process');
        try {
            const stdout = execSync(input.command, { encoding: 'utf8' });
            return { success: true, stdout: String(stdout), error: '' };
        } catch (err: any) {
            return { success: false, error: String(err.message || err), stdout: String(err.stdout || '') };
        }
    }
});

export async function runRepairWorkflow(taskDescription: string, verifyCommand: string) {
    const runner = new AgentWorkflowRunner();
    runner.runtime.tools.register(tirionTool);
    runner.runtime.tools.register(verificationTool);

    const { workflow } = defineWorkflow({
        id: 'repair-workflow',
        name: 'Repair Workflow',
        steps: [
            {
                id: 'repair',
                kind: 'tool',
                config: {
                    tool: 'runTirionTask',
                    arguments: { task: taskDescription }
                }
            },
            {
                id: 'verify',
                kind: 'tool',
                config: {
                    tool: 'runVerification',
                    arguments: { command: verifyCommand }
                }
            }
        ]
    });

    const result = await runner.run(workflow, {
        input: { task: taskDescription }
    });

    return result;
}
