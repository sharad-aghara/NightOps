import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

// Execute the actual entry source as CommonJS with explicit OFFLINE adapter,
// console and process doubles. No Tirion subprocess or model can be invoked.
async function entry(options: { imported?: boolean; task?: string; adapterError?: Error; startupError?: Error } = {}) {
  const source = await readFile(path.resolve('src/index.ts'), 'utf8');
  const javascript = stripTypeScriptTypes(source).replace(
    "import { runTirionTask } from './adapters/tirion';",
    "const { runTirionTask } = require('./adapters/tirion');",
  );
  const adapter = vi.fn().mockResolvedValue({ success: true, sessionId: 'offline-session' });
  if (options.adapterError) adapter.mockRejectedValue(options.adapterError);
  const output = { log: vi.fn(), error: vi.fn() };
  if (options.startupError) output.log.mockImplementationOnce(() => { throw options.startupError; });
  const processDouble = { argv: ['node', 'index.ts', ...(options.task ? ['--task', options.task] : [])], exit: vi.fn(), exitCode: undefined as number | undefined };
  const moduleDouble = { exports: {} };
  const requireDouble = Object.assign((name: string) => {
    if (name !== './adapters/tirion') throw new Error(`Unexpected dependency: ${name}`);
    return { runTirionTask: adapter };
  }, { main: options.imported ? {} : moduleDouble });
  // The VM filename deliberately does not masquerade as instrumented src/index.ts.
  runInNewContext(javascript, { require: requireDouble, module: moduleDouble, exports: moduleDouble.exports, process: processDouble, console: output }, { filename: 'offline-index-entry.cjs' });
  await vi.waitFor(() => {
    if (options.imported) expect(adapter).not.toHaveBeenCalled();
    else if (options.startupError) expect(processDouble.exitCode).toBe(1);
    else if (options.adapterError) expect(processDouble.exit).toHaveBeenCalledWith(1);
    else expect(output.log).toHaveBeenCalledTimes(2);
  });
  return { adapter, output, processDouble };
}

describe('OFFLINE CommonJS entry-point promise handling', () => {
  it('preserves default task dispatch and successful output', async () => {
    const { adapter, output, processDouble } = await entry();
    expect(adapter).toHaveBeenCalledExactlyOnceWith('Inspect workspace');
    expect(output.log).toHaveBeenLastCalledWith('Tirion result JSON:', expect.stringContaining('offline-session'));
    expect(output.error).not.toHaveBeenCalled();
    expect(processDouble.exit).not.toHaveBeenCalled();
    expect(processDouble.exitCode).toBeUndefined();
  });
  it('preserves explicit task argument boundaries', async () => {
    const { adapter } = await entry({ task: 'Inspect this offline task' });
    expect(adapter).toHaveBeenCalledExactlyOnceWith('Inspect this offline task');
  });
  it('handles an unexpected main rejection exactly once and sets a nonzero exit code', async () => {
    const failure = new Error('Offline startup failure');
    const { adapter, output, processDouble } = await entry({ startupError: failure });
    expect(adapter).not.toHaveBeenCalled();
    expect(output.error).toHaveBeenCalledExactlyOnceWith('Unexpected execution error:', failure);
    expect(processDouble.exitCode).toBe(1);
    expect(processDouble.exit).not.toHaveBeenCalled();
  });
  it('retains existing adapter error handling without duplicate unexpected-error logging', async () => {
    const failure = new Error('Offline adapter failure');
    const { output, processDouble } = await entry({ adapterError: failure });
    expect(output.error).toHaveBeenCalledExactlyOnceWith('Tirion execution error:', failure);
    expect(processDouble.exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(processDouble.exitCode).toBeUndefined();
  });
  it('does not dispatch a task when imported instead of run directly', async () => {
    const { adapter, output } = await entry({ imported: true });
    expect(adapter).not.toHaveBeenCalled();
    expect(output.log).not.toHaveBeenCalled();
    expect(output.error).not.toHaveBeenCalled();
  });
});
