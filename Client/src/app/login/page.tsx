"use client";
import { homeFor } from "@/lib/home";

import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/session-provider";
import { AuthShell } from "@/components/auth-shell";
import { PasswordInput } from "@/components/password-input";
import { readNextFromLocation, withNext } from "@/lib/redirect";

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

const inputClass =
  "mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-zinc-500";

export default function LoginPage() {
  const router = useRouter();
  const { status, user, login } = useSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [next, setNext] = useState<string | null>(null);

  useEffect(() => {
    setNext(readNextFromLocation());
  }, []);

  useEffect(() => {
    if (status !== "authenticated" || !user) return;

    if (user.mustChangePassword === true) {
      router.replace(
        withNext("/change-password", readNextFromLocation())
      );
      return;
    }

    router.replace(readNextFromLocation() ?? homeFor(user.roles));
  }, [status, user, router]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setError("Please enter your email and password.");
      return;
    }

    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    setSubmitting(true);

    try {
      const loggedInUser = await login(cleanEmail, password);

      setPassword("");

      if (loggedInUser.mustChangePassword === true) {
        router.replace(
          withNext("/change-password", readNextFromLocation())
        );
      } else {
        router.replace(readNextFromLocation() ?? homeFor(loggedInUser.roles));
      }
    } catch (err) {
      setPassword("");
      setError(
        err instanceof Error ? err.message : "Login failed. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Log in"
      subtitle={
        next
          ? "Log in to continue with your order"
          : "Please enter your details"
      }
      footer={
        <>
          Are you new?{" "}
          <Link
            href={withNext("/register", next)}
            className="font-semibold text-zinc-900 underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="email" className="block text-xs text-zinc-500">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-xs text-zinc-500">
            Password
          </label>
          <PasswordInput
            id="password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
          />
        </div>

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
          {submitting ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </AuthShell>
  );
}