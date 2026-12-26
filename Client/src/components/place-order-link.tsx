"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { useSession } from "@/components/session-provider";

export function PlaceOrderLink({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  const { status, user } = useSession();

  if (status === "loading" || status === "updating") {
    return null;
  }

  if (status === "authenticated" && user) {
    const canCreateOrder =
      user.roles.includes("customer") ||
      user.roles.includes("secretary") ||
      user.roles.includes("admin");

    if (!canCreateOrder) return null;

    return (
      <Link href="/orders/new" className={className}>
        {children}
      </Link>
    );
  }

  const href = `/login?next=${encodeURIComponent("/orders/new")}`;

  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}