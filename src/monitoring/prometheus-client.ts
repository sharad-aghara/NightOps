import { observationSchema, type MetricObservation } from '../incidents/types';

const FAMILY = 'http_server_requests_seconds';
const SELECTOR = '{job="order-service",uri="/api/orders"}';
type JsonObject = Record<string, unknown>;
export interface VectorResponse {
  status: 'success';
  data: { resultType: 'vector'; result: Array<{ metric: Record<string, string>; value: [number, string] }> };
}
export interface MeasurementOptions {
  threshold: number;
  minSamples: number;
  windowSeconds: number;
  maxSampleAgeSeconds: number;
  evaluatedAt?: Date;
}

/** Bounds keep request counts meaningful and range selectors valid and operationally limited. */
export function validateSamplingOptions(minSamples: number, windowSeconds: number): void {
  for (const [name, value, maximum] of [['minSamples', minSamples, 1_000_000_000], ['windowSeconds', windowSeconds, 86_400]] as const) {
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
      throw new Error(`${name} must be an integer between 1 and ${maximum}`);
    }
  }
}

function object(value: unknown, label: string): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid Prometheus ${label}`);
  return value as JsonObject;
}
function finiteSample(response: VectorResponse, label: string): number {
  if (response.data.result.length !== 1) throw new Error(`${label}: expected exactly one vector sample`);
  const text = response.data.result[0]!.value[1];
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) || !Number.isFinite(Number(text))) {
    throw new Error(`${label}: expected a finite numeric sample`);
  }
  return Number(text);
}

/** Real HTTP(S) Prometheus client. No synthetic fallback values are supplied. */
export class PrometheusClient {
  private readonly base: URL;
  constructor(prometheusUrl = 'http://localhost:9090', private readonly timeoutMs = 5000) {
    this.base = new URL(prometheusUrl.endsWith('/') ? prometheusUrl : `${prometheusUrl}/`);
    if (!['http:', 'https:'].includes(this.base.protocol)) throw new Error('Prometheus URL must use HTTP(S)');
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Prometheus timeout must be positive');
  }

  private async request(endpoint: string, params: Record<string, string> = {}): Promise<JsonObject> {
    const url = new URL(`api/v1/${endpoint}`, this.base);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const response = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs), redirect: 'error' });
    if (!response.ok) throw new Error(`Prometheus HTTP ${response.status} (${endpoint})`);
    let payload: unknown;
    try { payload = await response.json(); }
    catch (cause) { throw new Error(`Invalid Prometheus JSON (${endpoint})`, { cause }); }
    const envelope = object(payload, 'envelope');
    if (envelope.status !== 'success') throw new Error(`Prometheus ${endpoint} failed: ${String(envelope.error ?? envelope.status)}`);
    object(envelope.data, `${endpoint} data`);
    return envelope;
  }

  async queryMetric(query: string, evaluationTime?: number): Promise<VectorResponse> {
    const envelope = await this.request('query', { query, ...(evaluationTime === undefined ? {} : { time: String(evaluationTime) }) });
    const data = object(envelope.data, 'query data');
    if (data.resultType !== 'vector' || !Array.isArray(data.result)) throw new Error('Expected Prometheus instant vector');
    for (const entry of data.result) {
      const sample = object(entry, 'vector sample');
      const labels = object(sample.metric, 'sample labels');
      if (Object.values(labels).some(value => typeof value !== 'string') || !Array.isArray(sample.value) || sample.value.length !== 2 ||
          typeof sample.value[0] !== 'number' || !Number.isFinite(sample.value[0]) || typeof sample.value[1] !== 'string') {
        throw new Error('Invalid Prometheus vector sample schema');
      }
    }
    return envelope as unknown as VectorResponse;
  }

  async getMetadata(): Promise<JsonObject> {
    const envelope = await this.request('metadata', { metric: FAMILY });
    const entries = object(envelope.data, 'metadata')[FAMILY];
    if (!Array.isArray(entries) || entries.length === 0 || entries.some(entry => {
      const metadata = object(entry, 'timer metadata');
      return !['summary', 'histogram'].includes(String(metadata.type)) ||
        (metadata.unit !== undefined && metadata.unit !== '' && metadata.unit !== 'seconds');
    })) throw new Error(`Missing summary/histogram seconds timer metadata for ${FAMILY}`);
    return envelope;
  }

  async getTargets(): Promise<JsonObject> {
    const envelope = await this.request('targets', { state: 'active' });
    const targets = object(envelope.data, 'targets').activeTargets;
    if (!Array.isArray(targets)) throw new Error('Invalid Prometheus active targets');
    return envelope;
  }

  async observeApplicationLatency(options: {
    threshold: number; minSamples?: number; windowSeconds?: number; maxSampleAgeSeconds?: number; now?: number;
  }): Promise<MetricObservation> {
    return this.measureOrderLatency({
      threshold: options.threshold, minSamples: options.minSamples ?? 20,
      windowSeconds: options.windowSeconds ?? 60, maxSampleAgeSeconds: options.maxSampleAgeSeconds ?? 30,
      evaluatedAt: options.now === undefined ? undefined : new Date(options.now),
    });
  }

  async measureOrderLatency(options: MeasurementOptions): Promise<MetricObservation> {
    const { threshold, minSamples, windowSeconds, maxSampleAgeSeconds } = options;
    validateSamplingOptions(minSamples, windowSeconds);
    if (![threshold, maxSampleAgeSeconds].every(value => Number.isFinite(value) && value > 0)) {
      throw new Error('Measurement threshold, sample minimum, window and freshness must be positive finite values');
    }
    const evaluatedAt = options.evaluatedAt ?? new Date();
    const now = evaluatedAt.getTime() / 1000;
    if (!Number.isFinite(now)) throw new Error('Invalid measurement evaluation time');
    const metadata = await this.getMetadata();
    const targets = await this.getTargets();
    const active = (object(targets.data, 'targets').activeTargets as unknown[]).map(target => object(target, 'target'))
      .filter(target => object(target.labels, 'target labels').job === 'order-service');
    if (active.length !== 1 || active[0]!.health !== 'up' || active[0]!.lastError !== '') {
      throw new Error('order-service scrape target is missing, ambiguous or unhealthy');
    }
    const assertFresh = (seconds: number, label: string) => {
      if (!Number.isFinite(seconds) || seconds <= 0 || now - seconds > maxSampleAgeSeconds || seconds > now + 1) {
        throw new Error(`${label} is stale or invalid`);
      }
    };
    assertFresh(Date.parse(String(active[0]!.lastScrape)) / 1000, 'Target last scrape');
    const up = await this.queryMetric('up{job="order-service"}', now);
    if (finiteSample(up, 'Target up') !== 1) throw new Error('order-service scrape up must equal 1');
    const countQuery = `sum(increase(${FAMILY}_count${SELECTOR}[${windowSeconds}s]))`;
    const query = `sum(increase(${FAMILY}_sum${SELECTOR}[${windowSeconds}s])) / ${countQuery}`;
    const sourceQuery = `min(timestamp({__name__=~"${FAMILY}_(sum|count)",job="order-service",uri="/api/orders"}))`;
    const count = await this.queryMetric(countQuery, now);
    const latency = await this.queryMetric(query, now);
    const source = await this.queryMetric(sourceQuery, now);
    const sampleCount = finiteSample(count, 'Request count increase');
    const value = finiteSample(latency, 'Mean HTTP latency');
    const sampleTimestamp = finiteSample(source, 'Source scrape timestamp');
    if (sampleCount < minSamples) throw new Error(`Insufficient request samples: ${sampleCount} < ${minSamples}`);
    if (value < 0) throw new Error('Mean HTTP latency cannot be negative');
    assertFresh(sampleTimestamp, 'Source scrape timestamp');
    return observationSchema.parse({
      query, unit: 'seconds', value, threshold, sampleCount,
      sampleTimestamp: new Date(sampleTimestamp * 1000).toISOString(), evaluatedAt: evaluatedAt.toISOString(),
      raw: { metadata, targets, up, countQuery, count, latency, sourceQuery, source },
    });
  }
}
