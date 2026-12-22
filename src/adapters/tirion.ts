import { SubagentSupervisor, createShellSubagentProfile } from '@future-agi/omega-core/subagents';

export async function runTirionTask(task: string) {
    const supervisor = new SubagentSupervisor();
    const profile = createShellSubagentProfile({
        command: 'npx',
        args: ['tirion', 'run', '--task', task],
        name: 'tirion-adapter'
    });

    const session = await supervisor.start({
        task: task,
        profile: profile,
        sandbox: {
             // In a real implementation, this would be a full Sandbox object
             // Provided by the runner runtime.
             type: 'local'
        } as any
    });

    return await supervisor.wait(session.id);
}
