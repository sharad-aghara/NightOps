import { runTirionTask } from './adapters/tirion';

async function main() {
    const args = process.argv.slice(2);
    const taskIndex = args.indexOf('--task');
    const task = taskIndex >= 0 ? args[taskIndex + 1] : 'Inspect workspace';
    console.log(`Running Tirion task: ${task}`);
    try {
        const res = await runTirionTask(task);
        console.log('Tirion result JSON:', JSON.stringify(res, null, 2));
    } catch (err) {
        console.error('Tirion execution error:', err);
        process.exit(1);
    }
}

if (require.main === module) {
    main().catch((error: unknown) => {
        console.error('Unexpected execution error:', error);
        process.exitCode = 1;
    });
}
