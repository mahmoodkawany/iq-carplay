import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Refreshes the admin's Supabase session on every page request and keeps
 * /admin private. API routes (/api/*) are not touched: the mobile app uses
 * licence tokens, not Supabase sessions.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const { pathname } = request.nextUrl;
  const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/');

  if (!url || !key) {
    if (isAdmin) return NextResponse.redirect(new URL('/login?e=config', request.url));
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (isAdmin && !signedIn) {
    const to = new URL('/login', request.url);
    to.searchParams.set('next', pathname);
    return NextResponse.redirect(to);
  }
  // A signed-in account that is not an active admin is sent to /login?e=not_admin by
  // the admin layout. Only bounce clean /login visits, or the two would loop forever.
  if (pathname === '/login' && signedIn && !request.nextUrl.searchParams.has('e')) {
    return NextResponse.redirect(new URL('/admin', request.url));
  }
  return response;
}

export const config = {
  matcher: ['/admin/:path*', '/admin', '/login'],
};
