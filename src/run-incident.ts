import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Sentinel } from './monitoring/sentinel';
import { probeDeployment, readRunningRevision } from './monitoring/deployment';
import { runIncidentWorkflow } from './workflows/incident';
import { redact } from './execution/process';

async function main() {
  const args = process.argv.slice(2);
  if (args.some((argument) => !['--health', '--once'].includes(argument))) throw new Error('Usage: npm run incident -- [--health|--once]');
  const healthOnly = args.includes('--health');
  const repository = process.cwd();
  const directory = path.join(repository, 'artifacts/nops006b');
  const container = process.env.ORDER_SERVICE_CONTAINER ?? 'demo-order-service-1';
  const applicationUrl = process.env.ORDER_SERVICE_URL ?? 'http://localhost:8080';
  const prometheusUrl = process.env.PROMETHEUS_URL ?? 'http://localhost:9090';
  const threshold = Number(process.env.INCIDENT_THRESHOLD_SECONDS ?? 2);
  const minSamples = Number(process.env.INCIDENT_MIN_SAMPLES ?? 20);
  const breaches = Number(process.env.INCIDENT_CONSECUTIVE_BREACHES ?? 3);
  const interval = Number(process.env.INCIDENT_POLL_MS ?? 5000);
  const polls = args.includes('--once') ? 1 : Number(process.env.INCIDENT_POLLS ?? breaches);
  if (!Number.isInteger(polls) || polls < 1 || polls > 12) throw new Error('INCIDENT_POLLS must be an integer from 1 to 12');
  if (!Number.isInteger(interval) || interval < 1 || interval > 60000) throw new Error('INCIDENT_POLL_MS must be an integer from 1 to 60000');
  await mkdir(directory, { recursive: true });
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const save = (name: string, value: unknown) => writeFile(path.join(directory, `${runId}-${name}.json`), redact(JSON.stringify(value, null, 2)));
  const deployment = await probeDeployment({ repository, container, applicationUrl, prometheusUrl });
  await save('deployment', deployment);
  if (!deployment.ready) throw new Error('Deployment revision, Docker health or Prometheus telemetry is unverified; see saved deployment evidence');
  if (healthOnly) { console.log(JSON.stringify({ status: 'healthy', evidenceDirectory: directory })); return; }
  const initial = await readRunningRevision(container, repository);
  const sentinel = new Sentinel({ prometheusUrl, threshold, consecutiveBreaches: breaches, pollIntervalMs: interval,
    sourceRevision: initial.sourceRevision, revisionProvenance: 'image-label', minSamples,
    statePath: path.join(directory, 'state/sentinel.sqlite'), evidenceDirectory: path.join(directory, 'incidents'),
  }, async (record, recordPath) => {
    const result = await runIncidentWorkflow(recordPath, { repository,
      evidenceDirectory: path.join(directory, 'runs', record.incidentId), prometheusUrl, minSamples });
    if (result.status !== 'succeeded') throw new Error(`Incident workflow failed: ${record.incidentId}; see incident-workflow.json`);
    console.log(JSON.stringify({ incidentId: record.incidentId, disposition: result.disposition }));
  });
  let dispatched = 0;
  try {
    for (let poll = 0; poll < polls; poll++) {
      const current = await readRunningRevision(container, repository);
      if (current.sourceRevision !== initial.sourceRevision || current.imageId !== initial.imageId) throw new Error('Deployment changed during incident detection');
      if (await sentinel.checkOnce()) { dispatched++; break; }
      if (poll + 1 < polls) await delay(interval);
    }
    await save('sentinel', { dispatched, records: sentinel.listIncidents(), polls, threshold, minSamples });
    console.log(JSON.stringify({ status: dispatched ? 'candidate-produced-not-audited' : 'no-new-incident', dispatched, evidenceDirectory: directory }));
  } catch (error) {
    await save('failure', { error: String(error), records: sentinel.listIncidents() });
    throw error;
  } finally { sentinel.close(); }
}

main().catch((error: unknown) => { console.error(redact(String(error))); process.exitCode = 1; });
