"use client";

import { useLayoutEffect, useState } from "react";
import type { SubmitEvent } from "react";

import { apiRequest } from "@/lib/api";

const empty = { name: "", email: "", phone: "" };
const input = "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-ink";
const fields = [
  { key: "name", label: "Full name", type: "text" },
  { key: "email", label: "Email (used to log in)", type: "email" },
  { key: "phone", label: "Phone number", type: "tel" },
] as const;

export default function NewCustomerPage() {
  const [form, setForm] = useState(empty);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Never keep a temporary password after leaving this page.
  useLayoutEffect(() => () => setCreated(null), []);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setCreated(null);
    try {
      const res = await apiRequest<{ email: string }>("/api/customers", { method: "POST", body: form });
      const { temporaryPassword } = res as typeof res & { temporaryPassword: string };
      setCreated({ email: res.data.email, password: temporaryPassword });
      setForm(empty);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-xl space-y-4">
      <h1 className="font-heading text-3xl font-bold text-ink">New customer account</h1>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {created && (
        <div className="rounded-2xl border-2 border-accent bg-white p-4 text-sm">
          <p className="font-semibold text-ink">Temporary password for {created.email}</p>
          <p className="mt-2 select-all font-mono text-lg">{created.password}</p>
          <p className="mt-1 text-zinc-600">Give it to the customer now. It will not be shown again.</p>
          <button type="button" onClick={() => setCreated(null)}
            className="mt-3 rounded-xl border border-zinc-300 px-4 py-2 font-semibold text-ink">
            Done
          </button>
        </div>
      )}

      <form onSubmit={submit} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        {fields.map((field) => (
          <label key={field.key} className="block text-sm text-zinc-600">
            {field.label}
            <input className={input} type={field.type} required value={form[field.key]}
              onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} />
          </label>
        ))}
        <button type="submit" disabled={busy}
          className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50">
          {busy ? "Creating..." : "Create account"}
        </button>
      </form>
    </div>
  );
}
