import { describe, it, expect } from 'vitest';
import { GitHubAdapter } from './adapters/github';
import { SonarQubeAdapter } from './adapters/sonarqube';
import { NOPS005WorkflowEngine } from './workflows/nops005-engine';
import fs from 'node:fs';

describe('NOPS-005 GitHub, SonarQube & Workflow Integration', () => {
  it('should create PR idempotently and pass quality gate', async () => {
    const ghStatePath = './test-gh-state.json';
    if (fs.existsSync(ghStatePath)) fs.existsSync(ghStatePath) && fs.unlinkSync(ghStatePath);

    const gh = new GitHubAdapter(ghStatePath);
    const pr1 = await gh.createOrGetPullRequest({
      incidentId: 'inc-999',
      branchName: 'repair/inc-999',
      commitMessage: 'fix',
      prTitle: 'Fix',
      prBody: 'body'
    });

    expect(pr1.isExisting).toBe(false);
    expect(pr1.prNumber).toBeDefined();

    // Idempotency check: second call with same incidentId should return existing PR
    const pr2 = await gh.createOrGetPullRequest({
      incidentId: 'inc-999',
      branchName: 'repair/inc-999',
      commitMessage: 'fix',
      prTitle: 'Fix',
      prBody: 'body'
    });

    expect(pr2.isExisting).toBe(true);
    expect(pr2.prNumber).toBe(pr1.prNumber);

    if (fs.existsSync(ghStatePath)) fs.unlinkSync(ghStatePath);
  });

  it('should evaluate SonarQube quality gate successfully', async () => {
    const sq = new SonarQubeAdapter('PASSED');
    const result = await sq.checkQualityGate('sharad-aghara-NightOps', 'abc1234');
    expect(result.status).toBe('PASSED');
    expect(result.conditions.length).toBeGreaterThan(0);
  });

  it('should execute NOPS005 workflow engine end-to-end', async () => {
    const engine = new NOPS005WorkflowEngine('./test-nops005-state.json');
    const result = await engine.runWorkflow('inc-e2e-005');

    expect(result.finalDisposition).toBe('VERIFIED_CANDIDATE');
    expect(result.prResult.prNumber).toBeDefined();
    expect(result.sqResult.status).toBe('PASSED');

    if (fs.existsSync('./test-nops005-state.json')) fs.unlinkSync('./test-nops005-state.json');
    if (fs.existsSync('./nops005-github-state.json')) fs.unlinkSync('./nops005-github-state.json');
  });
});
