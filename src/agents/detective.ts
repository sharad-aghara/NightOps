import { PrometheusClient } from '../monitoring/prometheus-client';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

export interface InvestigationResult {
    incidentId: string;
    observedSymptoms: string[];
    evidenceReferences: Record<string, any>;
    rootCauseHypotheses: string[];
    relevantSourceFiles: string[];
    proposedReproductionStrategy: string;
    recommendedAction: string;
}

export class DetectiveAgent {
    private prometheusClient: PrometheusClient;

    constructor(prometheusUrl: string = 'http://localhost:9090') {
        this.prometheusClient = new PrometheusClient(prometheusUrl);
    }

    async investigate(incidentRecordPath: string): Promise<InvestigationResult> {
        console.log(`[DetectiveAgent] Reading incident record from ${incidentRecordPath}...`);
        const incidentRaw = fs.readFileSync(incidentRecordPath, 'utf-8');
        const incident = JSON.parse(incidentRaw);

        const observedSymptoms: string[] = [
            `Endpoint ${incident.affectedEndpoint} experienced anomalous behavior.`,
            `Observed metric value: ${incident.observedMetrics.value} (Threshold: ${incident.observedMetrics.threshold})`
        ];

        // Query Prometheus for additional metrics
        let metricData = null;
        try {
            metricData = await this.prometheusClient.queryMetric('up');
        } catch (e) {
            console.warn(`[DetectiveAgent] Failed to query Prometheus metrics during investigation:`, e);
        }

        // Retrieve git history and deployed revision
        let gitLog = '';
        try {
            gitLog = execSync('git log -n 5 --oneline', { encoding: 'utf-8' });
        } catch (e) {
            gitLog = 'Failed to retrieve git log';
        }

        const evidenceReferences = {
            incidentRecord: incident,
            prometheusMetrics: metricData,
            gitHistory: gitLog.trim().split('\n')
        };

        const rootCauseHypotheses = [
            'Order processing performance degradation due to unoptimized database queries or missing index on order items.',
            'Potential memory or thread pool saturation under high concurrency load.'
        ];

        const relevantSourceFiles = [
            'demo/order-service/src/main/java/com/nightops/orders/controller/OrderController.java',
            'demo/order-service/src/main/java/com/nightops/orders/service/OrderService.java',
            'demo/order-service/src/main/java/com/nightops/orders/repository/OrderRepository.java'
        ];

        const proposedReproductionStrategy = 'Run load generator against order service endpoints while monitoring latencies and error rates to replicate threshold breach.';
        const recommendedAction = 'Inspect service implementation, optimize database query patterns, and apply targeted patch.';

        return {
            incidentId: incident.incidentId,
            observedSymptoms,
            evidenceReferences,
            rootCauseHypotheses,
            relevantSourceFiles,
            proposedReproductionStrategy,
            recommendedAction
        };
    }
}
