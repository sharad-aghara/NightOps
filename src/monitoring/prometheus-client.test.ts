import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { PrometheusClient } from './prometheus-client';

// OFFLINE ONLY: loopback HTTP servers model the Prometheus API, not deployment evidence.
const now = new Date('2026-02-01T12:00:00.000Z');
const seconds = now.getTime() / 1000;
const vector = (value: string, timestamp = seconds) => ({ status: 'success', data: {
  resultType: 'vector', result: [{ metric: {}, value: [timestamp, value] }],
} });
const options = { threshold: 2, minSamples: 5, windowSeconds: 60, maxSampleAgeSeconds: 30, evaluatedAt: now };
const servers: http.Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => {
    server.closeAllConnections(); server.close(() => resolve());
  })));
});
async function serve(handler: (url: URL, response: http.ServerResponse) => void): Promise<string> {
  const server = http.createServer((request, response) => handler(new URL(request.url!, 'http://offline.test'), response));
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}
function fixture(url: URL): unknown {
  if (url.pathname.endsWith('/metadata')) return { status: 'success', data: { http_server_requests_seconds: [{ type: 'summary', unit: 'seconds' }] } };
  if (url.pathname.endsWith('/targets')) return { status: 'success', data: { activeTargets: [
    { labels: { job: 'order-service' }, health: 'up', lastError: '', lastScrape: now.toISOString() },
  ] } };
  const query = url.searchParams.get('query')!;
  if (query.startsWith('up{')) return vector('1');
  if (query.startsWith('min(timestamp')) return vector(String(seconds - 2));
  if (query.includes('_sum')) return vector('3.25');
  return vector('10');
}
async function clientWith(change: (url: URL, body: unknown) => unknown = (_, body) => body) {
  return new PrometheusClient(await serve((url, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(change(url, fixture(url))));
  }));
}

