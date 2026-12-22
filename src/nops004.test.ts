import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ProofOfFixGenerator, type ProofOfFixReport } from './reporting/proof-of-fix';

// Legacy reporting composition only. Autonomous execution is tested in workflows/incident.test.ts.
// These values are explicitly OFFLINE reporting doubles, not live metrics, investigation or a repair.
describe('NOPS-004 legacy reporting composition with explicit OFFLINE test doubles', () => {
  it('serializes an escalated, unverified report without claiming a successful production lifecycle', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'nightops-reporting-offline-'));
    const metricsDouble = { requestCount: 0, errorCount: 0, errorRate: 0, p50: 0, p95: 0, durationMs: 0 };
    const report: ProofOfFixReport = {
      incidentDetails: { incidentId: 'explicit-offline-report-double', detectionTimestamp: '2026-01-01T00:00:00.000Z',
        application: 'order-service', affectedEndpoint: '/api/orders' },
      rootCauseAndEvidence: { rootCause: 'Not investigated: explicit offline reporting double', evidenceReferences: { testDouble: true } },
      shas: { originalCommitSha: 'a'.repeat(40), candidateCommitSha: 'a'.repeat(40) },
      measurements: { baseline: metricsDouble, candidate: metricsDouble },
      testOutcomes: { buildSuccess: false, testsPassed: false },
      gitDiffSummary: 'No production candidate was generated in this reporting unit test',
      repairAttemptCount: 0, crashRecoveryEvents: [], agentExecutionDurationMs: 0, finalDisposition: 'ESCALATED',
    };
    try {
      new ProofOfFixGenerator().generateReports(report, directory);
      const saved = JSON.parse(await readFile(path.join(directory, 'proof-of-fix.json'), 'utf8'));
      expect(saved.finalDisposition).toBe('ESCALATED');
      expect(saved.testOutcomes.testsPassed).toBe(false);
      expect(await readFile(path.join(directory, 'proof-of-fix.md'), 'utf8')).toContain('ESCALATED');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
