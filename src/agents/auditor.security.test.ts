import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, execSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AuditorAgent } from './auditor';

vi.mock('node:child_process', async original => ({ ...await original<typeof import('node:child_process')>(), execFileSync: vi.fn(), execSync: vi.fn() }));
let directory: string;
beforeEach(async () => { vi.resetAllMocks(); directory = await mkdtemp(path.join(os.tmpdir(), 'maven-security-offline-')); });
afterEach(async () => { vi.unstubAllEnvs(); await rm(directory, { recursive: true, force: true }); });

describe('OFFLINE legacy Auditor Maven execution contract', () => {
  it('pins system Maven and a trusted PATH, preserving workspace, inherited output and Java environment', async () => {
    await writeFile(path.join(directory, 'pom.xml'), '<project/>');
    vi.stubEnv('PATH', '/tmp/attacker-bin');
    vi.stubEnv('JAVA_HOME', '/trusted/java');
    vi.stubEnv('MAVEN_OPTS', '-Xmx256m');
    const result = await new AuditorAgent().auditRepair(directory, 'baseline.json');
    expect(execFileSync).toHaveBeenCalledExactlyOnceWith('/usr/bin/mvn', ['test'], {
      cwd: directory, stdio: 'inherit', shell: false, env: { ...process.env, PATH: '/usr/bin:/bin' },
    });
    expect(execSync).not.toHaveBeenCalled();
    expect(result).toMatchObject({ buildSuccess: true, testsPassed: true, finalDisposition: 'VERIFIED_CANDIDATE' });
    expect(process.env.PATH).toBe('/tmp/attacker-bin');
  });
  it.each(['ENOENT', 'nonzero exit'])('fails closed on %s without searching PATH for Maven', async failure => {
    await writeFile(path.join(directory, 'pom.xml'), '<project/>');
    vi.mocked(execFileSync).mockImplementation(() => { throw new Error(failure); });
    const result = await new AuditorAgent().auditRepair(directory, 'baseline.json');
    expect(result).toMatchObject({ buildSuccess: false, testsPassed: false, finalDisposition: 'FAILED' });
    expect(execFileSync).toHaveBeenCalledTimes(1);
    expect(execSync).not.toHaveBeenCalled();
  });
  it('does not launch Maven for a non-Maven workspace', async () => {
    const result = await new AuditorAgent().auditRepair(directory, 'baseline.json');
    expect(result.unauthorizedModificationsDetected).toBe(false);
    expect(result.finalDisposition).toBe('VERIFIED_CANDIDATE');
    expect(execFileSync).not.toHaveBeenCalled();
  });
});
