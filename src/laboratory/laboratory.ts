import { runLoadGenerator } from '../laboratory/load-generator';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

export interface LaboratoryResult {
    commitSha: string;
    baselineMetrics: {
        requestCount: number;
        errorCount: number;
        errorRate: number;
        p50: number;
        p95: number;
        durationMs: number;
    };
    workspacePath: string;
}

export class ReproductionLaboratory {
    private targetUrl: string;
    private workspaceRoot: string;

    constructor(targetUrl: string = 'http://localhost:8080/api/orders', workspaceRoot: string = './repair-workspace') {
        this.targetUrl = targetUrl;
        this.workspaceRoot = workspaceRoot;
    }

    async setupWorkspace(): Promise<string> {
        console.log(`[ReproductionLaboratory] Setting up isolated workspace at ${this.workspaceRoot}...`);
        if (!fs.existsSync(this.workspaceRoot)) {
            fs.mkdirSync(this.workspaceRoot, { recursive: true });
        }
        return path.resolve(this.workspaceRoot);
    }

    async runBaseline(durationMs: number = 5000, concurrency: number = 5): Promise<LaboratoryResult> {
        const workspacePath = await this.setupWorkspace();
        let commitSha = 'HEAD';
        try {
            commitSha = execSync('git rev-parse HEAD', { encoding: 'utf-8' }).trim();
        } catch {
            commitSha = 'initial-commit';
        }

        console.log(`[ReproductionLaboratory] Running baseline load generation against ${this.targetUrl}...`);
        const baselineMetrics = await runLoadGenerator({
            url: this.targetUrl,
            durationMs,
            concurrency
        });

        const report = {
            commitSha,
            baselineMetrics,
            timestamp: new Date().toISOString()
        };

        fs.writeFileSync(path.join(workspacePath, 'baseline-report.json'), JSON.stringify(report, null, 2));

        return {
            commitSha,
            baselineMetrics,
            workspacePath
        };
    }
}
