"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { useSession } from "@/components/session-provider";
import { apiRequest, ApiError } from "@/lib/api";
import { formatDateTime, type OrderDetail } from "@/lib/orders";
import { NOTIFICATIONS_CHANGED } from "@/lib/notification-events";

type Proof = { id: string; version: number; filename: string; approved: boolean; sentAt: string };

const button = "rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50";
const secondary = "rounded-xl border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-ink disabled:opacity-50";

// Hiding a control here is only for convenience. The server decides who may do what.
export function ProofPanel({ order, onChanged }: { order: OrderDetail; onChanged: () => void }) {
  const { user } = useSession();
  const roles = user?.roles ?? [];
  const walkIn = order.customerType === "walk_in";
  const canSend = (roles.includes("designer") || roles.includes("admin")) && order.status === "In Design";
  const canDecide = order.status === "Proof Sent" &&
    (walkIn ? roles.includes("secretary") : roles.includes("customer"));

  const [proofs, setProofs] = useState<Proof[]>([]);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (order.status === "draft") return;
    let active = true;
    apiRequest<Proof[]>(`/api/orders/${order.id}/proofs`)
      .then((res) => {
        if (!active) return;
        setProofs(res.data);
        setLoadError("");
      })
      .catch((err) => {
        if (!active) return;
        setProofs([]);
        // 403 and 404 mean this person has no proofs to see here.
        const hidden = err instanceof ApiError && (err.status === 403 || err.status === 404);
        setLoadError(hidden ? "" : "Could not load proofs.");
      });
    return () => {
      active = false;
    };
  }, [order.id, order.status, reload]);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setMessage("");
    try {
      setMessage(await work());
      setReason("");
      setConfirmed(false);
      setFile(null);
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      // Reload even after an error: a newer proof may have arrived.
      setReload((n) => n + 1);
      onChanged();
      setBusy(false);
    }
  }

  function sendProof(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    const form = event.currentTarget;
    const body = new FormData();
    body.append("file", file);
    void run(async () => {
      const res = await apiRequest(`/api/orders/${order.id}/proofs`, { method: "POST", body });
      form.reset();
      return res.message;
    });
  }

  const latest = proofs[0]; // the server sends the newest first
  const decide = (decision: "approved" | "changes_requested") =>
    void run(async () => {
      const res = await apiRequest(`/api/orders/${order.id}/proofs/${latest.id}/decision`, {
        method: "POST",
        body: decision === "approved" ? { decision, confirmed: true } : { decision, reason: reason.trim() },
      });
      return res.message;
    });

  if (!canSend && proofs.length === 0 && !loadError && !message) return null;

  return (
    <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
      <h2 className="font-heading text-xl font-bold text-ink">Proofs</h2>
      {loadError && <p role="alert" className="text-sm text-red-700">{loadError}</p>}

      <ul className="divide-y divide-zinc-100">
        {proofs.map((proof) => (
          <li key={proof.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div>
              <a href={`${process.env.NEXT_PUBLIC_API_URL}/api/files/${proof.id}/download`}
                className="break-all font-semibold text-brand hover:underline">
                Version {proof.version}: {proof.filename}
              </a>
              <p className="text-zinc-500">Sent {formatDateTime(proof.sentAt)}</p>
            </div>
            {proof.approved && (
              <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800">Approved</span>
            )}
          </li>
        ))}
      </ul>

      {canSend && (
        <form onSubmit={sendProof} className="space-y-2">
          <label className="block text-sm font-semibold text-ink" htmlFor="proof-file">Send a proof (up to 10 MB)</label>
          <input id="proof-file" type="file" accept=".jpg,.jpeg,.png,.pdf,.psd,.svg,.docx" disabled={busy}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm text-zinc-600 file:mr-3 file:cursor-pointer file:rounded-xl file:border-0 file:bg-brand file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-brand-dark" />
          <button type="submit" className={button} disabled={busy || !file}>
            {busy ? "Sending..." : "Send proof"}
          </button>
        </form>
      )}

      {canDecide && latest && (
        <div className="space-y-3 border-t border-zinc-200 pt-3">
          <p className="text-sm font-semibold text-ink">
            {walkIn ? `Record the customer’s decision on version ${latest.version}` : `Your decision on version ${latest.version}`}
          </p>
          <label className="flex items-start gap-2 text-sm text-zinc-700">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
            {walkIn
              ? "The customer saw this version and approved it for printing."
              : "I have checked this version and approve it for printing."}
          </label>
          <button type="button" className={button} disabled={busy || !confirmed} onClick={() => decide("approved")}>
            Approve design
          </button>
          <label className="block text-sm font-semibold text-ink" htmlFor="change-reason">Or describe the changes needed</label>
          <textarea id="change-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3}
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
          <button type="button" className={secondary} disabled={busy || reason.trim().length < 3}
            onClick={() => decide("changes_requested")}>
            Request changes
          </button>
        </div>
      )}

      {message && <p role="status" className="text-sm text-zinc-700">{message}</p>}
    </section>
  );
}
