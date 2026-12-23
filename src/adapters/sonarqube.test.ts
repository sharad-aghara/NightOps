import { afterEach, describe, expect, it, vi } from 'vitest';
import { SonarQubeAdapter } from './sonarqube';

// This is the retained OFFLINE legacy adapter, not a remote gate result.
afterEach(() => vi.useRealTimers());
describe('OFFLINE SonarQube adapter polling contracts', () => {
  it('returns the configured successful fixture for the supplied project/revision', async () => {
    const result = await new SonarQubeAdapter().checkQualityGate('offline-project', 'offline-sha');
    expect(result).toMatchObject({ status: 'PASSED', projectKey: 'offline-project', commitSha: 'offline-sha' });
    expect(result.conditions.every(condition => condition.status === 'OK')).toBe(true);
  });
  it('preserves failed fixture conditions rather than converting them to a pass', async () => {
    const result = await new SonarQubeAdapter('FAILED').checkQualityGate('offline-project', 'offline-sha');
    expect(result.status).toBe('FAILED');
    expect(result.conditions.map(condition => condition.status)).toEqual(['ERROR', 'ERROR']);
  });
  it.each(['PENDING', 'UNAVAILABLE'] as const)('bounds polling for %s and returns unavailable', async status => {
    vi.useFakeTimers();
    const result = new SonarQubeAdapter(status).checkQualityGate('offline-project', 'offline-sha', 2, 50);
    await vi.advanceTimersByTimeAsync(99);
    let settled = false;
    void result.then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toEqual({ status: 'UNAVAILABLE', projectKey: 'offline-project', commitSha: 'offline-sha', conditions: [] });
    expect(vi.getTimerCount()).toBe(0);
  });
  it('performs no polling when the attempt budget is zero', async () => {
    expect((await new SonarQubeAdapter('PENDING').checkQualityGate('p', 's', 0)).status).toBe('UNAVAILABLE');
  });
});
