import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { ProofOfFixGenerator, type ProofOfFixReport } from './proof-of-fix';

afterEach(() => vi.restoreAllMocks());
describe('OFFLINE proof-of-fix serialization contracts', () => {
  it.each(['VERIFIED_CANDIDATE', 'ESCALATED', 'NO_CODE_CHANGE_REQUIRED', 'FAILED'] as const)('retains %s, separate measurements and actual test outcomes', disposition => {
    const write = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {});
    const report: ProofOfFixReport = {
      incidentDetails: { incidentId: 'offline-report', detectionTimestamp: '2026-12-23T00:00:00Z', application: 'offline', affectedEndpoint: '/sample' },
      rootCauseAndEvidence: { rootCause: 'Offline reporting fixture only', evidenceReferences: { regression: 'offline reference' } },
      shas: { originalCommitSha: 'before', candidateCommitSha: 'after' },
      measurements: { baseline: { p95: 100 }, candidate: { p95: 70 } },
      testOutcomes: { buildSuccess: false, testsPassed: false }, gitDiffSummary: '-old\n+new',
      repairAttemptCount: 2, crashRecoveryEvents: ['offline stop', 'offline resume'], agentExecutionDurationMs: 42, finalDisposition: disposition,
    };
    new ProofOfFixGenerator().generateReports(report);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[0][0]).toBe('proof-of-fix.json');
    expect(JSON.parse(String(write.mock.calls[0][1]))).toEqual(report);
    const markdown = String(write.mock.calls[1][1]);
    for (const text of [disposition, 'offline stop, offline resume', '100', '70', '-old\n+new', '**Tests Passed:** false', '**Original Commit SHA:** before', '**Candidate Commit SHA:** after']) {
      expect(markdown).toContain(text);
    }
  });
  it('propagates filesystem errors without claiming reports were generated', () => {
    vi.spyOn(fs, 'writeFileSync').mockImplementation(() => { throw new Error('Read-only output'); });
    expect(() => new ProofOfFixGenerator().generateReports({} as ProofOfFixReport)).toThrow('Read-only output');
  });
});
