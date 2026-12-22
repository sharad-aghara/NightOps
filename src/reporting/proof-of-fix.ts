import fs from 'node:fs';
import path from 'node:path';

export interface ProofOfFixReport {
    incidentDetails: {
        incidentId: string;
        detectionTimestamp: string;
        application: string;
        affectedEndpoint: string;
    };
    rootCauseAndEvidence: {
        rootCause: string;
        evidenceReferences: any;
    };
    shas: {
        originalCommitSha: string;
        candidateCommitSha: string;
    };
    measurements: {
        baseline: any;
        candidate: any;
    };
    testOutcomes: {
        buildSuccess: boolean;
        testsPassed: boolean;
    };
    gitDiffSummary: string;
    repairAttemptCount: number;
    crashRecoveryEvents: string[];
    agentExecutionDurationMs: number;
    finalDisposition: 'VERIFIED_CANDIDATE' | 'ESCALATED' | 'NO_CODE_CHANGE_REQUIRED' | 'FAILED';
}

export class ProofOfFixGenerator {
    generateReports(report: ProofOfFixReport, outputDir: string = '.') {
        const jsonPath = path.join(outputDir, 'proof-of-fix.json');
        const mdPath = path.join(outputDir, 'proof-of-fix.md');

        fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));

        const mdContent = `# Proof of Fix Report — NOPS-004

## Incident Details
- **Incident ID:** ${report.incidentDetails.incidentId}
- **Detection Timestamp:** ${report.incidentDetails.detectionTimestamp}
- **Application:** ${report.incidentDetails.application}
- **Affected Endpoint:** ${report.incidentDetails.affectedEndpoint}

## Root Cause & Evidence
- **Root Cause:** ${report.rootCauseAndEvidence.rootCause}
- **Evidence References:** \`${JSON.stringify(report.rootCauseAndEvidence.evidenceReferences, null, 2)}\`

## Commit SHAs
- **Original Commit SHA:** ${report.shas.originalCommitSha}
- **Candidate Commit SHA:** ${report.shas.candidateCommitSha}

## Measurements (Before / After)
- **Baseline Metrics:** \`${JSON.stringify(report.measurements.baseline, null, 2)}\`
- **Candidate Metrics:** \`${JSON.stringify(report.measurements.candidate, null, 2)}\`

## Test Outcomes
- **Build Success:** ${report.testOutcomes.buildSuccess}
- **Tests Passed:** ${report.testOutcomes.testsPassed}

## Git Diff Summary
\`\`\`
${report.gitDiffSummary}
\`\`\`

## Execution Meta
- **Repair Attempt Count:** ${report.repairAttemptCount}
- **Crash Recovery Events:** ${report.crashRecoveryEvents.join(', ')}
- **Agent Execution Duration:** ${report.agentExecutionDurationMs} ms
- **Final Disposition:** **${report.finalDisposition}**
`;

        fs.writeFileSync(mdPath, mdContent);
        console.log(`[ProofOfFixGenerator] Reports generated at ${jsonPath} and ${mdPath}`);
    }
}
