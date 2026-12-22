import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { processSucceeded, redact, runProcess, type ProcessResult } from '../execution/process';

export interface DockerLabOptions {
  incidentId: string;
  sourceRevision: string;
  workspacePath: string;
  evidenceDirectory: string;
  orders: number;
  itemsPerOrder: number;
  readinessTimeoutMs: number;
}

/** Own-project operations only. Generated files live outside the pinned source tree. */
export class DockerLaboratory {
  readonly project: string;
  readonly composeFile: string;
  readonly commands: ProcessResult[] = [];
  readonly checks: Array<{ at: string; check: string; result: unknown }> = [];
  private readonly password = randomUUID();
  private constructor(readonly options: DockerLabOptions, readonly artifactDirectory: string) {
    this.project = `nops-${options.incidentId}-${randomUUID().slice(0, 8)}`;
    this.composeFile = path.join(artifactDirectory, 'compose.json');
  }

  static async create(options: DockerLabOptions): Promise<DockerLaboratory> {
    if (!/^inc-[a-f0-9-]{36}$/.test(options.incidentId)) throw new Error('Invalid incident ID');
    if (!/^[a-f0-9]{40}$/.test(options.sourceRevision)) throw new Error('Exact source revision is required');
    for (const [label, value, maximum] of [
      ['orders', options.orders, 2000], ['itemsPerOrder', options.itemsPerOrder, 20],
      ['readinessTimeoutMs', options.readinessTimeoutMs, 300_000],
    ] as const) {
      if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new Error(`Invalid ${label}`);
    }
    const source = await realpath(options.workspacePath);
    let ancestor = path.resolve(options.evidenceDirectory);
    const missing: string[] = [];
    for (;;) {
      try { ancestor = path.join(await realpath(ancestor), ...missing); break; }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        missing.unshift(path.basename(ancestor));
        ancestor = path.dirname(ancestor);
      }
    }
    if (ancestor === source || ancestor.startsWith(source + path.sep)) throw new Error('Evidence must be outside the source worktree');
    await mkdir(ancestor, { recursive: true });
    const root = await realpath(ancestor);
    if (root === source || root.startsWith(source + path.sep)) throw new Error('Evidence must be outside the source worktree');
    const lab = new DockerLaboratory({ ...options }, await mkdtemp(path.join(root, `${options.incidentId}-`)));
    const prometheusFile = path.join(lab.artifactDirectory, 'prometheus.json');
    await writeFile(prometheusFile, JSON.stringify({
      global: { scrape_interval: '5s' },
      scrape_configs: [{ job_name: 'order-service', metrics_path: '/actuator/prometheus', static_configs: [{ targets: ['order-service:8080'] }] }],
    }, null, 2));
    await writeFile(lab.composeFile, JSON.stringify({
      services: {
        postgres: {
          image: 'postgres:15-alpine',
          environment: { POSTGRES_DB: 'orders_db', POSTGRES_USER: 'postgres', POSTGRES_PASSWORD: lab.password },
          volumes: ['pgdata:/var/lib/postgresql/data'],
          healthcheck: { test: ['CMD-SHELL', 'pg_isready -U postgres -d orders_db'], interval: '2s', timeout: '5s', retries: 30 },
        },
        'order-service': {
          build: { context: path.join(source, 'demo/order-service'), labels: { 'org.opencontainers.image.revision': options.sourceRevision } },
          ports: ['127.0.0.1::8080'],
          environment: { DB_HOST: 'postgres', DB_PORT: '5432', DB_NAME: 'orders_db', DB_USER: 'postgres', DB_PASSWORD: lab.password },
          depends_on: { postgres: { condition: 'service_healthy' } },
          // The demo JRE image does not supply curl. Readiness is checked through the bound actuator URL.
        },
        prometheus: {
          image: 'prom/prometheus:v2.49.0', ports: ['127.0.0.1::9090'],
          volumes: [`${prometheusFile}:/etc/prometheus/prometheus.yml:ro`, 'prometheus_data:/prometheus'],
          command: ['--config.file=/etc/prometheus/prometheus.yml', '--storage.tsdb.path=/prometheus'],
        },
      },
      volumes: { pgdata: {}, prometheus_data: {} },
      networks: { default: {} },
    }, null, 2), { mode: 0o600 });
    return lab;
  }

  compose(...args: string[]): string[] { return ['docker', 'compose', '-p', this.project, '-f', this.composeFile, ...args]; }

  private clean(text: string): string { return redact(text.split(this.password).join('[REDACTED]')); }
  private async record(): Promise<void> {
    await writeFile(path.join(this.artifactDirectory, 'commands.json'), this.clean(JSON.stringify({ commands: this.commands, checks: this.checks }, null, 2)));
  }
  private async command(command: string[], timeoutMs = 30_000): Promise<string> {
    const result = await runProcess(command, this.artifactDirectory, timeoutMs);
    this.commands.push(JSON.parse(this.clean(JSON.stringify(result))) as ProcessResult);
    await this.record();
    if (!processSucceeded(result)) throw new Error(`Laboratory command failed: ${this.clean(result.stderr || result.error || command.join(' '))}`);
    return result.stdout.trim();
  }

  private async poll(label: string, check: (remaining: number) => Promise<boolean>): Promise<void> {
    const deadline = Date.now() + this.options.readinessTimeoutMs;
    let last = 'not ready';
    do {
      try { if (await check(Math.max(1, deadline - Date.now()))) return; }
      catch (error) { last = this.clean(String(error)); }
      if (Date.now() >= deadline) break;
      await delay(Math.min(250, deadline - Date.now()));
    } while (Date.now() < deadline);
    throw new Error(`${label} readiness timed out: ${last}`);
  }

  private async json(url: string, timeout: number): Promise<Record<string, any>> {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(Math.max(1, Math.min(timeout, 3000))) });
    const reader = response.body?.getReader();
    let text = '';
    try {
      if (!response.ok || !reader) throw new Error(`HTTP ${response.status} at ${url}`);
      let bytes = 0;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.length;
        if (bytes > 256 * 1024) throw new Error('Readiness response exceeded 256 KiB');
        text += Buffer.from(part.value).toString('utf8');
      }
      const value = JSON.parse(text) as Record<string, any>;
      this.checks.push({ at: new Date().toISOString(), check: url, result: value });
      await this.record();
      return value;
    } finally { await reader?.cancel().catch(() => {}); }
  }

  async waitForScrapeAfter(prometheusUrl: string, after: number): Promise<void> {
    await this.poll('Prometheus order-service target', async (remaining) => {
      const body = await this.json(`${prometheusUrl}/api/v1/targets?state=active`, remaining);
      const targets = body.data?.activeTargets;
      if (body.status !== 'success' || !Array.isArray(targets)) throw new Error('Invalid Prometheus targets response');
      const matching = targets.filter(target => target.labels?.job === 'order-service');
      return matching.length === 1 && matching[0].health === 'up' && matching[0].lastError === '' &&
        Date.parse(matching[0].lastScrape) > after;
    });
  }

  async start(): Promise<{ applicationUrl: string; prometheusUrl: string; seed: { requested: { orders: number; items: number }; actual: { orders: number; items: number } } }> {
    // Include stopped containers and old resources: never attach to an existing project.
    for (const command of [
      ['docker', 'ps', '-aq', '--filter', `label=com.docker.compose.project=${this.project}`],
      ['docker', 'volume', 'ls', '-q', '--filter', `label=com.docker.compose.project=${this.project}`],
      ['docker', 'network', 'ls', '-q', '--filter', `label=com.docker.compose.project=${this.project}`],
      ['docker', 'volume', 'ls', '-q', '--filter', `name=^${this.project}_`],
      ['docker', 'network', 'ls', '-q', '--filter', `name=^${this.project}_`],
    ]) {
      if (await this.command(command)) throw new Error('Laboratory project already has resources; refusing reuse');
    }
    await this.command(this.compose('up', '-d', '--build'), 300_000);
    const container = await this.command(this.compose('ps', '-q', 'postgres'));
    if (!/^[a-f0-9]{12,64}$/.test(container)) throw new Error('Expected one isolated PostgreSQL container');
    await this.poll('PostgreSQL health', async (remaining) =>
      await this.command(['docker', 'inspect', '--format', '{{.State.Health.Status}}', container], Math.min(5000, remaining)) === 'healthy');
    const port = async (service: string, internal: string) => {
      const binding = await this.command(this.compose('port', service, internal));
      const match = /^127\.0\.0\.1:(\d+)$/.exec(binding);
      if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535) throw new Error('Expected a dynamic loopback port');
      return `http://${binding}`;
    };
    const applicationUrl = await port('order-service', '8080');
    const prometheusUrl = await port('prometheus', '9090');
    await this.poll('Application actuator health', async (remaining) =>
      (await this.json(`${applicationUrl}/actuator/health`, remaining)).status === 'UP');
    const { orders, itemsPerOrder } = this.options;
    const sql = `BEGIN; TRUNCATE TABLE order_items, orders RESTART IDENTITY;
INSERT INTO orders (customer_name) SELECT 'Customer ' || n FROM generate_series(1, ${orders}) AS n;
INSERT INTO order_items (product_name, order_id) SELECT 'Product ' || n, o.id FROM orders o CROSS JOIN generate_series(1, ${itemsPerOrder}) AS n;
COMMIT; SELECT (SELECT count(*) FROM orders)::text || ',' || (SELECT count(*) FROM order_items)::text;`;
    const counts = await this.command(this.compose('exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'orders_db', '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql));
    const match = /(?:^|\n)(\d+),(\d+)\s*$/.exec(counts);
    const seed = {
      requested: { orders, items: orders * itemsPerOrder },
      actual: { orders: match ? Number(match[1]) : -1, items: match ? Number(match[2]) : -1 },
    };
    this.checks.push({ at: new Date().toISOString(), check: 'seed row counts', result: seed });
    await this.record();
    if (seed.actual.orders !== seed.requested.orders || seed.actual.items !== seed.requested.items) throw new Error('Isolated seed row counts did not match request');
    await this.waitForScrapeAfter(prometheusUrl, 0);
    return { applicationUrl, prometheusUrl, seed };
  }
}
