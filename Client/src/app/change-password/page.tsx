"use client";
import { homeFor } from "@/lib/home";

import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { PasswordInput } from "@/components/password-input";
import {
  useSession,
  type SessionUser,
} from "@/components/session-provider";
import { apiRequest } from "@/lib/api";
import { readNextFromLocation } from "@/lib/redirect";

export default function ChangePasswordPage() {
  const router = useRouter();
  const { status, user, updateUser } = useSession();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/login");
      return;
    }

    if (status === "authenticated" && user?.mustChangePassword !== true) {
      const next = readNextFromLocation();
      router.replace(next && next !== "/change-password" ? next : homeFor(user?.roles));
    }
  }, [status, user, router]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("Please complete all password fields.");
      return;
    }

    if (newPassword.length < 8) {
      setError("Your new password must contain at least 8 characters.");
      return;
    }

    if (new TextEncoder().encode(newPassword).length > 72) {
      setError("Your new password must not exceed 72 bytes.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Your new password and confirmation do not match.");
      return;
    }

    if (newPassword === currentPassword) {
      setError("Your new password must be different from your current password.");
      return;
    }

    setSubmitting(true);

    try {
      const result = await apiRequest<SessionUser>("/api/account/password", {
        method: "PATCH",
        body: {
          currentPassword,
          newPassword,
        },
      });

      updateUser(result.data);

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      const next = readNextFromLocation();

      router.replace(next && next !== "/change-password" ? next : homeFor(user?.roles));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Password change failed. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (status !== "authenticated" || user?.mustChangePassword !== true) {
    return (
      <AuthShell
        title="Change your password"
        subtitle="Please wait while we check your account."
      >
        <p className="py-4 text-center text-sm text-zinc-500">
          Loading your account...
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Change your password"
      subtitle="For your account security, you must replace your temporary password before continuing."
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor="currentPassword"
            className="block text-xs text-zinc-500"
          >
            Current temporary password
          </label>
          <PasswordInput
            id="currentPassword"
            value={currentPassword}
            onChange={setCurrentPassword}
            autoComplete="current-password"
          />
        </div>

        <div>
          <label
            htmlFor="newPassword"
            className="block text-xs text-zinc-500"
          >
            New password
          </label>
          <PasswordInput
            id="newPassword"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
          />
        </div>

        <div>
          <label
            htmlFor="confirmPassword"
            className="block text-xs text-zinc-500"
          >
            Confirm new password
          </label>
          <PasswordInput
            id="confirmPassword"
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
          />
        </div>

        <p className="text-xs text-zinc-500">
          Use at least 8 characters. Your new password must be different from
          your temporary password.
        </p>

        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-zinc-800 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {submitting ? "Updating password..." : "Update password"}
        </button>
      </form>
    </AuthShell>
  );
}