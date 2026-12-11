import NextAuth from 'next-auth';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import { authConfig } from '@/lib/auth.config';
import { withoutSessionRenewal } from '@/lib/auth-origin';

// Use auth.config which doesn't include Node.js-only dependencies like bcrypt and Prisma
const { auth } = NextAuth(authConfig);
const authorize = auth((_request, _event: NextFetchEvent) => NextResponse.next());
export default async function middleware(request: NextRequest, event: NextFetchEvent) {
  const response = await authorize(request, event);
  return response instanceof Response ? withoutSessionRenewal(response) : response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public files (images, etc.)
     * - api routes (they handle their own auth)
     */
    '/((?!_next/static|_next/image|favicon.ico|api/|.*\\..*$).*)',
  ],
};
