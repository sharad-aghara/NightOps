import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRepairWorkflow, runRepairWorkflow } from './repair';
import { runProcess, type ProcessResult } from '../execution/process';
import { authorizeWorkspace, snapshotWorkspace } from '../execution/workspace';

// These are offline contract tests, not evidence of a live provider or real repair.
vi.mock('../execution/process', async (original) => ({
  ...await original<typeof import('../execution/process')>(), runProcess: vi.fn(),
}));
vi.mock('../execution/workspace', async (original) => ({
  ...await original<typeof import('../execution/workspace')>(),
  authorizeWorkspace: vi.fn(), snapshotWorkspace: vi.fn(),
}));

const aggregate = {
  schema_version: 1, session_id: 'offline-contract-session',
  exit_code: 0, exit_classification: 'success', outcome: { status: 'completed' },
  model_steps: 2, provider: 'google', effective_model: 'test-model',
  tools: { completed: 2 },
};
const processResult = (stdout = '', exitStatus = 0): ProcessResult => ({
  command: [], stdout, stderr: '', exitStatus, signal: null, timedOut: false, cancelled: false,
});
const options = { workspace: '/disposable', provider: 'google', model: 'test-model', verificationCommand: ['node', 'regression.js'] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(authorizeWorkspace).mockResolvedValue({ root: '/disposable', allowedFiles: ['src/fixture.js'] });
  vi.mocked(snapshotWorkspace).mockResolvedValue({ 'src/fixture.js': 'unchanged' });
});

describe('NOPS-006A offline Omega–Tirion runtime contracts', () => {
  it('exports a real graph with registered executable repair and verification nodes', async () => {
    const execution = createRepairWorkflow('Inspect and repair the fixture', options);
    expect(execution.workflow.nodes.map((node) => node.kind)).toEqual(['input', 'tool', 'tool', 'output']);
    expect(execution.runner.runtime.tools.get('runTirionTask')).toBeDefined();
    expect(execution.runner.runtime.tools.get('runVerification')).toBeDefined();
    vi.mocked(runProcess).mockResolvedValueOnce(processResult(JSON.stringify(aggregate)))
      .mockResolvedValueOnce(processResult('1 passed'));
    const result = await runRepairWorkflow('Inspect and repair the fixture', options);
    expect(result.status).toBe('succeeded');
    expect(result.steps.filter((step) => step.kind === 'tool').map((step) => [step.nodeId, step.status])).toEqual([
      ['repair', 'succeeded'], ['verify', 'succeeded'],
    ]);
    expect(result.repairResult?.sessionId).toBe('offline-contract-session');
    expect(result.verificationResult?.exitStatus).toBe(0);
    expect(runProcess).toHaveBeenNthCalledWith(2, options.verificationCommand, '/disposable', 30000, undefined);
    expect(result.trace.some((event) => event.kind === 'workflow.step.finished')).toBe(true);
  });

  it.each(['failed', 'cancelled', 'incomplete', 'waiting'])('does not verify or succeed after a %s Tirion outcome', async (status) => {
    vi.mocked(runProcess).mockResolvedValue(processResult(JSON.stringify({ ...aggregate, outcome: { status } })));
    const result = await runRepairWorkflow('Repair', options);
    expect(result.status).toBe('failed');
    expect(result.steps.find((step) => step.nodeId === 'repair')?.status).toBe('failed');
    expect(result.verificationResult).toBeNull();
    expect(runProcess).toHaveBeenCalledTimes(1);
  });

  it('fails the Omega verification node on a regression failure', async () => {
    vi.mocked(runProcess).mockResolvedValueOnce(processResult(JSON.stringify(aggregate)))
      .mockResolvedValueOnce(processResult('1 failed', 1));
    const result = await runRepairWorkflow('Repair', options);
    expect(result.status).toBe('failed');
    expect(result.steps.find((step) => step.nodeId === 'verify')?.status).toBe('failed');
    expect(result.verificationResult?.exitStatus).toBe(1);
  });

  it('preserves cancellation and does not run the verifier', async () => {
    vi.mocked(runProcess).mockResolvedValue({ ...processResult(JSON.stringify(aggregate)), cancelled: true });
    const result = await runRepairWorkflow('Repair', options);
    expect(result.status).toBe('failed');
    expect(result.repairResult?.success).toBe(false);
    expect(result.verificationResult).toBeNull();
  });
});
