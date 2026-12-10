// DocDrop: called every minute by pg_cron (see supabase/cron.sql).
// Deploy with JWT verification OFF:  supabase functions deploy purge-expired --no-verify-jwt
// Protected by the x-cron-secret header, which must match the Vault secret `docdrop_cron_secret`.
// The database does the check (check_cron_secret, service role only), so no secret is copied by hand.
import { createClient } from 'npm:@supabase/supabase-js@2'

// New projects only have sb_secret_ keys (SUPABASE_SECRET_KEYS); older ones have the service_role key
const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
const adminKey: string = secretKeys['default'] ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  adminKey, // secret key: server-side only, never in the frontend
  { auth: { persistSession: false } },
)

Deno.serve(async (req) => {
  // cron.sql generates a 256-bit hex secret: anything else is turned away before touching the database
  const given = req.headers.get('x-cron-secret') ?? ''
  if (!/^[0-9a-f]{64}$/.test(given)) return new Response('forbidden', { status: 403 })

  const { data: allowed, error: checkError } = await admin.rpc('check_cron_secret', { p_secret: given })
  if (checkError) return new Response('server error', { status: 500 })
  if (allowed !== true) return new Response('forbidden', { status: 403 })

  const { data: docs, error } = await admin
    .from('documents')
    .select('id, storage_path')
    .lte('delete_at', new Date().toISOString())
    .limit(100)
  if (error) return new Response(error.message, { status: 500 })
  if (!docs?.length) return Response.json({ deleted: 0 })

  // Delete the files through the Storage API first (a SQL delete would orphan them)
  const { error: removeError } = await admin.storage
    .from('documents')
    .remove(docs.map((d) => d.storage_path))
  if (removeError) return new Response(removeError.message, { status: 500 })

  // Rows go next; share_links and access_logs cascade
  const { error: deleteError } = await admin
    .from('documents')
    .delete()
    .in('id', docs.map((d) => d.id))
  if (deleteError) return new Response(deleteError.message, { status: 500 })

  return Response.json({ deleted: docs.length })
})
