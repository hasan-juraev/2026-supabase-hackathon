# DocDrop

**Stop sending your passport over KakaoTalk.**

Foreigners in Korea send passport and residence card photos to agencies, landlords, schools and employers over chat apps. That photo stays in the chat forever, often with GPS data inside the file.

DocDrop shares ID copies through one-time links instead. The receiver sees the file for 5 minutes, the sender sees every open live, and the file deletes itself (30 days max).

Built for Supabase Builder Day Seoul, 10 Dec 2026.

## How it works

1. The sender opens DocDrop. Anonymous sign-in, no account needed.
2. They upload a document. Images are redrawn in the browser first, which strips EXIF/GPS, with an optional watermark ("For Seoul Realty lease only, 10 Dec 2026").
3. They create a link for a named receiver: 1 to 5 views, valid 1 to 72 hours. The link is shown once and never stored.
4. The receiver opens the link, taps View, and sees the file for 5 minutes.
5. The sender gets a live "Opened by Seoul Realty" alert and can revoke the link or delete the file at any time.
6. pg_cron deletes expired files every minute through the Storage API.

## Supabase

| Piece | Supabase |
|---|---|
| Sender identity | Auth: anonymous sign-ins |
| Files | Storage: private bucket, 10 MB, jpg/png/webp/pdf only |
| Data | Postgres: `documents`, `share_links`, `access_logs`, RLS on all three |
| Create / revoke links | RPCs `create_share_link`, `revoke_share_link` |
| Receiver access | Edge Function `open-link` returns a 5-minute signed URL |
| Live alerts | Realtime on `access_logs` (RLS applies) |
| Auto-delete | pg_cron + pg_net + Vault call Edge Function `purge-expired` |

## Security

1. Private bucket, no public URLs. Receivers only get a signed URL that dies after 5 minutes, issued after the link is checked.
2. Link tokens are 256-bit random and only their SHA-256 hash is stored. The token lives in the URL fragment (`/v#token`), so it never reaches server logs.
3. RLS on every table. Access logs are append-only: users can't insert, update or delete them.
4. One-time views are atomic: a single UPDATE checks revoked, expiry and views left, so two fast clicks can't both open a 1-view link.
5. IDOR blocked: a trigger only accepts a `storage_path` of exactly `<owner_id>/<uuid>.<ext>`, so nobody can share someone else's file, not even with a `../` path.
6. Retention enforced by the database: a trigger caps `delete_at` at 30 days after upload.
7. Files are deleted through the Storage API, so no orphan files are left in the bucket.
8. Privacy by default: IPs stored truncated, EXIF/GPS stripped before upload, max 20 failed opens per IP prefix per 10 minutes, `Referrer-Policy: no-referrer`.
9. The service role key lives only in Edge Functions. The frontend uses the publishable key.

## Run it

Backend setup (Supabase project, SQL, Edge Functions, cron) is in [PLAN.md](PLAN.md#setup-about-10-minutes). Then:

```bash
cp .env.example .env.local   # fill in the project URL and publishable key
npm install
npm run dev
```

Stack: Next.js 16 (App Router), TypeScript, Tailwind, `@supabase/supabase-js`.
