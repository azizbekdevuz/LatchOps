import type { NextAuthConfig } from 'next-auth';
import { canonicalAuthOrigin, configuredAuthOrigin, dynamicLoopbackEnabled, safeCallbackPath } from '@/lib/auth-origin';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import Kakao from 'next-auth/providers/kakao';
import type { Provider } from 'next-auth/providers';

// Build providers array dynamically
// Note: Credentials authorize function is defined in auth.ts to avoid Edge runtime issues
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
];

// Add Google provider if configured
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  providers.push(
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    })
  );
}

// Add Kakao provider if configured
if (process.env.KAKAO_CLIENT_ID && process.env.KAKAO_CLIENT_SECRET) {
  providers.push(
    Kakao({
      clientId: process.env.KAKAO_CLIENT_ID,
      clientSecret: process.env.KAKAO_CLIENT_SECRET,
    })
  );
}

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
