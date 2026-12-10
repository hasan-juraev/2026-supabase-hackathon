// DocDrop: called every minute by pg_cron (see supabase/cron.sql).
// Deploy with JWT verification OFF:  supabase functions deploy purge-expired --no-verify-jwt
// Protected by the x-cron-secret header, which must match the CRON_SECRET Edge Function secret.
import { createClient } from 'npm:@supabase/supabase-js@2'

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
)

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET')
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response('forbidden', { status: 403 })
  }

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
