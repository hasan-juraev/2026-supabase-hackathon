"use client";

import { useEffect, useState } from "react";
import { callOpenLink, isConfigured } from "@/lib/supabase";
import { docTypeLabel, formatCountdown } from "@/lib/docdrop";
import { Logo } from "./Logo";
import { useNow } from "@/lib/useNow";

type Peek = {
  recipient_label: string;
  doc_type: string;
  views_left: number;
  expires_at: string;
};

type View = { url: string; mime: string | null; until: number; viewsLeft: number };

type State =
  | { kind: "loading" }
  | { kind: "unavailable"; reason: string }
  | { kind: "ready"; peek: Peek }
  | { kind: "opening"; peek: Peek }
  | { kind: "viewing"; peek: Peek; view: View }
  | { kind: "done"; peek: Peek };

const REASONS: Record<string, { title: string; body: string }> = {
  used_up: {
    title: "This link was already used.",
    body: "It only opens a set number of times. Ask the sender for a new link if you still need the document.",
  },
  expired: {
    title: "This link has expired.",
    body: "Ask the sender for a new link if you still need the document.",
  },
  revoked: {
    title: "The sender revoked this link.",
    body: "It no longer opens. Contact the sender if you think this is a mistake.",
  },
  not_found: {
    title: "This link doesn't work.",
    body: "The document may have been deleted, or the link was copied incompletely.",
  },
  invalid: {
    title: "This link is incomplete.",
    body: "Make sure you opened the whole link, including the part after the # sign.",
  },
  rate_limited: {
    title: "Too many attempts.",
    body: "Wait a few minutes, then try again.",
  },
  server_error: {
    title: "Something went wrong.",
    body: "The document couldn't be loaded. Try again in a moment.",
  },
  not_configured: {
    title: "DocDrop isn't connected yet.",
    body: "The app is missing its Supabase settings.",
  },
};

