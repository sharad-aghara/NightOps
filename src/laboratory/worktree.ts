import { mkdir, writeFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { incidentSchema, type IncidentRecord } from '../incidents/types';
import { APPLICATION_ROOT } from '../agents/detective';
import { AUTHORIZATION_FILE, authorizeWorkspace, workspacePermissions } from '../execution/workspace';
import { processSucceeded, runProcess } from '../execution/process';

export async function createIncidentWorkspace(incident: IncidentRecord, repository: string, workspaceRoot: string) {
  incidentSchema.parse(incident);
  const sourceRepository = await realpath(repository);
  const root = path.resolve(workspaceRoot);
  if (!root.startsWith(sourceRepository + path.sep + '.nightops-runs' + path.sep)) {
    throw new Error('Incident worktrees must be inside the authorized .nightops-runs directory');
  }
  const git = async (arguments_: string[], cwd = sourceRepository) => {
    const result = await runProcess(['git', ...arguments_], cwd, 15000);
    if (!processSucceeded(result)) throw new Error(`Worktree Git command failed: ${result.stderr || result.error}`);
    return result.stdout.trim();
  };
  const revision = await git(['rev-parse', '--verify', `${incident.sourceRevision}^{commit}`]);
  if (revision !== incident.sourceRevision) throw new Error('Incident SHA mismatch');
  await mkdir(path.dirname(root), { recursive: true });
  if (await realpath(path.dirname(root)) !== path.dirname(root)) throw new Error('Worktree parent must not traverse symlinks');
  await git(['worktree', 'add', '--detach', root, revision]);
  if (await git(['rev-parse', 'HEAD'], root) !== revision) throw new Error('Worktree not pinned to incident SHA');
  const allowedFiles = (await git(['ls-tree', '-r', '--name-only', revision, '--', `${APPLICATION_ROOT}/src/main/java`]))
    .split('\n').filter((file) => file.endsWith('.java') && !/(?:test|spec)/i.test(file));
  if (!allowedFiles.length) throw new Error('Incident commit contains no authorized application sources');
  const authorization = { workspace: await realpath(root), disposable: true,
    applicationRoot: APPLICATION_ROOT, allowedFiles, provider: 'google', incidentId: incident.incidentId, sourceRevision: revision };
  await writeFile(path.join(root, AUTHORIZATION_FILE), JSON.stringify(authorization, null, 2));
  await writeFile(path.join(root, 'tirion-settings.toml'), workspacePermissions(allowedFiles, 'google'));
  await authorizeWorkspace(root);
  return { workspacePath: root, commitSha: revision, allowedFiles };
}
