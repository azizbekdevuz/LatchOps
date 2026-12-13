import { afterEach, expect, it, vi } from 'vitest';
import { configuredSocialProviders } from './auth-providers';

afterEach(() => vi.unstubAllEnvs());

it('registers social providers only when their own credential pairs are set', () => {
  vi.stubEnv('GOOGLE_CLIENT_ID', 'google-test-id');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', undefined);
  vi.stubEnv('KAKAO_CLIENT_ID', 'kakao-test-id');
  vi.stubEnv('KAKAO_CLIENT_SECRET', 'kakao-test-secret');
  expect(configuredSocialProviders()).toMatchObject([{ id: 'kakao' }]);

  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'google-test-secret');
  expect(configuredSocialProviders()).toMatchObject([{ id: 'google' }, { id: 'kakao' }]);
});
