const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);

/** Set only for local and Playwright runs. Production must leave this unset. */
export const DYNAMIC_LOOPBACK_ENV = 'AUTH_ALLOW_DYNAMIC_LOOPBACK';

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK.has(hostname.toLowerCase().replace(/^\[|\]$/g, ''));
}

export function dynamicLoopbackEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[DYNAMIC_LOOPBACK_ENV] === 'true';
}

/** Parse a Host header. Rejects lists, spaces, and userinfo so it cannot smuggle another origin. */
export function parseHostHeader(value: string | null): { hostname: string; host: string } | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || /[\s,@]/.test(trimmed) || trimmed.includes(',')) return null;

  let hostname = trimmed;
  let port: string | undefined;
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    if (end <= 1) return null;
    hostname = trimmed.slice(1, end);
    const rest = trimmed.slice(end + 1);
    if (rest === '') port = undefined;
    else if (rest.startsWith(':')) port = rest.slice(1);
    else return null;
  } else if (trimmed.includes(':')) {
    const colon = trimmed.lastIndexOf(':');
    hostname = trimmed.slice(0, colon);
    port = trimmed.slice(colon + 1);
    if (hostname.includes(':')) return null;
  }

  if (!hostname) return null;
  if (port !== undefined) {
    if (!/^\d+$/.test(port)) return null;
    const number = Number(port);
    if (number < 1 || number > 65535) return null;
  }

  const host = hostname.includes(':') ? `[${hostname}]${port ? `:${port}` : ''}` : port ? `${hostname}:${port}` : hostname;
  return { hostname, host };
}

/** Canonical public origin. Invalid or missing values throw; nothing is invented. */
export function parseAuthUrl(raw: string | undefined): URL {
  if (!raw) throw new Error('Set AUTH_URL to the canonical origin');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('AUTH_URL must be an absolute URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('AUTH_URL must use http or https');
  if (url.username || url.password) throw new Error('AUTH_URL must not include credentials');
  return url;
}

export function requireConfiguredAuthUrl(env: NodeJS.ProcessEnv = process.env): URL {
  return parseAuthUrl(env.AUTH_URL ?? env.NEXTAUTH_URL);
}

export function configuredAuthOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  try {
    return requireConfiguredAuthUrl(env).origin;
  } catch {
    return null;
  }
}

export interface AuthOriginInput {
  hostHeader: string | null;
  /** Accepted so callers can prove it is ignored. A proxy must not supply the auth origin. */
  forwardedHost: string | null;
  configuredOrigin: string | null;
  /** Explicit local/test switch. Production leaves this false. */
  allowDynamicLoopback: boolean;
}

/**
 * Production always returns the configured origin.
 * A loopback Host can replace the port only when dynamic loopback is explicitly enabled
 * and the configured origin is itself loopback.
 */
export function canonicalAuthOrigin(input: AuthOriginInput): string {
  if (!input.configuredOrigin) throw new Error('AUTH_URL is required');
  if (!input.allowDynamicLoopback) return input.configuredOrigin;
  let configuredHost: string;
  try {
    configuredHost = new URL(input.configuredOrigin).hostname;
  } catch {
    throw new Error('AUTH_URL is required');
  }
  if (!isLoopbackHost(configuredHost)) return input.configuredOrigin;
  const parsed = parseHostHeader(input.hostHeader);
  if (parsed && isLoopbackHost(parsed.hostname)) return `http://${parsed.host}`;
  return input.configuredOrigin;
}

/** Allow relative paths. A different loopback port is allowed only in the explicit local mode. */
export function resolveAuthRedirect(url: string, baseUrl: string, allowDynamicLoopback = false): string {
  const base = new URL(baseUrl);
  if (url.startsWith('/') && !url.startsWith('//')) return new URL(url, base).toString();
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return base.origin;
  }
  if (target.origin === base.origin) return target.toString();
  if (
    allowDynamicLoopback &&
    isLoopbackHost(target.hostname) &&
    isLoopbackHost(base.hostname)
  ) {
    return target.toString();
  }
  return base.origin;
}

export function safeCallbackPath(value: string | null | undefined): string {
  if (value && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) return value;
  return '/dashboard';
}

/** OAuth redirect target derived only from the configured origin. No provider HTTP call. */
export function oauthCallbackUrl(provider: string, authUrl: string): string {
  if (!/^[a-z0-9-]+$/i.test(provider)) throw new Error('invalid OAuth provider id');
  const origin = parseAuthUrl(authUrl);
  return new URL(`/api/auth/callback/${provider}`, origin).toString();
}

/** A late read response must never recreate a session that was cleared by sign-out. */
export function withoutSessionRenewal(response: Response): Response {
  const cookies = response.headers.getSetCookie();
  const retained = cookies.filter((cookie) => {
    const session = /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?=/.test(cookie);
    return !session || /(?:^|;)\s*Max-Age=0(?:;|$)/i.test(cookie);
  });
  if (cookies.length === retained.length) return response;
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  for (const cookie of retained) headers.append('set-cookie', cookie);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Cookie name and security flags Auth.js uses for the configured protocol. */
export function authSessionCookie(authUrl: string): {
  name: string;
  secure: boolean;
  httpOnly: true;
  sameSite: 'lax';
  path: '/';
} {
  const secure = parseAuthUrl(authUrl).protocol === 'https:';
  return {
    name: `${secure ? '__Secure-' : ''}authjs.session-token`,
    secure,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  };
}
