"use client";

import { useEffect, useState } from "react";

import { useSession } from "@/components/session-provider";
import { apiRequest } from "@/lib/api";

type Options = { designerId: string | null; designers: { id: string; name: string }[] };

const button = "rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50";

export function AssignmentPanel({ orderId, status, onChanged }: {
  orderId: string;
  status: string;
  onChanged: () => void;
}) {
  const { user } = useSession();
  const roles = user?.roles ?? [];
  const manages = (roles.includes("secretary") || roles.includes("admin")) &&
    ["Requested", "In Design", "Proof Sent", "Changes Requested"].includes(status);
  const canStart = (roles.includes("designer") || roles.includes("admin")) &&
    (status === "Requested" || status === "Changes Requested");

  const [options, setOptions] = useState<Options | null>(null);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!manages) return;
    let active = true;
    apiRequest<Options>(`/api/orders/${orderId}/assignments`)
      .then((res) => {
        if (!active) return;
        setOptions(res.data);
        setChosen(res.data.designerId ?? "");
      })
      .catch((err) => {
        if (active) setMessage(err instanceof Error ? err.message : "Could not load designers.");
      });
    return () => {
      active = false;
    };
  }, [manages, orderId]);

  async function send(path: string, body?: unknown) {
    setBusy(true);
    setMessage("");
    try {
      const res = await apiRequest(`/api/orders/${orderId}/${path}`, { method: "POST", body });
      setMessage(res.message);
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  if (!manages && !canStart) return null;

  return (
    <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
      <h2 className="font-heading text-xl font-bold text-ink">Design</h2>
      {manages && options && (
        <div className="flex flex-wrap gap-2">
          <select aria-label="Designer" value={chosen} onChange={(e) => setChosen(e.target.value)}
            className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm">
            <option value="">{options.designers.length ? "Choose a designer" : "No active designers"}</option>
            {options.designers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <button type="button" className={button} disabled={busy || !chosen}
            onClick={() => void send("assignments", { staffId: chosen, role: "designer" })}>
            Assign designer
          </button>
        </div>
      )}
      {canStart && (
        <button type="button" className={button} disabled={busy} onClick={() => void send("start-design")}>
          Start design
        </button>
      )}
      {message && <p role="status" className="text-sm text-zinc-700">{message}</p>}
    </section>
  );
}
