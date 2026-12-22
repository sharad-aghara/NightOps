import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createIncidentWorkflow, runIncidentWorkflow, type IncidentCapabilities } from './incident';
import type { IncidentRecord, InvestigationResult } from '../incidents/types';
import type { LaboratoryResult } from '../laboratory/laboratory';
import type { runRepairWorkflow } from './repair';

let root: string;
let recordPath: string;
const order: string[] = [];
const observation = { query: 'explicit offline latency double', unit: 'seconds' as const, value: 3, threshold: 2,
  sampleCount: 30, sampleTimestamp: new Date().toISOString(), evaluatedAt: new Date().toISOString(), raw: {} };
const incident: IncidentRecord = { schemaVersion: 1, incidentId: 'inc-22222222-2222-4222-8222-222222222222',
  fingerprint: 'offline', detectionTimestamp: new Date().toISOString(), application: 'order-service', affectedEndpoint: '/api/orders',
  sourceRevision: 'a'.repeat(40), revisionProvenance: 'operator-attested', observedMetrics: [observation] };
let capabilities: IncidentCapabilities;
const options = () => ({ repository: root, evidenceDirectory: path.join(root, 'artifacts/nops006b/test'), prometheusUrl: 'http://offline.invalid' });

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'nightops-workflow-offline-'));
  recordPath = path.join(root, 'incident.json');
  await writeFile(recordPath, JSON.stringify(incident));
});
afterAll(async () => { await rm(root, { recursive: true, force: true }); });
beforeEach(() => {
  order.length = 0;
  capabilities = {
    observe: async () => { order.push('sentinel'); return observation; },
    investigate: async () => {
      order.push('detective');
      return { incidentId: incident.incidentId, observedSymptoms: ['Explicit offline investigation double'],
        rootCauseHypotheses: [{ hypothesis: 'Double hypothesis', confidence: 'low', evidenceRefs: ['incident'] }],
        evidenceReferences: ['incident'], relevantSourceFiles: ['demo/order-service/src/main/java/Orders.java'],
        proposedReproductionStrategy: 'Offline double', reproductionSteps: ['Offline double'], recommendedAction: 'Offline double' } as InvestigationResult;
    },
    reproduce: async () => {
      order.push('laboratory');
      return { commitSha: incident.sourceRevision, workspacePath: '/explicit-offline-disposable',
        allowedFiles: ['demo/order-service/src/main/java/Orders.java'], baselineMetrics: { requestCount: 30 },
        metricObservation: observation, composeFile: '/offline-compose', project: 'offline-project',
        verificationCommand: ['offline-build-double'], reportPath: '/offline-report' } as unknown as LaboratoryResult;
    },
    preflight: async () => { order.push('policy'); },
    repair: async (_task, repairOptions) => {
      order.push('mechanic');
      expect(repairOptions.model).toBe('gemini-3.5-flash-lite');
      expect(repairOptions.workspace).toBe('/explicit-offline-disposable');
      return { status: 'succeeded', repairResult: { success: true, sessionId: 'explicit-offline-session-double' } } as Awaited<ReturnType<typeof runRepairWorkflow>>;
    },
    candidate: async () => { order.push('candidate'); return { diff: 'Explicit OFFLINE candidate diff double', changedFiles: ['demo/order-service/src/main/java/Orders.java'] }; },
  };
});

describe('Incident real Omega graph with explicitly labelled OFFLINE capability doubles', () => {
  it('registers all capabilities and executes the required order, without claiming an audited production fix', async () => {
    const graph = createIncidentWorkflow(incident, recordPath, options(), capabilities);
    for (const name of ['sentinel', 'detective', 'laboratory', 'mechanic', 'candidate']) {
      expect(graph.runner.runtime.tools.get(`incident_${name}`)).toBeDefined();
    }
    const result = await runIncidentWorkflow(recordPath, options(), capabilities);
    expect(result.status).toBe('succeeded');
    expect(result.disposition).toBe('candidate-only-not-audited');
    expect(order).toEqual(['sentinel', 'detective', 'laboratory', 'policy', 'mechanic', 'candidate']);
    expect(result.steps.filter((step) => step.kind === 'tool').map((step) => step.nodeId))
      .toEqual(['sentinel', 'detective', 'laboratory', 'mechanic', 'candidate']);
    expect(result.trace.some((event) => event.kind === 'workflow.step.finished')).toBe(true);
  });

  it.each(['sentinel', 'detective', 'laboratory', 'policy', 'mechanic', 'candidate'])('fails honestly at %s and never runs later stages', async (stage) => {
    const key = ({ sentinel: 'observe', detective: 'investigate', laboratory: 'reproduce', policy: 'preflight', mechanic: 'repair', candidate: 'candidate' } as const)[stage as 'sentinel'];
    Object.assign(capabilities, { [key]: async () => { order.push(stage); throw new Error(`Explicit offline ${stage} failure double`); } });
    const result = await runIncidentWorkflow(recordPath, options(), capabilities);
    expect(result.status).toBe('failed');
    expect(order.at(-1)).toBe(stage);
    const persisted = JSON.parse(await readFile(path.join(options().evidenceDirectory, 'incident-workflow.json'), 'utf8'));
    expect(persisted.status).toBe('failed');
  });

  it('rejects invalid metric records before any workflow capability', async () => {
    const invalid = path.join(root, 'invalid.json');
    await writeFile(invalid, JSON.stringify({ ...incident, observedMetrics: [{ ...observation, value: null }] }));
    await expect(runIncidentWorkflow(invalid, options(), capabilities)).rejects.toThrow();
    expect(order).toEqual([]);
  });

  it('does not repair a baseline from a different revision', async () => {
    const reproduce = capabilities.reproduce;
    capabilities.reproduce = async (record) => ({ ...await reproduce(record), commitSha: 'b'.repeat(40) });
    expect((await runIncidentWorkflow(recordPath, options(), capabilities)).status).toBe('failed');
    expect(order).toEqual(['sentinel', 'detective', 'laboratory']);
  });

  it('does not convert a cancelled or failed repair into a candidate', async () => {
    capabilities.repair = async () => ({ status: 'cancelled', repairResult: { success: false } }) as unknown as Awaited<ReturnType<typeof runRepairWorkflow>>;
    expect((await runIncidentWorkflow(recordPath, options(), capabilities)).status).toBe('failed');
    expect(order).not.toContain('candidate');
  });
});
