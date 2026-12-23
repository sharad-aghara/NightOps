import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DurableWorkflowEngine, type WorkflowState } from './durable-engine';
import { NOPS005WorkflowEngine } from './nops005-engine';
import { GitHubAdapter } from '../adapters/github';
import { SonarQubeAdapter } from '../adapters/sonarqube';

let directory: string;
beforeEach(async () => { directory = await mkdtemp(path.join(os.tmpdir(), 'legacy-recovery-offline-')); });
afterEach(async () => { vi.restoreAllMocks(); await rm(directory, { recursive: true, force: true }); });

describe('OFFLINE legacy checkpoint state machine', () => {
  it('persists all six stages and replaces an unrelated run identity', async () => {
    const file = path.join(directory, 'checkpoint.json');
    const engine = new DurableWorkflowEngine(file);
    expect(engine.loadState()).toBeNull();
    const saved = vi.spyOn(engine, 'saveState');
    const result = await engine.executeWorkflow('offline-one');
    expect(result).toMatchObject({ runId: 'offline-one', stage: 'REPORT', status: 'COMPLETED' });
    expect(saved).toHaveBeenCalledTimes(6);
    expect(Object.keys(result.data)).toEqual(['detectTime', 'investigateTime', 'reproduceTime', 'repairTime', 'verifyTime', 'reportTime']);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(result);
    expect((await engine.executeWorkflow('offline-two')).runId).toBe('offline-two');
  });
  it.each(['INVESTIGATE', 'REPRODUCE', 'REPAIR', 'VERIFY', 'REPORT'] as const)('resumes from %s without repeating detection', async stage => {
    const file = path.join(directory, 'checkpoint.json');
    const state: WorkflowState = { runId: 'offline-resume', stage, status: 'IN_PROGRESS', data: { detectTime: 'preserved-before-interruption' }, updatedAt: 'old' };
    await writeFile(file, JSON.stringify(state));
    const result = await new DurableWorkflowEngine(file).executeWorkflow(state.runId);
    expect(result.stage).toBe('REPORT');
    expect(result.data.detectTime).toBe('preserved-before-interruption');
    expect(result.updatedAt).not.toBe('old');
    expect(result.data.reportTime).toBeTruthy();
  });
  it('propagates malformed checkpoints and failed persistence', async () => {
    const file = path.join(directory, 'checkpoint.json');
    await writeFile(file, 'not-json');
    const engine = new DurableWorkflowEngine(file);
    await expect(engine.executeWorkflow('offline')).rejects.toThrow();
    await rm(file);
    vi.spyOn(fs, 'writeFileSync').mockImplementation(() => { throw new Error('offline disk full'); });
    await expect(engine.executeWorkflow('offline')).rejects.toThrow('offline disk full');
  });
  it('uses its existing default checkpoint filename', () => {
    const exists = vi.spyOn(fs, 'existsSync').mockReturnValue(false);
    expect(new DurableWorkflowEngine().loadState()).toBeNull();
    expect(exists).toHaveBeenCalledWith('./workflow-checkpoint.json');
  });
});

describe('OFFLINE legacy publish/gate retry orchestration', () => {
  const pr = { branchName: 'offline', commitSha: 'offline-sha', isExisting: false };
  const gate = (status: 'PASSED' | 'FAILED') => ({ status, projectKey: 'offline', commitSha: pr.commitSha, conditions: [] });
  function doubles() {
    return { publish: vi.spyOn(GitHubAdapter.prototype, 'createOrGetPullRequest').mockResolvedValue(pr),
      check: vi.spyOn(SonarQubeAdapter.prototype, 'checkQualityGate').mockResolvedValue(gate('PASSED')) };
  }
  it('publishes once and passes the candidate revision to the configured gate', async () => {
    const { publish, check } = doubles();
    const result = await new NOPS005WorkflowEngine().runWorkflow('offline');
    expect(result).toMatchObject({ retryCount: 0, finalDisposition: 'VERIFIED_CANDIDATE', prResult: pr });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledExactlyOnceWith('sharad-aghara-NightOps', 'offline-sha');
  });
  it('retries a failed gate then returns the actual retry count', async () => {
    const { publish, check } = doubles();
    check.mockResolvedValueOnce(gate('FAILED'));
    const result = await new NOPS005WorkflowEngine(path.join(directory, 'state.json')).runWorkflow('offline', 2);
    expect(result.retryCount).toBe(1);
    expect(publish).toHaveBeenCalledTimes(2);
  });
  it('escalates after a finite failed gate budget', async () => {
    const { publish, check } = doubles();
    check.mockResolvedValue(gate('FAILED'));
    await expect(new NOPS005WorkflowEngine().runWorkflow('offline', 2)).rejects.toThrow('failed after 2');
    expect(publish).toHaveBeenCalledTimes(2);
  });
  it('does not publish with zero attempts and propagates adapter errors', async () => {
    const { publish } = doubles();
    await expect(new NOPS005WorkflowEngine().runWorkflow('offline', 0)).rejects.toThrow('failed after 0');
    expect(publish).not.toHaveBeenCalled();
    publish.mockRejectedValue(new Error('offline publication failed'));
    await expect(new NOPS005WorkflowEngine().runWorkflow('offline')).rejects.toThrow('offline publication failed');
  });
});
