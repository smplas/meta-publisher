import { withAuth } from 'next-auth/middleware'

// Gate every /admin/* route behind a valid session. Unauthenticated
// requests get redirected to /login (with callbackUrl preserved).
//
// In Next 16 the file convention was renamed `middleware` → `proxy`; the
// behaviour is the same and next-auth's `withAuth` still works as the
// default export.
export default withAuth({
  pages: { signIn: '/login' },
})

export const config = {
  matcher: ['/admin/:path*'],
}
