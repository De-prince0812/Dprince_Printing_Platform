"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { apiRequest, ApiError } from "@/lib/api";

// The SessionUser type represents the structure of the user object returned from the server after a successful login.
export type SessionUser = {
  id: string;
  name: string;
  email: string;
  phone: string;
  roles: string[];
  businessId: string;
};

// The SessionStatus type represents the different states of the session, including loading, authenticated, unauthenticated, and error.
type SessionStatus = "loading" | "authenticated" | "unauthenticated" | "error" | "updating";


// The SessionContextValue type defines the shape of the context value provided by the SessionProvider, including the session status, user information, and functions for logging in and out.
type SessionContextValue = {
  status: SessionStatus;
  user: SessionUser | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (user: SessionUser) => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

// The SessionProvider component is responsible for managing the session state and providing it to the rest of the application.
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

  // The login function sends a request to the server to log in the user with the provided email and password.
  async function login(email: string, password: string) {
    const result = await apiRequest<SessionUser>("/api/auth/login", {
      method: "POST",
      body: { email, password },
    });
    setUser(result.data);
    setStatus("authenticated");
  }

  // The logout function sends a request to the server to log out the user and clears the session state.
  async function logout() {
    await apiRequest("/api/auth/logout", { method: "POST" });
    setUser(null);
    setStatus("unauthenticated");
  }

    function updateUser(next: SessionUser) {
    setUser(next);
    }

  return (
    <SessionContext value={{ status, user, login, logout, updateUser}}>
      {children}
    </SessionContext>
  );
}

// The useSession hook provides access to the session context, allowing components to access the session state and functions.
export function useSession() {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error("useSession must be used inside a SessionProvider.");
  }
  return context;
}