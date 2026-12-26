const API_URL = process.env.NEXT_PUBLIC_API_URL;

// One problem on one field, as sent by the server (e.g. { field: "items.0.quantity", message: "..." }).
export type ApiProblem = { field: string; message: string };

export class ApiError extends Error {
  status: number;
  code?: string; // machine-readable reason, e.g. "DRAFT_LIMIT_REACHED"
  details: ApiProblem[]; // field-by-field problems (empty if none)

  constructor(
    message: string,
    status: number,
    code?: string,
    details: ApiProblem[] = []
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type Pagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type ApiResponse<T> = {
  success: boolean;
  message: string;
  data: T;
  pagination?: Pagination; // present on list responses
};

type ErrorPayload = Partial<ApiResponse<unknown>> & {
  code?: string;
  details?: ApiProblem[];
};

type ApiOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
};

export async function apiRequest<T = unknown>(
  path: string,
  { method = "GET", body }: ApiOptions = {}
): Promise<ApiResponse<T>> {
  if (!API_URL) {
    throw new ApiError("NEXT_PUBLIC_API_URL is not set.", 0);
  }

  let response: Response;

  // Files are sent as FormData; the browser sets its Content-Type itself.
  const isFormData = body instanceof FormData;

  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      credentials: "include", // send and store the login cookie
      headers:
        body !== undefined && !isFormData
          ? { "Content-Type": "application/json" }
          : undefined,
      body:
        body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      "Cannot reach the server. Check your connection and try again.",
      0
    );
  }

  let payload: (ErrorPayload & Partial<ApiResponse<T>>) | null = null;
  try {
    payload = await response.json();
  } catch {
    // The server sent no JSON; handled below.
  }

  if (!response.ok) {
    throw new ApiError(
      payload?.message ?? "Something went wrong. Please try again.",
      response.status,
      payload?.code,
      Array.isArray(payload?.details) ? payload.details : []
    );
  }

  return payload as ApiResponse<T>;
}