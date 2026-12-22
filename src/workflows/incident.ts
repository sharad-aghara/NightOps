import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AgentWorkflowRunner, OmegaRuntime, defineTool, defineWorkflow, type AgentWorkflowStreamEvent, type TraceEvent } from '@future-agi/omega-core';
import { DetectiveAgent } from '../agents/detective';
import { ReproductionLaboratory, type LaboratoryResult } from '../laboratory/laboratory';
import { PrometheusClient } from '../monitoring/prometheus-client';
import { incidentSchema, type IncidentRecord, type InvestigationResult, type MetricObservation } from '../incidents/types';
import { runRepairWorkflow } from './repair';
import { authorizeWorkspace } from '../execution/workspace';
import { processSucceeded, redact, runProcess } from '../execution/process';

export interface IncidentWorkflowOptions {
  repository: string; evidenceDirectory: string; prometheusUrl: string;
  minSamples?: number; loadDurationMs?: number; concurrency?: number;
}
export interface IncidentCapabilities {
  observe(incident: IncidentRecord): Promise<MetricObservation>;
  investigate(recordPath: string): Promise<InvestigationResult>;
  reproduce(incident: IncidentRecord): Promise<LaboratoryResult>;
  preflight(lab: LaboratoryResult, incident: IncidentRecord): Promise<void>;
  repair: typeof runRepairWorkflow;
  candidate(lab: LaboratoryResult): Promise<{ diff: string; changedFiles: string[] }>;
}

