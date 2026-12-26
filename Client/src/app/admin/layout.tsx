"use client";

import { Suspense, useEffect } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { useSession } from "@/components/session-provider";
import { Wordmark } from "@/components/wordmark";
import { NotificationBell } from "@/components/notification-bell";
import { NotificationPopups } from "@/components/notification-popups";

// Add a screen here when it exists.
const LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/staff", label: "Staff and access" },
  { href: "/orders/new", label: "New walk-in order" },
  { href: "/account", label: "My account" },
];

const linkClass = "whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-medium";

// Separate so usePathname() sits inside <Suspense>.
function NavLinks() {
  const pathname = usePathname();

  return LINKS.map((link) => (
    <Link
      key={link.href}
      href={link.href}
      aria-current={pathname === link.href ? "page" : undefined}
      className={`${linkClass} ${
        pathname === link.href ? "bg-brand text-white" : "text-ink hover:bg-paper"
      }`}
    >
      {link.label}
    </Link>
  ));
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { status, user, logout } = useSession();

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login?next=%2Fadmin");
  }, [status, router]);

  if (status !== "authenticated" || !user) {
    return <p className="p-8 text-zinc-600">Loading...</p>;
  }

  if (!user.roles.includes("admin")) {
    return (
      <div className="p-8">
        <p role="alert" className="text-red-700">This area is for the Admin only.</p>
        <Link href="/" className="mt-3 inline-block font-semibold text-brand hover:underline">
          Back to the home page
        </Link>
      </div>
    );
  }

  return (
    <div className="flex-1 bg-paper p-3 sm:p-4">
      <header className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 shadow-sm">
        <Link href="/" aria-label="DPrince home">
          <Wordmark />
        </Link>
        <div className="flex items-center gap-3">
          <NotificationBell />
          <NotificationPopups />
          <div className="hidden text-right sm:block">
            <p className="text-sm font-semibold text-ink">{user.name}</p>
            <p className="text-xs text-zinc-500">Admin</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent font-bold text-navy">
            {user.name.charAt(0).toUpperCase()}
          </span>
        </div>
      </header>

      <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start">
        <aside className="rounded-2xl bg-white p-3 shadow-sm lg:w-60 lg:shrink-0">
          <p className="hidden px-4 py-2 text-xs text-zinc-500 lg:block">Menu</p>
          <nav className="flex gap-1 overflow-x-auto lg:flex-col">
            <Suspense fallback={null}>
              <NavLinks />
            </Suspense>
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.replace("/");
              }}
              className={`${linkClass} text-left text-red-700 hover:bg-red-50 lg:mt-4`}
            >
              Log out
            </button>
          </nav>
        </aside>

        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}