import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertLocal } from './http';
import { ReviewError } from './service';
import { localReviewModelUrl } from './runtime-explanation';

afterEach(() => vi.unstubAllEnvs());

describe('local review server', () => {
  it('binds dev and start to loopback in the package scripts', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.dev).toContain('-H 127.0.0.1');
    expect(pkg.scripts.start).toContain('-H 127.0.0.1');
    expect(pkg.scripts['dev:review']).toContain('-H 127.0.0.1');
  });

  it('still rejects a non-local Host header', () => {
    const request = new Request('http://127.0.0.1/api/review/meta', { headers: { host: 'evil.example' } });
    expect(() => assertLocal(request)).toThrow(ReviewError);
  });

  it('fails closed in production, refuses browser cross-origin requests, and disables hosted demo credentials', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('REVIEW_LOCAL_ENABLED', '');
    const request = (origin?: string) => new Request('http://127.0.0.1:3000/api/review/meta', {
      headers: { host: '127.0.0.1:3000', ...(origin ? { origin } : {}) },
    });
    expect(() => assertLocal(request())).toThrow(/disabled/);
    vi.stubEnv('REVIEW_LOCAL_ENABLED', 'true');
    expect(() => assertLocal(request('https://untrusted.example'))).toThrow(/Cross-origin/);
    expect(() => assertLocal(request('http://127.0.0.1:3000'))).not.toThrow();
    vi.stubEnv('VERCEL', '1');
    expect(() => assertLocal(request())).toThrow(/disabled/);
  });

  it('allows only loopback model origins with no credentials or alternate path', () => {
    for (const unsafe of ['https://example.com', 'http://127.0.0.1:11434/a', 'http://user@127.0.0.1:11434']) {
      vi.stubEnv('REVIEW_OLLAMA_URL', unsafe);
      expect(() => localReviewModelUrl()).toThrow(/loopback origin/);
    }
    vi.stubEnv('REVIEW_OLLAMA_URL', 'http://[::1]:11434');
    expect(localReviewModelUrl()).toBe('http://[::1]:11434');
  });
});
