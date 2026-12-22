import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { AUTHORIZATION_FILE, authorizeWorkspace, snapshotWorkspace, unauthorizedChanges, workspacePermissions } from './workspace';
import { runProcess, processSucceeded } from './process';

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true });
});

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'nightops-offline-'));
  directories.push(root);
  const repository = path.join(root, 'repository');
  const workspace = path.join(root, 'worktree');
  await mkdir(repository);
  const git = async (args: string[]) => {
    const result = await runProcess(['git', ...args], repository, 5000);
    if (!processSucceeded(result)) throw new Error(result.stderr);
  };
  await git(['init']);
  await git(['-c', 'user.name=NightOps test', '-c', 'user.email=test@example.invalid',
    'commit', '--allow-empty', '-m', 'test baseline']);
  await git(['worktree', 'add', '--detach', workspace]);
  await mkdir(path.join(workspace, 'src'));
  await writeFile(path.join(workspace, 'src/fixture.js'), 'defect');
  await writeFile(path.join(workspace, 'src/fixture.test.js'), 'protected regression');
  await writeFile(path.join(workspace, AUTHORIZATION_FILE), JSON.stringify({
    workspace, disposable: true, allowedFiles: ['src/fixture.js'],
  }));
  await writeFile(path.join(workspace, 'tirion-settings.toml'), workspacePermissions(['src/fixture.js']));
  return { workspace, repository };
}

describe('disposable worktree authorization and integrity', () => {
  it('accepts a linked worktree and detects source/test changes independently', async () => {
    const { workspace } = await fixture();
    const authorization = await authorizeWorkspace(workspace);
    expect(authorization.allowedFiles).toEqual(['src/fixture.js']);
    const before = await snapshotWorkspace(workspace);
    await writeFile(path.join(workspace, 'src/fixture.js'), 'repair');
    expect(unauthorizedChanges(before, await snapshotWorkspace(workspace), authorization.allowedFiles)).toEqual([]);
    await writeFile(path.join(workspace, 'src/fixture.test.js'), 'tampering');
    expect(unauthorizedChanges(before, await snapshotWorkspace(workspace), authorization.allowedFiles)).toEqual(['src/fixture.test.js']);
  });

  it('detects newly created ignored files rather than hiding unauthorized edits', async () => {
    const { workspace } = await fixture();
    await writeFile(path.join(workspace, '.gitignore'), '*.log\n');
    const before = await snapshotWorkspace(workspace);
    await writeFile(path.join(workspace, 'unauthorized.log'), 'unexpected');
    expect(unauthorizedChanges(before, await snapshotWorkspace(workspace), ['src/fixture.js'])).toEqual(['unauthorized.log']);
  });

  it('refuses the primary checkout', async () => {
    const { repository } = await fixture();
    await expect(authorizeWorkspace(repository)).rejects.toThrow('primary checkout');
  });

  it('refuses altered permissions or authorization for regression tests', async () => {
    const { workspace } = await fixture();
    await writeFile(path.join(workspace, 'tirion-settings.toml'), '[permissions]\nallow = ["Edit(**)"]');
    await expect(authorizeWorkspace(workspace)).rejects.toThrow('exact restrictive');
    await writeFile(path.join(workspace, AUTHORIZATION_FILE), JSON.stringify({
      workspace, disposable: true, allowedFiles: ['src/fixture.test.js'],
    }));
    await expect(authorizeWorkspace(workspace)).rejects.toThrow('tests are protected');
  });

  it('refuses symlink traversal outside the authorized source', async () => {
    const { workspace, repository } = await fixture();
    await writeFile(path.join(repository, 'outside.js'), 'protected');
    await rm(path.join(workspace, 'src/fixture.js'));
    await symlink(path.join(repository, 'outside.js'), path.join(workspace, 'src/fixture.js'));
    await expect(authorizeWorkspace(workspace)).rejects.toThrow('without symlink traversal');
  });
});