function readToken(): string | null {
  const token = window.location.hash.replace(/^#/, "").trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(token) ? token : null;
}

function escapeXml(s: string) {
  return s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Tiled "shared with <name>" overlay: makes a screenshot traceable to the receiver. */
function watermarkBackground(label: string): string {
  const text = escapeXml(`${label} · via DocDrop · ${new Date().toLocaleDateString("en-GB")}`);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='320' height='160'><text x='160' y='80' text-anchor='middle' transform='rotate(-24 160 80)' font-family='sans-serif' font-size='15' font-weight='600' fill='rgba(15,23,42,0.16)'>${text}</text></svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}

export function ReceiverView() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [token, setToken] = useState<string | null>(null);
  const now = useNow();

  useEffect(() => {
    let cancelled = false;
    async function peek() {
      if (!isConfigured) return setState({ kind: "unavailable", reason: "not_configured" });
      const t = readToken();
      setToken(t);
      if (!t) return setState({ kind: "unavailable", reason: "invalid" });
      try {
        const res = await callOpenLink(t, "peek");
        if (cancelled) return;
        if (!res.ok) return setState({ kind: "unavailable", reason: res.reason });
        if (res.status !== "active") return setState({ kind: "unavailable", reason: res.status ?? "not_found" });
        setState({
          kind: "ready",
          peek: {
            recipient_label: res.recipient_label ?? "",
            doc_type: res.doc_type ?? "other",
            views_left: res.views_left ?? 0,
            expires_at: res.expires_at ?? "",
          },
        });
      } catch {
        if (!cancelled) setState({ kind: "unavailable", reason: "server_error" });
      }
    }
    peek();
    window.addEventListener("hashchange", peek);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", peek);
    };
  }, []);

  // hide the file when its 5 minutes are up
  useEffect(() => {
    if (state.kind !== "viewing") return;
    const peek = state.peek;
    const id = setTimeout(
      () => setState({ kind: "done", peek }),
      Math.max(0, state.view.until - Date.now()),
    );
    return () => clearTimeout(id);
  }, [state]);

  async function open() {
    if (state.kind !== "ready" || !token) return;
    const peek = state.peek;
    setState({ kind: "opening", peek });
    try {
      const res = await callOpenLink(token, "open");
      if (!res.ok || !res.url) {
        return setState({ kind: "unavailable", reason: res.ok ? "server_error" : res.reason });
      }
      const seconds = res.expires_in ?? 300;
      setState({
        kind: "viewing",
        peek,
        view: {
          url: res.url,
          mime: res.mime_type ?? null,
          until: Date.now() + seconds * 1000,
          viewsLeft: res.views_left ?? 0,
        },
      });
    } catch {
      setState({ kind: "unavailable", reason: "server_error" });
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pb-16 pt-6">
      <Logo />

      {state.kind === "loading" && (
        <div className="mt-8 h-56 animate-pulse rounded-2xl border border-slate-200 bg-white" aria-label="Loading" />
      )}

      {state.kind === "unavailable" && (
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-2xl" aria-hidden>
            🔒
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">
            {(REASONS[state.reason] ?? REASONS.not_found).title}
          </h1>
          <p className="mt-2 text-slate-600">{(REASONS[state.reason] ?? REASONS.not_found).body}</p>
        </div>
      )}

      {(state.kind === "ready" || state.kind === "opening") && (
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-sm font-medium text-indigo-700">For {state.peek.recipient_label}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            A {docTypeLabel(state.peek.doc_type).toLowerCase()} was shared with you
          </h1>
          <ul className="mt-5 space-y-3 text-sm text-slate-700">
            <li className="flex gap-3">
              <span aria-hidden>⏱️</span>
              <span>After you tap View, the document is visible for 5 minutes, then hidden.</span>
            </li>
            <li className="flex gap-3">
              <span aria-hidden>👁️</span>
              <span>
                {state.peek.views_left === 1
                  ? "This link opens only once."
                  : `This link opens ${state.peek.views_left} more times.`}{" "}
                {state.peek.expires_at &&
                  `It expires in ${formatCountdown(Date.parse(state.peek.expires_at) - now)}.`}
              </span>
            </li>
            <li className="flex gap-3">
              <span aria-hidden>🔔</span>
              <span>Opening is logged and the sender is notified.</span>
            </li>
          </ul>
          <button
            type="button"
            onClick={open}
            disabled={state.kind === "opening"}
            className="mt-6 w-full rounded-xl bg-indigo-600 px-4 py-3.5 text-lg font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:bg-indigo-400"
          >
            {state.kind === "opening" ? "Opening…" : "View document"}
          </button>
        </div>
      )}

      {state.kind === "viewing" && (
        <div className="mt-6">
          <div className="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-3 bg-[var(--background)]/95 px-4 py-3 backdrop-blur">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Hidden in</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                {formatCountdown(state.view.until - Math.max(now, state.view.until - 300000))}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setState({ kind: "done", peek: state.peek })}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Hide now
            </button>
          </div>

          {state.view.mime === "application/pdf" ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <iframe
                src={state.view.url}
                title="Shared document"
                className="h-[70vh] w-full rounded-lg"
                referrerPolicy="no-referrer"
              />
              <a
                href={state.view.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 block rounded-xl bg-indigo-600 px-4 py-2.5 text-center font-semibold text-white"
              >
                Open PDF
              </a>
            </div>
          ) : (
            <div
              className="no-save relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              onContextMenu={(e) => e.preventDefault()}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, must not be proxied or cached */}
              <img
                src={state.view.url}
                alt={`Shared ${docTypeLabel(state.peek.doc_type).toLowerCase()}`}
                draggable={false}
                referrerPolicy="no-referrer"
                className="block h-auto w-full"
              />
              <div
                className="pointer-events-none absolute inset-0"
                style={{ backgroundImage: watermarkBackground(state.peek.recipient_label) }}
                aria-hidden
              />
            </div>
          )}
          <p className="mt-3 text-center text-xs text-slate-500">
            This view was logged. {state.view.viewsLeft > 0 ? `${state.view.viewsLeft} view(s) left on this link.` : "This link is now used up."}
          </p>
        </div>
      )}

      {state.kind === "done" && (
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl" aria-hidden>
            ✓
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">The document is hidden.</h1>
          <p className="mt-2 text-slate-600">
            Viewing time is over. Ask the sender for a new link if you need it again.
          </p>
        </div>
      )}

      <p className="mt-auto pt-10 text-center text-xs text-slate-500">
        DocDrop: ID copies shared through one-time links, never stored in a chat.
      </p>
    </main>
  );
}
