"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import type { SubmitEvent } from "react";
import { useRouter } from "next/navigation";

import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { useSession } from "@/components/session-provider";
import { apiRequest } from "@/lib/api";

type Staff = {
  id: string;
  name: string;
  email: string;
  phone: string;
  roles: string[];
  isActive: boolean;
  mustChangePassword: boolean;
};

// The server checks these too.
const ROLES = [
  { value: "secretary", label: "Secretary" },
  { value: "designer", label: "Designer" },
  { value: "operator", label: "Production operator" },
  { value: "rider", label: "Rider" },
];

const roleLabel = (value: string) =>
  ROLES.find((role) => role.value === value)?.label ?? value;

const emptyForm = { name: "", email: "", phone: "", roles: [] as string[] };

const input =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-ink";
const primary =
  "rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50";
const secondary =
  "rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand disabled:opacity-50";

const messageFrom = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

function RoleBoxes({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (roles: string[]) => void;
}) {
  return (
    <fieldset className="flex flex-wrap gap-4">
      <legend className="mb-1 text-sm font-semibold text-ink">Roles</legend>
      {ROLES.map((role) => (
        <label key={role.value} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={selected.includes(role.value)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...selected, role.value]
                  : selected.filter((value) => value !== role.value)
              )
            }
          />
          {role.label}
        </label>
      ))}
    </fieldset>
  );
}

