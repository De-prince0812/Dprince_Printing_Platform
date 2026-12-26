"use client";

import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useState,
} from "react";
import type { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { apiRequest, ApiError } from "@/lib/api";
import { withNext } from "@/lib/redirect";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  phone: string;
  roles: string[];
  businessId: string;
  mustChangePassword?: boolean;
};

type SessionStatus =
  | "loading"
  | "authenticated"
  | "unauthenticated"
  | "error"
  | "updating";

type SessionContextValue = {
  status: SessionStatus;
  user: SessionUser | null;
  login: (email: string, password: string) => Promise<SessionUser>;
  logout: () => Promise<void>;
  updateUser: (user: SessionUser) => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

// Keeps temporary-password users on the password-change screen.
// It draws nothing. It is separate so that usePathname() sits inside
// its own <Suspense>, as Cache Components requires.
// Login handles its own redirect so that it can preserve ?next=.
function PasswordChangeGuard() {
  const router = useRouter();
  const pathname = usePathname();
  const { status, user } = useSession();

  useEffect(() => {
    if (
      status === "authenticated" &&
      user?.mustChangePassword === true &&
      pathname !== "/change-password" &&
      pathname !== "/login"
    ) {
      router.replace(withNext("/change-password", pathname));
    }
  }, [status, user, pathname, router]);

  return null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);

  // Ask Express who is logged in, once, when the app loads.
  useEffect(() => {
    let cancelled = false;

    async function loadSession() {
      try {
        const result = await apiRequest<SessionUser>("/api/auth/me");

        if (cancelled) return;

        setUser(result.data);
        setStatus("authenticated");
      } catch (error) {
        if (cancelled) return;

        setUser(null);

        const notLoggedIn =
          error instanceof ApiError &&
          (error.status === 401 || error.status === 403);

        setStatus(notLoggedIn ? "unauthenticated" : "error");
      }
    }

    loadSession();

    return () => {
      cancelled = true;
    };
  }, []);

  async function login(
    email: string,
    password: string
  ): Promise<SessionUser> {
    const result = await apiRequest<SessionUser>("/api/auth/login", {
      method: "POST",
      body: { email, password },
    });

    setUser(result.data);
    setStatus("authenticated");

    return result.data;
  }

  async function logout() {
    await apiRequest("/api/auth/logout", { method: "POST" });
    setUser(null);
    setStatus("unauthenticated");
  }

  function updateUser(next: SessionUser) {
    setUser(next);
  }

  return (
    <SessionContext value={{ status, user, login, logout, updateUser }}>
      <Suspense fallback={null}>
        <PasswordChangeGuard />
      </Suspense>
      {children}
    </SessionContext>
  );
}

export function useSession() {
  const context = useContext(SessionContext);

  if (!context) {
    throw new Error("useSession must be used inside a SessionProvider.");
  }

  return context;
}