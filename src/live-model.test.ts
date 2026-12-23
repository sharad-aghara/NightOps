import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProviderFromModel, type ModelProvider, type ModelResponse } from '@future-agi/omega-core';
import { runLiveModelSmoke } from './live-model';

vi.mock('@future-agi/omega-core', async original => ({ ...await original<typeof import('@future-agi/omega-core')>(), createProviderFromModel: vi.fn() }));
let response: ModelResponse;
let generate: ReturnType<typeof vi.fn<ModelProvider['generate']>>;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('MODEL_PROVIDER', 'google');
  vi.stubEnv('MODEL_ID', 'explicit-offline-model');
  vi.stubEnv('LIVE_TIMEOUT_MS', undefined);
  response = { content: 'NIGHTOPS_OMEGA_LIVE_OK', toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
  generate = vi.fn(async () => response);
  const provider: ModelProvider = { id: 'google:explicit-offline-model', supports: ['text'], generate };
  vi.mocked(createProviderFromModel).mockReturnValue(provider as ReturnType<typeof createProviderFromModel>);
});
afterEach(() => vi.unstubAllEnvs());

describe('OFFLINE live-smoke boundary with a model provider double and real Omega graph', () => {
  it('makes exactly one dispatch, captures usage and validates the required token', async () => {
    const result = await runLiveModelSmoke();
    expect(result.completed).toBe(true);
    expect(result.usage).toEqual(response.usage);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(createProviderFromModel).toHaveBeenCalledWith('google:explicit-offline-model', expect.objectContaining({ retry: false }));
    expect(result.result.steps.some(step => step.kind === 'agent' && step.status === 'succeeded')).toBe(true);
  }, 15000);
  it('does not accept an arbitrary successful model response as the expected token', async () => {
    response = { ...response, content: 'Not the required token' };
    expect((await runLiveModelSmoke()).completed).toBe(false);
  });
  it('does not claim completion after a provider error and never retries', async () => {
    generate.mockRejectedValue(new Error('Explicit offline provider failure'));
    const result = await runLiveModelSmoke();
    expect(result.completed).toBe(false);
    expect(result.result.status).toBe('failed');
    expect(result.usage).toBeNull();
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it.each([
    { provider: undefined, model: 'offline' },
    { provider: 'google', model: undefined },
    { provider: 'echo', model: 'offline' },
  ])('rejects missing or non-live provider configuration %j before dispatch', async value => {
    vi.stubEnv('MODEL_PROVIDER', value.provider);
    vi.stubEnv('MODEL_ID', value.model);
    await expect(runLiveModelSmoke()).rejects.toThrow('supported live vendor');
    expect(createProviderFromModel).not.toHaveBeenCalled();
  });
  it.each(['0', '-1', '1.5', 'NaN'])('rejects invalid timeout %s before dispatch', async value => {
    vi.stubEnv('LIVE_TIMEOUT_MS', value);
    await expect(runLiveModelSmoke()).rejects.toThrow('Invalid LIVE_TIMEOUT_MS');
    expect(createProviderFromModel).not.toHaveBeenCalled();
  });
});
