"use client";

import { useState } from "react";
import { getSupabase } from "@/lib/supabase";
import {
  LINK_STATUS_LABEL,
  docTypeLabel,
  errorMessage,
  formatBytes,
  formatCountdown,
  linkStatus,
  type DocumentRow,
  type LinkStatus,
  type ShareLinkRow,
} from "@/lib/docdrop";

const STATUS_STYLE: Record<LinkStatus, string> = {
  active: "bg-emerald-100 text-emerald-800",
  used_up: "bg-slate-200 text-slate-700",
  expired: "bg-slate-200 text-slate-600",
  revoked: "bg-rose-100 text-rose-700",
};

const ICON: Record<string, string> = {
  passport: "🛂",
  residence_card: "🪪",
  transcript: "🎓",
  other: "📄",
};

export function DocumentCard({
  doc,
  links,
  now,
  onShare,
  onChanged,
  onDeleted,
}: {
  doc: DocumentRow;
  links: ShareLinkRow[];
  now: number;
  onShare: () => void;
  onChanged: () => void;
  onDeleted: (id: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const left = Date.parse(doc.delete_at) - now;
  const expired = left <= 0;

  async function preview() {
    setError(null);
    const { data, error: err } = await getSupabase()
      .storage.from("documents")
      .createSignedUrl(doc.storage_path, 60);
    if (err || !data) return setError(errorMessage(err));
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function deleteNow() {
    if (!window.confirm("Delete this file now? Every link to it stops working.")) return;
    setBusy("delete");
    setError(null);
    const sb = getSupabase();
    // File first, through the Storage API (a SQL delete would leave the file behind)
    const { error: rmErr } = await sb.storage.from("documents").remove([doc.storage_path]);
    if (rmErr) {
      setBusy(null);
      return setError(errorMessage(rmErr));
    }
    const { error: delErr } = await sb.from("documents").delete().eq("id", doc.id);
    setBusy(null);
    if (delErr) return setError(errorMessage(delErr));
    onDeleted(doc.id);
  }

  async function revoke(linkId: string) {
    setBusy(linkId);
    setError(null);
    const { error: err } = await getSupabase().rpc("revoke_share_link", { p_link_id: linkId });
    setBusy(null);
    if (err) return setError(errorMessage(err));
    onChanged();
  }

  return (
    <article
      className={`rounded-2xl border bg-white p-4 shadow-sm transition sm:p-5 ${
        expired ? "border-rose-200 opacity-60" : "border-slate-200"
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-2xl" aria-hidden>
          {ICON[doc.doc_type] ?? "📄"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900">{docTypeLabel(doc.doc_type)}</p>
          <p className="truncate text-sm text-slate-500">
            {doc.file_name}
            {doc.size_bytes ? ` · ${formatBytes(doc.size_bytes)}` : ""}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
            {expired ? "Deleting" : "Deletes in"}
          </p>
          <p
            className={`font-mono text-sm font-semibold tabular-nums ${
              expired ? "text-rose-600" : left < 60 * 60 * 1000 ? "text-rose-600" : "text-slate-800"
            }`}
          >
            {expired ? "now…" : formatCountdown(left)}
          </p>
        </div>
      </div>

      {links.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100 bg-slate-50/60">
          {links.map((l) => {
            const status = linkStatus(l, now, doc);
            return (
              <li key={l.id} className="flex items-center gap-2 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{l.recipient_label}</p>
                  <p className="text-xs text-slate-500">
                    {l.view_count}/{l.max_views} views
                    {status === "active" && ` · expires in ${formatCountdown(Date.parse(l.expires_at) - now)}`}
                  </p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>
                  {LINK_STATUS_LABEL[status]}
                </span>
                {status === "active" && (
                  <button
                    type="button"
                    onClick={() => revoke(l.id)}
                    disabled={busy === l.id}
                    className="rounded-lg px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    {busy === l.id ? "…" : "Revoke"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

      {!expired && (
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onShare}
            className="flex-1 rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Create link
          </button>
          <button
            type="button"
            onClick={preview}
            className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Preview
          </button>
          <button
            type="button"
            onClick={deleteNow}
            disabled={busy === "delete"}
            className="rounded-xl border border-rose-200 px-3 py-2.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
          >
            {busy === "delete" ? "Deleting…" : "Delete now"}
          </button>
        </div>
      )}
    </article>
  );
}
