import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { runLoadGenerator } from './load-generator';

// OFFLINE ONLY: actual HTTP against ephemeral loopback fixtures; no demo/production services.
const servers: http.Server[] = [];
async function serve(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}/orders`;
}
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => {
    server.closeAllConnections();
    server.close(error => error ? reject(error) : resolve());
  })));
});

describe('OFFLINE load generator: real loopback HTTP accounting', () => {
  it('counts all status codes but samples latency only for successful 2xx responses', async () => {
    let attempt = 0;
    const url = await serve((_req, res) => {
      res.statusCode = [200, 503, 302, 201][attempt++]!;
      res.end('fixture');
    });
    const result = await runLoadGenerator({ url, durationMs: 1000, concurrency: 1, maxRequests: 4 });
    expect(result).toMatchObject({ latencyUnit: 'milliseconds', requestCount: 4, successCount: 2, sampleCount: 2, errorCount: 2, errorRate: 0.5 });
    expect(result.p50).toBeGreaterThan(0);
    expect(result.p95).toBeGreaterThanOrEqual(result.p50!);
    expect(result.mean).toBeGreaterThan(0);
  });

  it('counts connection errors and never fabricates zero latencies or zero error rate', async () => {
    const server = http.createServer();
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    await new Promise<void>(resolve => server.close(() => resolve()));
    const result = await runLoadGenerator({ url: `http://127.0.0.1:${port}`, durationMs: 1000, concurrency: 3, maxRequests: 7 });
    expect(result).toMatchObject({ requestCount: 7, successCount: 0, sampleCount: 0, errorCount: 7, errorRate: 1, mean: null, p50: null, p95: null });
  });

  it('has a wall-clock request timeout even while a server trickles response bytes', async () => {
    const url = await serve((_req, res) => {
      res.writeHead(200);
      res.write('x');
      const timer = setInterval(() => res.write('x'), 5);
      res.on('close', () => clearInterval(timer));
    });
    const result = await runLoadGenerator({ url, durationMs: 1000, concurrency: 1, maxRequests: 1, requestTimeoutMs: 35 });
    expect(result).toMatchObject({ requestCount: 1, errorCount: 1, successCount: 0 });
    expect(result.durationMs).toBeLessThan(600);
  });

  it('bounds the whole run even if requests never answer', async () => {
    const url = await serve(() => {});
    const result = await runLoadGenerator({ url, durationMs: 40, concurrency: 2, requestTimeoutMs: 5000 });
    // Node may fire the deadline timer just before the fractional deadline,
    // allowing a worker one final attempt. Check accounting, not timer rounding.
    expect(result.requestCount).toBeGreaterThanOrEqual(2);
    expect(result).toMatchObject({ errorCount: result.requestCount, errorRate: 1, successCount: 0, sampleCount: 0 });
    expect(result.durationMs).toBeLessThan(600);
  });

  it('bounds response consumption and accounts for truncated bodies', async () => {
    const oversized = await serve((_req, res) => res.end('x'.repeat(4096)));
    const a = await runLoadGenerator({ url: oversized, durationMs: 1000, concurrency: 1, maxRequests: 1, maxResponseBytes: 16 });
    expect(a).toMatchObject({ requestCount: 1, errorCount: 1, sampleCount: 0 });
    const truncated = await serve((_req, res) => { res.writeHead(200, { 'Content-Length': '500' }); res.end('short'); });
    const b = await runLoadGenerator({ url: truncated, durationMs: 1000, concurrency: 1, maxRequests: 1, requestTimeoutMs: 30 });
    expect(b).toMatchObject({ requestCount: 1, errorCount: 1, sampleCount: 0 });
  });

  it.each([
    { durationMs: 0 }, { durationMs: Infinity }, { durationMs: 300001 }, { concurrency: 0 },
    { concurrency: 101 }, { requestTimeoutMs: 0 }, { maxRequests: 100001 }, { maxResponseBytes: -1 }, { url: 'file:///tmp/input' },
  ])('validates finite bounded options before any request: %j', async invalid => {
    await expect(runLoadGenerator({ url: 'http://127.0.0.1:1', durationMs: 10, concurrency: 1, ...invalid })).rejects.toThrow();
  });
});
