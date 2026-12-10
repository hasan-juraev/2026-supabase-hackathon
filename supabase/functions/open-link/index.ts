// DocDrop: public endpoint for the receiver page. Receivers have no account.
// Deploy with JWT verification OFF:  supabase functions deploy open-link --no-verify-jwt
// Always answers HTTP 200 with { ok: true | false, ... } for expected outcomes, 500 only on server errors.
import { createClient } from 'npm:@supabase/supabase-js@2'

// New projects only have sb_secret_ keys (SUPABASE_SECRET_KEYS); older ones have the service_role key
const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
const adminKey: string = secretKeys['default'] ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  adminKey, // secret key: server-side only, never in the frontend
  { auth: { persistSession: false } },
)

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? '*', // set APP_ORIGIN to your Vercel URL
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

// Keep only the network part of the IP for privacy (IPv4 /24, IPv6 first 4 groups)
function ipPrefix(req: Request): string | null {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (!ip) return null
  if (ip.includes('.')) return ip.split('.').slice(0, 3).join('.') + '.0/24'
  return ip.split(':').slice(0, 4).join(':') + '::/64'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, reason: 'method_not_allowed' }, 405)

  const body = await req.json().catch(() => ({}))
  const token = body?.token
  const action = body?.action === 'peek' ? 'peek' : 'open'

  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) {
    return json({ ok: false, reason: 'not_found' })
  }

  if (action === 'peek') {
    const { data, error } = await admin.rpc('peek_share_link', { p_token: token })
    if (error) return json({ ok: false, reason: 'server_error' }, 500)
    if (!data) return json({ ok: false, reason: 'not_found' })
    return json({ ok: true, ...data })
  }

  const { data, error } = await admin.rpc('consume_share_link', {
    p_token: token,
    p_ip_prefix: ipPrefix(req),
    p_user_agent: req.headers.get('user-agent') ?? '',
  })
  if (error) return json({ ok: false, reason: 'server_error' }, 500)
  if (!data?.ok) return json(data ?? { ok: false, reason: 'not_found' })

  // 5-minute signed URL: the only way anyone but the owner ever sees the file
  const { data: signed, error: signError } = await admin.storage
    .from('documents')
    .createSignedUrl(data.storage_path, 300)
  if (signError || !signed) return json({ ok: false, reason: 'server_error' }, 500)

  return json({
    ok: true,
    url: signed.signedUrl,
    expires_in: 300,
    mime_type: data.mime_type,
    doc_type: data.doc_type,
    views_left: data.views_left,
  })
})
