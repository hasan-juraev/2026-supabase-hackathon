// Shared types and helpers for the sender and receiver pages.

export type DocType = "passport" | "residence_card" | "transcript" | "other";

export const DOC_TYPES: { value: DocType; label: string }[] = [
  { value: "passport", label: "Passport" },
  { value: "residence_card", label: "Residence card (ARC)" },
  { value: "transcript", label: "Transcript" },
  { value: "other", label: "Other document" },
];

export function docTypeLabel(value: string | null | undefined): string {
  return DOC_TYPES.find((d) => d.value === value)?.label ?? "Document";
}

export interface DocumentRow {
  id: string;
  doc_type: DocType;
  file_name: string;
  storage_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
  delete_at: string;
}

export interface ShareLinkRow {
  id: string;
  document_id: string;
  recipient_label: string;
  max_views: number;
  view_count: number;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export type AccessResult =
  | "opened"
  | "not_found"
  | "expired"
  | "revoked"
  | "used_up"
  | "rate_limited";

export interface AccessLogRow {
  id: number;
  link_id: string | null;
  document_id: string | null;
  recipient_label: string | null;
  result: AccessResult;
  ip_prefix: string | null;
  user_agent: string | null;
  created_at: string;
}

export const RETENTION_OPTIONS = [
  { label: "2 minutes (demo)", ms: 2 * 60 * 1000 },
  { label: "1 hour", ms: 60 * 60 * 1000 },
  { label: "1 day", ms: 24 * 60 * 60 * 1000 },
  { label: "7 days", ms: 7 * 24 * 60 * 60 * 1000 },
  { label: "30 days (max)", ms: 30 * 24 * 60 * 60 * 1000 },
];

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // matches the bucket limit

export type LinkStatus = "active" | "used_up" | "expired" | "revoked";

export function linkStatus(link: ShareLinkRow, now: number, doc?: DocumentRow): LinkStatus {
  if (link.revoked_at) return "revoked";
  if (Date.parse(link.expires_at) <= now) return "expired";
  if (doc && Date.parse(doc.delete_at) <= now) return "expired";
  if (link.view_count >= link.max_views) return "used_up";
  return "active";
}

export const LINK_STATUS_LABEL: Record<LinkStatus, string> = {
  active: "Active",
  used_up: "Used",
  expired: "Expired",
  revoked: "Revoked",
};

/** "6d 23h", "4h 12m", "3:07" */
export function formatCountdown(ms: number): string {
  if (ms <= 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function timeAgo(iso: string, now: number): string {
  const sec = Math.max(0, Math.floor((now - Date.parse(iso)) / 1000));
  if (sec < 10) return "just now";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function formatBytes(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export const RESULT_TEXT: Record<AccessResult, string> = {
  opened: "Opened",
  used_up: "Blocked: link already used",
  expired: "Blocked: link expired",
  revoked: "Blocked: link revoked",
  not_found: "Unknown link tried",
  rate_limited: "Rate limited",
};

/** Turns a Supabase / Postgres error into something a person can read. */
export function errorMessage(err: unknown): string {
  if (!err) return "Something went wrong.";
  const msg =
    typeof err === "string"
      ? err
      : typeof err === "object" && err && "message" in err
        ? String((err as { message: unknown }).message)
        : "Something went wrong.";
  if (/anonymous sign-ins are disabled/i.test(msg)) {
    return "Anonymous sign-ins are off. In Supabase: Authentication > Sign In / Providers > allow anonymous sign-ins.";
  }
  if (/mime type|invalid_mime_type/i.test(msg)) return "Only JPG, PNG, WebP or PDF files are allowed.";
  if (/exceeded the maximum allowed size|payload too large/i.test(msg)) {
    return "That file is over the 10 MB limit.";
  }
  return msg;
}
