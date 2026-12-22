import { setTimeout as delay } from 'node:timers/promises';
import { observationSchema, type IncidentRecord, type MetricObservation } from '../incidents/types';
import { PrometheusClient, validateSamplingOptions } from './prometheus-client';
import { IncidentStore, type DetectionRule, type StoredIncident } from './incident-store';

export interface SentinelConfig {
  prometheusUrl: string;
  /** Mean application HTTP latency, in seconds (not a percentile). */
  threshold: number;
  consecutiveBreaches: number;
  pollIntervalMs: number;
  sourceRevision: string;
  revisionProvenance: IncidentRecord['revisionProvenance'];
  statePath: string;
  evidenceDirectory: string;
  minSamples?: number;
  windowSeconds?: number;
  maxSampleAgeSeconds?: number;
}
export type IncidentCallback = (record: IncidentRecord, recordPath: string) => Promise<void>;

export class Sentinel {
  private readonly client: PrometheusClient;
  private readonly store: IncidentStore;
  private readonly rule: DetectionRule;
  private readonly pollIntervalMs: number;
  private readonly onIncident: IncidentCallback;

  constructor(config: SentinelConfig, onIncident: IncidentCallback) {
    if (typeof onIncident !== 'function') throw new Error('An actual onIncident workflow callback is required');
    if (typeof config.prometheusUrl !== 'string' || !config.prometheusUrl.trim()) throw new Error('prometheusUrl is required');
    if (!Number.isFinite(config.threshold) || config.threshold <= 0) throw new Error('Threshold must be positive finite seconds');
    if (!Number.isInteger(config.consecutiveBreaches) || config.consecutiveBreaches < 1) throw new Error('consecutiveBreaches must be an integer >= 1');
    if (!Number.isFinite(config.pollIntervalMs) || config.pollIntervalMs <= 0) throw new Error('pollIntervalMs must be positive');
    if (!/^[0-9a-f]{40}$/.test(config.sourceRevision)) throw new Error('An exact lowercase 40-hex sourceRevision is required');
    if (!['image-label', 'operator-attested'].includes(config.revisionProvenance)) throw new Error('Explicit revisionProvenance is required');
    this.rule = {
      threshold: config.threshold, consecutiveBreaches: config.consecutiveBreaches,
      sourceRevision: config.sourceRevision, revisionProvenance: config.revisionProvenance,
      minSamples: config.minSamples ?? 20, windowSeconds: config.windowSeconds ?? 60,
      maxSampleAgeSeconds: config.maxSampleAgeSeconds ?? 30,
    };
    validateSamplingOptions(this.rule.minSamples, this.rule.windowSeconds);
    if (![this.rule.maxSampleAgeSeconds].every(value => Number.isFinite(value) && value > 0)) {
      throw new Error('minSamples, windowSeconds and maxSampleAgeSeconds must be positive finite values');
    }
    if (typeof config.statePath !== 'string' || typeof config.evidenceDirectory !== 'string') throw new Error('Durable statePath and evidenceDirectory are required');
    this.client = new PrometheusClient(config.prometheusUrl);
    this.store = new IncidentStore(config.statePath, config.evidenceDirectory);
    this.pollIntervalMs = config.pollIntervalMs;
    this.onIncident = onIncident;
  }

  /** Rejects invalid telemetry and dispatch failures. True means a NEW workflow callback completed successfully. */
  async checkOnce(): Promise<boolean> {
    let observation: MetricObservation;
    try {
      observation = observationSchema.parse(await this.client.observeApplicationLatency(this.rule));
    } catch (error) {
      // Invalid telemetry cannot recover an active incident or count toward consecutive breaches.
      this.store.resetInvalid(IncidentStore.fingerprint(this.rule));
      throw error;
    }
    const incident = this.store.observe(this.rule, observation);
    if (!incident) return false;
    const id = incident.record.incidentId;
    this.store.exportEvidence(id); // Failure leaves a visible pending row, never automatically retried.
    if (!this.store.claim(id)) return false;
    try {
      this.store.exportEvidence(id); // Persist dispatching BEFORE entering the external workflow.
      await this.onIncident(incident.record, incident.recordPath);
    } catch (error) {
      try {
        this.store.finish(id, 'failed', error);
        this.store.exportEvidence(id);
      } catch (persistenceError) {
        throw new AggregateError([error, persistenceError], 'Incident dispatch failed and failure evidence could not be fully persisted');
      }
      throw error;
    }
    this.store.finish(id, 'succeeded');
    this.store.exportEvidence(id);
    return true;
  }

  /** Pending/dispatching entries require operator reconciliation, not automatic workflow replay. */
  listIncidents(): StoredIncident[] { return this.store.list(); }

  async run(signal?: AbortSignal): Promise<void> {
    while (!signal?.aborted) {
      await this.checkOnce();
      try { await delay(this.pollIntervalMs, undefined, { signal }); }
      catch (error) { if (signal?.aborted) return; throw error; }
    }
  }

  close(): void { this.store.close(); }
}
