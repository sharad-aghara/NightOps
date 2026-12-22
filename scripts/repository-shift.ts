import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { prepareRegressionDemo, type RepositoryPlan } from '../src/repository/incident';
import { DEFAULT_SHIFT_DURATION_MS, DEFAULT_SHIFT_INTERVAL_MS, runRepositoryShift, saveJson } from '../src/repository/shift';
import { redact } from '../src/execution/process';

function argumentsFor(values: string[]): Record<string, string | true> {
  const result: Record<string, string | true> = {};
  const names = new Set(['plan', 'duration-ms', 'interval-ms', 'verification-timeout-ms', 'evidence-dir']);
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (value === '--prepare-only' || value === '--help') { result[value.slice(2)] = true; continue; }
    const match = /^--([a-z-]+)(?:=(.*))?$/.exec(value);
    if (!match || !names.has(match[1])) throw new Error(`Unknown option: ${value}`);
    const argument = match[2] ?? values[++index];
    if (!argument || argument.startsWith('--')) throw new Error(`Missing value for --${match[1]}`);
    result[match[1]] = argument;
  }
  return result;
}
function milliseconds(value: string | true | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) <= 0) {
    throw new Error('Timing options require positive integer milliseconds');
  }
  return Number(value);
}
async function main() {
  const args = argumentsFor(process.argv.slice(2));
  if (args.help) {
    console.log('Synthetic sample preparation (isolated workspace; does not edit checkout):\n' +
      '  node --env-file-if-exists=.env --import tsx scripts/repository-shift.ts --prepare-only [--evidence-dir DIR]\n' +
      'Scheduled actual tests and live incident repair:\n' +
      '  node --env-file-if-exists=.env --import tsx scripts/repository-shift.ts --plan PATH [--duration-ms 22500000] [--interval-ms 60000] [--evidence-dir DIR]\n' +
      'The same evidence directory resumes its original deadline. Failed/in-flight repairs are not blindly replayed.');
    return;
  }
  if (args['prepare-only'] && args.plan) throw new Error('Choose --prepare-only OR --plan PATH');
  if (!args['prepare-only'] && !args.plan) throw new Error('Specify --prepare-only (labelled synthetic sample) or --plan PATH');
  const planPath = typeof args.plan === 'string' ? path.resolve(args.plan) : undefined;
  const directory = path.resolve(typeof args['evidence-dir'] === 'string' ? args['evidence-dir'] :
    process.env.NIGHTOPS_EVIDENCE_DIR ?? (planPath ? path.join(path.dirname(planPath), 'shift') :
      path.join('artifacts', 'repository', new Date().toISOString().replace(/[:.]/g, '-'))));
  if (args['prepare-only']) {
    await mkdir(directory, { recursive: true });
    const plan = await prepareRegressionDemo(process.cwd(), directory);
    const output = path.join(directory, 'plan.json');
    await saveJson(output, plan);
    console.log(JSON.stringify({ prepared: true, syntheticSample: true,
      label: 'Explicitly seeded synthetic regression in isolated workspace; not a production incident',
      plan: output, workspace: plan.workspace, evidenceDirectory: directory }));
    return;
  }
  const plan = JSON.parse(await readFile(planPath!, 'utf8')) as RepositoryPlan;
  const state = await runRepositoryShift(plan, {
    evidenceDirectory: directory,
    durationMs: milliseconds(args['duration-ms'], DEFAULT_SHIFT_DURATION_MS),
    intervalMs: milliseconds(args['interval-ms'], DEFAULT_SHIFT_INTERVAL_MS),
    verificationTimeoutMs: milliseconds(args['verification-timeout-ms'], 90_000),
  });
  const failed = state.activeEpisodeId !== undefined || state.episodes.some((episode) => episode.status === 'failed');
  console.log(JSON.stringify({ status: failed ? 'completed_with_failures' : state.status,
    evidenceDirectory: directory, checks: state.checks, failedChecks: state.failedChecks,
    incidents: state.episodes.length, deadline: state.deadline }));
  if (failed) process.exitCode = 1;
}
main().catch((error: unknown) => { console.error(redact(String(error))); process.exitCode = 1; });
