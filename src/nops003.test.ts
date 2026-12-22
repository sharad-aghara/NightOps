import { describe, it, expect } from 'vitest';
import { runLoadGenerator } from './laboratory/load-generator';
import { PrometheusClient } from './monitoring/prometheus-client';
import { Sentinel } from './monitoring/sentinel';

describe('NOPS-003 Integration Components', () => {
  it('should initialize load generator and prometheus client classes correctly', () => {
    expect(runLoadGenerator).toBeDefined();
    expect(PrometheusClient).toBeDefined();
    expect(Sentinel).toBeDefined();
  });
});
