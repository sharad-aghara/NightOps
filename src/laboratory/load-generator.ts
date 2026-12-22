import http from 'node:http';
import https from 'node:https';
import { performance } from 'node:perf_hooks';

export interface LoadGeneratorOptions {
  url: string;
  durationMs: number;
  concurrency: number;
  requestTimeoutMs?: number;
  maxRequests?: number;
  maxResponseBytes?: number;
}

export interface LoadMetrics {
  latencyUnit: 'milliseconds';
  requestCount: number;
  successCount: number;
  errorCount: number;
  errorRate: number;
  sampleCount: number;
  mean: number | null;
  p50: number | null;
  p95: number | null;
  durationMs: number;
}

export function validateLoadOptions(options: LoadGeneratorOptions): void {
  const url = new URL(options.url);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Load URL must be HTTP(S), without credentials');
  }
  for (const [label, value, maximum] of [
    ['durationMs', options.durationMs, 300_000],
    ['concurrency', options.concurrency, 100],
    ['requestTimeoutMs', options.requestTimeoutMs ?? 5000, 30_000],
    ['maxRequests', options.maxRequests ?? 10_000, 100_000],
    ['maxResponseBytes', options.maxResponseBytes ?? 4 * 1024 * 1024, 16 * 1024 * 1024],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
      throw new Error(`${label} must be an integer between 1 and ${maximum}`);
    }
  }
}

/** Actual HTTP traffic; redirects/non-2xx, timeouts and oversized bodies are failed attempts. */
export async function runLoadGenerator(options: LoadGeneratorOptions): Promise<LoadMetrics> {
  validateLoadOptions(options);
  const url = new URL(options.url);
  const transport = url.protocol === 'https:' ? https : http;
  const started = performance.now();
  const deadline = started + options.durationMs;
  const latencies: number[] = [];
  let requestCount = 0;
  let errorCount = 0;
  const worker = async () => {
    while (performance.now() < deadline && requestCount < (options.maxRequests ?? 10_000)) {
      requestCount++; // Reserve before awaiting: every attempt, including connection failure, counts once.
      const start = performance.now();
      const success = await new Promise<boolean>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(ok);
        };
        const req = transport.get(url, { agent: false }, (res) => {
          let bytes = 0;
          res.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > (options.maxResponseBytes ?? 4 * 1024 * 1024)) {
              finish(false);
              res.destroy();
              req.destroy();
            }
          });
          res.on('end', () => finish(res.complete && !!res.statusCode && res.statusCode >= 200 && res.statusCode < 300));
          res.on('error', () => finish(false));
          res.on('aborted', () => finish(false));
          res.on('close', () => { if (!res.complete) finish(false); });
        });
        req.on('error', () => finish(false));
        // Wall-clock timeout (not merely a socket-idle timeout), also bounded by run deadline.
        timer = setTimeout(() => { finish(false); req.destroy(); },
          Math.max(1, Math.min(options.requestTimeoutMs ?? 5000, deadline - performance.now())));
      });
      if (success) latencies.push(performance.now() - start);
      else errorCount++;
    }
  };
  await Promise.all(Array.from({ length: options.concurrency }, worker));
  latencies.sort((a, b) => a - b);
  const percentile = (fraction: number) => latencies.length ? latencies[Math.ceil(latencies.length * fraction) - 1]! : null;
  return {
    latencyUnit: 'milliseconds', requestCount, successCount: latencies.length, errorCount,
    errorRate: requestCount ? errorCount / requestCount : 1,
    sampleCount: latencies.length,
    mean: latencies.length ? latencies.reduce((sum, value) => sum + value, 0) / latencies.length : null,
    p50: percentile(0.5), p95: percentile(0.95), durationMs: performance.now() - started,
  };
}
