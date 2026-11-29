const API_URL = process.env.NEXT_PUBLIC_API_URL;

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export type ApiResponse<T> = {
  success: boolean;
  message: string;
  data: T;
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

  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      credentials: "include", // send and store the login cookie
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      "Cannot reach the server. Check your connection and try again.",
      0
    );
  }

  let payload: Partial<ApiResponse<T>> | null = null;
  try {
    payload = await response.json();
  } catch {
    // The server sent no JSON; handled below.
  }

  if (!response.ok) {
    throw new ApiError(
      payload?.message ?? "Something went wrong. Please try again.",
      response.status
    );
  }

  return payload as ApiResponse<T>;
}