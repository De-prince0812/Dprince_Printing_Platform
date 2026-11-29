"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/session-provider";


// This is the account page component. It displays the user's account information and provides a logout button.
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

  // Handle the logout process when the user clicks the logout button.
  async function handleLogout() {
    setError("");
    try {
      await logout();
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Logout failed.");
    }
  }

  // Display different content based on the session status.
  if (status === "loading" || status === "unauthenticated") {
    return (
      <main className="flex flex-1 items-center justify-center px-4">
        <p className="text-zinc-600">Loading...</p>
      </main>
    );
  }

  // If there was an error fetching the user data or if the user is not available, show an error message.
  if (status === "error" || !user) {
    return (
      <main className="flex flex-1 items-center justify-center px-4">
        <p className="text-zinc-600">
          We could not reach the server. Please try again in a moment.
        </p>
      </main>
    );
  }

  return (
    <main className="flex flex-1 items-center justify-center bg-zinc-100 px-4 py-10">
      <div className="w-full max-w-md rounded-lg bg-white p-6 text-zinc-900 shadow">
        <h1 className="text-2xl font-semibold">My account</h1>

        <dl className="mt-5 space-y-3 text-sm">
          <div>
            <dt className="text-zinc-500">Name</dt>
            <dd className="font-medium">{user.name}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Email</dt>
            <dd className="font-medium">{user.email}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Phone</dt>
            <dd className="font-medium">{user.phone}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Role</dt>
            <dd className="font-medium">{user.roles.join(", ")}</dd>
          </div>
        </dl>

        {error && (
          <p role="alert" className="mt-4 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <button
          onClick={handleLogout}
          className="mt-6 w-full rounded bg-zinc-900 px-4 py-2 font-medium text-white"
        >
          Log out
        </button>
      </div>
    </main>
  );
}