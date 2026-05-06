"use client";

import { explorerTx } from "@/lib/staking";

export type Status =
  | { kind: "idle" }
  | { kind: "pending"; message: string }
  | { kind: "success"; message: string; signature?: string }
  | { kind: "error"; message: string };

export function StatusBanner({ status }: { status: Status }) {
  if (status.kind === "idle") return null;

  const palette: Record<Exclude<Status["kind"], "idle">, string> = {
    pending: "border-amber-500/30 bg-amber-500/10 text-amber-200",
    success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
    error: "border-rose-500/30 bg-rose-500/10 text-rose-200",
  };

  return (
    <div
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${palette[status.kind]}`}
    >
      <span className="font-medium">{status.message}</span>
      {status.kind === "success" && status.signature ? (
        <a
          href={explorerTx(status.signature)}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 underline underline-offset-2 hover:text-white"
        >
          View on Explorer ↗
        </a>
      ) : null}
    </div>
  );
}
