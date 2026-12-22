import { describe, it, expect } from 'vitest';
import { runRepairWorkflow } from '../workflows/repair';
import * as fs from 'fs';
import * as cp from 'child_process';

describe('NOPS-006A Genuine Omega-Tirion Integration & Repair', () => {
  it('should create a defective worktree, fail verification, repair via Omega-Tirion, and pass verification', async () => {
    const worktreePath = './test-repair-workspace-nops006';
    
    // Cleanup if exists
    if (fs.existsSync(worktreePath)) {
      cp.execSync(`rm -rf ${worktreePath}`);
    }
    fs.mkdirSync(worktreePath, { recursive: true });

    // Setup defective fixture in worktree
    const fixtureDir = `${worktreePath}/src/fixtures`;
    fs.mkdirSync(fixtureDir, { recursive: true });
    fs.writeFileSync(`${fixtureDir}/defective.js`, `export function add(a, b) { return a - b; } // Bug: subtracts instead of adding`);
    fs.writeFileSync(`${fixtureDir}/defective.test.js`, `import { expect, test } from 'vitest';
import { add } from './defective.js';

test('add function should add correctly', () => {
  expect(add(1, 2)).toBe(3);
});`);

    // Verify test fails before repair
    let testFailedBefore = false;
    try {
      cp.execSync(`npx vitest run ${fixtureDir}/defective.test.js`, { encoding: 'utf8' });
    } catch (err) {
      testFailedBefore = true;
    }
    expect(testFailedBefore).toBe(true);

    // Run Omega repair workflow
    const workflowResult = await runRepairWorkflow(
      `Fix the bug in ${fixtureDir}/defective.js where add function subtracts instead of adding`,
      `npx vitest run ${fixtureDir}/defective.test.js`
    );

    expect(workflowResult).toBeDefined();
    expect(workflowResult.status).toBe('succeeded');

    // Verify test passes after repair
    const verifyOutput = cp.execSync(`npx vitest run ${fixtureDir}/defective.test.js`, { encoding: 'utf8' });
    expect(verifyOutput).toContain('1 passed');

    // Capture git diff / evidence
    console.log('Workflow Result:', JSON.stringify(workflowResult, null, 2));

    // Cleanup
    cp.execSync(`rm -rf ${worktreePath}`);
  }, 30000);
});
