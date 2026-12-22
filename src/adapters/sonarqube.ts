import fs from 'node:fs';

export type QualityGateStatus = 'PENDING' | 'PASSED' | 'FAILED' | 'UNAVAILABLE';

export interface SonarQubeResult {
    status: QualityGateStatus;
    projectKey: string;
    commitSha: string;
    conditions: Array<{ metric: string; status: string; actualValue: string }>;
}

export class SonarQubeAdapter {
    private mockStatus: QualityGateStatus;

    constructor(mockStatus: QualityGateStatus = 'PASSED') {
        this.mockStatus = mockStatus;
    }

    async checkQualityGate(projectKey: string, commitSha: string, maxAttempts = 3, intervalMs = 100): Promise<SonarQubeResult> {
        console.log(`[SonarQubeAdapter] Checking quality gate for project ${projectKey} at commit ${commitSha}...`);

        let attempts = 0;
        while (attempts < maxAttempts) {
            attempts++;
            if (this.mockStatus === 'PASSED') {
                return {
                    status: 'PASSED',
                    projectKey,
                    commitSha,
                    conditions: [
                        { metric: 'coverage', status: 'OK', actualValue: '85.5%' },
                        { metric: 'bugs', status: 'OK', actualValue: '0' }
                    ]
                };
            } else if (this.mockStatus === 'FAILED') {
                return {
                    status: 'FAILED',
                    projectKey,
                    commitSha,
                    conditions: [
                        { metric: 'coverage', status: 'ERROR', actualValue: '60.0%' },
                        { metric: 'bugs', status: 'ERROR', actualValue: '3' }
                    ]
                };
            }
            // If PENDING, simulate polling wait
            await new Promise(resolve => setTimeout(resolve, intervalMs));
        }

        return {
            status: 'UNAVAILABLE',
            projectKey,
            commitSha,
            conditions: []
        };
    }
}
