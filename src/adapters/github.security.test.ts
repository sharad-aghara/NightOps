import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GitHubAdapter } from './github';

vi.mock('node:child_process', async original => ({ ...await original<typeof import('node:child_process')>(), execFileSync: vi.fn(), execSync: vi.fn() }));
let directory: string;
const options = { incidentId: 'offline-incident', branchName: 'repair/offline', commitMessage: 'Offline fixture', prTitle: 'Offline fixture', prBody: 'Offline fixture' };
beforeEach(async () => {
  vi.resetAllMocks();
  directory = await mkdtemp(path.join(os.tmpdir(), 'github-security-offline-'));
  vi.mocked(execFileSync).mockReturnValue('verified-sha\n');
});
afterEach(async () => { vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(directory, { recursive: true, force: true }); });

describe('OFFLINE legacy GitHub state adapter executable contract', () => {
  it('pins system Git and ignores malicious PATH while preserving other environment variables', async () => {
    vi.stubEnv('PATH', '/tmp/untrusted-bin');
    vi.stubEnv('GIT_AUTHOR_NAME', 'Preserved author');
    const file = path.join(directory, 'state.json');
    const result = await new GitHubAdapter(file).createOrGetPullRequest(options);
    expect(execFileSync).toHaveBeenCalledExactlyOnceWith('/usr/bin/git', ['rev-parse', 'HEAD'], {
      encoding: 'utf-8', shell: false, env: { ...process.env, PATH: '/usr/bin:/bin' },
    });
    expect(execSync).not.toHaveBeenCalled();
    expect(result).toMatchObject({ commitSha: 'verified-sha', branchName: options.branchName, isExisting: false });
    expect(JSON.parse(await readFile(file, 'utf8'))[options.incidentId].commitSha).toBe('verified-sha');
    expect(process.env.PATH).toBe('/tmp/untrusted-bin');
  });
  it('reuses persisted incident data without starting another subprocess', async () => {
    const adapter = new GitHubAdapter(path.join(directory, 'state.json'));
    const first = await adapter.createOrGetPullRequest(options);
    const second = await adapter.createOrGetPullRequest(options);
    expect(second).toEqual({ ...first, isExisting: true });
    expect(execFileSync).toHaveBeenCalledTimes(1);
  });
  it('preserves the legacy fallback on Git failure without invoking a PATH fallback', async () => {
    vi.mocked(execFileSync).mockImplementation(() => { throw new Error('Git unavailable'); });
    const result = await new GitHubAdapter(path.join(directory, 'state.json')).createOrGetPullRequest(options);
    expect(result.commitSha).toBe('mock-commit-sha');
    expect(execFileSync).toHaveBeenCalledTimes(1);
    expect(execSync).not.toHaveBeenCalled();
  });
  it('rejects malformed state rather than overwriting it', async () => {
    const file = path.join(directory, 'state.json');
    await writeFile(file, '{invalid');
    await expect(new GitHubAdapter(file).createOrGetPullRequest(options)).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe('{invalid');
    expect(execFileSync).not.toHaveBeenCalled();
  });
  it('uses the existing default state filename and propagates persistence failures', async () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(false);
    const write = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => { throw new Error('Disk full'); });
    await expect(new GitHubAdapter().createOrGetPullRequest(options)).rejects.toThrow('Disk full');
    expect(write).toHaveBeenCalledWith('./github-state.json', expect.any(String));
  });
});
