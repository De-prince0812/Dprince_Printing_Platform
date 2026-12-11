"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useSession } from "@/components/session-provider";

// "Place an order" button.
//  - Signed-in customer: straight to the new-order form.
//  - Visitor (or while the session is still loading): to the login page,
//    remembering where they wanted to go (/orders/new).
//  - Staff-only accounts: nothing (the order form is for customers).
export function PlaceOrderLink({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  const { status, user } = useSession();

  if (status === "authenticated" && user && !user.roles.includes("customer")) {
    return null;
  }

  const href =
    status === "authenticated" ? "/orders/new" : "/login?next=%2Forders%2Fnew";

  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}