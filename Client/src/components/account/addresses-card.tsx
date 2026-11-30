"use client";

import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import { apiRequest } from "@/lib/api";
import { useSession } from "@/components/session-provider";

type Address = {
  id: string;
  label: string;
  street: string;
  landmark: string;
  city: string;
  state: string;
  isDefault: boolean;
};

const MAX_ADDRESSES = 6;

const LIMITS = {
  label: 30,
  street: 200,
  landmark: 200,
  city: 80,
  state: 80,
} as const;

const emptyForm = {
  label: "",
  street: "",
  landmark: "",
  city: "",
  state: "",
  isDefault: false,
};

type FormState = typeof emptyForm;

const inputClass =
  "mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-zinc-500";

const smallButton =
  "rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand disabled:opacity-60";

export function AddressesCard() {
  const { user } = useSession();
  const isCustomer = user?.roles.includes("customer") ?? false;

  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formError, setFormError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Load the customer's addresses once when the card appears.
  useEffect(() => {
    if (!isCustomer) return;
    let cancelled = false;

    async function load() {
      try {
        const result = await apiRequest<Address[]>("/api/account/addresses");
        if (!cancelled) setAddresses(result.data);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Could not load your addresses."
          );
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [isCustomer]);

  // Only customers have saved addresses here.
  if (!isCustomer) return null;

  const count = addresses?.length ?? 0;

  function setField(key: Exclude<keyof FormState, "isDefault">, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function openAdd() {
    setEditingId(null);
    setForm(emptyForm);
    setFormError("");
    setMessage("");
    setFormOpen(true);
  }

  function openEdit(address: Address) {
    setEditingId(address.id);
    setForm({
      label: address.label,
      street: address.street,
      landmark: address.landmark,
      city: address.city,
      state: address.state,
      isDefault: address.isDefault,
    });
    setFormError("");
    setMessage("");
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingId(null);
    setForm(emptyForm);
    setFormError("");
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setMessage("");

    const values = {
      label: form.label.trim(),
      street: form.street.trim(),
      landmark: form.landmark.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
    };

    if (!values.label || !values.street || !values.city || !values.state) {
      setFormError("Please fill in the label, street, city and state.");
      return;
    }

    for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
      if (values[key].length > LIMITS[key]) {
        setFormError(`The ${key} must be at most ${LIMITS[key]} characters.`);
        return;
      }
    }

    setBusy(true);
    try {
      const result = editingId
        ? await apiRequest<Address[]>(`/api/account/addresses/${editingId}`, {
            method: "PATCH",
            body: { ...values, ...(form.isDefault ? { isDefault: true } : {}) },
          })
        : await apiRequest<Address[]>("/api/account/addresses", {
            method: "POST",
            body: { ...values, isDefault: form.isDefault },
          });

      setAddresses(result.data);
      setMessage(editingId ? "Address updated." : "Address added.");
      closeForm();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Could not save the address."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSetDefault(id: string) {
    setMessage("");
    setBusy(true);
    try {
      const result = await apiRequest<Address[]>(`/api/account/addresses/${id}`, {
        method: "PATCH",
        body: { isDefault: true },
      });
      setAddresses(result.data);
      setMessage("Default address updated.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not update the address.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setMessage("");
    setBusy(true);
    try {
      const result = await apiRequest<Address[]>(`/api/account/addresses/${id}`, {
        method: "DELETE",
      });
      setAddresses(result.data);
      setConfirmDeleteId(null);
      setMessage("Address deleted.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not delete the address.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-heading text-xl font-bold text-ink">
          Saved addresses
        </h2>
        {addresses && !formOpen && (
          <button
            type="button"
            onClick={openAdd}
            disabled={count >= MAX_ADDRESSES}
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
          >
            Add address
          </button>
        )}
      </div>

      {count >= MAX_ADDRESSES && (
        <p className="mt-2 text-sm text-zinc-500">
          You have saved the maximum of {MAX_ADDRESSES} addresses.
        </p>
      )}

      {message && (
        <p role="status" className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
          {message}
        </p>
      )}

      {loadError && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {loadError}
        </p>
      )}

      {!addresses && !loadError && (
        <p className="mt-3 text-sm text-zinc-500">Loading...</p>
      )}

      {addresses && addresses.length === 0 && !formOpen && (
        <p className="mt-3 text-sm text-zinc-600">
          You have no saved addresses yet.
        </p>
      )}

      {addresses && addresses.length > 0 && (
        <ul className="mt-4 space-y-3">
          {addresses.map((address) => (
            <li key={address.id} className="rounded-lg border border-zinc-200 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink">{address.label}</span>
                {address.isDefault && (
                  <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-navy">
                    Default
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-zinc-600">
                {address.street}
                {address.landmark ? `, ${address.landmark}` : ""}
              </p>
              <p className="text-sm text-zinc-600">
                {address.city}, {address.state}
              </p>

              {confirmDeleteId === address.id ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-sm text-ink">Delete this address?</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDelete(address.id)}
                    className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                  >
                    Yes, delete
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDeleteId(null)}
                    className={smallButton}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEdit(address)}
                    className={smallButton}
                  >
                    Edit
                  </button>
                  {!address.isDefault && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSetDefault(address.id)}
                      className={smallButton}
                    >
                      Set as default
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDeleteId(address.id)}
                    className={smallButton}
                  >
                    Delete
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {formOpen && (
        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4 border-t border-zinc-200 pt-5">
          <h3 className="font-semibold text-ink">
            {editingId ? "Edit address" : "Add a new address"}
          </h3>

          <div>
            <label htmlFor="addr-label" className="block text-xs text-zinc-500">
              Label (for example Home or Work)
            </label>
            <input
              id="addr-label"
              type="text"
              value={form.label}
              onChange={(e) => setField("label", e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="addr-street" className="block text-xs text-zinc-500">
              Street address
            </label>
            <input
              id="addr-street"
              type="text"
              autoComplete="street-address"
              value={form.street}
              onChange={(e) => setField("street", e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="addr-landmark" className="block text-xs text-zinc-500">
              Area or landmark (optional)
            </label>
            <input
              id="addr-landmark"
              type="text"
              value={form.landmark}
              onChange={(e) => setField("landmark", e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="addr-city" className="block text-xs text-zinc-500">
                City
              </label>
              <input
                id="addr-city"
                type="text"
                autoComplete="address-level2"
                value={form.city}
                onChange={(e) => setField("city", e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="addr-state" className="block text-xs text-zinc-500">
                State
              </label>
              <input
                id="addr-state"
                type="text"
                autoComplete="address-level1"
                value={form.state}
                onChange={(e) => setField("state", e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={form.isDefault}
              disabled={editingId !== null && form.isDefault && addresses?.find((a) => a.id === editingId)?.isDefault === true}
              onChange={(e) =>
                setForm((current) => ({ ...current, isDefault: e.target.checked }))
              }
            />
            Make this my default address
          </label>

          {formError && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {formError}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
            >
              {busy ? "Saving..." : "Save address"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={closeForm}
              className="rounded-md border border-zinc-300 bg-white px-5 py-2.5 text-sm font-semibold text-ink hover:border-brand disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}