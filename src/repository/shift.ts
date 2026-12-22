import { createHash, randomUUID } from 'node:crypto';
import { appendFile, mkdir, open, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { processSucceeded, redact, runProcess, type ProcessResult } from '../execution/process';
import { runRepositoryIncident, type RepositoryPlan } from './incident';

export const DEFAULT_SHIFT_DURATION_MS = 22_500_000;
export const DEFAULT_SHIFT_INTERVAL_MS = 60_000;

type Episode = {
  id: number; fingerprint: string; fingerprints: string[]; startedAt: string;
  status: 'running' | 'succeeded' | 'failed'; evidenceDirectory: string;
  endedAt?: string; error?: string; result?: Record<string, unknown>;
};
export interface ShiftState {
  version: 1; planDigest: string; startedAt: string; deadline: string;
  intervalMs: number; verificationTimeoutMs: number; nextCheckAt: string;
  status: 'running' | 'completed' | 'failed'; checks: number; passedChecks: number;
  failedChecks: number; skippedSlots: number; episodes: Episode[];
  activeEpisodeId?: number; finishedAt?: string; error?: string;
}
export interface ShiftOptions {
  evidenceDirectory: string; durationMs?: number; intervalMs?: number; verificationTimeoutMs?: number;
  /** Explicit offline-test double only; production leaves this unset. Checks always spawn real processes. */
  incidentRunner?: typeof runRepositoryIncident;
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const iso = (time = Date.now()) => new Date(time).toISOString();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function positive(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive safe integer`);
  return value;
}
export async function saveJson(file: string, value: unknown): Promise<void> {
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  const handle = await open(temporary, 'wx');
  try { await handle.writeFile(redact(JSON.stringify(value, null, 2)) + '\n'); await handle.sync(); }
  finally { await handle.close(); }
  await rename(temporary, file);
}

/** Ignore runner counters/timing, not assertion text. Hashes are identifiers, not security claims. */
export function failureFingerprint(sourceRevision: string, result: ProcessResult): string {
  const lines = (result.stdout + '\n' + result.stderr).replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)
    .map((line) => line.replace(/\b\d{4}-\d\d-\d\dT[\d:.]+Z\b/g, '<timestamp>')
      .replace(/\b\d+(?:\.\d+)?\s*(?:ms|milliseconds|seconds|secs|s)\b/g, '<duration>')
      .replace(/^(\s*(?:not )?ok)\s+\d+\b/, '$1 <test>')
      .replace(/\b(?:duration_ms|elapsed|duration):\s*[\d.]+/g, 'duration: <duration>').trim())
    .filter((line) => !/^(?:ok\b|#?\s*(?:duration|start at|tests?\s+\d|test files|suites|pass\s+\d|fail\s+\d|cancelled|skipped|todo|time)[\s:])/i.test(line));
  const diagnostic = lines.filter((line) => /not ok|fail|error|assert|expect|actual|operator|code:|# subtest|^[-+]\s|^>/i.test(line));
  return digest(JSON.stringify({ sourceRevision, exitStatus: result.exitStatus, signal: result.signal,
    timedOut: result.timedOut, cancelled: result.cancelled, error: result.error,
    signature: (diagnostic.length ? diagnostic : lines.filter(Boolean)).join('\n') }));
}

/** A local-host exclusive lease, reclaimed only when its recorded process no longer exists. */
async function acquireLease(directory: string): Promise<() => Promise<void>> {
  const file = path.join(directory, 'shift.lock');
  const token = randomUUID();
  const owner = { pid: process.pid, hostname: os.hostname(), token, acquiredAt: iso() };
  const create = async () => {
    const handle = await open(file, 'wx');
    try { await handle.writeFile(JSON.stringify(owner)); await handle.sync(); } finally { await handle.close(); }
  };
  try { await create(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    // Serialize stale-owner reclamation; never steal a lock merely because it is old.
    const reclamation = `${file}.reclaim`;
    let guard;
    try { guard = await open(reclamation, 'wx'); }
    catch { throw new Error('Another shift runner is acquiring the evidence lease'); }
    try {
      let existing: { pid: number; hostname: string } | undefined;
      try { existing = JSON.parse(await readFile(file, 'utf8')); }
      catch (readError) { if ((readError as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Unreadable shift lease; refusing unsafe takeover'); }
      if (existing) {
        if (existing.hostname !== os.hostname() || !Number.isSafeInteger(existing.pid) || existing.pid <= 0) {
          throw new Error('Shift evidence is leased by another or unknown host');
        }
        try { process.kill(existing.pid, 0); throw new Error('Another shift runner is active'); }
        catch (probe) { if ((probe as NodeJS.ErrnoException).code !== 'ESRCH') throw probe; }
        await unlink(file);
      }
      await create();
    } finally { await guard.close(); await unlink(reclamation); }
  }
  return async () => {
    const existing = JSON.parse(await readFile(file, 'utf8')) as { token: string };
    if (existing.token === token) await unlink(file);
  };
}

export async function runRepositoryShift(plan: RepositoryPlan, options: ShiftOptions): Promise<ShiftState> {
  const durationMs = positive(options.durationMs ?? DEFAULT_SHIFT_DURATION_MS, 'durationMs');
  const intervalMs = positive(options.intervalMs ?? DEFAULT_SHIFT_INTERVAL_MS, 'intervalMs');
  const timeoutMs = positive(options.verificationTimeoutMs ?? 90_000, 'verificationTimeoutMs');
  if (!plan.sourceRevision || !plan.verificationCommand?.length || !plan.allowedFiles?.length) throw new Error('Incomplete repository plan');
  if (await realpath(plan.workspace) === await realpath(process.cwd())) throw new Error('Scheduled checks require an isolated workspace, not the original checkout');
  const directory = path.resolve(options.evidenceDirectory);
  await mkdir(directory, { recursive: true });
  const release = await acquireLease(directory);
  const file = path.join(directory, 'shift-state.json');
  let state: ShiftState | undefined;
  try {
    const planDigest = digest(JSON.stringify(plan));
    try { state = JSON.parse(await readFile(file, 'utf8')) as ShiftState; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (state && (state.version !== 1 || state.planDigest !== planDigest)) throw new Error('Persisted shift belongs to a different plan/version');
    if (!state) {
      const now = Date.now();
      state = { version: 1, planDigest, startedAt: iso(now), deadline: iso(now + durationMs), intervalMs,
        verificationTimeoutMs: timeoutMs, nextCheckAt: iso(now), status: 'running', checks: 0,
        passedChecks: 0, failedChecks: 0, skippedSlots: 0, episodes: [] };
      await saveJson(file, state);
    }
    if (state.status === 'completed') return state;
    for (const episode of state.episodes) {
      if (episode.status === 'running') {
        episode.status = 'failed'; episode.endedAt = iso();
        episode.error = 'Previous shift process stopped during repair; not automatically replaying an unattended repair';
      }
    }
    state.status = 'running'; delete state.error;
    await saveJson(file, state);
    const runner = options.incidentRunner ?? runRepositoryIncident;
    while (Date.now() < Date.parse(state.deadline)) {
      const wait = Math.min(Date.parse(state.nextCheckAt), Date.parse(state.deadline)) - Date.now();
      if (wait > 0) await sleep(wait);
      if (Date.now() >= Date.parse(state.deadline)) break;
      const scheduledAt = state.nextCheckAt;
      const startedAt = iso();
      // A check started before the deadline gets its full verification budget.
      // Clipping it to the remaining shift time fabricates timeout incidents at handover.
      const result = await runProcess(plan.verificationCommand, plan.workspace, state.verificationTimeoutMs);
      const passed = processSucceeded(result);
      const fingerprint = passed ? undefined : failureFingerprint(plan.sourceRevision, result);
      // Append actual host subprocess evidence before any possible model invocation.
      await appendFile(path.join(directory, 'checks.jsonl'), redact(JSON.stringify({
        number: state.checks + 1, scheduledAt, startedAt, finishedAt: iso(), passed, fingerprint, ...result,
      })) + '\n');
      state.checks++; if (passed) state.passedChecks++; else state.failedChecks++;
      if (passed) delete state.activeEpisodeId;
      else if (state.activeEpisodeId !== undefined) {
        const episode = state.episodes.find((item) => item.id === state!.activeEpisodeId)!;
        if (!episode.fingerprints.includes(fingerprint!)) episode.fingerprints.push(fingerprint!);
      } else {
        const episode: Episode = { id: state.episodes.length + 1, fingerprint: fingerprint!, fingerprints: [fingerprint!],
          startedAt: iso(), status: 'running', evidenceDirectory: path.join(directory, 'incidents', String(state.episodes.length + 1)) };
        state.episodes.push(episode); state.activeEpisodeId = episode.id;
        // Persist intent BEFORE invoking a repair: restart cannot accidentally replay it.
        await saveJson(file, state);
        try {
          const outcome = await runner(plan, episode.evidenceDirectory);
          episode.result = outcome;
          episode.status = outcome.status === 'succeeded' ? 'succeeded' : 'failed';
          if (episode.status === 'failed') episode.error = `Incident returned ${outcome.status}`;
        } catch (error) { episode.status = 'failed'; episode.error = redact(String(error)); }
        episode.endedAt = iso();
      }
      // Fixed slots, not interval-after-completion. Long repairs skip slots rather than fabricate checks.
      let next = Date.parse(scheduledAt) + state.intervalMs;
      while (next <= Date.now()) { next += state.intervalMs; state.skippedSlots++; }
      state.nextCheckAt = iso(next);
      await saveJson(file, state);
    }
    state.status = 'completed'; state.finishedAt = iso();
    await saveJson(file, state);
    await saveJson(path.join(directory, 'morning-report.json'), {
      status: state.episodes.some((episode) => episode.status === 'failed') ? 'completed_with_failures' : 'completed',
      startedAt: state.startedAt, deadline: state.deadline, finishedAt: state.finishedAt,
      requestedDurationMs: Date.parse(state.deadline) - Date.parse(state.startedAt),
      actualElapsedMs: Date.parse(state.finishedAt) - Date.parse(state.startedAt),
      checks: state.checks, passedChecks: state.passedChecks, failedChecks: state.failedChecks,
      skippedSlots: state.skippedSlots, incidents: state.episodes.length,
      succeededIncidents: state.episodes.filter((episode) => episode.status === 'succeeded').length,
      failedIncidents: state.episodes.filter((episode) => episode.status === 'failed').length,
      unresolvedEpisodeId: state.activeEpisodeId ?? null, episodes: state.episodes,
      evidence: 'checks.jsonl contains actual subprocess output; missed intervals are not counted as checks',
    });
    await writeFile(path.join(directory, 'morning-report.md'), [
      '# NightOps morning engineering report',
      `Shift: ${state.startedAt} → ${state.finishedAt}`,
      `Checks: ${state.checks}; passing: ${state.passedChecks}; failing: ${state.failedChecks}; skipped slots: ${state.skippedSlots}.`,
      `Repair episodes: ${state.episodes.length}. Unresolved episode: ${state.activeEpisodeId ?? 'none'}.`,
      ...state.episodes.map(episode => `- Episode ${episode.id}: ${episode.status}. ${episode.error ?? ''} Evidence: ${episode.evidenceDirectory}`),
      'Candidate changes remain in isolated worktrees for human review; nothing is automatically merged.',
      'See morning-report.json and checks.jsonl for machine-readable results and actual subprocess evidence.',
    ].join('\n\n') + '\n');
    return state;
  } catch (error) {
    if (state) { state.status = 'failed'; state.error = redact(String(error)); await saveJson(file, state); }
    throw error;
  } finally { await release(); }
}
