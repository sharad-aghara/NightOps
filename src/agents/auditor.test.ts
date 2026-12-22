import { describe, it, expect } from 'vitest';
import { AuditorAgent } from './auditor';

describe('Auditor Agent Test', () => {
  it('should successfully audit repair workspace', async () => {
    const auditor = new AuditorAgent();
    const result = await auditor.auditRepair('.', 'baseline-report.json');

    expect(result.finalDisposition).toBeDefined();
    expect(result.unauthorizedModificationsDetected).toBe(false);
  });
});
