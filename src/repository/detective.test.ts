import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProviderFromModel, type ModelProvider } from '@future-agi/omega-core';
import { investigateRegression } from './detective';
import { runProcess } from '../execution/process';

// OFFLINE provider and Git doubles; real Omega execution and disk evidence only.
vi.mock('@future-agi/omega-core', async original => ({
  ...await original<typeof import('@future-agi/omega-core')>(), createProviderFromModel: vi.fn(),
}));
vi.mock('../execution/process', async original => ({
  ...await original<typeof import('../execution/process')>(), runProcess: vi.fn(),
}));
let directory: string;
let evidence: string[];
let requestSchema: unknown;
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'nightops-repository-detective-'));
  await mkdir(path.join(directory, 'src'));
  await writeFile(path.join(directory, 'src/source.cjs'), 'exports.value = 1;');
  evidence = ['src/source.cjs', 'regression'];
  requestSchema = undefined;
  vi.mocked(runProcess).mockResolvedValue({ command: ['offline-git'], exitStatus: 0, stdout: 'offline history', stderr: '', signal: null, timedOut: false, cancelled: false });
  const provider: ModelProvider = { id: 'google:gemini-3.1-flash-lite', supports: ['text'], generate: async request => {
    requestSchema = request.responseFormat;
    return { content: JSON.stringify({ symptoms: ['Offline symptom'], hypotheses: [{ explanation: 'Offline hypothesis', evidence }], recommendedRepair: 'Inspect the source' }), toolCalls: [] };
  } };
  vi.mocked(createProviderFromModel).mockReturnValue(provider as ReturnType<typeof createProviderFromModel>);
});
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });
const investigate = () => investigateRegression({ workspace: directory, sourceRevision: 'offline', allowedFiles: ['src/source.cjs'], protectedHashes: {}, verificationCommand: ['offline'] }, directory);

describe('OFFLINE repository Detective exact evidence contract', () => {
  it('constrains provider evidence to known IDs and accepts exact references', async () => {
    expect((await investigate()).hypotheses[0].evidence).toEqual(evidence);
    expect(JSON.stringify(requestSchema)).toContain('"enum":["regression","history","src/source.cjs"]');
  });
  it.each(['src/source.cjs: exports.value = 1;', 'invented.cjs', 'regression: invented excerpt'])('rejects non-ID citation %s without promoting it to success', async invalid => {
    evidence = [invalid];
    await expect(investigate()).rejects.toThrow();
    expect(JSON.parse(await readFile(path.join(directory, 'detective-failure.json'), 'utf8')).error).toBeTruthy();
    await expect(readFile(path.join(directory, 'detective.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
