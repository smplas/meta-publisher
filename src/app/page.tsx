import { redirect } from 'next/navigation'

// Single entry point — bounce visitors into /admin. Auth middleware
// catches the unauthenticated case and redirects to /login.
export default function RootPage() {
  redirect('/admin')
}
