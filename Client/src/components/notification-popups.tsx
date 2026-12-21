"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@/lib/api";
import { useSession } from "@/components/session-provider";
import { NOTIFICATIONS_CHANGED } from "@/lib/notification-events";
import { safeNextPath } from "@/lib/redirect";
import type { NotificationItem } from "@/lib/notifications";

const REFRESH_MS = 60_000; // how often we ask the server
const AUTO_CLOSE_MS = 15_000; // a pop-up closes itself after this
const MAX_VISIBLE = 3; // more than this stay in the bell only

// Remembered for the whole page load. It survives moving between pages
// (each page re-creates the header), and a full reload starts it afresh.
// The first answer after a load only records what already exists, so
// old unread notifications never pop up.
const memory = {
  userId: null as string | null,
  ready: false,
  seen: new Set<string>(),
};

function PopupCard({
  item,
  onOpen,
  onClose,
  onExpire,
}: {
  item: NotificationItem;
  onOpen: (item: NotificationItem) => void;
  onClose: (item: NotificationItem) => void;
  onExpire: (id: string) => void;
}) {
  // Close by itself after 15 seconds. It is NOT marked read this way.
  useEffect(() => {
    const timer = setTimeout(() => onExpire(item.id), AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [item.id, onExpire]);

  return (
    <div
      role="status"
      className="rounded-lg border border-l-4 border-zinc-200 border-l-accent bg-white p-4 shadow-lg"
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => onOpen(item)}
          disabled={!item.link}
          className="flex-1 text-left disabled:cursor-default"
        >
          <p className="font-semibold text-ink">{item.title}</p>
          <p className="mt-1 text-sm text-zinc-600">{item.message}</p>
          {item.link && (
            <p className="mt-1 text-xs font-semibold text-brand">View</p>
          )}
        </button>
        <button
          type="button"
          onClick={() => onClose(item)}
          aria-label="Close notification"
          className="rounded-md px-2 py-1 text-sm text-zinc-500 hover:text-ink"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

export function NotificationPopups() {
  const router = useRouter();
  const { user } = useSession();
  const userId = user?.id ?? null;
  const [popups, setPopups] = useState<NotificationItem[]>([]);

  const check = useCallback(async () => {
    if (!userId) return;
    try {
      const result = await apiRequest<NotificationItem[]>(
        "/api/notifications?page=1&limit=20"
      );

      // A different person signed in during this page load: start afresh.
      if (memory.userId !== userId) {
        memory.userId = userId;
        memory.ready = false;
        memory.seen = new Set();
      }

      const fresh = result.data.filter(
        (n) => !n.isRead && !memory.seen.has(n.id)
      );
      result.data.forEach((n) => memory.seen.add(n.id));

      // First answer after loading: remember, but show nothing.
      if (!memory.ready) {
        memory.ready = true;
        return;
      }
      if (fresh.length > 0) {
        setPopups((current) => [...fresh, ...current].slice(0, MAX_VISIBLE));
      }
    } catch {
      // Keep quiet if the server cannot be reached; the bell has its own check.
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    check();

    const timer = setInterval(check, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NOTIFICATIONS_CHANGED, check);

    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(NOTIFICATIONS_CHANGED, check);
    };
  }, [userId, check]);

  const dismiss = useCallback((id: string) => {
    setPopups((current) => current.filter((p) => p.id !== id));
  }, []);

  async function markRead(id: string) {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: "PATCH" });
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED)); // refresh the bell
    } catch {
      // It stays unread in the bell; nothing else to do.
    }
  }

  function handleClose(item: NotificationItem) {
    dismiss(item.id);
    void markRead(item.id);
  }

  function handleOpen(item: NotificationItem) {
    dismiss(item.id);
    void markRead(item.id);
    const path = safeNextPath(item.link); // double-check: only pages on this site
    if (path) router.push(path);
  }

  if (popups.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed right-4 top-20 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-3"
    >
      {popups.map((item) => (
        <PopupCard
          key={item.id}
          item={item}
          onOpen={handleOpen}
          onClose={handleClose}
          onExpire={dismiss}
        />
      ))}
    </div>
  );
}