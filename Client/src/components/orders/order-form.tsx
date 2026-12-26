"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ItemFiles } from "@/components/orders/item-files";

import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { useSession } from "@/components/session-provider";
import { apiRequest, ApiError } from "@/lib/api";
import type { OrderDetail } from "@/lib/orders";
import { NOTIFICATIONS_CHANGED } from "@/lib/notification-events";

type FormMode = "customer" | "walk_in";

type Service = {
  id: string;
  name: string;
  slug: string;
  description: string;
  category: string;
};

type SavedAddress = {
  id: string;
  label: string;
  street: string;
  landmark: string;
  city: string;
  state: string;
  isDefault: boolean;
};

type SpecificationInput = {
  key: string;
  value: string;
};

type ItemInput = {
  localId: number;
  serviceId: string;
  name: string;
  description: string;
  quantity: string;
  specifications: SpecificationInput[];
  fileIds: string[];
};

type AddressInput = {
  label: string;
  street: string;
  landmark: string;
  city: string;
  state: string;
};

type FormState = {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerInstructions: string;
  items: ItemInput[];
  fulfillmentMethod: "" | "pickup" | "delivery";
  savedAddressId: string;
  deliveryAddress: AddressInput;
};

const MAX_ITEMS = 20;
const MAX_SPECIFICATIONS = 20;

let nextLocalId = 1;

const createItem = (): ItemInput => ({
  localId: nextLocalId++,
  serviceId: "",
  name: "",
  description: "",
  quantity: "",
  specifications: [{ key: "", value: "" }],
  fileIds: [],
});

const emptyAddress = (): AddressInput => ({
  label: "",
  street: "",
  landmark: "",
  city: "",
  state: "",
});

const initialForm = (): FormState => ({
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  customerInstructions: "",
  items: [createItem()],
  fulfillmentMethod: "",
  savedAddressId: "",
  deliveryAddress: emptyAddress(),
});

const inputClass =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-700 focus:ring-2 focus:ring-blue-100";

const labelClass = "mb-1.5 block text-sm font-medium text-slate-700";

const primaryButton =
  "inline-flex items-center justify-center rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50";

const secondaryButton =
  "inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

// A message handed from /orders/new to the saved draft's page.
type Flash = { orderId: string; notice: string; error: string };
let pendingFlash: Flash | null = null;

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError && Array.isArray(error.details)) {
    const lines = (error.details as { field?: string; message?: string }[])
      .filter((detail) => detail.message)
      .map((detail) => {
        const match = detail.field?.match(/^items\D+(\d+)/);
        const prefix = match ? `Item ${Number(match[1]) + 1}: ` : "";
        return `• ${prefix}${detail.message}`;
      });

    if (lines.length > 0) return [error.message, ...lines].join("\n");
  }

  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

function toOrderItem(item: ItemInput, mode: FormMode) {
  const result: Record<string, unknown> = {
    name: item.name.trim(),
    description: item.description.trim(),
    quantity: item.quantity.trim() === "" ? null : Number(item.quantity),
    specifications: item.specifications.map((spec) => ({
      key: spec.key.trim(),
      value: spec.value.trim(),
    })),
  };

  result.serviceId = item.serviceId || null;
  // Walk-in orders cannot carry files.
  if (mode === "customer") {
    result.files = item.fileIds;
  }

  return result;
}

