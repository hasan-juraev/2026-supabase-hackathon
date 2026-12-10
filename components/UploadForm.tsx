"use client";

import { useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { reencodeImage } from "@/lib/image";
import {
  DOC_TYPES,
  MAX_FILE_BYTES,
  RETENTION_OPTIONS,
  errorMessage,
  formatDate,
  type DocType,
  type DocumentRow,
} from "@/lib/docdrop";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif", "image/gif"];

export function UploadForm({
  userId,
  onUploaded,
}: {
  userId: string;
  onUploaded: (doc: DocumentRow) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [docType, setDocType] = useState<DocType>("passport");
  const [retention, setRetention] = useState(3); // 7 days
  const [watermarkOn, setWatermarkOn] = useState(true);
  const [purpose, setPurpose] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isPdf = file?.type === "application/pdf" || /\.pdf$/i.test(file?.name ?? "");
  const isImage = !!file && !isPdf && (file.type.startsWith("image/") || IMAGE_TYPES.includes(file.type));
  const watermarkText = `For ${purpose.trim() || "verification"} only, ${formatDate(new Date())}`;

  function pick(f: File | null) {
    setError(null);
    if (!f) return setFile(null);
    const pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    if (!pdf && !f.type.startsWith("image/")) {
      setError("Only images (JPG, PNG, WebP) or PDF files.");
      return setFile(null);
    }
    if (pdf && f.size > MAX_FILE_BYTES) {
      setError("PDFs must be 10 MB or smaller.");
      return setFile(null);
    }
    setFile(f);
  }

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file || busy) return;
    setError(null);
    const sb = getSupabase();
    let path: string | null = null;
    try {
      let body: Blob;
      let ext: "jpg" | "pdf";
      let mime: string;
      if (isPdf) {
        body = new Blob([file], { type: "application/pdf" });
        ext = "pdf";
        mime = "application/pdf";
      } else {
        setBusy("Removing location data…");
        body = await reencodeImage(file, watermarkOn ? watermarkText : undefined);
        ext = "jpg";
        mime = "image/jpeg";
      }
      if (body.size > MAX_FILE_BYTES) throw new Error("That file is over the 10 MB limit.");

      setBusy("Uploading…");
      path = `${userId}/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await sb.storage.from("documents").upload(path, body, {
        contentType: mime,
        upsert: false,
        cacheControl: "0",
      });
      if (upErr) {
        path = null;
        throw upErr;
      }

      const baseName = file.name.replace(/\.[^.]+$/, "").slice(0, 190) || "document";
      const { data, error: insErr } = await sb
        .from("documents")
        .insert({
          doc_type: docType,
          file_name: `${baseName}.${ext}`,
          storage_path: path,
          mime_type: mime,
          size_bytes: body.size,
          delete_at: new Date(Date.now() + RETENTION_OPTIONS[retention].ms).toISOString(),
        })
        .select()
        .single();
      if (insErr) throw insErr;

      onUploaded(data as DocumentRow);
      setFile(null);
      setPurpose("");
      if (fileInput.current) fileInput.current.value = "";
    } catch (err) {
      // never leave an orphan file without a row (the purge job only sees rows)
      if (path) await sb.storage.from("documents").remove([path]);
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <form onSubmit={upload} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="text-lg font-semibold">Upload a document</h2>
      <p className="mt-1 text-sm text-slate-600">
        Use a sample for the demo, never a real passport.
      </p>

      <label
        className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
          file ? "border-indigo-300 bg-indigo-50/60" : "border-slate-300 hover:border-indigo-300 hover:bg-slate-50"
        }`}
      >
        <input
          ref={fileInput}
          type="file"
          accept="image/*,application/pdf"
          className="sr-only"
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
        {file ? (
          <>
            <span className="font-medium text-slate-900 break-all">{file.name}</span>
            <span className="mt-1 text-xs text-slate-500">Tap to choose a different file</span>
          </>
        ) : (
          <>
            <span className="font-medium text-indigo-700">Choose a photo or PDF</span>
            <span className="mt-1 text-xs text-slate-500">JPG, PNG, WebP or PDF, up to 10 MB</span>
          </>
        )}
      </label>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="text-sm">
          <span className="font-medium text-slate-700">Type</span>
          <select
            value={docType}
            onChange={(e) => setDocType(e.target.value as DocType)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            {DOC_TYPES.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="font-medium text-slate-700">Delete after</span>
          <select
            value={retention}
            onChange={(e) => setRetention(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            {RETENTION_OPTIONS.map((o, i) => (
              <option key={o.label} value={i}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {isImage && (
        <div className="mt-4 rounded-xl bg-slate-50 p-3">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={watermarkOn}
              onChange={(e) => setWatermarkOn(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
            Add a watermark
          </label>
          {watermarkOn && (
            <>
              <input
                value={purpose}
                onChange={(e) => setPurpose(e.target.value.slice(0, 60))}
                placeholder="Purpose, e.g. Seoul Realty lease"
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <p className="mt-1.5 text-xs text-rose-700/80">“{watermarkText}”</p>
            </>
          )}
        </div>
      )}

      {isImage && (
        <p className="mt-3 flex items-start gap-2 text-xs text-slate-600">
          <span aria-hidden>🛡️</span>
          The image is redrawn in your browser before upload, so hidden location data (EXIF/GPS) is removed.
        </p>
      )}

      {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

      <button
        type="submit"
        disabled={!file || !!busy}
        className="mt-4 w-full rounded-xl bg-indigo-600 px-4 py-3 font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
      >
        {busy ?? "Upload securely"}
      </button>
    </form>
  );
}
