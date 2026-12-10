"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { ensureUser, getSupabase, isConfigured } from "@/lib/supabase";
import {
  RESULT_TEXT,
  docTypeLabel,
  errorMessage,
  timeAgo,
  type AccessLogRow,
  type DocumentRow,
  type ShareLinkRow,
} from "@/lib/docdrop";
import { UploadForm } from "./UploadForm";
import { DocumentCard } from "./DocumentCard";
import { LinkDialog } from "./LinkDialog";
import { Toasts, type Toast } from "./Toasts";
import { Logo } from "./Logo";
import { useNow } from "@/lib/useNow";

const LINK_COLUMNS = "id, document_id, recipient_label, max_views, view_count, expires_at, revoked_at, created_at";
const LOG_COLUMNS = "id, link_id, document_id, recipient_label, result, ip_prefix, user_agent, created_at";

export function SenderApp() {
  const [userId, setUserId] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [docs, setDocs] = useState<DocumentRow[] | null>(null);
  const [links, setLinks] = useState<ShareLinkRow[]>([]);
  const [logs, setLogs] = useState<AccessLogRow[]>([]);
  const [sharing, setSharing] = useState<DocumentRow | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const now = useNow();
  const [live, setLive] = useState(false);
  const docsRef = useRef<DocumentRow[]>([]);

  const pushToast = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), 7000);
  }, []);

  const loadLinks = useCallback(async () => {
    const { data } = await getSupabase()
      .from("share_links")
      .select(LINK_COLUMNS)
      .order("created_at", { ascending: false });
    if (data) setLinks(data as ShareLinkRow[]);
  }, []);

  const loadAll = useCallback(async () => {
    const sb = getSupabase();
    const [d, l, a] = await Promise.all([
      sb.from("documents").select("*").order("created_at", { ascending: false }),
      sb.from("share_links").select(LINK_COLUMNS).order("created_at", { ascending: false }),
      sb.from("access_logs").select(LOG_COLUMNS).order("created_at", { ascending: false }).limit(25),
    ]);
    if (d.data) {
      docsRef.current = d.data as DocumentRow[];
      setDocs(d.data as DocumentRow[]);
    } else if (d.error) {
      setAuthError(errorMessage(d.error));
    }
    if (l.data) setLinks(l.data as ShareLinkRow[]);
    if (a.data) setLogs(a.data as AccessLogRow[]);
  }, []);

  // Sign in anonymously, load data, then listen for opens in real time
  useEffect(() => {
    if (!isConfigured) return;
    let channel: RealtimeChannel | null = null;
    let cancelled = false;

    ensureUser()
      .then(async (uid) => {
        if (cancelled) return;
        setUserId(uid);
        await loadAll();
        const sb = getSupabase();
        await sb.realtime.setAuth(); // make sure Realtime uses this user's JWT, so RLS lets the rows through
        if (cancelled) return;
        channel = sb
          .channel(`access-logs:${uid}`)
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "access_logs", filter: `owner_id=eq.${uid}` },
            (payload) => {
              const row = payload.new as AccessLogRow;
              setLogs((all) => [row, ...all.filter((x) => x.id !== row.id)].slice(0, 25));
              const doc = docsRef.current.find((x) => x.id === row.document_id);
              const what = docTypeLabel(doc?.doc_type);
              if (row.result === "opened") {
                pushToast({
                  tone: "success",
                  title: `Opened by ${row.recipient_label ?? "someone"}`,
                  body: `${what} · viewable for 5 minutes`,
                });
              } else {
                pushToast({
                  tone: "warning",
                  title: `${row.recipient_label ?? "Someone"} was blocked`,
                  body: `${what} · ${RESULT_TEXT[row.result].replace("Blocked: ", "")}`,
                });
              }
              loadLinks();
            },
          )
          .subscribe((status) => setLive(status === "SUBSCRIBED"));
      })
      .catch((err) => setAuthError(errorMessage(err)));

    return () => {
      cancelled = true;
      if (channel) getSupabase().removeChannel(channel);
    };
  }, [loadAll, loadLinks, pushToast]);

  // Gentle refresh so purged files and new view counts show up on their own
  useEffect(() => {
    if (!userId) return;
    const refresh = setInterval(loadAll, 10000);
    return () => clearInterval(refresh);
  }, [userId, loadAll]);

  if (!isConfigured) return <SetupNeeded />;

  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-20 pt-6 sm:pt-10">
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((all) => all.filter((t) => t.id !== id))} />

      <header className="mb-6">
        <div className="flex items-center justify-between">
          <Logo />
          <span
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              live ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
            }`}
            title="Live alerts when someone opens your link"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-emerald-500 animate-pulse" : "bg-slate-400"}`} />
            {live ? "Live" : "Connecting"}
          </span>
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Stop sending your passport over KakaoTalk.
        </h1>
        <p className="mt-2 text-slate-600">
          Share ID copies through one-time links. The receiver sees the file for 5 minutes, you see every open,
          and the file deletes itself.
        </p>
      </header>

      {authError && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <p className="font-semibold">Couldn&apos;t connect</p>
          <p className="mt-1">{authError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-2 font-semibold text-rose-800 underline"
          >
            Try again
          </button>
        </div>
      )}

      {userId ? (
        <UploadForm
          userId={userId}
          onUploaded={(doc) => {
            docsRef.current = [doc, ...docsRef.current];
            setDocs((all) => [doc, ...(all ?? [])]);
            setSharing(doc);
          }}
        />
      ) : (
        !authError && (
          <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" aria-label="Loading" />
        )
      )}

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">My documents</h2>
        {docs === null ? null : docs.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            Nothing stored. Uploaded files show up here with their delete countdown.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {docs.map((doc) => (
              <DocumentCard
                key={doc.id}
                doc={doc}
                now={now}
                links={links.filter((l) => l.document_id === doc.id)}
                onShare={() => setSharing(doc)}
                onChanged={loadLinks}
                onDeleted={(id) => {
                  docsRef.current = docsRef.current.filter((x) => x.id !== id);
                  setDocs((all) => (all ?? []).filter((x) => x.id !== id));
                  setLinks((all) => all.filter((l) => l.document_id !== id));
                  setLogs((all) => all.filter((l) => l.document_id !== id));
                }}
              />
            ))}
          </div>
        )}
      </section>

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Access log</h2>
        {logs.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            Every open and every blocked attempt appears here, live.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
            {logs.map((log) => {
              const ok = log.result === "opened";
              const doc = docs?.find((x) => x.id === log.document_id);
              return (
                <li key={log.id} className="flex items-start gap-3 px-4 py-3">
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      ok ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                    }`}
                    aria-hidden
                  >
                    {ok ? "✓" : "!"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">
                      {ok ? `Opened by ${log.recipient_label}` : `${RESULT_TEXT[log.result]} · ${log.recipient_label ?? "unknown"}`}
                    </p>
                    <p className="text-xs text-slate-500">
                      {docTypeLabel(doc?.doc_type)} · {timeAgo(log.created_at, now)}
                      {log.ip_prefix ? ` · ${log.ip_prefix}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <footer className="mt-10 space-y-2 text-xs leading-relaxed text-slate-500">
        <p>
          🔒 Private storage, no public URLs. Receivers get a signed URL that dies after 5 minutes. Links are
          256-bit random and only their hash is stored. Files delete themselves after 30 days at most.
        </p>
        <p>You&apos;re signed in anonymously: your documents are tied to this browser.</p>
      </footer>

      {sharing && (
        <LinkDialog doc={sharing} onClose={() => setSharing(null)} onCreated={loadLinks} />
      )}
    </main>
  );
}

function SetupNeeded() {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-10">
      <Logo />
      <div className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
        <p className="font-semibold">Supabase isn&apos;t connected yet</p>
        <p className="mt-2">
          Set <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> (the publishable key) in{" "}
          <code className="font-mono">.env.local</code> or in Vercel, then rebuild.
        </p>
      </div>
    </main>
  );
}
