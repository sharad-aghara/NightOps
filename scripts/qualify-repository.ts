import { spawn } from 'node:child_process';
import { open, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { prepareRegressionDemo, runRepositoryIncident, type RepositoryPlan } from '../src/repository/incident';
import { processSucceeded, redact, runProcess } from '../src/execution/process';
import { saveJson } from '../src/repository/shift';

type Exit = { code: number | null; signal: NodeJS.Signals | null; error?: string };
type Activity = { pid: number; event: { kind: string; nodeId?: string } };
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function options(values: string[]) {
  const result: Record<string, string | true> = {};
  const accepted = new Set(['plan', 'evidence-dir', 'marker-timeout-ms', 'resume-timeout-ms']);
  for (let index = 0; index < values.length; index++) {
    if (['--child', '--pause-after-monitor', '--help'].includes(values[index])) {
      result[values[index].slice(2)] = true; continue;
    }
    const match = /^--([a-z-]+)(?:=(.*))?$/.exec(values[index]);
    if (!match || !accepted.has(match[1])) throw new Error(`Unknown option ${values[index]}`);
    const value = match[2] ?? values[++index];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for --${match[1]}`);
    result[match[1]] = value;
  }
  return result;
}
function timeout(value: string | true | undefined, fallback: number) {
  const number = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('Timeout must be positive integer milliseconds');
  return number;
}
function completedNodes(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const result: string[] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'completedNodeIds' && Array.isArray(entry)) result.push(...entry.filter((node): node is string => typeof node === 'string'));
    else result.push(...completedNodes(entry));
  }
  return [...new Set(result)];
}
async function readJson(file: string): Promise<any> { return JSON.parse(await readFile(file, 'utf8')); }
async function activity(directory: string): Promise<Activity[]> {
  return (await readFile(path.join(directory, 'activity.jsonl'), 'utf8')).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}
async function launch(planFile: string, directory: string, label: string, stopAfterMonitor: boolean) {
  const stdout = await open(path.join(directory, `${label}.stdout.log`), 'a');
  const stderr = await open(path.join(directory, `${label}.stderr.log`), 'a');
  const child = spawn(process.execPath, ['--import', 'tsx', path.resolve('scripts/qualify-repository.ts'),
    '--child', '--plan', planFile, '--evidence-dir', directory, ...(stopAfterMonitor ? ['--pause-after-monitor'] : [])],
  { cwd: process.cwd(), env: process.env, shell: false, stdio: ['ignore', stdout.fd, stderr.fd] });
  let exited = false;
  let spawnError: string | undefined;
  child.on('error', (error) => { spawnError = redact(String(error)); });
  const completion = new Promise<Exit>((resolve) => child.on('close', async (code, signal) => {
    exited = true; await stdout.close(); await stderr.close(); resolve({ code, signal, ...(spawnError ? { error: spawnError } : {}) });
  }));
  return { child, completion, hasExited: () => exited };
}

let directory = '';
async function main() {
  const args = options(process.argv.slice(2));
  if (args.help) {
    console.log('LIVE qualification: real SIGKILL after persisted Omega monitor, restart, Gemini Detective + Tirion repair and independent verification.\n' +
      'node --env-file-if-exists=.env --import tsx scripts/qualify-repository.ts [--plan PATH] [--evidence-dir DIR]\n' +
      'Without --plan, prepares an explicitly labelled synthetic regression in an isolated workspace. Requires live credentials and workspace trust.');
    return;
  }
  directory = path.resolve(typeof args['evidence-dir'] === 'string' ? args['evidence-dir'] :
    path.join('artifacts', 'repository-qualification', new Date().toISOString().replace(/[:.]/g, '-')));
  await mkdir(directory, { recursive: true });
  const incidentDirectory = path.join(directory, 'incident');
  const marker = path.join(directory, 'monitor-ready.json');
  if (args.child) {
    if (typeof args.plan !== 'string') throw new Error('Child requires --plan');
    const plan = await readJson(args.plan) as RepositoryPlan;
    const result = await runRepositoryIncident(plan, incidentDirectory, {
      onCheckpoint: async (nodes) => {
        if (args['pause-after-monitor'] && nodes.includes('monitor')) {
          await saveJson(marker, { pid: process.pid, completedNodeIds: nodes, persistedAt: new Date().toISOString() });
          // Deliberately keep the REAL runner alive until the parent sends SIGKILL.
          await new Promise<void>(() => { setInterval(() => {}, 1000); });
        }
      },
    });
    await saveJson(path.join(directory, 'resumed-child-result.json'), result);
    console.log(JSON.stringify({ status: result.status, pid: process.pid }));
    if (result.status !== 'succeeded') process.exitCode = 1;
    return;
  }
  // A qualification must start fresh: previous proof cannot substitute for a new crash.
  try { await readFile(marker); throw new Error('Qualification directory already has a readiness marker; choose a fresh directory'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  let planFile = typeof args.plan === 'string' ? path.resolve(args.plan) : path.join(directory, 'plan.json');
  if (typeof args.plan !== 'string') {
    const plan = await prepareRegressionDemo(process.cwd(), path.join(directory, 'preparation'));
    await saveJson(planFile, plan);
    console.log('Preparing explicitly labelled synthetic regression; no original checkout files are edited.');
  }
  const plan = await readJson(planFile) as RepositoryPlan;
  // Do not permit an old incident checkpoint to make this look like a fresh crash exercise.
  try { await readFile(path.join(incidentDirectory, 'checkpoint.json')); throw new Error('Existing incident checkpoint; choose a fresh qualification directory'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const first = await launch(planFile, directory, 'before-crash', true);
  let initialExit: Exit;
  let checkpointBefore: unknown;
  try {
    const deadline = Date.now() + timeout(args['marker-timeout-ms'], 120_000);
    while (true) {
      try {
        const ready = await readJson(marker);
        if (ready.pid !== first.child.pid || !ready.completedNodeIds.includes('monitor')) throw new Error('Readiness marker does not match actual child/checkpoint');
        break;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      if (first.hasExited()) throw new Error(`Child exited before persisted monitor: ${JSON.stringify(await first.completion)}`);
      if (Date.now() >= deadline) throw new Error('Timed out waiting for actual persisted monitor checkpoint');
      await pause(20);
    }
    checkpointBefore = await readJson(path.join(incidentDirectory, 'checkpoint.json'));
    if (!completedNodes(checkpointBefore).includes('monitor')) throw new Error('Actual Omega checkpoint did not persist monitor');
    await saveJson(path.join(directory, 'checkpoint-before-kill.json'), checkpointBefore);
    if (!first.child.kill('SIGKILL')) throw new Error('Could not SIGKILL exact child');
    initialExit = await first.completion;
    if (initialExit.signal !== 'SIGKILL') throw new Error('Child was not killed by SIGKILL');
  } finally {
    if (!first.hasExited()) { first.child.kill('SIGKILL'); await first.completion; }
  }
  await saveJson(path.join(directory, 'crash-proof.json'), { childPid: first.child.pid, exit: initialExit!,
    checkpointBefore, explanation: 'Parent sent SIGKILL to this exact live process after the fsynced monitor checkpoint observer blocked.' });
  const resumed = await launch(planFile, directory, 'after-resume', false);
  const resumeLimit = timeout(args['resume-timeout-ms'], 20 * 60_000);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const resumedExit = await Promise.race([resumed.completion, new Promise<Exit>((resolve) => {
    timer = setTimeout(async () => { resumed.child.kill('SIGKILL'); const exit = await resumed.completion;
      resolve({ ...exit, error: 'Live resumed workflow exceeded qualification timeout' }); }, resumeLimit);
  })]);
  if (timer) clearTimeout(timer);
  await saveJson(path.join(directory, 'resume-exit.json'), resumedExit);
  const events = await activity(incidentDirectory);
  const started = events.filter((entry) => entry.event.kind === 'stage.started');
  const monitorEvents = started.filter((entry) => entry.event.nodeId === 'monitor');
  const finalCheckpoint = await readJson(path.join(incidentDirectory, 'checkpoint.json'));
  const finalResult = await readJson(path.join(incidentDirectory, 'result.json'));
  const after = await runProcess(plan.verificationCommand, plan.workspace, 90_000);
  await saveJson(path.join(directory, 'independent-after.json'), after);
  const diff = await runProcess(['git', 'diff', '--', ...plan.allowedFiles], plan.workspace, 30_000);
  await saveJson(path.join(directory, 'independent-diff.json'), diff);
  const required = ['monitor', 'detective', 'mechanic', 'verify', 'evidence'];
  const completed = completedNodes(finalCheckpoint);
  const notRerun = monitorEvents.length === 1 && monitorEvents[0].pid === first.child.pid;
  const liveResumeStages = required.slice(1).every((node) => started.some((entry) => entry.event.nodeId === node && entry.pid === resumed.child.pid));
  const qualified = resumedExit.code === 0 && !resumedExit.error && finalResult.status === 'succeeded' &&
    notRerun && liveResumeStages && required.every((node) => completed.includes(node)) &&
    processSucceeded(after) && processSucceeded(diff) && diff.stdout.trim().length > 0;
  await saveJson(path.join(directory, 'qualification.json'), { qualified, status: qualified ? 'qualified' : 'not_qualified',
    syntheticSample: typeof args.plan !== 'string', planFile, initialPid: first.child.pid, resumedPid: resumed.child.pid,
    initialExit: initialExit!, resumedExit, monitorStageStartedCount: monitorEvents.length,
    previousCompletedMonitorNotRerun: notRerun, liveResumeStages, completedNodeIds: completed,
    incidentStatus: finalResult.status, independentRegressionPassed: processSucceeded(after),
    nonemptyAuthorizedDiff: processSucceeded(diff) && diff.stdout.trim().length > 0,
    caveat: 'Only qualified when live core graph, independent regression and diff all pass; credential/trust failures are not qualification.' });
  console.log(JSON.stringify({ qualified, directory, monitorStageStartedCount: monitorEvents.length }));
  if (!qualified) process.exitCode = 1;
}
main().catch(async (error: unknown) => {
  console.error(redact(String(error)));
  if (directory) await saveJson(path.join(directory, 'qualification-error.json'), { qualified: false, status: 'not_qualified', error: redact(String(error)) });
  process.exitCode = 1;
});