export default function StaffPage() {
  const router = useRouter();
  const { status, user } = useSession();
  const isAdmin = user?.roles.includes("admin") ?? false;

  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [panel, setPanel] = useState<{ id: string; kind: "roles" | "status" } | null>(null);
  const [draftRoles, setDraftRoles] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/login?next=%2Fadmin%2Fstaff");
    }
  }, [status, router]);

  const load = useCallback(async () => {
    try {
      const result = await apiRequest<Staff[]>("/api/admin/staff");
      setStaff(result.data);
    } catch (loadError) {
      setError(messageFrom(loadError));
    }
  }, []);

  useEffect(() => {
    if (status === "authenticated" && isAdmin) void load();
  }, [status, isAdmin, load]);

  // Never keep a temporary password after leaving this page.
  useLayoutEffect(() => () => setCreated(null), []);

  // Runs one change, then reloads the list.
  async function run(work: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setNotice(await work());
      setPanel(null);
      await load();
    } catch (actionError) {
      setError(messageFrom(actionError));
    } finally {
      setBusy(false);
    }
  }

  function createStaff(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreated(null);
    if (form.roles.length === 0) {
      setError("Please choose at least one role.");
      return;
    }
    void run(async () => {
      const result = await apiRequest<Staff>("/api/admin/staff", {
        method: "POST",
        body: form,
      });
      // The password sits beside "data" in the response, not inside it.
      const { temporaryPassword } = result as typeof result & {
        temporaryPassword: string;
      };
      setCreated({ email: result.data.email, password: temporaryPassword });
      setForm(emptyForm);
      return "Staff account created.";
    });
  }

  const saveRoles = (person: Staff) =>
    run(async () => {
      await apiRequest(`/api/admin/staff/${person.id}/roles`, {
        method: "PATCH",
        body: { roles: draftRoles },
      });
      return `Roles updated for ${person.name}.`;
    });

  const changeStatus = (person: Staff) =>
    run(async () => {
      const action = person.isActive ? "deactivate" : "reactivate";
      await apiRequest(`/api/admin/staff/${person.id}/${action}`, {
        method: "PATCH",
        body: { reason },
      });
      return `${person.name} was ${action}d.`;
    });

  let content;

  if (status === "loading" || status === "updating" || status === "unauthenticated") {
    content = <p className="text-zinc-600">Loading...</p>;
  } else if (!isAdmin) {
    content = (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        Only the Admin can manage staff.
      </p>
    );
  } else {
    content = (
      <div className="space-y-6">
        <h1 className="font-heading text-3xl font-bold text-ink">Staff and access</h1>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
            {notice}
          </p>
        )}

        {created && (
          <div className="rounded-lg border-2 border-accent bg-white p-4 text-sm">
            <p className="font-semibold text-ink">
              Temporary password for {created.email}
            </p>
            <p className="mt-2 select-all font-mono text-lg">{created.password}</p>
            <p className="mt-1 text-zinc-600">
              Give it to them now. It will not be shown again.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className={secondary}
                onClick={() => void navigator.clipboard.writeText(created.password)}
              >
                Copy
              </button>
              <button type="button" className={primary} onClick={() => setCreated(null)}>
                I have saved it
              </button>
            </div>
          </div>
        )}

        <form
          onSubmit={createStaff}
          className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4"
        >
          <h2 className="font-heading text-xl font-bold text-ink">Add a staff member</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              className={input}
              aria-label="Full name"
              placeholder="Full name"
              required
              maxLength={80}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              className={input}
              aria-label="Email"
              placeholder="Email"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <input
              className={input}
              aria-label="Phone number"
              placeholder="Phone number"
              required
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </div>
          <RoleBoxes
            selected={form.roles}
            onChange={(roles) => setForm({ ...form, roles })}
          />
          <button type="submit" className={primary} disabled={busy}>
            Create account
          </button>
        </form>

        <section className="rounded-lg border border-zinc-200 bg-white p-4">
          <h2 className="font-heading text-xl font-bold text-ink">Staff</h2>

          {staff === null ? (
            <p className="mt-2 text-sm text-zinc-600">Loading...</p>
          ) : staff.length === 0 ? (
            <p className="mt-2 text-sm text-zinc-600">No staff accounts yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-zinc-100">
              {staff.map((person) => (
                <li key={person.id} className="py-4 text-sm">
                  <p className="font-semibold text-ink">
                    {person.name}
                    {!person.isActive && <span className="ml-2 text-red-700">(Inactive)</span>}
                  </p>
                  <p className="break-all text-zinc-600">
                    {person.email} · {person.phone}
                  </p>
                  <p className="text-zinc-700">{person.roles.map(roleLabel).join(", ")}</p>
                  {person.mustChangePassword && (
                    <p className="text-xs text-zinc-500">Has not changed the temporary password yet.</p>
                  )}

                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={secondary}
                      disabled={busy}
                      onClick={() => {
                        setPanel({ id: person.id, kind: "roles" });
                        setDraftRoles(person.roles);
                      }}
                    >
                      Change roles
                    </button>
                    <button
                      type="button"
                      className={secondary}
                      disabled={busy}
                      onClick={() => {
                        setPanel({ id: person.id, kind: "status" });
                        setReason("");
                      }}
                    >
                      {person.isActive ? "Deactivate" : "Reactivate"}
                    </button>
                  </div>

                  {panel?.id === person.id && (
                    <div className="mt-3 space-y-3 rounded-md bg-paper p-3">
                      {panel.kind === "roles" ? (
                        <RoleBoxes selected={draftRoles} onChange={setDraftRoles} />
                      ) : (
                        <textarea
                          className={input}
                          aria-label="Reason"
                          placeholder="Reason (required)"
                          rows={2}
                          maxLength={person.isActive ? 500 : 200}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className={primary}
                          disabled={
                            busy ||
                            (panel.kind === "roles" ? draftRoles.length === 0 : !reason.trim())
                          }
                          onClick={() =>
                            void (panel.kind === "roles" ? saveRoles(person) : changeStatus(person))
                          }
                        >
                          Confirm
                        </button>
                        <button type="button" className={secondary} onClick={() => setPanel(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  return (
    <>
      <SiteHeader />
      <main className="flex-1 bg-paper">
        <div className="mx-auto max-w-4xl px-4 py-8">{content}</div>
      </main>
      <SiteFooter />
    </>
  );
}