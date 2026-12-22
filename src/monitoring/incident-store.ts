import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { redact } from '../execution/process';
import { incidentSchema, observationSchema, type IncidentRecord, type MetricObservation } from '../incidents/types';

export type WorkflowStatus = 'pending' | 'dispatching' | 'succeeded' | 'failed';
export interface StoredIncident {
  record: IncidentRecord;
  recordPath: string;
  workflow: { status: WorkflowStatus; updatedAt: string; error: string | null };
  resolvedAt: string | null;
}
interface StateRow { breaches: number; last_sample: string | null; active_id: string | null; observations: string }
interface IncidentRow { record: string; record_path: string; status: WorkflowStatus; updated_at: string; error: string | null; resolved_at: string | null }
export interface DetectionRule {
  threshold: number;
  consecutiveBreaches: number;
  sourceRevision: string;
  revisionProvenance: IncidentRecord['revisionProvenance'];
  minSamples: number;
  windowSeconds: number;
  maxSampleAgeSeconds: number;
}

/** SQLite is authoritative; JSON evidence and workflow sidecars are durable exports. */
export class IncidentStore {
  private readonly db: DatabaseSync;
  private readonly evidenceDirectory: string;
  constructor(statePath: string, evidenceDirectory: string) {
    if (!statePath.trim() || statePath === ':memory:' || !evidenceDirectory.trim()) throw new Error('Durable state and evidence paths are required');
    fs.mkdirSync(path.dirname(path.resolve(statePath)), { recursive: true });
    this.evidenceDirectory = path.resolve(evidenceDirectory);
    fs.mkdirSync(this.evidenceDirectory, { recursive: true });
    this.db = new DatabaseSync(path.resolve(statePath));
    this.db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS sentinel_state (
        fingerprint TEXT PRIMARY KEY, breaches INTEGER NOT NULL DEFAULT 0, last_sample TEXT,
        active_id TEXT, observations TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TABLE IF NOT EXISTS sentinel_incidents (
        incident_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, record TEXT NOT NULL,
        record_path TEXT NOT NULL UNIQUE, status TEXT NOT NULL CHECK(status IN ('pending','dispatching','succeeded','failed')),
        updated_at TEXT NOT NULL, error TEXT, resolved_at TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS sentinel_one_active_incident
        ON sentinel_incidents(fingerprint) WHERE resolved_at IS NULL;`);
  }

  static fingerprint(rule: DetectionRule): string {
    return createHash('sha256').update(JSON.stringify({
      application: 'order-service', endpoint: '/api/orders', metric: 'mean-http-latency-seconds',
      threshold: rule.threshold, consecutiveBreaches: rule.consecutiveBreaches,
      sourceRevision: rule.sourceRevision, revisionProvenance: rule.revisionProvenance,
      minSamples: rule.minSamples, windowSeconds: rule.windowSeconds, maxSampleAgeSeconds: rule.maxSampleAgeSeconds,
    })).digest('hex');
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = operation(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  resetInvalid(fingerprint: string): void {
    this.db.prepare('UPDATE sentinel_state SET breaches = 0, observations = ? WHERE fingerprint = ?').run('[]', fingerprint);
  }

  observe(rule: DetectionRule, input: MetricObservation): StoredIncident | null {
    const fingerprint = IncidentStore.fingerprint(rule);
    let observation: MetricObservation;
    try {
      observation = observationSchema.parse(input);
      if (observation.threshold !== rule.threshold) throw new Error('Observation threshold does not match detection rule');
      if (observation.sampleCount < rule.minSamples) throw new Error('Observation sample count is below detection rule minimum');
    } catch (error) {
      this.resetInvalid(fingerprint);
      throw error;
    }
    let recoveredId: string | null = null;
    const detected = this.transaction(() => {
      this.db.prepare('INSERT OR IGNORE INTO sentinel_state(fingerprint) VALUES (?)').run(fingerprint);
      const state = this.db.prepare('SELECT * FROM sentinel_state WHERE fingerprint = ?').get(fingerprint) as unknown as StateRow;
      // Source timestamps, not polling/evaluation timestamps, define distinct observations.
      if (state.last_sample && observation.sampleTimestamp <= state.last_sample) return null;
      const update = this.db.prepare('UPDATE sentinel_state SET breaches = ?, last_sample = ?, active_id = ?, observations = ? WHERE fingerprint = ?');
      if (observation.value <= rule.threshold) {
        if (state.active_id) {
          this.db.prepare('UPDATE sentinel_incidents SET resolved_at = ? WHERE incident_id = ?').run(observation.evaluatedAt, state.active_id);
          recoveredId = state.active_id;
        }
        update.run(0, observation.sampleTimestamp, null, '[]', fingerprint);
        return null;
      }
      if (state.active_id) {
        update.run(0, observation.sampleTimestamp, state.active_id, '[]', fingerprint);
        return null;
      }
      const observations = [...JSON.parse(state.observations) as MetricObservation[], observation].slice(-rule.consecutiveBreaches);
      const breaches = state.breaches + 1;
      if (breaches < rule.consecutiveBreaches) {
        update.run(breaches, observation.sampleTimestamp, null, JSON.stringify(observations), fingerprint);
        return null;
      }
      const record = incidentSchema.parse({
        schemaVersion: 1, incidentId: `inc-${randomUUID()}`, fingerprint,
        detectionTimestamp: observation.evaluatedAt, application: 'order-service', affectedEndpoint: '/api/orders',
        sourceRevision: rule.sourceRevision, revisionProvenance: rule.revisionProvenance, observedMetrics: observations,
      });
      const recordPath = path.join(this.evidenceDirectory, `${record.incidentId}.json`);
      this.db.prepare(`INSERT INTO sentinel_incidents(incident_id, fingerprint, record, record_path, status, updated_at)
        VALUES (?, ?, ?, ?, 'pending', ?)`).run(record.incidentId, fingerprint, JSON.stringify(record), recordPath, observation.evaluatedAt);
      update.run(0, observation.sampleTimestamp, record.incidentId, '[]', fingerprint);
      return this.get(record.incidentId);
    });
    if (recoveredId) this.exportEvidence(recoveredId);
    return detected;
  }

  get(incidentId: string): StoredIncident {
    const row = this.db.prepare('SELECT * FROM sentinel_incidents WHERE incident_id = ?').get(incidentId) as unknown as IncidentRow | undefined;
    if (!row) throw new Error(`Unknown incident ${incidentId}`);
    return {
      record: incidentSchema.parse(JSON.parse(row.record)), recordPath: row.record_path,
      workflow: { status: row.status, updatedAt: row.updated_at, error: row.error }, resolvedAt: row.resolved_at,
    };
  }
  list(): StoredIncident[] {
    const rows = this.db.prepare('SELECT incident_id FROM sentinel_incidents ORDER BY rowid').all() as Array<{ incident_id: string }>;
    return rows.map(row => this.get(row.incident_id));
  }

  /** At most one process can claim dispatch. A pending/dispatching row is NEVER auto-retried. */
  claim(incidentId: string): boolean {
    return this.transaction(() => this.db.prepare(`UPDATE sentinel_incidents SET status = 'dispatching', updated_at = ?
      WHERE incident_id = ? AND status = 'pending'`).run(new Date().toISOString(), incidentId).changes === 1);
  }

  finish(incidentId: string, status: 'succeeded' | 'failed', error?: unknown): void {
    const message = status === 'succeeded' ? null : redact(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    const result = this.db.prepare(`UPDATE sentinel_incidents SET status = ?, updated_at = ?, error = ?
      WHERE incident_id = ? AND status = 'dispatching'`).run(status, new Date().toISOString(), message, incidentId);
    if (result.changes !== 1) throw new Error(`Incident ${incidentId} was not claimed`);
  }

  private durableJson(filename: string, value: unknown): void {
    const temporary = `${filename}.${randomUUID()}.tmp`;
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try { fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(temporary, filename);
    const directory = fs.openSync(path.dirname(filename), 'r');
    try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
  }

  exportEvidence(incidentId: string): StoredIncident {
    // Serialize exports with status mutations, including other processes using this database.
    return this.transaction(() => {
      const incident = this.get(incidentId);
      // The canonical incident JSON stays compatible with strict incidentSchema consumers.
      this.durableJson(incident.recordPath, incident.record);
      this.durableJson(`${incident.recordPath}.workflow.json`, {
        incidentId, ...incident.workflow, resolvedAt: incident.resolvedAt,
        note: 'Pending or dispatching after interruption requires manual reconciliation; never automatically replay.',
      });
      return incident;
    });
  }

  close(): void { this.db.close(); }
}
