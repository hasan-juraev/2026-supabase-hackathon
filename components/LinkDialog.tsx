"use client";

import { useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { docTypeLabel, errorMessage, type DocumentRow } from "@/lib/docdrop";

const HOUR_OPTIONS = [1, 6, 24, 48, 72];

export function LinkDialog({
  doc,
  onClose,
  onCreated,
}: {
  doc: DocumentRow;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [label, setLabel] = useState("");
  const [views, setViews] = useState(1);
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const { data, error: rpcErr } = await getSupabase().rpc("create_share_link", {
      p_document_id: doc.id,
      p_recipient_label: label.trim(),
      p_max_views: views,
      p_valid_hours: hours,
    });
    setBusy(false);
    if (rpcErr || typeof data !== "string") {
      setError(errorMessage(rpcErr ?? "Could not create the link."));
      return;
    }
    // The token goes in the #fragment, so it never reaches any server log.
    setLink(`${window.location.origin}/v#${data}`);
    onCreated();
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy failed. Select the link and copy it by hand.");
    }
  }

  async function share() {
    if (!link || !navigator.share) return;
    try {
      await navigator.share({ title: `${docTypeLabel(doc.doc_type)} via DocDrop`, url: link });
    } catch {
      /* share sheet closed */
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create share link"
      onClick={(e) => {
        if (e.target === e.currentTarget && !link) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        {!link ? (
          <form onSubmit={create}>
            <h2 className="text-lg font-semibold">Share {docTypeLabel(doc.doc_type).toLowerCase()}</h2>
            <p className="mt-1 text-sm text-slate-600 break-all">{doc.file_name}</p>

            <label className="mt-4 block text-sm">
              <span className="font-medium text-slate-700">Who is it for?</span>
              <input
                autoFocus
                required
                maxLength={80}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Seoul Realty"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="text-sm">
                <span className="font-medium text-slate-700">Views</span>
                <select
                  value={views}
                  onChange={(e) => setViews(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? "1 view (one-time)" : `${n} views`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="font-medium text-slate-700">Link valid for</span>
                <select
                  value={hours}
                  onChange={(e) => setHours(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {HOUR_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {h === 1 ? "1 hour" : `${h} hours`}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <p className="mt-3 text-xs text-slate-500">
              Each view shows the file for 5 minutes. You can revoke the link at any time.
            </p>

            {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !label.trim()}
                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300"
              >
                {busy ? "Creating…" : "Create link"}
              </button>
            </div>
          </form>
        ) : (
          <div>
            <h2 className="text-lg font-semibold">Link for {label.trim()}</h2>
            <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <strong>Copy it now.</strong> This link is shown only once: we store just its hash, so nobody
              (us included) can show it again.
            </div>
            <input
              readOnly
              value={link}
              onFocus={(e) => e.currentTarget.select()}
              className="mt-3 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs"
            />
            {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={copy}
                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 font-semibold text-white hover:bg-indigo-700"
              >
                {copied ? "Copied ✓" : "Copy link"}
              </button>
              {typeof navigator !== "undefined" && "share" in navigator && (
                <button
                  type="button"
                  onClick={share}
                  className="rounded-xl border border-slate-300 px-4 py-2.5 font-medium text-slate-700 hover:bg-slate-50"
                >
                  Share…
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 w-full rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
