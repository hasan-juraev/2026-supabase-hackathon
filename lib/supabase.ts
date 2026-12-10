import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Public values only: the publishable (anon) key. The service role key lives in Edge Functions.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!isConfigured) throw new Error("Supabase is not configured");
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // We never use OAuth redirects, and /v#<token> must not be parsed as an auth callback.
        detectSessionInUrl: false,
      },
    });
  }
  return client;
}

let signingIn: Promise<string> | null = null;

/** Returns the sender's user id, signing in anonymously on the first visit. */
export function ensureUser(): Promise<string> {
  if (!signingIn) {
    signingIn = (async () => {
      const sb = getSupabase();
      const { data } = await sb.auth.getSession();
      if (data.session?.user) return data.session.user.id;
      const { data: signedIn, error } = await sb.auth.signInAnonymously();
      if (error || !signedIn.user) throw error ?? new Error("Sign-in failed");
      return signedIn.user.id;
    })();
    // let a later call retry after a failure
    signingIn.catch(() => {
      signingIn = null;
    });
  }
  return signingIn;
}

export type OpenLinkResponse =
  | {
      ok: true;
      // peek
      recipient_label?: string;
      doc_type?: string;
      views_left?: number;
      expires_at?: string;
      status?: "active" | "revoked" | "expired" | "used_up";
      // open
      url?: string;
      expires_in?: number;
      mime_type?: string | null;
    }
  | { ok: false; reason: string };

/**
 * Receiver side: calls the public open-link Edge Function. No session needed,
 * and no auth state is touched, so a receiver never becomes a user.
 */
export async function callOpenLink(
  token: string,
  action: "peek" | "open",
): Promise<OpenLinkResponse> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/open-link`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
    },
    body: JSON.stringify({ token, action }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => null)) as OpenLinkResponse | null;
  if (!body) return { ok: false, reason: "server_error" };
  return body;
}
