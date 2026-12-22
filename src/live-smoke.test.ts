import { describe, it, expect } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runLiveModelSmoke } from './live-model';
import { redact } from './execution/process';

describe('Omega live model invocation (explicit live suite only)', () => {
  it('completes an actual agent/model step and returns the expected response', async () => {
    const evidence = await runLiveModelSmoke();
    const directory = path.resolve(process.env.NIGHTOPS_EVIDENCE_DIR ?? 'artifacts/nops006a/live');
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'omega-live.json'), redact(JSON.stringify(evidence, null, 2)));
    expect(evidence.result.status).toBe('succeeded');
    const modelSteps = evidence.result.steps.filter((step) => step.kind === 'agent');
    expect(modelSteps).toHaveLength(1);
    expect(modelSteps[0].status).toBe('succeeded');
    expect(modelSteps[0].runtimeRunId).toBeTruthy();
    expect(evidence.completed).toBe(true);
    console.log(JSON.stringify({
      provider: evidence.provider, model: evidence.model,
      runId: evidence.result.id, usage: evidence.usage, evidenceDirectory: directory,
    }));
  }, Number(process.env.LIVE_TIMEOUT_MS ?? 60000) + 10000);
});
