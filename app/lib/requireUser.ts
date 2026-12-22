import { getServerClient } from '@/app/lib/supabase/server'

/**
 * Guard for API routes, which proxy.ts lets through without a session.
 * Returns a 401 response when nobody is signed in, or null when the request may continue.
 * If the session can't be checked, the request is refused.
 */
export async function requireUser(extra: Record<string, unknown> = {}): Promise<Response | null> {
  try {
    const supabase = await getServerClient()
    const { data, error } = await supabase.auth.getUser()
    if (!error && data.user) return null
  } catch {
    // Fall through to the 401.
  }
  return Response.json(
    { ...extra, error: 'Please sign in and try again.', code: 'Unauthorized' },
    { status: 401 }
  )
}
