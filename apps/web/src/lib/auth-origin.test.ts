import { describe, expect, it } from 'vitest';
import {
  authSessionCookie,
  canonicalAuthOrigin,
  withoutSessionRenewal,
  oauthCallbackUrl,
  requireConfiguredAuthUrl,
  resolveAuthRedirect,
  safeCallbackPath,
} from './auth-origin';

const publicOrigin = 'https://latchops.dev';

describe('production canonical origin', () => {
  it('ignores a forged loopback Host and X-Forwarded-Host', () => {
    expect(
      canonicalAuthOrigin({
        hostHeader: '127.0.0.1:4444',
        forwardedHost: '127.0.0.1:4444',
        configuredOrigin: publicOrigin,
        allowDynamicLoopback: false,
      }),
    ).toBe(publicOrigin);
    expect(
      canonicalAuthOrigin({
        hostHeader: 'localhost:3020',
        forwardedHost: 'evil.example',
        configuredOrigin: publicOrigin,
        allowDynamicLoopback: true,
      }),
    ).toBe(publicOrigin);
  });

  it('ignores a malicious public Host even in local mode', () => {
    expect(
      canonicalAuthOrigin({
        hostHeader: 'evil.example',
        forwardedHost: '127.0.0.1:3020',
        configuredOrigin: 'http://localhost:3000',
        allowDynamicLoopback: true,
      }),
    ).toBe('http://localhost:3000');
  });

  it('uses a non-default loopback port only when that mode is enabled', () => {
    expect(
      canonicalAuthOrigin({
        hostHeader: '127.0.0.1:3020',
        forwardedHost: null,
        configuredOrigin: 'http://localhost:3000',
        allowDynamicLoopback: true,
      }),
    ).toBe('http://127.0.0.1:3020');
    expect(
      canonicalAuthOrigin({
        hostHeader: '127.0.0.1:3020',
        forwardedHost: null,
        configuredOrigin: 'http://localhost:3000',
        allowDynamicLoopback: false,
      }),
    ).toBe('http://localhost:3000');
  });

  it('requires a valid AUTH_URL and does not invent one', () => {
    expect(() => requireConfiguredAuthUrl({} as NodeJS.ProcessEnv)).toThrow(/AUTH_URL/);
    expect(() => requireConfiguredAuthUrl({ AUTH_URL: '/relative', NODE_ENV: 'test' })).toThrow(/absolute/);
    expect(() => requireConfiguredAuthUrl({ AUTH_URL: 'https://user:secret@latchops.dev', NODE_ENV: 'test' })).toThrow(/credentials/);
    expect(requireConfiguredAuthUrl({ AUTH_URL: publicOrigin, NODE_ENV: 'test' }).origin).toBe(publicOrigin);
  });
});

describe('oauth callbacks and redirects', () => {
  it('builds Google and Kakao callbacks from the configured HTTPS origin', () => {
    expect(oauthCallbackUrl('google', publicOrigin)).toBe('https://latchops.dev/api/auth/callback/google');
    expect(oauthCallbackUrl('kakao', publicOrigin)).toBe('https://latchops.dev/api/auth/callback/kakao');
    expect(() => oauthCallbackUrl('../google', publicOrigin)).toThrow(/provider/);
  });

  it('refuses a loopback callback port unless local mode is on', () => {
    expect(resolveAuthRedirect('http://127.0.0.1:3020/', 'http://localhost:3000', false)).toBe('http://localhost:3000');
    expect(resolveAuthRedirect('http://127.0.0.1:3020/dashboard', 'http://localhost:3000', true)).toBe(
      'http://127.0.0.1:3020/dashboard',
    );
    expect(resolveAuthRedirect('https://evil.example/phish', publicOrigin, true)).toBe(publicOrigin);
  });

  it('keeps callback paths on this origin', () => {
    expect(safeCallbackPath('/history')).toBe('/history');
    expect(safeCallbackPath('https://evil.example')).toBe('/dashboard');
    expect(safeCallbackPath('//evil.example')).toBe('/dashboard');
  });
});

describe('HTTPS session cookies', () => {
  it('matches the Auth.js secure-cookie prefix on https and leaves it off for http', () => {
    expect(authSessionCookie(publicOrigin)).toEqual({
      name: '__Secure-authjs.session-token',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    });
    expect(authSessionCookie('http://127.0.0.1:3021')).toMatchObject({
      name: 'authjs.session-token',
      secure: false,
    });
  });
});

it('suppresses session renewal without dropping expiry, other cookies, or middleware headers', () => {
  const headers = new Headers({ 'x-middleware-next': '1' });
  headers.append('set-cookie', '__Secure-authjs.session-token.2=fixture; Secure; Path=/');
  headers.append('set-cookie', 'authjs.session-token=; Path=/; Max-Age=0');
  headers.append('set-cookie', 'authjs.csrf-token=fixture; Path=/');
  const response = withoutSessionRenewal(new Response(null, { headers }));
  expect(response.headers.get('x-middleware-next')).toBe('1');
  expect(response.headers.getSetCookie()).toEqual([
    'authjs.session-token=; Path=/; Max-Age=0', 'authjs.csrf-token=fixture; Path=/',
  ]);
});
