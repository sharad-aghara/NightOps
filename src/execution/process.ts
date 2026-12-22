import { spawn } from 'node:child_process';
import { maskKnownCredentialValues } from '@future-agi/omega-core';

export interface ProcessResult {
  command: string[];
  exitStatus: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  cancelled: boolean;
  stdout: string;
  stderr: string;
  error?: string;
}

export function redact(text: string): string {
  let result = maskKnownCredentialValues(text);
  for (const [name, value] of Object.entries(process.env)) {
    if (/(?:KEY|TOKEN|SECRET|PASSWORD)/i.test(name) && value && value.length >= 8) {
      result = result.split(value).join('[REDACTED]');
    }
  }
  return result;
}

/** No shell expansion, one process attempt, bounded output and process-group cleanup. */
export async function runProcess(
  command: readonly string[],
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<ProcessResult> {
  if (!command.length || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('A command and positive integer timeout are required');
  }
  const result: ProcessResult = {
    command: [...command], exitStatus: null, signal: null,
    timedOut: false, cancelled: signal?.aborted ?? false, stdout: '', stderr: '',
  };
  if (result.cancelled) return result;
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), {
      cwd, env: process.env, shell: false, detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const kill = (kind: NodeJS.Signals) => {
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, kind);
        else child.kill(kind);
      } catch { /* Already exited. */ }
    };
    const stop = () => {
      kill('SIGTERM');
      killTimer ??= setTimeout(() => kill('SIGKILL'), 1000);
    };
    const abort = () => { result.cancelled = true; stop(); };
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timer = setTimeout(() => { result.timedOut = true; stop(); }, timeoutMs);
    const capture = (key: 'stdout' | 'stderr', data: Buffer) => {
      if (result.stdout.length + result.stderr.length + data.length > 8 * 1024 * 1024) {
        result.error = 'Process output exceeded 8 MiB';
        stop();
      } else result[key] += data.toString('utf8');
    };
    child.stdout.on('data', (data: Buffer) => capture('stdout', data));
    child.stderr.on('data', (data: Buffer) => capture('stderr', data));
    child.on('error', (error) => { result.error = redact(error.message); });
    child.on('close', (code, terminationSignal) => {
      clearTimeout(timer);
      if (killTimer) { kill('SIGKILL'); clearTimeout(killTimer); }
      signal?.removeEventListener('abort', abort);
      result.exitStatus = code;
      result.signal = terminationSignal;
      result.stdout = redact(result.stdout);
      result.stderr = redact(result.stderr);
      resolve(result);
    });
  });
}

export function processSucceeded(result: ProcessResult): boolean {
  return result.exitStatus === 0 && !result.signal && !result.timedOut && !result.cancelled && !result.error;
}
