# DocDrop

**Stop sending your passport over KakaoTalk.**

DocDrop lets you share passport, residence card and transcript copies through one-time links. The receiver sees the file for 5 minutes, you see every open, and the file deletes itself (30 days max).

Built for Supabase Builder Day Seoul, 10 Dec 2026.

## Problem, who, value

- Problem: foreigners in Korea send passport and residence card photos to agencies, landlords, schools and part-time employers over KakaoTalk or Telegram. The photo stays in that chat forever, often with GPS data inside the file.
- Who: senders (international students, foreign workers) and receivers (study agencies, landlords, HR). Works anywhere ID copies get passed around.
- Value: the chat only ever holds a link that dies. The sender stays in control and can see and stop every access.

## User flow

1. Sender opens DocDrop. Anonymous sign-in, no account needed.
2. Uploads a document, picks its type and how long to keep it (30 days max, plus a "2 minutes" option for the demo). Images are re-encoded in the browser first, which strips EXIF/GPS, with an optional watermark "For <purpose> only, <date>".
3. Creates a link for a named receiver ("Seoul Realty"): 1 to 5 views, valid 1 to 72 hours. The link is shown once and never stored.
4. Receiver opens the link, sees what was shared and that access is logged, taps View, and gets the file for 5 minutes.
5. Sender gets a live "Opened by Seoul Realty" alert and can revoke the link or delete the file at any time.
6. Every minute, pg_cron deletes expired files through the Storage API.

## How it uses Supabase

| Piece | Supabase |
|---|---|
| Sender identity | Auth: anonymous sign-ins |
| Files | Storage: private bucket `documents`, 10 MB, jpg/png/webp/pdf only, path `<user_id>/<uuid>.<ext>` |
| Data | Postgres: `documents`, `share_links`, `access_logs`, RLS on all three |
| Create / revoke links | RPCs `create_share_link`, `revoke_share_link` |
| Receiver access | Edge Function `open-link` (public) calls `peek_share_link` / `consume_share_link` (service role only) and returns a 5-minute signed URL |
| Live alerts | Realtime on `access_logs` (RLS applies) |
| Auto-delete | pg_cron + pg_net + Vault call Edge Function `purge-expired`, which deletes through the Storage API |

## Security decisions (say these in the demo)

1. Private bucket, no public URLs ever. Receivers only get a signed URL that dies after 5 minutes, issued after the link is checked.
2. Link tokens are 256-bit random and only their SHA-256 hash is stored, so a database leak doesn't leak working links. The token lives in the URL fragment (`/v#token`), so it never reaches server logs.
3. RLS on every table. Owners only see their own rows. Access logs are append-only: users can't insert, update or delete them.
4. One-time views are atomic: a single UPDATE checks revoked, expiry and views left, so two fast clicks can't both open a 1-view link.
5. IDOR blocked: a trigger only accepts a `storage_path` of exactly `<owner_id>/<uuid>.<ext>`, so nobody can share someone else's file, not even with a `../` path.
6. Retention enforced by the database: a trigger caps `delete_at` at 30 days after upload. The UI can't extend it.
7. Files are deleted through the Storage API. A SQL delete on `storage.objects` would leave orphan files in the bucket.
8. Privacy by default: IPs stored truncated, EXIF/GPS stripped before upload, max 20 failed opens per IP prefix per 10 minutes.
9. The service role key lives only in Edge Functions. The frontend uses the publishable (anon) key. `.env*` is git-ignored from the first commit.

## Setup (about 10 minutes)

1. Supabase: new project. Authentication > Sign In / Providers: allow anonymous sign-ins.
2. SQL Editor: run the files in `supabase/migrations/` in order (`..._docdrop.sql`, then `..._cron_secret_check.sql`).
3. Edge Functions: deploy `open-link` and `purge-expired` (dashboard editor, or `supabase functions deploy <name> --no-verify-jwt`). Turn JWT verification OFF for both: receivers and cron have no user session, and each function checks its own credentials. Optional secret: `APP_ORIGIN` = your Vercel URL.
4. SQL Editor: fill in the project ref in `supabase/cron.sql` and run it. It generates the cron secret inside Vault, and `purge-expired` checks it there, so no secret is copied by hand.
5. Vercel: set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key). Nothing secret goes to Vercel.

Using Devin? Push this folder to your new public repo first so Devin can read it.

## Build order (push after every step)

- [ ] 20:10 Next.js app live on Vercel, repo public, `.env*` git-ignored
- [ ] 20:18 Sender page: anonymous sign-in, upload (canvas re-encode for images), My documents with "deletes in" countdown, Delete now
- [ ] 20:24 Create link dialog (receiver name, views, hours), copy `<origin>/v#<token>` once; link list with status and Revoke
- [ ] 20:30 Receiver page `/v`: peek, View, file with a 5:00 countdown, then hide it. SUBMIT THE ENTRY as soon as upload > link > view works.
- [ ] 20:40 Live "opened" toast + access log list on the sender page
- [ ] 20:47 `purge-expired` + cron live; demo a 2-minute document disappearing
- [ ] 20:55 Stretch: watermark text, Korean/English toggle, README security section
- [ ] 21:00 Final push. Stop touching it.

## Demo script (90 seconds)

1. "Foreigners in Korea send passport photos over KakaoTalk all the time. That photo lives in the chat forever."
2. Laptop: upload a SAMPLE passport (never a real one) and create a 1-view link for "Seoul Realty".
3. Phone: open the link, tap View: the passport appears with a 5:00 countdown.
4. Laptop: "Opened by Seoul Realty" pops up live.
5. Phone: open the link again: "This link was already used."
6. Show a 2-minute document disappear on its own.
7. Close on the security list above.

## Agent prompt (Devin, Claude Code or Cursor)

> Read PLAN.md and everything under supabase/. Build the frontend described in "User flow" and "Build order": Next.js (App Router, TypeScript, Tailwind) with @supabase/supabase-js using the publishable key only. The SQL and Edge Functions in supabase/ are the security model: use them as they are, don't add tables or loosen any policy. Pages: "/" for the sender, "/v" for the receiver (read the token from location.hash, call the open-link Edge Function with body {token, action: "peek"}, then {token, action: "open"}; it always answers JSON with ok true/false). Sign in anonymously on first visit. Upload path must be `${user.id}/${crypto.randomUUID()}.${ext}`, then insert the documents row (doc_type, file_name, storage_path, mime_type, size_bytes, delete_at). For images, re-encode through a canvas before upload (strips EXIF) and draw the optional watermark. "Delete now" removes the file through Storage, then deletes the row. create_share_link returns the token once: show `${origin}/v#${token}` with a Copy button and say it won't be shown again. Subscribe to Realtime INSERTs on access_logs to show "Opened by <recipient_label>" toasts. Mobile-first, clean UI. create-next-app won't run in a non-empty folder, so scaffold in a temp folder and move the files here. Deploy to Vercel first, then commit and push after every Build order step.

## Later

- Receiver-initiated requests ("upload your passport here" links for agencies)
- Upgrade anonymous senders to email or Kakao login
- CAPTCHA on anonymous sign-ins, PIN over a second channel, PDF watermarking
