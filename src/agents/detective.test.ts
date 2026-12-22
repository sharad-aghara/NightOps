import { describe, it, expect } from 'vitest';
import { DetectiveAgent } from './detective';
import fs from 'node:fs';
import path from 'node:path';

describe('Detective Agent Test', () => {
  it('should successfully investigate an incident record', async () => {
    const dummyIncident = {
      incidentId: 'inc-test-123',
      detectionTimestamp: new Date().toISOString(),
      application: 'order-service',
      affectedEndpoint: '/api/orders',
      observedMetrics: { value: 5.5, threshold: 2.0 },
      sourceRevision: 'main'
    };
    const incidentPath = path.join(process.cwd(), 'test-incident.json');
    fs.writeFileSync(incidentPath, JSON.stringify(dummyIncident));

    const detective = new DetectiveAgent();
    const result = await detective.investigate(incidentPath);

    expect(result.incidentId).toBe('inc-test-123');
    expect(result.rootCauseHypotheses.length).toBeGreaterThan(0);
    expect(result.relevantSourceFiles.length).toBeGreaterThan(0);

    fs.unlinkSync(incidentPath);
  });
});
