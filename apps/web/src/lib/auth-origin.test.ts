import { describe, expect, it } from 'vitest';
import { canonicalAuthOrigin, resolveAuthRedirect, safeCallbackPath } from './auth-origin';

describe('canonical auth origin', () => {
  it('keeps the loopback port the request arrived on', () => {
    expect(
      canonicalAuthOrigin({
        hostHeader: '127.0.0.1:3020',
        configuredOrigin: 'http://localhost:3000',
      }),
    ).toBe('http://127.0.0.1:3020');
  });

  it('does not follow a public host header', () => {
    expect(
      canonicalAuthOrigin({
        hostHeader: 'evil.example',
        configuredOrigin: 'https://latchops.dev',
      }),
    ).toBe('https://latchops.dev');
  });

  it('rejects a non-loopback request when no origin is configured', () => {
    expect(() => canonicalAuthOrigin({ hostHeader: 'evil.example', configuredOrigin: null })).toThrow(/AUTH_URL/);
  });

  it('rejects a host header that tries to smuggle another origin', () => {
    expect(
      canonicalAuthOrigin({
        hostHeader: 'evil.example, 127.0.0.1:3020',
        configuredOrigin: 'https://latchops.dev',
      }),
    ).toBe('https://latchops.dev');
  });
});

describe('auth redirects', () => {
  it('allows a different loopback port and refuses an outside origin', () => {
    expect(resolveAuthRedirect('http://127.0.0.1:3020/dashboard', 'http://localhost:3000')).toBe(
      'http://127.0.0.1:3020/dashboard',
    );
    expect(resolveAuthRedirect('https://evil.example/phish', 'https://latchops.dev')).toBe('https://latchops.dev');
    expect(resolveAuthRedirect('//evil.example', 'http://localhost:3000')).toBe('http://localhost:3000');
  });

  it('keeps callback paths on this origin', () => {
    expect(safeCallbackPath('/history')).toBe('/history');
    expect(safeCallbackPath('https://evil.example')).toBe('/dashboard');
    expect(safeCallbackPath('//evil.example')).toBe('/dashboard');
  });
});
