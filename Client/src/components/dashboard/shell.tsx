"use client";

import { Suspense, useEffect } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { useSession } from "@/components/session-provider";
import { Wordmark } from "@/components/wordmark";
import { NotificationBell } from "@/components/notification-bell";
import { NotificationPopups } from "@/components/notification-popups";
import { homeFor } from "@/lib/home";
import { withNext } from "@/lib/redirect";

const linkClass = "whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-medium";

function linksFor(roles: string[]) {
  const home = { href: homeFor(roles), label: "Overview" };
  const alerts = { href: "/notifications", label: "Notifications" };
  const walkIn = { href: "/orders/new", label: "New walk-in order" };
  const allOrders = { href: "/all-orders", label: "All orders" };
  const newCustomer = { href: "/new-customer", label: "New customer" };

  if (roles.includes("admin")) {
    return [home, { href: "/admin/staff", label: "Staff and access" }, { href: "/admin/services", label: "Services" }, allOrders, walkIn, newCustomer, alerts];
  }
  if (roles.includes("secretary")) return [home, allOrders, walkIn, newCustomer, alerts];
  if (roles.includes("customer")) {
    return [
      home,
      { href: "/orders/new", label: "Place an order" },
      { href: "/orders", label: "My orders" },
      alerts,
      { href: "/account", label: "My account" },
    ];
  }
  return [home, alerts];
}

// Separate so usePathname() sits inside <Suspense>.
function NavLinks({ roles }: { roles: string[] }) {
  const pathname = usePathname();

  return linksFor(roles).map((link) => (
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

export function DashboardShell({
  allow,
  children,
}: {
  allow?: string[];
  children: ReactNode;
}) {
  const router = useRouter();
  const { status, user, logout } = useSession();

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(withNext("/login", window.location.pathname));
    }
  }, [status, router]);

  if (user && allow && !allow.some((role) => user.roles.includes(role))) {
    return (
      <div className="p-8">
        <p role="alert" className="text-red-700">You do not have access to this area.</p>
        <Link href={homeFor(user.roles)} className="mt-3 inline-block font-semibold text-brand hover:underline">
          Go to my dashboard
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
          {user && (<>
          <NotificationBell />
          <NotificationPopups />
          <div className="hidden text-right sm:block">
            <p className="text-sm font-semibold text-ink">{user.name}</p>
            <p className="text-xs capitalize text-zinc-500">{user.roles.join(", ")}</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent font-bold text-navy">
            {user.name.charAt(0).toUpperCase()}
          </span>
          </>)}
        </div>
      </header>

      <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start">
        <aside className="rounded-2xl bg-white p-3 shadow-sm lg:w-60 lg:shrink-0">
          <nav className="flex gap-1 overflow-x-auto lg:flex-col">
            <Suspense fallback={null}>
              {user && <NavLinks roles={user.roles} />}
            </Suspense>
            <button
              type="button"
              onClick={async () => {
                try { await logout(); } catch { window.alert("Could not log out. Check your connection and try again."); return; }
                window.location.assign("/"); // full reload clears all page state
              }}
              className={`${linkClass} text-left text-red-700 hover:bg-red-50 lg:mt-4`}
            >
              Log out
            </button>
          </nav>
        </aside>

        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
