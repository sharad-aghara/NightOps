import { describe, expect, it } from 'vitest';
import { processSucceeded, redact, runProcess } from './process';

describe('bounded offline subprocess execution', () => {
  it('captures exit status/stdout/stderr without shell evaluation', async () => {
    const result = await runProcess([process.execPath, '-e',
      'console.log(process.argv[1]); console.error("diagnostic"); process.exitCode = 7',
      '$(not-a-shell)'], process.cwd(), 5000);
    expect(result.exitStatus).toBe(7);
    expect(result.stdout).toContain('$(not-a-shell)');
    expect(result.stderr).toContain('diagnostic');
    expect(processSucceeded(result)).toBe(false);
  });

  it('terminates an over-time process and cannot call it successful', async () => {
    const result = await runProcess([process.execPath, '-e', 'setInterval(() => {}, 1000)'], process.cwd(), 40);
    expect(result.timedOut).toBe(true);
    expect(processSucceeded(result)).toBe(false);
  });

  it('does not spawn a pre-cancelled command', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runProcess(['nonexistent-nightops-command'], process.cwd(), 1000, controller.signal);
    expect(result.cancelled).toBe(true);
    expect(processSucceeded(result)).toBe(false);
  });

  it('records missing executable errors as failures', async () => {
    const result = await runProcess(['nonexistent-nightops-command'], process.cwd(), 1000);
    expect(result.error).toBeTruthy();
    expect(processSucceeded(result)).toBe(false);
  });

  it('redacts known environment secrets from evidence', () => {
    process.env.NIGHTOPS_UNIT_API_KEY = 'unit-test-not-a-real-provider-key';
    try {
      expect(redact('key=unit-test-not-a-real-provider-key')).not.toContain(process.env.NIGHTOPS_UNIT_API_KEY);
    } finally { delete process.env.NIGHTOPS_UNIT_API_KEY; }
  });
});
