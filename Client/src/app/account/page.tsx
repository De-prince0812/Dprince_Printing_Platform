"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/session-provider";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { ProfileCard } from "@/components/account/profile-card";
import { PasswordCard } from "@/components/account/password-card";
import { AddressesCard } from "@/components/account/addresses-card";

export default function AccountPage() {
  const router = useRouter();
  const { status, user, logout } = useSession();
  const [error, setError] = useState("");

  // Logged out? Send the visitor to the landing page.
  // This is only a convenience. Express protects the real data.
  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/");
    }
  }, [status, router]);

  async function handleLogout() {
    setError("");
    try {
      await logout();
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Logout failed.");
    }
  }

  let content;

  if (status === "loading" || status === "unauthenticated") {
    content = <p className="text-zinc-600">Loading...</p>;
  } else if (status === "error" || !user) {
    content = (
      <p className="text-zinc-600">
        We could not reach the server. Please try again in a moment.
      </p>
    );
  } else {
    content = (
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-heading text-3xl font-bold text-ink">My account</h1>
          <button
            onClick={handleLogout}
            className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand"
          >
            Log out
          </button>
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <ProfileCard />
        <PasswordCard />
        <AddressesCard />
        {/* Password and addresses sections come in the next steps. */}
      </div>
    );
  }

  return (
    <>
      <SiteHeader />
      <main className="flex-1 bg-paper">
        <div className="mx-auto max-w-3xl px-4 py-8">{content}</div>
      </main>
      <SiteFooter />
    </>
  );
}