export function createIncidentWorkflow(incident: IncidentRecord, recordPath: string, options: IncidentWorkflowOptions,
  offlineTestDoubles?: IncidentCapabilities) {
  incidentSchema.parse(incident);
  const directory = path.resolve(options.evidenceDirectory);
  if (directory === path.resolve(options.repository, 'demo') || directory.startsWith(path.resolve(options.repository, 'demo') + path.sep)) {
    throw new Error('Evidence must not be written into the original application checkout');
  }
  let investigation: InvestigationResult | null = null;
  let laboratory: LaboratoryResult | null = null;
  let repair: Awaited<ReturnType<typeof runRepairWorkflow>> | null = null;
  let candidate: { diff: string; changedFiles: string[] } | null = null;
  const trace: AgentWorkflowStreamEvent[] = [];
  const runtimeTrace: TraceEvent[] = [];
  const capabilities: IncidentCapabilities = offlineTestDoubles ?? {
    observe: (record) => new PrometheusClient(options.prometheusUrl).observeApplicationLatency({
      threshold: record.observedMetrics[0].threshold, minSamples: options.minSamples,
    }),
    investigate: (file) => new DetectiveAgent({ repository: options.repository, evidenceDirectory: directory }).investigate(file),
    reproduce: (record) => new ReproductionLaboratory({ repository: options.repository, evidenceDirectory: directory,
      workspaceRoot: path.join(options.repository, '.nightops-runs', record.incidentId), minSamples: options.minSamples,
    }).runBaseline(record, options.loadDurationMs ?? 15000, options.concurrency ?? 2),
    preflight: async (lab, record) => {
      await authorizeWorkspace(lab.workspacePath);
      const head = await runProcess(['git', 'rev-parse', 'HEAD'], lab.workspacePath, 5000);
      if (!processSucceeded(head) || head.stdout.trim() !== record.sourceRevision) throw new Error('Candidate workspace revision changed');
      const policy = await runProcess(['tirion', '--cd', lab.workspacePath, 'config', 'validate', '--strict', '--json'], lab.workspacePath, 15000);
      await writeFile(path.join(directory, 'repair-policy.json'), redact(JSON.stringify(policy, null, 2)));
      const validation = processSucceeded(policy) ? JSON.parse(policy.stdout) : null;
      if (validation?.data?.ok !== true || validation.data.dropped !== 0 || validation.data.unread_tiers?.length !== 0) {
        throw new Error('Repair permissions are untrusted or incompletely checked; review this worktree with Tirion /trust. No repair model was invoked');
      }
    },
    repair: runRepairWorkflow,
    candidate: async (lab) => {
      const diff = await runProcess(['git', 'diff', '--', ...lab.allowedFiles], lab.workspacePath, 5000);
      const names = await runProcess(['git', 'diff', '--name-only'], lab.workspacePath, 5000);
      const changedFiles = names.stdout.trim().split('\n').filter(Boolean);
      if (!processSucceeded(diff) || !processSucceeded(names) || !diff.stdout.trim() ||
          changedFiles.some((file) => !lab.allowedFiles.includes(file))) throw new Error('Missing source diff or unauthorized candidate changes');
      return { diff: diff.stdout, changedFiles };
    },
  };
  const save = async (name: string, value: unknown) => {
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, name), redact(typeof value === 'string' ? value : JSON.stringify(value, null, 2)));
  };
  const runtime = new OmegaRuntime({ autoTracing: false, modelRetry: false,
    trace: { record: (event) => { runtimeTrace.push(event); } } });
  const operations = [
    { id: 'sentinel', execute: async () => {
      const persisted = incidentSchema.parse(JSON.parse(await readFile(recordPath, 'utf8')));
      if (JSON.stringify(persisted) !== JSON.stringify(incident)) throw new Error('Incident record changed since dispatch');
      const observation = await capabilities.observe(incident);
      await save('workflow-observation.json', observation);
      return { incidentId: incident.incidentId, observation };
    } },
    { id: 'detective', execute: async () => {
      investigation = await capabilities.investigate(recordPath);
      if (investigation.incidentId !== incident.incidentId) throw new Error('Investigation incident mismatch');
      await save('investigation.json', investigation);
      return investigation;
    } },
    { id: 'laboratory', execute: async () => {
      laboratory = await capabilities.reproduce(incident);
      if (laboratory.commitSha !== incident.sourceRevision) throw new Error('Baseline was not pinned to incident SHA');
      await save('laboratory.json', laboratory);
      return laboratory;
    } },
    { id: 'mechanic', execute: async () => {
      if (!laboratory || !investigation) throw new Error('Investigation and reproduced baseline are required');
      await capabilities.preflight(laboratory, incident);
      const task = ['Investigate and produce a candidate source repair using the attached evidence.',
        'Preserve every test and all configuration; do not change anything outside the authorized isolated source files.',
        'This is a candidate, not an audited production fix.',
        redact(JSON.stringify({ incident, investigation, baseline: laboratory.baselineMetrics, metrics: laboratory.metricObservation })),
      ].join('\n');
      repair = await capabilities.repair(task, { provider: 'google', model: 'gemini-3.5-flash-lite',
        workspace: laboratory.workspacePath, verificationCommand: laboratory.verificationCommand, verificationTimeoutMs: 300000 });
      await save('omega-repair.json', repair);
      if (repair.status !== 'succeeded' || repair.repairResult?.success !== true) throw new Error('Mechanic or independent build verification failed');
      return { status: repair.status, sessionId: repair.repairResult.sessionId, verificationScope: 'candidate-build-only-not-full-auditor' };
    } },
    { id: 'candidate', execute: async () => {
      if (!laboratory) throw new Error('No isolated laboratory');
      candidate = await capabilities.candidate(laboratory);
      if (!candidate.diff.trim()) throw new Error('No candidate source changes');
      await save('candidate.diff', candidate.diff);
      return { changedFiles: candidate.changedFiles, disposition: 'candidate-only-not-audited' };
    } },
  ];
  for (const operation of operations) runtime.tools.register(defineTool({
    name: `incident_${operation.id}`, description: `Execute the real ${operation.id} incident capability`,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { approval: { mode: 'never' } },
    execute: async () => JSON.parse(JSON.stringify(await operation.execute())),
  }));
  const { workflow } = defineWorkflow({ id: 'nightops-incident', name: 'NightOps autonomous incident investigation and candidate repair',
    steps: operations.map(({ id }) => ({ id, kind: 'tool' as const, config: { tool: `incident_${id}`, arguments: {}, failOnError: true } })) });
  const runner = new AgentWorkflowRunner({ runtime, journal: false, maxSupersteps: 7, onEvent: (event) => { trace.push(event); } });
  return { workflow, runner, save, evidence: () => ({ incident, investigation, laboratory, repair, candidate, trace, runtimeTrace }) };
}

export async function runIncidentWorkflow(recordPath: string, options: IncidentWorkflowOptions, offlineTestDoubles?: IncidentCapabilities) {
  const incident = incidentSchema.parse(JSON.parse(await readFile(recordPath, 'utf8')));
  const execution = createIncidentWorkflow(incident, recordPath, options, offlineTestDoubles);
  try {
    const result = await execution.runner.run(execution.workflow, { input: { incidentId: incident.incidentId } });
    const record = { ...result, disposition: result.status === 'succeeded' ? 'candidate-only-not-audited' : 'failed', ...execution.evidence() };
    await execution.save('incident-workflow.json', record);
    return record;
  } catch (error) {
    await execution.save('incident-workflow-failure.json', { error: String(error), ...execution.evidence() });
    throw error;
  }
}
