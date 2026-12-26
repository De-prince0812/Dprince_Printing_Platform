"use client";

import { useCallback, useEffect, useState } from "react";
import type { SubmitEvent } from "react";

import { useSession } from "@/components/session-provider";
import { apiRequest } from "@/lib/api";

type Service = {
  id: string;
  name: string;
  description: string;
  category: string;
  sortOrder: number;
  isActive: boolean;
};

// The server checks these too.
const CATEGORIES = [
  { value: "printing_branding", label: "Printing & Branding" },
  { value: "souvenirs_gifts", label: "Souvenirs & Gifts" },
];

const emptyForm = { name: "", category: "printing_branding", description: "", sortOrder: "0" };

const input = "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-ink";
const primary = "rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50";
const secondary = "rounded-xl border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand disabled:opacity-50";

const messageFrom = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

export default function AdminServicesPage() {
  const { user } = useSession();
  const isAdmin = user?.roles.includes("admin") ?? false;

  const [services, setServices] = useState<Service[] | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await apiRequest<Service[]>("/api/admin/services");
      setServices(result.data);
    } catch (loadError) {
      setError(messageFrom(loadError));
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  const reset = () => {
    setEditingId(null);
    setForm(emptyForm);
  };

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setNotice(await work());
      await load();
    } catch (actionError) {
      setError(messageFrom(actionError));
    } finally {
      setBusy(false);
    }
  }

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      const body = { ...form, sortOrder: Number(form.sortOrder) };
      const result = await apiRequest<Service>(
        editingId ? `/api/admin/services/${editingId}` : "/api/admin/services",
        { method: editingId ? "PATCH" : "POST", body }
      );
      reset();
      return result.message;
    });
  }

  const toggle = (service: Service) =>
    run(async () => {
      await apiRequest(`/api/admin/services/${service.id}`, {
        method: "PATCH",
        body: { isActive: !service.isActive },
      });
      return `${service.name} was ${service.isActive ? "deactivated" : "reactivated"}.`;
    });

  function edit(service: Service) {
    setEditingId(service.id);
    setForm({
      name: service.name,
      category: service.category,
      description: service.description,
      sortOrder: String(service.sortOrder),
    });
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-3xl font-bold text-ink">Services</h1>

      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{notice}</p>}

      <form onSubmit={save} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold text-ink">{editingId ? "Edit service" : "Add a service"}</h2>
        <div className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr]">
          <label className="text-sm text-zinc-600">
            Name
            <input className={input} required minLength={2} maxLength={100} value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="text-sm text-zinc-600">
            Category
            <select className={input} value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label className="text-sm text-zinc-600">
            Sort order
            <input className={input} type="number" min={0} max={9999} step={1} required value={form.sortOrder}
              onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} />
          </label>
        </div>
        <label className="block text-sm text-zinc-600">
          Description
          <textarea className={input} rows={2} maxLength={500} value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <div className="flex gap-2">
          <button type="submit" className={primary} disabled={busy}>
            {editingId ? "Save changes" : "Add service"}
          </button>
          {editingId && <button type="button" className={secondary} onClick={reset}>Cancel</button>}
        </div>
      </form>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold text-ink">All services</h2>
        {services === null && <p className="mt-2 text-sm text-zinc-600">Loading...</p>}
        {services?.length === 0 && <p className="mt-2 text-sm text-zinc-600">No services yet.</p>}
        <ul className="mt-2 divide-y divide-zinc-100">
          {services?.map((service) => (
            <li key={service.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-semibold text-ink">
                  {service.name}
                  {!service.isActive && <span className="ml-2 text-red-700">(Inactive)</span>}
                </p>
                <p className="text-zinc-600">
                  {CATEGORIES.find((c) => c.value === service.category)?.label} · order {service.sortOrder}
                </p>
                {service.description && <p className="text-zinc-700">{service.description}</p>}
              </div>
              <div className="flex gap-2">
                <button type="button" className={secondary} disabled={busy} onClick={() => edit(service)}>Edit</button>
                <button type="button" className={secondary} disabled={busy} onClick={() => void toggle(service)}>
                  {service.isActive ? "Deactivate" : "Reactivate"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
