import fs from 'node:fs';
import path from 'node:path';
import { PrometheusClient } from './prometheus-client';
import { AgentWorkflowRunner, defineWorkflow, approvalStep } from '@future-agi/omega-core';

export interface SentinelConfig {
  prometheusUrl: string;
  metricQuery: string;
  threshold: number;
  consecutiveBreaches: number;
  pollIntervalMs: number;
}

export class Sentinel {
  private config: SentinelConfig;
  private client: PrometheusClient;
  private breachCount = 0;
  private isRunning = false;

  constructor(config: SentinelConfig) {
    this.config = config;
    this.client = new PrometheusClient(config.prometheusUrl);
  }

  async checkOnce(): Promise<boolean> {
    try {
      const result = await this.client.queryMetric(this.config.metricQuery);
      if (result && result.status === 'success' && result.data && result.data.result.length > 0) {
        const value = parseFloat(result.data.result[0].value[1]);
        console.log(`[Sentinel] Observed metric value: ${value} (Threshold: ${this.config.threshold})`);
        if (value > this.config.threshold) {
          this.breachCount++;
          if (this.breachCount >= this.config.consecutiveBreaches) {
            await this.triggerIncident(value);
            return true;
          }
        } else {
          this.breachCount = 0;
        }
      }
    } catch (e) {
      console.warn(`[Sentinel] Failed to query Prometheus:`, e);
    }
    return false;
  }

  private async triggerIncident(observedValue: number) {
    console.log(`[Sentinel] INCIDENT DETECTED! Observed value ${observedValue} breached threshold ${this.config.threshold}.`);
    
    const incidentRecord = {
      incidentId: `inc-${Date.now()}`,
      detectionTimestamp: new Date().toISOString(),
      application: 'order-service',
      affectedEndpoint: '/api/orders',
      observedMetrics: { value: observedValue, threshold: this.config.threshold },
      sourceRevision: 'main'
    };

    const incidentFile = path.join(process.cwd(), 'incident-record.json');
    fs.writeFileSync(incidentFile, JSON.stringify(incidentRecord, null, 2));
    console.log(`[Sentinel] Incident record persisted to ${incidentFile}`);

    // Trigger Omega workflow
    const runner = new AgentWorkflowRunner();
    const { workflow } = defineWorkflow({
      name: 'IncidentResponseWorkflow',
      steps: [approvalStep('remediate')]
    });

    try {
      await runner.run(workflow, { input: incidentRecord });
      console.log(`[Sentinel] Omega incident response workflow triggered successfully.`);
    } catch (e) {
      console.error(`[Sentinel] Failed to run Omega workflow:`, e);
    }
  }
}
