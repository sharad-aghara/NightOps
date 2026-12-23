import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
describe('runtime configuration', () => {
  it('supplies the documented provider/model/data defaults', async () => {
    vi.stubEnv('MODEL_PROVIDER', undefined);
    vi.stubEnv('MODEL_ID', undefined);
    vi.stubEnv('DATA_DIR', undefined);
    vi.resetModules();
    expect((await import('./config.js')).config).toEqual({ modelProvider: 'google', modelId: 'gemini-3.1-flash-lite', dataDir: './data' });
  }, 15000);
  it('preserves explicit environment overrides without reading credentials', async () => {
    vi.stubEnv('MODEL_PROVIDER', 'offline-provider');
    vi.stubEnv('MODEL_ID', 'offline-model');
    vi.stubEnv('DATA_DIR', './offline-data');
    vi.resetModules();
    expect((await import('./config.js')).config).toEqual({ modelProvider: 'offline-provider', modelId: 'offline-model', dataDir: './offline-data' });
  });
});
