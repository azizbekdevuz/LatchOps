import type { NextAuthConfig } from 'next-auth';
import { canonicalAuthOrigin, configuredAuthOrigin, dynamicLoopbackEnabled, safeCallbackPath } from '@/lib/auth-origin';
import Credentials from 'next-auth/providers/credentials';
import { configuredSocialProviders } from './auth-providers';
import type { Provider } from 'next-auth/providers';

// Actual credential checks live in auth.ts, outside the request proxy.
const providers: Provider[] = [
  Credentials({
    name: 'credentials',
    credentials: {
      email: { label: 'Email', type: 'email' },
      password: { label: 'Password', type: 'password' },
    },
    // authorize is implemented in auth.ts where we can use bcrypt and Prisma
    authorize: () => null,
  }),
  ...configuredSocialProviders(),
];

// Public routes that don't require authentication
const publicRoutes = new Set(['/', '/privacy', '/terms', '/auth/signin', '/auth/signup', '/auth/error']);

export const authConfig: NextAuthConfig = {
  providers,
  pages: {
    signIn: '/auth/signin',
    error: '/auth/error',
  },
  callbacks: {
    authorized({ auth, request }) {
      const { nextUrl } = request;
      const isLoggedIn = !!auth?.user;
      const pathname = nextUrl.pathname;

      // Allow public routes
      // /review is the local-only Recovery Review; its API enforces localhost + actor tokens.
      const isPublicRoute =
        publicRoutes.has(pathname) ||
        pathname.startsWith('/api/auth') ||
        pathname === '/review' ||
        pathname.startsWith('/review/');

      if (isPublicRoute) {
        return true;
      }

      if (isLoggedIn) return true;

      let origin: string;
      try {
        origin = canonicalAuthOrigin({
          hostHeader: request.headers.get('host'),
          forwardedHost: request.headers.get('x-forwarded-host'),
          configuredOrigin: configuredAuthOrigin(),
          allowDynamicLoopback: dynamicLoopbackEnabled(),
        });
      } catch {
        return new Response('Authentication origin is not configured', { status: 500 });
      }
      const signIn = new URL('/auth/signin', origin);
      signIn.searchParams.set('callbackUrl', safeCallbackPath(`${pathname}${nextUrl.search}`));
      return Response.redirect(signIn);
    },
    async session({ session, token }) {
      if (token.sub && session.user) {
        session.user.id = token.sub;
      }
      return session;
    },
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
      }
      return token;
    },
  },
};
