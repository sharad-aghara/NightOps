import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { saveJson as atomicSave } from './shift';
import { redact } from '../execution/process';

export async function saveJson(directory: string, name: string, value: unknown) {
  await atomicSave(path.join(directory, name), value);
}
export async function readJson<T = unknown>(directory: string, name: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(path.join(directory, name), 'utf8')) as T; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
}
export async function activity(directory: string, event: unknown) {
  await appendFile(path.join(directory, 'activity.jsonl'), redact(JSON.stringify({ timestamp: new Date().toISOString(), pid: process.pid, event })) + '\n');
}
