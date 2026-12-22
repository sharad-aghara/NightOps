import { describe, it, expect } from 'vitest';
import { ProofOfFixGenerator, ProofOfFixReport } from './proof-of-fix';
import fs from 'node:fs';

describe('Proof of Fix Generator Test', () => {
  it('should generate JSON and Markdown reports', () => {
    const dummyReport: ProofOfFixReport = {
      incidentDetails: {
        incidentId: 'inc-12345',
        detectionTimestamp: new Date().toISOString(),
        application: 'order-service',
        affectedEndpoint: '/api/orders'
      },
      rootCauseAndEvidence: {
        rootCause: 'Database query inefficiency',
        evidenceReferences: { logs: 'sample log' }
      },
      shas: {
        originalCommitSha: 'abc1234',
        candidateCommitSha: 'def5678'
      },
      measurements: {
        baseline: { p95: 120, errorRate: 0.05 },
        candidate: { p95: 45, errorRate: 0.0 }
      },
      testOutcomes: {
        buildSuccess: true,
        testsPassed: true
      },
      gitDiffSummary: 'M OrderController.java +2 -1',
      repairAttemptCount: 1,
      crashRecoveryEvents: ['Checkpoint recovered at stage REPAIR'],
      agentExecutionDurationMs: 12500,
      finalDisposition: 'VERIFIED_CANDIDATE'
    };

    const generator = new ProofOfFixGenerator();
    generator.reportsOutput = './test-proof';
    generator.generateReports(dummyReport, './');

    expect(fs.existsSync('proof-of-fix.json')).toBe(true);
    expect(fs.existsSync('proof-of-fix.md')).toBe(true);

    if (fs.existsSync('proof-of-fix.json')) fs.unlinkSync('proof-of-fix.json');
    if (fs.existsSync('proof-of-fix.md')) fs.unlinkSync('proof-of-fix.md');
  });
});
