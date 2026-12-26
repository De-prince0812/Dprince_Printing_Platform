"use client";
import { homeFor } from "@/lib/home";

import Link from "next/link";
import { useSession } from "@/components/session-provider";
import { Wordmark } from "@/components/wordmark";
import { site } from "@/content/site";
import { NotificationBell } from "@/components/notification-bell";
import { NotificationPopups } from "@/components/notification-popups";

export function SiteHeader() {
  const { status, user } = useSession();

  return (
    <header className="sticky top-0 z-40">
      {/* Slim top bar */}
      {/* <div className="bg-navy text-xs text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-1.5">
          <p>{site.hoursShort}</p>
          <p className="flex gap-4">
            {site.phones.map((phone) => (
              <a key={phone.href} href={phone.href} className="hover:underline">
                {phone.display}
              </a>
            ))}
          </p>
        </div>
      </div> */}

      {/* Main navigation */}
      <nav className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/" aria-label={`${site.name} home`}>
            <Wordmark />
          </Link>

          <ul className="hidden items-center gap-6 text-sm font-medium text-zinc-700 md:flex">
            {site.navLinks.map((link) => (
              <li key={link.href}>
                <a href={link.href} className="hover:text-brand">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>

          {/* Reserved width, so the layout does not jump when the session loads */}
          <div className="flex min-h-10 min-w-[13rem] items-center justify-end gap-2">
            {status === "authenticated" ? (
              <>
                <NotificationBell />
                <NotificationPopups />

                {/* Show the "My orders" link only to users with the "customer" role. */}
                  {user?.roles.includes("customer") && (
                  <Link
                    href="/orders"
                    className="rounded-md px-3 py-2 text-sm font-semibold text-ink hover:text-brand hover:bg-zinc-60 btn-lift"
                  >
                    My orders
                  </Link>
                )}

                {user?.roles.includes("admin") && (
                  <Link
                    href="/admin/staff"
                    className="rounded-md px-3 py-2 text-sm font-semibold text-ink hover:text-brand btn-lift"
                  >
                    Staff
                  </Link>
                )}

                <Link
                  href={homeFor(user?.roles)}
                  className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark btn-lift"
                >
                  Dashboard
                </Link>
              </>
            ) : status === "loading" ? null : (
              <>
                <Link
                  href="/login"
                  className="rounded-md px-3 py-2 text-sm font-semibold text-ink hover:text-brand btn-lift"
                >
                  Log in
                </Link>
                <Link
                  href="/register"
                  className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark btn-lift"
                >
                  Register
                </Link>
              </>
            )}
          </div>
        </div>
      </nav>
    </header>
  );
}