describe('PrometheusClient offline HTTP contracts', () => {
  it('measures actual mean seconds, sample increase, source timestamp and raw evidence', async () => {
    const seen: string[] = [];
    const client = await clientWith((url, body) => { seen.push(url.searchParams.get('query') ?? url.pathname); return body; });
    const measurement = await client.observeApplicationLatency({ ...options, now: now.getTime() });
    expect(measurement).toMatchObject({ value: 3.25, unit: 'seconds', threshold: 2, sampleCount: 10,
      sampleTimestamp: new Date((seconds - 2) * 1000).toISOString(), evaluatedAt: now.toISOString() });
    expect(measurement.query).toBe('sum(increase(http_server_requests_seconds_sum{job="order-service",uri="/api/orders"}[60s])) / sum(increase(http_server_requests_seconds_count{job="order-service",uri="/api/orders"}[60s]))');
    expect(seen.some(query => query.includes('timestamp('))).toBe(true);
    expect(JSON.stringify(measurement.raw)).toContain('summary');
    expect(measurement.query).not.toContain('quantile');
  });

  it.each([
    ['up=0', (url: URL) => url.searchParams.get('query')?.startsWith('up{'), vector('0'), /up must equal 1/],
    ['no samples', (url: URL) => url.pathname.endsWith('/query'), { status: 'success', data: { resultType: 'vector', result: [] } }, /exactly one/],
    ['missing request metrics', (url: URL) => url.searchParams.get('query')?.includes('_sum'), { status: 'success', data: { resultType: 'vector', result: [] } }, /exactly one/],
    ['NaN', (url: URL) => url.searchParams.get('query')?.includes('_sum'), vector('NaN'), /finite numeric/],
    ['Infinity', (url: URL) => url.searchParams.get('query')?.includes('_sum'), vector('+Inf'), /finite numeric/],
    ['negative latency', (url: URL) => url.searchParams.get('query')?.includes('_sum'), vector('-1'), /cannot be negative/],
    ['numeric prefix', (url: URL) => url.searchParams.get('query')?.includes('_sum'), vector('3seconds'), /finite numeric/],
    ['insufficient traffic', (url: URL) => url.searchParams.get('query')?.startsWith('sum(increase(http_server_requests_seconds_count'), vector('0'), /Insufficient/],
    ['stale source despite fresh query timestamp', (url: URL) => url.searchParams.get('query')?.startsWith('min(timestamp'), vector(String(seconds - 90)), /Source scrape timestamp is stale/],
    ['future source', (url: URL) => url.searchParams.get('query')?.startsWith('min(timestamp'), vector(String(seconds + 90)), /Source scrape timestamp is stale/],
    ['wrong metadata', (url: URL) => url.pathname.endsWith('/metadata'), { status: 'success', data: { http_server_requests_seconds: [{ type: 'gauge' }] } }, /timer metadata/],
    ['wrong units', (url: URL) => url.pathname.endsWith('/metadata'), { status: 'success', data: { http_server_requests_seconds: [{ type: 'summary', unit: 'milliseconds' }] } }, /timer metadata/],
    ['HTTP406 target', (url: URL) => url.pathname.endsWith('/targets'), { status: 'success', data: { activeTargets: [
      { labels: { job: 'order-service' }, health: 'down', lastError: 'HTTP 406 Not Acceptable', lastScrape: now.toISOString() },
    ] } }, /unhealthy/],
  ] as const)('rejects %s rather than inventing success', async (_name, matches, replacement, message) => {
    const client = await clientWith((url, body) => matches(url) ? replacement : body);
    await expect(client.measureOrderLatency(options)).rejects.toThrow(message);
  });

  it('defaults to at least 20 request samples over a 60-second window', async () => {
    let count = 19;
    const client = await clientWith((url, body) => url.searchParams.get('query')?.startsWith('sum(increase(http_server_requests_seconds_count') ? vector(String(count)) : body);
    await expect(client.observeApplicationLatency({ threshold: 2, now: now.getTime() })).rejects.toThrow(/19 < 20/);
    count = 20;
    const result = await client.observeApplicationLatency({ threshold: 2, now: now.getTime() });
    expect(result.sampleCount).toBe(20);
    expect(result.query).toContain('[60s]');
  });

  it.each([
    { minSamples: 0.5 }, { minSamples: Number.NaN }, { minSamples: Infinity }, { minSamples: 1_000_000_001 },
    { windowSeconds: 1.5 }, { windowSeconds: Number.NaN }, { windowSeconds: Infinity }, { windowSeconds: 86_401 },
  ])('rejects fractional, non-finite or unbounded sampling options before HTTP: %j', async invalid => {
    const client = new PrometheusClient('http://offline.invalid');
    await expect(client.observeApplicationLatency({ threshold: 2, ...invalid })).rejects.toThrow(/must be an integer between/);
  });

  it('rejects ambiguous vectors and non-vector schema', async () => {
    const duplicate = vector('1'); duplicate.data.result.push(duplicate.data.result[0]!);
    const client = await clientWith((url, body) => url.pathname.endsWith('/query') ? duplicate : body);
    await expect(client.measureOrderLatency(options)).rejects.toThrow(/exactly one/);
    const malformed = await clientWith(() => ({ status: 'success', data: { resultType: 'matrix', result: [] } }));
    await expect(malformed.queryMetric('up')).rejects.toThrow(/instant vector/);
  });

  it('rejects HTTP, JSON, envelope and sample schema errors explicitly', async () => {
    const badStatus = new PrometheusClient(await serve((_url, response) => { response.statusCode = 406; response.end('unacceptable'); }));
    await expect(badStatus.queryMetric('up')).rejects.toThrow(/HTTP 406/);
    const badJson = new PrometheusClient(await serve((_url, response) => response.end('not json')));
    await expect(badJson.queryMetric('up')).rejects.toThrow(/Invalid Prometheus JSON/);
    const badEnvelope = await clientWith(() => ({ status: 'error', error: 'offline failure' }));
    await expect(badEnvelope.queryMetric('up')).rejects.toThrow(/offline failure/);
    const badSample = await clientWith(() => ({ status: 'success', data: { resultType: 'vector', result: [{ metric: {}, value: ['not time', '1'] }] } }));
    await expect(badSample.queryMetric('up')).rejects.toThrow(/sample schema/);
  });

  it('times out HTTP requests and rejects unsupported protocols', async () => {
    const client = new PrometheusClient(await serve(() => { /* intentionally never respond: offline timeout test */ }), 30);
    await expect(client.queryMetric('up')).rejects.toThrow(/abort|timeout/i);
    expect(() => new PrometheusClient('file:///tmp/metrics')).toThrow(/HTTP/);
  });
});
