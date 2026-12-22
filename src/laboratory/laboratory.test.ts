import { describe, it, expect } from 'vitest';
import { ReproductionLaboratory } from './laboratory';

describe('Reproduction Laboratory Test', () => {
  it('should run baseline and capture measurements', async () => {
    const lab = new ReproductionLaboratory('http://localhost:8080/api/orders', './test-repair-workspace');
    const result = await lab.runBaseline(1000, 2);

    expect(result.commitSha).toBeDefined();
    expect(result.baselineMetrics).toBeDefined();
    expect(result.baselineMetrics.requestCount).toBeGreaterThanOrEqual(0);
  });
});
