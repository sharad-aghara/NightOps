import { z } from 'zod';
import { commitShaSchema } from '../incidents/types';
import { runProcess, processSucceeded } from '../execution/process';
import { PrometheusClient } from './prometheus-client';

export async function readRunningRevision(container: string, repository: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]+$/.test(container)) throw new Error('Invalid Docker container name');
  const image = await runProcess(['docker', 'inspect', '--format', '{{.Image}}', container], repository, 10000);
  if (!processSucceeded(image) || !/^sha256:[a-f0-9]{64}$/.test(image.stdout.trim())) throw new Error('Running container image is unavailable');
  const label = await runProcess(['docker', 'image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.revision"}}', image.stdout.trim()], repository, 10000);
  if (!processSucceeded(label)) throw new Error('Cannot inspect running image revision label');
  const revision = commitShaSchema.parse(label.stdout.trim());
  const git = await runProcess(['git', 'rev-parse', '--verify', `${revision}^{commit}`], repository, 5000);
  if (!processSucceeded(git) || git.stdout.trim() !== revision) throw new Error('Image revision does not resolve to the exact repository commit');
  return { sourceRevision: revision, imageId: image.stdout.trim(), container, revisionProvenance: 'image-label' as const };
}

export async function probeDeployment(options: { repository: string; container: string; applicationUrl: string; prometheusUrl: string }) {
  const probe = async (operation: () => Promise<unknown>) => {
    try { return { ok: true, value: await operation() }; }
    catch (error) { return { ok: false, error: String(error) }; }
  };
  const readHttp = async (url: string, json: boolean) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' });
    if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).pathname}`);
    return json ? response.json() : response.text();
  };
  const client = new PrometheusClient(options.prometheusUrl);
  const revision = await probe(() => readRunningRevision(options.container, options.repository));
  const docker = await probe(async () => {
    const result = await runProcess(['docker', 'inspect', '--format', '{{json .State}}', options.container], options.repository, 10000);
    if (!processSucceeded(result)) throw new Error('Docker container state unavailable');
    return JSON.parse(result.stdout);
  });
  const application = await probe(async () => {
    const health = await readHttp(new URL('/actuator/health', options.applicationUrl).href, true) as { status?: string };
    if (health.status !== 'UP') throw new Error('Application health is not UP');
    return health;
  });
  const prometheus = await probe(() => readHttp(new URL('/-/ready', options.prometheusUrl).href, false));
  const targets = await probe(() => client.getTargets());
  const metadata = await probe(() => client.getMetadata());
  const up = await probe(() => client.queryMetric('up{job="order-service"}'));
  const dockerState = docker.ok ? docker.value as { Running?: boolean; Health?: { Status?: string } } : null;
  const parsedTargets = z.object({ data: z.object({ activeTargets: z.array(z.object({
    labels: z.record(z.string(), z.string()), health: z.string(), lastError: z.string(),
  })) }) }).safeParse(targets.ok ? targets.value : null);
  const serviceTargets = parsedTargets.success ? parsedTargets.data.data.activeTargets
    .filter((target) => target.labels.job === 'order-service') : [];
  const upData = up.ok ? up.value as { data: { result: Array<{ value: [number, string] }> } } : null;
  const ready = revision.ok && dockerState?.Running === true && dockerState.Health?.Status === 'healthy' &&
    application.ok && prometheus.ok && metadata.ok && serviceTargets.length === 1 &&
    serviceTargets[0].health === 'up' && serviceTargets[0].lastError === '' &&
    upData?.data.result.length === 1 && upData.data.result[0].value[1] === '1';
  return { observedAt: new Date().toISOString(), ready, revision, docker, application, prometheus, targets, metadata, up,
    telemetryValidationError: parsedTargets.success ? null : 'Prometheus target evidence is unavailable or malformed' };
}
