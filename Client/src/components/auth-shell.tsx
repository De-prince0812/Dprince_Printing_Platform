
import type { ReactNode } from "react";
import Link from "next/link";

type AuthShellProps = {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
};

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: AuthShellProps) {
  return (
    <main
      className="relative flex min-h-screen flex-1 items-center justify-center bg-zinc-800 bg-cover bg-center px-4 py-4 sm:px-8"
      style={{
        backgroundImage:
          "linear-gradient(rgba(0,0,0,0.15), rgba(0,0,0,0.15)), url('/login-bg.webp')",
      }}
    >
      <Link
        href="/"
        className="absolute left-6 top-6 rounded-full bg-blue-500 px-3 py-2 text-sm font-bold text-zinc-1000"
      >
        DPrince Printing Services
      </Link>

      <div className="mx-auto w-full max-w-[600px]">
        <div className="rounded-2xl bg-white p-8 text-zinc-800 shadow-xl">
          <h1 className="text-center text-2xl font-semibold">{title}</h1>

          <p className="mt-3 text-center text-sm text-zinc-650">
            {subtitle}
          </p>

          <div className="mt-3">{children}</div>
        </div>

        {footer && (
          <p className="mt-2 text-center">
            <span className="inline-block rounded-full bg-white/85 px-4 py-1.5 text-sm text-zinc-700">
              {footer}
            </span>
          </p>
        )}
      </div>
    </main>
  );
}
