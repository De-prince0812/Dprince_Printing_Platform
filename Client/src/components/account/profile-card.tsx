"use client";

import { useState } from "react";
import type { SubmitEvent } from "react";
import { apiRequest } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import type { SessionUser } from "@/components/session-provider";

const MIN_NAME = 2;
const MAX_NAME = 80;
// Same formats the backend accepts.
const PHONE_PATTERN = /^(0\d{10}|\+234\d{10}|234\d{10})$/;

const inputClass =
  "mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-zinc-500 disabled:bg-zinc-50 disabled:text-zinc-500";

export function ProfileCard() {
  const { user, updateUser } = useSession();

  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);

  if (!user) return null;

  // Only customers edit their own profile here.
  // Staff accounts are managed by the Admin.
  const canEdit = user.roles.includes("customer");

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;

    setError("");
    setSuccess("");

    const cleanName = name.trim();
    const cleanPhone = phone.replace(/[\s()-]/g, "");

    if (cleanName.length < MIN_NAME || cleanName.length > MAX_NAME) {
      setError(`Your name must be between ${MIN_NAME} and ${MAX_NAME} characters.`);
      return;
    }
    if (!PHONE_PATTERN.test(cleanPhone)) {
      setError("Please enter a valid phone number.");
      return;
    }

    // Send only what changed.
    const body: { name?: string; phone?: string } = {};
    if (cleanName !== user.name) body.name = cleanName;
    if (cleanPhone !== user.phone) body.phone = cleanPhone;

    if (Object.keys(body).length === 0) {
      setSuccess("There are no changes to save.");
      return;
    }

    setSaving(true);
    try {
      const result = await apiRequest<SessionUser>("/api/account/profile", {
        method: "PATCH",
        body,
      });
      updateUser(result.data);
      setName(result.data.name);
      setPhone(result.data.phone);
      setSuccess("Your profile was updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-5">
      <h2 className="font-heading text-xl font-bold text-ink">Profile</h2>

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        <div>
          <label htmlFor="profile-name" className="block text-xs text-zinc-500">
            Full name
          </label>
          <input
            id="profile-name"
            type="text"
            autoComplete="name"
            value={name}
            disabled={!canEdit}
            onChange={(e) => {
              setName(e.target.value);
              setSuccess("");
            }}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="profile-phone" className="block text-xs text-zinc-500">
            Phone number
          </label>
          <input
            id="profile-phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            disabled={!canEdit}
            onChange={(e) => {
              setPhone(e.target.value);
              setSuccess("");
            }}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="profile-email" className="block text-xs text-zinc-500">
            Email (cannot be changed here)
          </label>
          <input
            id="profile-email"
            type="email"
            value={user.email}
            disabled
            className={inputClass}
          />
        </div>

        <p className="text-sm text-zinc-600">
          Role: <span className="font-medium text-ink">{user.roles.join(", ")}</span>
        </p>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        {success && (
          <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
            {success}
          </p>
        )}

        {canEdit ? (
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save changes"}
          </button>
        ) : (
          <p className="text-sm text-zinc-500">
            Staff profiles are managed by the Admin.
          </p>
        )}
      </form>
    </section>
  );
}