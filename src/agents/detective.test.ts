import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createProviderFromModel, type ModelProvider, type ModelResponse } from '@future-agi/omega-core';
import { DetectiveAgent, collectInvestigationEvidence } from './detective';
import type { IncidentRecord } from '../incidents/types';

vi.mock('@future-agi/omega-core', async (original) => ({
  ...await original<typeof import('@future-agi/omega-core')>(), createProviderFromModel: vi.fn(),
}));
let root: string;
let repository: string;
let incident: IncidentRecord;
let incidentPath: string;
const file = 'demo/order-service/src/main/java/example/Orders.java';
const requests: unknown[] = [];
let response: () => ModelResponse;
let generateError: Error | undefined;
const validInvestigation = () => ({
  incidentId: incident.incidentId, observedSymptoms: ['Offline double observes the supplied high latency'],
  rootCauseHypotheses: [{ hypothesis: 'Offline double hypothesis', confidence: 'low', evidenceRefs: [`source:${file}`] }],
  evidenceReferences: ['incident', 'history', `source:${file}`], relevantSourceFiles: [file],
  proposedReproductionStrategy: 'Use controlled isolated requests', reproductionSteps: ['Create isolated data and measure requests'],
  recommendedAction: 'Investigate the cited source',
});

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'nightops-detective-offline-'));
  repository = path.join(root, 'repository');
  await mkdir(path.dirname(path.join(repository, file)), { recursive: true });
  await writeFile(path.join(repository, file), '// EXPECTED_DEFECT_ANNOTATION_MUST_NOT_BE_PROMPTED\nclass Orders { int count() { return 1; } }\n');
  const git = (args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' });
  git(['init']);
  git(['add', '--', file]);
  git(['-c', 'user.name=NightOps offline test', '-c', 'user.email=offline@example.invalid', 'commit', '-m', 'Offline fixture']);
  incident = {
    schemaVersion: 1, incidentId: 'inc-11111111-1111-4111-8111-111111111111', fingerprint: 'offline',
    detectionTimestamp: new Date().toISOString(), application: 'order-service', affectedEndpoint: '/api/orders',
    sourceRevision: git(['rev-parse', 'HEAD']).trim(), revisionProvenance: 'operator-attested',
    observedMetrics: [{ query: 'offline labelled metric double', unit: 'seconds', value: 3, threshold: 2,
      sampleCount: 30, sampleTimestamp: new Date().toISOString(), evaluatedAt: new Date().toISOString(), raw: {} }],
  };
  incidentPath = path.join(root, 'incident.json');
  await writeFile(incidentPath, JSON.stringify(incident));
});
afterAll(async () => { await rm(root, { recursive: true, force: true }); });
beforeEach(() => {
  requests.length = 0;
  generateError = undefined;
  response = () => ({ content: JSON.stringify(validInvestigation()), toolCalls: [], usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } });
  const offlineProvider: ModelProvider = {
    id: 'google:gemini-3.1-flash-lite', supports: ['text'],
    generate: async (request) => {
      requests.push(request);
      if (generateError) throw generateError;
      return response();
    },
  };
  vi.mocked(createProviderFromModel).mockReturnValue(offlineProvider as ReturnType<typeof createProviderFromModel>);
});
const detective = () => new DetectiveAgent({ repository, evidenceDirectory: path.join(root, 'evidence') });

describe('Detective actual Omega execution with an explicitly labelled OFFLINE model provider double', () => {
  it('runs a real Omega agent node against the double, validates structured references, and never prompts the expected defect', async () => {
    const result = await detective().investigate(incidentPath);
    expect(result.rootCauseHypotheses[0].hypothesis).toBe('Offline double hypothesis');
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(requests)).not.toContain('EXPECTED_DEFECT_ANNOTATION');
    expect(JSON.stringify(requests)).toContain(incident.sourceRevision);
    expect(createProviderFromModel).toHaveBeenCalledWith('google:gemini-3.1-flash-lite', expect.objectContaining({ retry: false }));
  });

  it('collects source and Git history from the exact incident commit rather than uncommitted files', async () => {
    await writeFile(path.join(repository, file), 'uncommitted content must not become incident evidence');
    const evidence = await collectInvestigationEvidence(incident, repository);
    expect(evidence.sources[0].contents).toContain('class Orders');
    expect(evidence.sources[0].contents).not.toContain('uncommitted content');
    expect(evidence.history).toContain(incident.sourceRevision);
  });

  it.each(['invalid-json', 'unsupported-reference', 'wrong-incident', 'empty-hypotheses'])('rejects %s rather than inventing a diagnosis', async (kind) => {
    const value = validInvestigation();
    if (kind === 'unsupported-reference') value.evidenceReferences.push('invented:evidence');
    if (kind === 'wrong-incident') value.incidentId = 'wrong';
    if (kind === 'empty-hypotheses') value.rootCauseHypotheses = [];
    response = () => ({ content: kind === 'invalid-json' ? 'not JSON' : JSON.stringify(value), toolCalls: [] });
    await expect(detective().investigate(incidentPath)).rejects.toThrow();
    expect(requests).toHaveLength(1);
  });

  it('records a failed model call without retrying or hardcoding a result', async () => {
    generateError = new Error('Explicit offline provider outage double');
    await expect(detective().investigate(incidentPath)).rejects.toThrow('did not complete successfully');
    expect(requests).toHaveLength(1);
  });
});
