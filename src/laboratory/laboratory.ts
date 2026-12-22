import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { incidentSchema, type IncidentRecord, type MetricObservation } from '../incidents/types';
import { redact } from '../execution/process';
import { PrometheusClient } from '../monitoring/prometheus-client';
import { createIncidentWorkspace } from './worktree';
import { DockerLaboratory } from './docker-lab';
import { runLoadGenerator, validateLoadOptions, type LoadMetrics } from './load-generator';

export interface LaboratoryResult {
  commitSha: string;
  workspacePath: string;
  allowedFiles: string[];
  baselineMetrics: LoadMetrics;
  metricObservation: MetricObservation;
  composeFile: string;
  project: string;
  /** Build-only compilation check; NOT an Auditor, functional or performance verification. */
  verificationCommand: string[];
  reportPath: string;
}

export interface LaboratoryOptions {
  repository?: string;
  evidenceDirectory: string;
  workspaceRoot: string;
  orders?: number;
  itemsPerOrder?: number;
  minSamples?: number;
  readinessTimeoutMs?: number;
  maxErrorRate?: number;
}

/** Isolated reproduction only. Projects are retained for inspection; no production claims. */
export class ReproductionLaboratory {
  private readonly options: Required<LaboratoryOptions>;
  constructor(options: LaboratoryOptions) {
    this.options = {
      repository: options.repository ?? process.cwd(), evidenceDirectory: options.evidenceDirectory,
      workspaceRoot: options.workspaceRoot, orders: options.orders ?? 200, itemsPerOrder: options.itemsPerOrder ?? 2,
      minSamples: options.minSamples ?? 20, readinessTimeoutMs: options.readinessTimeoutMs ?? 90_000,
      maxErrorRate: options.maxErrorRate ?? 0.05,
    };
    for (const [label, value, maximum] of [
      ['orders', this.options.orders, 2000], ['itemsPerOrder', this.options.itemsPerOrder, 20],
      ['minSamples', this.options.minSamples, 100_000], ['readinessTimeoutMs', this.options.readinessTimeoutMs, 300_000],
    ] as const) {
      if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new Error(`${label} must be an integer between 1 and ${maximum}`);
    }
    if (!Number.isFinite(this.options.maxErrorRate) || this.options.maxErrorRate < 0 || this.options.maxErrorRate > 1) {
      throw new Error('maxErrorRate must be between 0 and 1');
    }
    if (!this.options.evidenceDirectory || !this.options.workspaceRoot) throw new Error('Evidence directory and workspace root are required');
    const originalApplication = path.resolve(this.options.repository, 'demo');
    const evidence = path.resolve(this.options.evidenceDirectory);
    if (evidence === originalApplication || evidence.startsWith(originalApplication + path.sep)) {
      throw new Error('Evidence must not be written into the original application checkout');
    }
  }

  async runBaseline(incident: IncidentRecord, durationMs = 5000, concurrency = 5): Promise<LaboratoryResult> {
    incidentSchema.parse(incident);
    validateLoadOptions({ url: 'http://127.0.0.1/', durationMs, concurrency });
    const threshold = incident.observedMetrics[0]!.threshold;
    const workspace = await createIncidentWorkspace(incident, this.options.repository, this.options.workspaceRoot);
    if (workspace.commitSha !== incident.sourceRevision) throw new Error('Laboratory workspace SHA does not match incident');
    const docker = await DockerLaboratory.create({
      incidentId: incident.incidentId, sourceRevision: incident.sourceRevision, workspacePath: workspace.workspacePath,
      evidenceDirectory: this.options.evidenceDirectory, orders: this.options.orders,
      itemsPerOrder: this.options.itemsPerOrder, readinessTimeoutMs: this.options.readinessTimeoutMs,
    });
    const reportPath = path.join(docker.artifactDirectory, 'baseline-report.json');
    const verificationCommand = docker.compose('build', 'order-service');
    const report: Record<string, unknown> = {
      schemaVersion: 1, purpose: 'isolated reproduction; not production evidence',
      incidentId: incident.incidentId, sourceRevision: incident.sourceRevision, revisionProvenance: incident.revisionProvenance,
      ...workspace, project: docker.project, composeFile: docker.composeFile,
      verificationCommand, verificationScope: 'build-only; not full Auditor or performance proof',
      projectRetained: true, startedAt: new Date().toISOString(), status: 'preparing',
    };
    const save = () => writeFile(reportPath, redact(JSON.stringify(report, null, 2)));
    await save();
    try {
      const environment = await docker.start();
      report.seed = environment.seed;
      report.applicationUrl = environment.applicationUrl;
      report.prometheusUrl = environment.prometheusUrl;
      // Establish the endpoint's timer series before the measured interval. This is real HTTP,
      // not a metric fallback; the extra request is separately recorded, never mixed into client samples.
      report.warmupMetrics = await runLoadGenerator({
        url: `${environment.applicationUrl}${incident.affectedEndpoint}`, durationMs: 5000, concurrency: 1, maxRequests: 1,
      });
      await save();
      if ((report.warmupMetrics as LoadMetrics).successCount !== 1) throw new Error('Application warmup request failed');
      await docker.waitForScrapeAfter(environment.prometheusUrl, Date.now());
      const baselineMetrics = await runLoadGenerator({
        url: `${environment.applicationUrl}${incident.affectedEndpoint}`, durationMs, concurrency,
      });
      report.baselineMetrics = baselineMetrics;
      report.status = 'measuring';
      await save(); // Preserve actual client measurements even when samples/Prometheus/reproduction fail.
      if (baselineMetrics.successCount < this.options.minSamples || baselineMetrics.sampleCount !== baselineMetrics.successCount ||
          baselineMetrics.requestCount !== baselineMetrics.successCount + baselineMetrics.errorCount ||
          !Number.isFinite(baselineMetrics.errorRate) || baselineMetrics.errorRate > this.options.maxErrorRate ||
          baselineMetrics.mean === null || baselineMetrics.p50 === null || baselineMetrics.p95 === null) {
        throw new Error('Baseline has insufficient successful samples or excessive errors');
      }
      await docker.waitForScrapeAfter(environment.prometheusUrl, Date.now());
      const metricObservation = await new PrometheusClient(environment.prometheusUrl).observeApplicationLatency({
        threshold, minSamples: this.options.minSamples,
        windowSeconds: Math.ceil(durationMs / 1000) + 30, maxSampleAgeSeconds: 15,
      });
      report.metricObservation = metricObservation;
      await save();
      if (metricObservation.value <= threshold) throw new Error('Incident latency breach was not reproduced');
      report.status = 'reproduced';
      report.completedAt = new Date().toISOString();
      await save();
      return { ...workspace, baselineMetrics, metricObservation, composeFile: docker.composeFile,
        project: docker.project, verificationCommand, reportPath };
    } catch (error) {
      report.status = 'failed';
      report.error = redact(error instanceof Error ? error.message : String(error));
      report.completedAt = new Date().toISOString();
      await save();
      throw new Error(`Isolated baseline failed; evidence: ${reportPath}: ${report.error}`, { cause: error });
    }
  }
}
