const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK.has(hostname.toLowerCase().replace(/^\[|\]$/g, ''));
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

export function configuredAuthOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.AUTH_URL ?? env.NEXTAUTH_URL;
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/**
 * Origin used for auth redirects.
 * A loopback request keeps the host and port it arrived on, so a server on :3020
 * does not send the browser to a configured :3000.
 * Any other host is ignored. The configured AUTH_URL is the only public origin.
 */
export function canonicalAuthOrigin(input: { hostHeader: string | null; configuredOrigin: string | null }): string {
  const parsed = parseHostHeader(input.hostHeader);
  if (parsed && isLoopbackHost(parsed.hostname)) return `http://${parsed.host}`;
  if (input.configuredOrigin) return input.configuredOrigin;
  throw new Error('AUTH_URL is required when the request host is not loopback');
}

/** Allow relative paths and a loopback port change. Refuse every other origin. */
export function resolveAuthRedirect(url: string, baseUrl: string): string {
  const base = new URL(baseUrl);
  if (url.startsWith('/') && !url.startsWith('//')) return new URL(url, base).toString();
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return base.origin;
  }
  if (target.origin === base.origin) return target.toString();
  if (isLoopbackHost(target.hostname) && isLoopbackHost(base.hostname)) return target.toString();
  return base.origin;
}

export function safeCallbackPath(value: string | null | undefined): string {
  if (value && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) return value;
  return '/dashboard';
}