export function OrderForm({ orderId }: { orderId?: string }) {
  const router = useRouter();
  const { status, user } = useSession();

  const roles = user?.roles ?? [];
  const isStaff = roles.includes("secretary") || roles.includes("admin");

  const isEditing = Boolean(orderId);
  const isInvalidEditId = orderId === "new";

  // Editing is always a customer-draft operation.
  // Staff roles determine the mode only when creating a new order.
  const mode: FormMode = isEditing
    ? "customer"
    : isStaff
      ? "walk_in"
      : "customer";

  const [form, setForm] = useState<FormState>(initialForm);
  const [services, setServices] = useState<Service[]>([]);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [draftId, setDraftId] = useState<string | null>(orderId ?? null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formLoadError, setFormLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [uploads, setUploads] = useState(0); // items still uploading

  const activeOrderId = orderId ?? draftId;

  // True once this visit has ended in a save-and-move, submit or record.
  const finished = useRef(false);

  // Runs when the page is hidden or removed: clear a finished form.
  useLayoutEffect(
    () => () => {
      if (!finished.current) return;
      finished.current = false;
      setForm(initialForm());
      setDraftId(orderId ?? null);
      setBusy(false);
      setError("");
      setNotice("");
    },
    [orderId]
  );

  // The buttons are at the bottom, so bring an error into view.
  useEffect(() => {
    if (error) window.scrollTo({ top: 0 });
  }, [error]);

  useEffect(() => {
    if (isInvalidEditId) {
      setFormLoadError(
        "The order ID is invalid. Please open an order from your orders list."
      );
      setLoading(false);
      return;
    }

    if (status === "loading" || status === "updating") return;

    if (status !== "authenticated" || !user) {
      router.replace(
        `/login?next=${encodeURIComponent(
          isEditing ? `/orders/${orderId}/edit` : "/orders/new"
        )}`
      );
      return;
    }

    const allowed =
      user.roles.includes("customer") ||
      user.roles.includes("secretary") ||
      user.roles.includes("admin");

    if (!allowed) {
      setFormLoadError("Your account does not have permission to create orders.");
      setLoading(false);
      return;
    }

    if (isEditing && !user.roles.includes("customer")) {
      setFormLoadError("Only the customer who owns a draft can edit it.");
      setLoading(false);
      return;
    }

    setForm((current) => ({
      ...current,
      customerName: current.customerName || user.name || "",
      customerPhone: current.customerPhone || user.phone || "",
      customerEmail: current.customerEmail || user.email || "",
    }));

    let active = true;

    const loadServices = async () => {
      try {
        const response = await apiRequest<Service[]>("/api/services");
        if (active) setServices(response.data ?? []);
      } catch (loadError) {
        if (active) setError(getErrorMessage(loadError));
      }
    };

    const loadAddresses = async () => {
      if (!user.roles.includes("customer") || (isStaff && !isEditing)) return;

      try {
        const response = await apiRequest<SavedAddress[]>(
          "/api/account/addresses"
        );

        if (active) setSavedAddresses(response.data ?? []);
      } catch {
        // Manual address entry remains available if saved addresses
        // cannot be loaded.
      }
    };

    const loadDraft = async () => {
      if (!isEditing || !orderId) return;

      try {
        const response = await apiRequest<OrderDetail>(
          `/api/orders/${orderId}`
        );

        if (!active) return;

        const order = response.data;

        if (order.status !== "draft" || order.customerType !== "registered") {
          setFormLoadError("This order is not an editable customer draft.");
          return;
        }

        setForm({
          customerName: order.customerName ?? "",
          customerPhone: order.customerPhone ?? "",
          customerEmail: order.customerEmail ?? "",
          customerInstructions: order.customerInstructions ?? "",
          items:
            order.items.length > 0
              ? order.items.map((item) => ({
                  localId: nextLocalId++,
                  serviceId: item.serviceId ?? "",
                  name: item.name ?? item.serviceName ?? "",
                  description: item.description ?? "",
                  quantity:
                    item.quantity == null ? "" : String(item.quantity),
                  specifications:
                    item.specifications.length > 0
                      ? item.specifications.map((spec) => ({
                          key: spec.key,
                          value: spec.value,
                        }))
                      : [{ key: "", value: "" }],
                  fileIds: [...item.files],
                }))
              : [createItem()],
          fulfillmentMethod:
            order.fulfillmentMethod === "pickup" ||
            order.fulfillmentMethod === "delivery"
              ? order.fulfillmentMethod
              : "",
          savedAddressId: "",
          deliveryAddress: order.deliveryAddress
            ? {
                label: order.deliveryAddress.label ?? "",
                street: order.deliveryAddress.street ?? "",
                landmark: order.deliveryAddress.landmark ?? "",
                city: order.deliveryAddress.city ?? "",
                state: order.deliveryAddress.state ?? "",
              }
            : emptyAddress(),
        });
      } catch (loadError) {
        if (active) setFormLoadError(getErrorMessage(loadError));
      }
    };

    const load = async () => {
      setLoading(true);
      await Promise.all([loadServices(), loadAddresses(), loadDraft()]);

      if (!active) return;

      if (pendingFlash && pendingFlash.orderId === orderId) {
        if (pendingFlash.notice) setNotice(pendingFlash.notice);
        if (pendingFlash.error) setError(pendingFlash.error);
        pendingFlash = null;
      }

      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [status, user, router, isEditing, orderId, isStaff, isInvalidEditId]);

  const updateField = <K extends keyof FormState>(
    field: K,
    value: FormState[K]
  ) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const updateItem = (localId: number, changes: Partial<ItemInput>) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.localId === localId ? { ...item, ...changes } : item
      ),
    }));
  };

  const addItem = () => {
    if (form.items.length >= MAX_ITEMS) return;

    setForm((current) => ({
      ...current,
      items: [...current.items, createItem()],
    }));
  };

  const removeItem = (localId: number) => {
    setForm((current) => {
      const remaining = current.items.filter(
        (item) => item.localId !== localId
      );

      return {
        ...current,
        items: remaining.length > 0 ? remaining : [createItem()],
      };
    });
  };

  const updateSpecification = (
    localId: number,
    index: number,
    changes: Partial<SpecificationInput>
  ) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => {
        if (item.localId !== localId) return item;

        return {
          ...item,
          specifications: item.specifications.map((spec, specIndex) =>
            specIndex === index ? { ...spec, ...changes } : spec
          ),
        };
      }),
    }));
  };

  const addSpecification = (localId: number) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => {
        if (item.localId !== localId) return item;
        if (item.specifications.length >= MAX_SPECIFICATIONS) return item;

        return {
          ...item,
          specifications: [...item.specifications, { key: "", value: "" }],
        };
      }),
    }));
  };

  const removeSpecification = (localId: number, index: number) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => {
        if (item.localId !== localId) return item;

        const remaining = item.specifications.filter(
          (_, specIndex) => specIndex !== index
        );

        return {
          ...item,
          specifications:
            remaining.length > 0 ? remaining : [{ key: "", value: "" }],
        };
      }),
    }));
  };

  const buildPayload = () => {
    const payload: Record<string, unknown> = {
      customerName: form.customerName.trim(),
      customerPhone: form.customerPhone.trim(),
      customerEmail: form.customerEmail.trim(),
      customerInstructions: form.customerInstructions.trim(),
      items: form.items.map((item) => toOrderItem(item, mode)),
      fulfillmentMethod: form.fulfillmentMethod || null,
    };

    if (form.fulfillmentMethod === "pickup") {
      payload.deliveryAddress = null;
    } else if (form.fulfillmentMethod === "delivery") {
      if (mode === "customer" && form.savedAddressId) {
        payload.savedAddressId = form.savedAddressId;
      } else {
        payload.deliveryAddress = { ...form.deliveryAddress };
      }
    }

    return payload;
  };

  const validateWalkIn = (): string | null => {
    if (!form.customerName.trim()) {
      return "Enter the walk-in customer's name.";
    }

    if (!form.customerPhone.trim()) {
      return "Enter the walk-in customer's phone number.";
    }

    if (form.items.length === 0) {
      return "Add at least one order item.";
    }

    for (let index = 0; index < form.items.length; index += 1) {
      const item = form.items[index];

      if (!item.name.trim()) {
        return `Enter a name for item ${index + 1}.`;
      }

      const quantity = Number(item.quantity);

      if (
        !item.quantity.trim() ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 100000
      ) {
        return `Enter a valid quantity for item ${index + 1}.`;
      }
    }

    if (!form.fulfillmentMethod) {
      return "Choose pickup or delivery.";
    }

    if (form.fulfillmentMethod === "delivery") {
      const address = form.deliveryAddress;

      if (
        !address.street.trim() ||
        !address.city.trim() ||
        !address.state.trim()
      ) {
        return "Enter the delivery street, city and state.";
      }
    }

    return null;
  };

  const saveCustomerDraft = async (): Promise<OrderDetail> => {
    const payload = buildPayload();

    const response = activeOrderId
      ? await apiRequest<OrderDetail>(`/api/orders/${activeOrderId}`, {
          method: "PATCH",
          body: payload,
        })
      : await apiRequest<OrderDetail>("/api/orders", {
          method: "POST",
          body: payload,
        });

    setDraftId(response.data.id);
    return response.data;
  };

  const openSavedDraft = (
    id: string,
    message: { notice?: string; error?: string }
  ) => {
    pendingFlash = {
      orderId: id,
      notice: message.notice ?? "",
      error: message.error ?? "",
    };
    finished.current = true;
    router.replace(`/orders/${id}/edit`);
  };

  const handleSaveDraft = async () => {
    setError("");
    setNotice("");
    setBusy(true);

    try {
      const saved = await saveCustomerDraft();

      if (!isEditing) {
        openSavedDraft(saved.id, { notice: "Your draft has been saved." });
        return; // stay busy while the next page opens
      }

      setNotice("Your draft has been saved.");
      setBusy(false);
    } catch (saveError) {
      setError(getErrorMessage(saveError));
      setBusy(false);
    }
  };

  const handleSubmitDraft = async () => {
    setError("");
    setNotice("");
    setBusy(true);
    let savedId: string | null = null;

    try {
      const saved = await saveCustomerDraft();
      savedId = saved.id;

      await apiRequest<OrderDetail>(`/api/orders/${saved.id}/submit`, {
        method: "POST",
      });

      // Refresh the bell and pop-ups straight away (D118).
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));

      finished.current = true;
      router.push(`/orders/${saved.id}`);
    } catch (submitError) {
      const message = getErrorMessage(submitError);

      if (savedId && !isEditing) {
        openSavedDraft(savedId, {
          error: `Your draft was saved but not submitted.\n${message}`,
        });
        return;
      }

      setError(message);
      setBusy(false);
    }
  };

  const handleRecordWalkIn = async () => {
    setError("");
    setNotice("");

    const validationError = validateWalkIn();

    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);

    try {
      const response = await apiRequest<OrderDetail>("/api/orders/walk-in", {
        method: "POST",
        body: buildPayload(),
      });

      finished.current = true;
      router.push(`/orders/${response.data.id}`);
    } catch (recordError) {
      setError(getErrorMessage(recordError));
      setBusy(false);
    }
  };

  if (loading || status === "loading" || status === "updating") {
    return (
      <>
        <SiteHeader />
        <main className="flex-1 bg-slate-50 px-4 py-16">
          <div className="mx-auto max-w-3xl text-center text-sm text-slate-600">
            Loading order form...
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }

  if (!user || formLoadError) {
    return (
      <>
        <SiteHeader />
        <main className="flex-1 bg-slate-50 px-4 py-16">
          <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6">
            <h1 className="text-xl font-semibold text-slate-900">
              Unable to open this order form
            </h1>
            <p className="mt-3 text-sm text-red-700">
              {formLoadError || "Please sign in to continue."}
            </p>
            <Link
              href="/orders"
              className="mt-5 inline-flex text-sm font-semibold text-blue-700 hover:underline"
            >
              Return to orders
            </Link>
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }

  return (
    <>
      <SiteHeader />

      <main className="flex-1 bg-slate-50 px-4 py-8 sm:px-6 lg:py-12">
        <div className="mx-auto max-w-4xl">
          <div className="mb-8">
            <Link
              href="/orders"
              className="text-sm font-medium text-blue-700 hover:underline"
            >
              ← Back to orders
            </Link>

            <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              {mode === "walk_in"
                ? "Record a walk-in order"
                : isEditing
                  ? "Edit order draft"
                  : "Place a new order"}
            </h1>

            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              {mode === "walk_in"
                ? "Enter the customer's contact details and printing requirements. Recording this order submits it immediately."
                : "Tell us what you need. You can save an incomplete draft and return to it before submitting."}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-6 whitespace-pre-line rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-6 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"
            >
              {notice}
            </div>
          )}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (mode === "customer") void handleSaveDraft();
            }}
            className="space-y-6"
          >
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-lg font-semibold text-slate-900">
                {mode === "walk_in" ? "Customer contact" : "Your contact details"}
              </h2>

              {mode === "walk_in" && (
                <p className="mt-1 text-sm text-slate-500">
                  This order will be recorded as a walk-in order without creating a customer account.
                </p>
              )}

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={labelClass} htmlFor="customerName">
                    Customer name *
                  </label>
                  <input
                    id="customerName"
                    className={inputClass}
                    maxLength={150}
                    value={form.customerName}
                    onChange={(event) =>
                      updateField("customerName", event.target.value)
                    }
                    required={mode === "walk_in"}
                  />
                </div>

                <div>
                  <label className={labelClass} htmlFor="customerPhone">
                    Phone number *
                  </label>
                  <input
                    id="customerPhone"
                    className={inputClass}
                    maxLength={30}
                    value={form.customerPhone}
                    onChange={(event) =>
                      updateField("customerPhone", event.target.value)
                    }
                    required={mode === "walk_in"}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className={labelClass} htmlFor="customerEmail">
                    Email address
                  </label>
                  <input
                    id="customerEmail"
                    type="email"
                    className={inputClass}
                    maxLength={254}
                    value={form.customerEmail}
                    onChange={(event) =>
                      updateField("customerEmail", event.target.value)
                    }
                  />
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Printing items
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Add each different product or printing requirement as a separate item.
                  </p>
                </div>

                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                  {form.items.length} / {MAX_ITEMS} items
                </span>
              </div>

              <div className="mt-5 space-y-5">
                {form.items.map((item, index) => (
                  <div
                    key={item.localId}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4 sm:p-5"
                  >
                    <div className="mb-4 flex items-center justify-between gap-3">
                      <h3 className="font-semibold text-slate-900">
                        Item {index + 1}
                      </h3>

                      {form.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeItem(item.localId)}
                          className="text-xs font-semibold text-red-700 hover:underline"
                        >
                          Remove item
                        </button>
                      )}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      {services.length > 0 && (
                        <div className="sm:col-span-2">
                          <label
                            className={labelClass}
                            htmlFor={`service-${item.localId}`}
                          >
                            Catalogue service (optional)
                          </label>
                          <select
                            id={`service-${item.localId}`}
                            className={inputClass}
                            value={item.serviceId}
                            onChange={(event) => {
                              const selected = services.find(
                                (service) => service.id === event.target.value
                              );

                              updateItem(item.localId, {
                                serviceId: event.target.value,
                                name: selected?.name ?? item.name,
                                description:
                                  item.description ||
                                  selected?.description ||
                                  "",
                              });
                            }}
                          >
                            <option value="">Choose a service or enter your own</option>
                            {item.serviceId &&
                              !services.some((s) => s.id === item.serviceId) && (
                                <option value={item.serviceId}>
                                  Unavailable service (choose another)
                                </option>
                              )}
                            {services.map((service) => (
                              <option key={service.id} value={service.id}>
                                {service.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="sm:col-span-2">
                        <label
                          className={labelClass}
                          htmlFor={`item-name-${item.localId}`}
                        >
                          Item name *
                        </label>
                        <input
                          id={`item-name-${item.localId}`}
                          className={inputClass}
                          maxLength={150}
                          placeholder="e.g. Business cards, banners, T-shirts"
                          value={item.name}
                          onChange={(event) =>
                            updateItem(item.localId, {
                              name: event.target.value,
                            })
                          }
                          required={mode === "walk_in"}
                        />
                      </div>

                      <div>
                        <label
                          className={labelClass}
                          htmlFor={`quantity-${item.localId}`}
                        >
                          Quantity *
                        </label>
                        <input
                          id={`quantity-${item.localId}`}
                          type="number"
                          min={1}
                          max={100000}
                          step={1}
                          className={inputClass}
                          placeholder="Enter quantity"
                          value={item.quantity}
                          onChange={(event) =>
                            updateItem(item.localId, {
                              quantity: event.target.value,
                            })
                          }
                          required={mode === "walk_in"}
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          className={labelClass}
                          htmlFor={`description-${item.localId}`}
                        >
                          Description
                        </label>
                        <textarea
                          id={`description-${item.localId}`}
                          className={inputClass}
                          rows={3}
                          maxLength={2000}
                          placeholder="Describe what you want printed or produced."
                          value={item.description}
                          onChange={(event) =>
                            updateItem(item.localId, {
                              description: event.target.value,
                            })
                          }
                        />
                      </div>
                    </div>

                    {mode === "customer" && (
                      <ItemFiles
                        itemId={item.localId}
                        fileIds={item.fileIds}
                        onChange={(fileIds) => updateItem(item.localId, { fileIds })}
                        onBusyChange={(uploading) =>
                          setUploads((n) => n + (uploading ? 1 : -1))
                        }
                      />
                    )}

                    <div className="mt-5 border-t border-slate-200 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-slate-800">
                          Specifications
                        </h4>
                        <button
                          type="button"
                          disabled={
                            item.specifications.length >= MAX_SPECIFICATIONS
                          }
                          onClick={() => addSpecification(item.localId)}
                          className="text-xs font-semibold text-blue-700 hover:underline disabled:opacity-50"
                        >
                          + Add specification
                        </button>
                      </div>

                      <p className="mt-1 text-xs text-slate-500">
                        Examples: Paper — 350gsm; Size — A5; Colour — Full colour.
                      </p>

                      <div className="mt-3 space-y-2">
                        {item.specifications.map((spec, specIndex) => (
                          <div
                            key={`${item.localId}-spec-${specIndex}`}
                            className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
                          >
                            <input
                              className={inputClass}
                              maxLength={60}
                              aria-label={`Specification ${specIndex + 1} name`}
                              placeholder="Specification name"
                              value={spec.key}
                              onChange={(event) =>
                                updateSpecification(item.localId, specIndex, {
                                  key: event.target.value,
                                })
                              }
                            />

                            <input
                              className={inputClass}
                              maxLength={300}
                              aria-label={`Specification ${specIndex + 1} value`}
                              placeholder="Value"
                              value={spec.value}
                              onChange={(event) =>
                                updateSpecification(item.localId, specIndex, {
                                  value: event.target.value,
                                })
                              }
                            />

                            {item.specifications.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  removeSpecification(item.localId, specIndex)
                                }
                                className="rounded-lg px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                                aria-label={`Remove specification ${specIndex + 1}`}
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={addItem}
                disabled={form.items.length >= MAX_ITEMS}
                className={`${secondaryButton} mt-5 w-full`}
              >
                + Add another item
              </button>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-lg font-semibold text-slate-900">
                Fulfilment
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Choose how the completed order will be received.
              </p>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 hover:border-blue-500">
                  <input
                    type="radio"
                    name="fulfillmentMethod"
                    value="pickup"
                    checked={form.fulfillmentMethod === "pickup"}
                    onChange={() => {
                      updateField("fulfillmentMethod", "pickup");
                      updateField("savedAddressId", "");
                      updateField("deliveryAddress", emptyAddress());
                    }}
                    className="mt-1 accent-blue-700"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">
                      Shop pickup
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      Collect your completed order from the shop.
                    </span>
                  </span>
                </label>

                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 hover:border-blue-500">
                  <input
                    type="radio"
                    name="fulfillmentMethod"
                    value="delivery"
                    checked={form.fulfillmentMethod === "delivery"}
                    onChange={() =>
                      updateField("fulfillmentMethod", "delivery")
                    }
                    className="mt-1 accent-blue-700"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">
                      Delivery
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      Have the order delivered to an address.
                    </span>
                  </span>
                </label>
              </div>

              {form.fulfillmentMethod === "delivery" && (
                <div className="mt-5 rounded-xl bg-slate-50 p-4 sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Delivery address
                  </h3>

                  {mode === "customer" && savedAddresses.length > 0 && (
                    <div className="mt-4">
                      <label className={labelClass} htmlFor="savedAddressId">
                        Use a saved address
                      </label>
                      <select
                        id="savedAddressId"
                        className={inputClass}
                        value={form.savedAddressId}
                        onChange={(event) =>
                          updateField("savedAddressId", event.target.value)
                        }
                      >
                        <option value="">Enter a new address</option>
                        {savedAddresses.map((address) => (
                          <option key={address.id} value={address.id}>
                            {address.label} — {address.street}, {address.city}
                            {address.isDefault ? " (Default)" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {!form.savedAddressId && (
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className={labelClass} htmlFor="addressLabel">
                          Address label
                        </label>
                        <input
                          id="addressLabel"
                          className={inputClass}
                          maxLength={60}
                          placeholder="e.g. Home, Office"
                          value={form.deliveryAddress.label}
                          onChange={(event) =>
                            updateField("deliveryAddress", {
                              ...form.deliveryAddress,
                              label: event.target.value,
                            })
                          }
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className={labelClass} htmlFor="street">
                          Street address *
                        </label>
                        <input
                          id="street"
                          className={inputClass}
                          maxLength={200}
                          value={form.deliveryAddress.street}
                          onChange={(event) =>
                            updateField("deliveryAddress", {
                              ...form.deliveryAddress,
                              street: event.target.value,
                            })
                          }
                          required
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className={labelClass} htmlFor="landmark">
                          Landmark
                        </label>
                        <input
                          id="landmark"
                          className={inputClass}
                          maxLength={200}
                          value={form.deliveryAddress.landmark}
                          onChange={(event) =>
                            updateField("deliveryAddress", {
                              ...form.deliveryAddress,
                              landmark: event.target.value,
                            })
                          }
                        />
                      </div>

                      <div>
                        <label className={labelClass} htmlFor="city">
                          City *
                        </label>
                        <input
                          id="city"
                          className={inputClass}
                          maxLength={100}
                          value={form.deliveryAddress.city}
                          onChange={(event) =>
                            updateField("deliveryAddress", {
                              ...form.deliveryAddress,
                              city: event.target.value,
                            })
                          }
                          required
                        />
                      </div>

                      <div>
                        <label className={labelClass} htmlFor="state">
                          State *
                        </label>
                        <input
                          id="state"
                          className={inputClass}
                          maxLength={100}
                          value={form.deliveryAddress.state}
                          onChange={(event) =>
                            updateField("deliveryAddress", {
                              ...form.deliveryAddress,
                              state: event.target.value,
                            })
                          }
                          required
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-lg font-semibold text-slate-900">
                Additional instructions
              </h2>

              <label className="sr-only" htmlFor="customerInstructions">
                Additional instructions
              </label>
              <textarea
                id="customerInstructions"
                className={`${inputClass} mt-4`}
                rows={4}
                maxLength={1000}
                placeholder="Any other information we should know about this order?"
                value={form.customerInstructions}
                onChange={(event) =>
                  updateField("customerInstructions", event.target.value)
                }
              />
            </section>

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <Link href="/orders" className={secondaryButton}>
                Cancel
              </Link>

              {mode === "customer" ? (
                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    className={secondaryButton}
                    disabled={busy || uploads > 0}
                    onClick={() => void handleSaveDraft()}
                  >
                    {busy ? "Saving..." : "Save draft"}
                  </button>

                  <button
                    type="button"
                    className={primaryButton}
                    disabled={busy || uploads > 0}
                    onClick={() => void handleSubmitDraft()}
                  >
                    {busy ? "Submitting..." : "Submit order"}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={primaryButton}
                  disabled={busy || uploads > 0}
                  onClick={() => void handleRecordWalkIn()}
                >
                  {busy ? "Recording..." : "Record walk-in order"}
                </button>
              )}
            </div>

            {mode === "customer" && (
              <p className="text-right text-xs leading-5 text-slate-500">
                Saving a draft does not submit your order. You can return and
                complete it later.
              </p>
            )}

            {mode === "walk_in" && (
              <p className="text-right text-xs leading-5 text-slate-500">
                Recording this walk-in order submits it immediately and creates
                its order number.
              </p>
            )}
          </form>
        </div>
      </main>

      <SiteFooter />
    </>
  );
}