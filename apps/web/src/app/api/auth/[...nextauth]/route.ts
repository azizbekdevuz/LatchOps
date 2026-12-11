import type { NextRequest } from 'next/server';
import { handlers } from '@/lib/auth';
import { withoutSessionRenewal } from '@/lib/auth-origin';

export async function GET(request: NextRequest) {
  const response = await handlers.GET(request);
  return new URL(request.url).pathname.endsWith('/session') ? withoutSessionRenewal(response) : response;
}

export const POST = handlers.POST;
