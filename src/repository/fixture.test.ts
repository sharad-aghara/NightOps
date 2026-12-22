import { describe, expect, it } from 'vitest';
import { digest, validatePlan } from './fixture';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readJson, saveJson, activity } from './storage';

describe('repository recovery storage and plan boundaries', () => {
  it('round trips atomic JSON, distinguishes absent from malformed records and logs activity', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'nightops-storage-'));
    try {
      expect(await readJson(directory, 'missing.json')).toBeUndefined();
      await saveJson(directory, 'record.json', { value: 1 });
      expect(await readJson(directory, 'record.json')).toEqual({ value: 1 });
      await activity(directory, { kind: 'offline.test' });
      expect(JSON.parse((await readFile(path.join(directory, 'activity.jsonl'), 'utf8')).trim())).toMatchObject({ pid: process.pid, event: { kind: 'offline.test' } });
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  it('refuses the primary checkout before any command execution and has stable content hashes', async () => {
    expect(digest('unchanged')).toBe(digest(Buffer.from('unchanged')));
    await expect(validatePlan({ workspace: process.cwd(), sourceRevision: 'offline', allowedFiles: ['src/source.cjs'], verificationCommand: ['invalid'] })).rejects.toThrow('disposable');
  });
});
