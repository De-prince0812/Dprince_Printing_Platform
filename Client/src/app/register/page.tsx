"use client";

import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/session-provider";
import { AuthShell } from "@/components/auth-shell";
import { PasswordInput } from "@/components/password-input";
import { apiRequest } from "@/lib/api";
import { readNextFromLocation, withNext } from "@/lib/redirect";

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;
// Same formats the backend accepts: 08012345678, +2348012345678, 2348012345678
const PHONE_PATTERN = /^(0\d{10}|\+234\d{10}|234\d{10})$/;
const MIN_PASSWORD_LENGTH = 8;

const inputClass =
  "mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-zinc-500";

export default function RegisterPage() {
  const router = useRouter();
  const { status, login } = useSession();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // The page the visitor wanted before being asked to register (or null).
  const [next, setNext] = useState<string | null>(null);

  // Read ?next= once, in the browser.
  useEffect(() => {
    setNext(readNextFromLocation());
  }, []);

  // Already logged in? Go on to the wanted page.
  useEffect(() => {
    if (status === "authenticated") {
      router.replace(readNextFromLocation() ?? "/dashboard");
    }
  }, [status, router]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.replace(/[\s()-]/g, "");

    if (!cleanName || !cleanEmail || !cleanPhone || !password) {
      setError("Please fill in all the fields.");
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!PHONE_PATTERN.test(cleanPhone)) {
      setError("Please enter a valid Nigerian phone number, for example 08012345678.");
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Your password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setError("The two passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      // Note: no role is sent. The server always creates a customer.
      await apiRequest("/api/auth/register", {
        method: "POST",
        body: {
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          password,
        },
      });

      // Log the new customer in straight away.
      await login(cleanEmail, password);
      setPassword("");
      setConfirmPassword("");
      router.replace(readNextFromLocation() ?? "/dashboard");
    } catch (err) {
      setPassword("");
      setConfirmPassword("");
      setError(
        err instanceof Error
          ? err.message
          : "Registration failed. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Create an account"
      subtitle={
        next
          ? "Create an account to continue with your order"
          : "Please enter your details"
      }
      footer={
        <>
          Already have an account?{" "}
          <Link
            href={withNext("/login", next)}
            className="font-semibold text-zinc-900 underline"
          >
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="name" className="block text-xs text-zinc-500">
            Full name
          </label>
          <input
            id="name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="email" className="block text-xs text-zinc-500">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="phone" className="block text-xs text-zinc-500">
            Phone number
          </label>
          <input
            id="phone"
            type="tel"
            autoComplete="tel"
            placeholder="08012345678"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-xs text-zinc-500">
            Password (at least {MIN_PASSWORD_LENGTH} characters)
          </label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
          />
        </div>

        <div>
          <label htmlFor="confirmPassword" className="block text-xs text-zinc-500">
            Confirm password
          </label>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={setConfirmPassword}
          />
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-zinc-800 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {submitting ? "Creating account..." : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
}