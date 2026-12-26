import type { ReactNode } from "react";
import { DashboardShell } from "@/components/dashboard/shell";

export default function Layout({ children }: { children: ReactNode }) {
  return <DashboardShell allow={["customer"]}>{children}</DashboardShell>;
}
