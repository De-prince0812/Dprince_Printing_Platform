"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@/lib/api";
import type { ApiResponse } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { NOTIFICATIONS_CHANGED } from "@/lib/notification-events";
import Link from "next/link";
import { safeNextPath } from "@/lib/redirect";

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  link: string | null;
};

type ListResult = ApiResponse<NotificationItem[]> & {
  pagination: { page: number; totalPages: number };
};

const PAGE_SIZE = 20;

function formatDate(value: string) {
  return new Date(value).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function NotificationsPage() {
  const router = useRouter();
  const { status } = useSession();

  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Logged out? Back to the landing page (a convenience only).
  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/");
    }
  }, [status, router]);

  const loadPage = useCallback(async (pageNumber: number) => {
    try {
      const result = (await apiRequest<NotificationItem[]>(
        `/api/notifications?page=${pageNumber}&limit=${PAGE_SIZE}`
      )) as ListResult;

      setItems((previous) => {
        const base = pageNumber === 1 || !previous ? [] : previous;
        const known = new Set(base.map((item) => item.id));
        return [...base, ...result.data.filter((item) => !known.has(item.id))];
      });
      setPage(result.pagination.page);
      setTotalPages(result.pagination.totalPages);
      setError("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load your notifications."
      );
    }
  }, []);

  useEffect(() => {
    if (status === "authenticated") {
      loadPage(1);
    }
  }, [status, loadPage]);

  async function handleLoadMore() {
    setBusy(true);
    await loadPage(page + 1);
    setBusy(false);
  }

  async function handleMarkRead(id: string) {
    setBusy(true);
    setError("");
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: "PATCH" });
      setItems((previous) =>
        previous
          ? previous.map((item) =>
              item.id === id ? { ...item, isRead: true } : item
            )
          : previous
      );
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update it.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkAllRead() {
    setBusy(true);
    setError("");
    try {
      await apiRequest("/api/notifications/read-all", { method: "POST" });
      setItems((previous) =>
        previous ? previous.map((item) => ({ ...item, isRead: true })) : previous
      );
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update them.");
    } finally {
      setBusy(false);
    }
  }

  let content;

  if (status === "loading" || status === "unauthenticated") {
    content = <p className="text-zinc-600">Loading...</p>;
  } else if (status === "error") {
    content = (
      <p className="text-zinc-600">
        We could not reach the server. Please try again in a moment.
      </p>
    );
  } else {
    content = (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-heading text-3xl font-bold text-ink">
            Notifications
          </h1>
          {items && items.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleMarkAllRead}
              className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand disabled:opacity-60"
            >
              Mark all as read
            </button>
          )}
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        {!items && !error && <p className="text-zinc-600">Loading...</p>}

        {items && items.length === 0 && (
          <p className="rounded-lg border border-zinc-200 bg-white p-5 text-sm text-zinc-600">
            You have no notifications yet.
          </p>
        )}

        {items && items.length > 0 && (
          <ul className="space-y-3">
            {items.map((item) => (
              <li
                key={item.id}
                className={`rounded-lg border p-4 ${
                  item.isRead
                    ? "border-zinc-200 bg-white"
                    : "border-l-4 border-zinc-200 border-l-accent bg-white"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold text-ink">{item.title}</h2>
                  {!item.isRead && (
                    <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-navy">
                      New
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-zinc-600">{item.message}</p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <time dateTime={item.createdAt} className="text-xs text-zinc-500">
                    {formatDate(item.createdAt)}
                  </time>
                  <div className="flex items-center gap-2">
                    {safeNextPath(item.link) && (
                      <Link
                        href={safeNextPath(item.link) ?? "/"}
                        onClick={() => {
                          if (!item.isRead) void handleMarkRead(item.id);
                        }}
                        className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-dark"
                      >
                        View
                      </Link>
                    )}
                    {!item.isRead && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleMarkRead(item.id)}
                        className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand disabled:opacity-60"
                      >
                        Mark as read
                      </button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {items && page < totalPages && (
          <button
            type="button"
            disabled={busy}
            onClick={handleLoadMore}
            className="w-full rounded-md border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:border-brand disabled:opacity-60"
          >
            {busy ? "Loading..." : "Load more"}
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <SiteHeader />
      <main className="flex-1 bg-paper">
        <div className="mx-auto max-w-3xl px-4 py-8">{content}</div>
      </main>
      <SiteFooter />
    </>
  );
}