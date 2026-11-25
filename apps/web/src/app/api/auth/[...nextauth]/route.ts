import type { NextRequest } from 'next/server';
import { handlers } from '@/lib/auth';
import { expiredSessionCookies } from '@/lib/auth-origin';

async function expireSessionOnSignOut(request: Request, response: Response): Promise<Response> {
  if (!new URL(request.url).pathname.endsWith('/signout')) return response;
  const headers = new Headers(response.headers);
  const secure = new URL(request.url).protocol === 'https:';
  for (const cookie of expiredSessionCookies(secure)) headers.append('set-cookie', cookie);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function GET(request: NextRequest) {
  return handlers.GET(request);
}

export async function POST(request: NextRequest) {
  return expireSessionOnSignOut(request, await handlers.POST(request));
}
