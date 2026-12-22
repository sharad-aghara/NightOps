import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runRepairWorkflow } from './workflows/repair';
import { redact } from './execution/process';

async function main() {
  const workspace = process.env.REPAIR_WORKSPACE;
  const task = process.argv[2];
  const command: unknown = JSON.parse(process.env.VERIFY_COMMAND_JSON ?? 'null');
  if (!workspace || !task || !Array.isArray(command) || !command.length ||
      command.some((part) => typeof part !== 'string')) {
    throw new Error('Usage: REPAIR_WORKSPACE=... VERIFY_COMMAND_JSON=\'["executable","arg"]\' npm run repair -- "task"');
  }
  const result = await runRepairWorkflow(task, { workspace, verificationCommand: command });
  const directory = path.resolve(process.env.NIGHTOPS_EVIDENCE_DIR ?? 'artifacts/nops006a/repair');
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'omega-repair.json'), redact(JSON.stringify(result, null, 2)));
  console.log(JSON.stringify({ status: result.status, sessionId: result.repairResult?.sessionId, evidenceDirectory: directory }));
  if (result.status !== 'succeeded') process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(redact(String(error)));
  process.exitCode = 1;
});
