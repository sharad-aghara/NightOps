import { readFile, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runProcess, processSucceeded } from './process';

export const AUTHORIZATION_FILE = '.nightops-authorization.json';

export function workspacePermissions(allowedFiles: string[], provider?: string, credentialEnv?: string): string {
  const permissions = '[permissions]\nallow = ' + JSON.stringify([
    'Read(src/**)', 'Search(src/**)', ...allowedFiles.map((file) => `Edit(${file})`),
  ]) + '\ndeny = ["Bash(*)"]\n';
  // A Shared provider definition REPLACES the complete User profile in this CLI.
  // Do not shadow stored authentication merely to change retry defaults.
  if (!credentialEnv) return permissions;
  if (!provider) throw new Error('Credential binding requires a provider');
  const retryPolicy = `\n[provider_profiles.${JSON.stringify(provider)}]\n` +
    'request_max_retries = 0\nstream_reconnect_max_retries_without_progress = 0\n' +
    'stream_connect_failure_retry_window_ms = 0\ncapacity_retry_window_ms = 0\n';
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(credentialEnv)) throw new Error('Invalid credential environment binding');
  return permissions + retryPolicy +
    `authentication = { primary = { source = "environment", name = ${JSON.stringify(credentialEnv)} } }\n`;
}

export async function authorizeWorkspace(workspace: string) {
  const root = await realpath(workspace);
  if (!(await lstat(path.join(root, '.git'))).isFile()) {
    throw new Error('Repair requires a disposable linked Git worktree, not the primary checkout');
  }
  const git = await runProcess(['git', 'rev-parse', '--show-toplevel'], root, 5000);
  if (!processSucceeded(git) || await realpath(git.stdout.trim()) !== root) {
    throw new Error('Workspace must be the linked worktree root');
  }
  const manifest = JSON.parse(await readFile(path.join(root, AUTHORIZATION_FILE), 'utf8'));
  if (manifest.workspace !== root || manifest.disposable !== true ||
      !Array.isArray(manifest.allowedFiles) || !manifest.allowedFiles.length) {
    throw new Error('Explicit disposable workspace authorization is required');
  }
  const allowedFiles: string[] = manifest.allowedFiles;
  for (const file of allowedFiles) {
    // NOPS-006B adds one explicit application namespace; the NOPS-006A default remains unchanged.
    const applicationSource = manifest.applicationRoot === 'demo/order-service' &&
      typeof file === 'string' && /^demo\/order-service\/src\/main\/java\/.+\.java$/.test(file);
    if (typeof file !== 'string' || (!file.startsWith('src/') && !applicationSource) ||
        /(?:^|\/)\.|(?:test|spec)|\\/i.test(file) || path.normalize(file) !== file) {
      throw new Error('Only explicitly authorized source files may change; tests are protected');
    }
    const target = path.join(root, file);
    if (await realpath(target) !== target || !(await lstat(target)).isFile()) {
      throw new Error('Authorized files must be regular files without symlink traversal');
    }
  }
  const permissions = await readFile(path.join(root, 'tirion-settings.toml'), 'utf8');
  if (permissions !== workspacePermissions(allowedFiles, manifest.provider, manifest.credentialEnv)) {
    throw new Error('Disposable worktree must have the exact restrictive NightOps permissions');
  }
  return { root, allowedFiles };
}

export async function snapshotWorkspace(root: string): Promise<Record<string, string>> {
  const listing = await runProcess(['git', 'ls-files', '-z', '--cached', '--others'], root, 5000);
  if (!processSucceeded(listing)) throw new Error('Cannot inventory workspace');
  const snapshot: Record<string, string> = {};
  for (const file of new Set(listing.stdout.split('\0').filter(Boolean))) {
    try {
      const target = path.join(root, file);
      const stat = await lstat(target);
      if (!stat.isFile() || await realpath(target) !== target) {
        throw new Error(`Non-regular workspace file: ${file}`);
      }
      snapshot[file] = createHash('sha256').update(await readFile(target)).digest('hex') + ':' + stat.mode;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') snapshot[file] = 'MISSING';
      else throw error;
    }
  }
  return snapshot;
}

export function unauthorizedChanges(before: Record<string, string>, after: Record<string, string>, allowed: string[]) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((file) => before[file] !== after[file] && !allowed.includes(file));
}
