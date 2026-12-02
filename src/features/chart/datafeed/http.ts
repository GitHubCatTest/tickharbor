/** HTTP helpers shared by the direct browser-to-exchange data sources. */

export class HttpError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(url: string, status: number, statusText: string) {
    super(`HTTP ${status}${statusText ? ` ${statusText}` : ""} for ${url}`);
    this.name = "HttpError";
    this.status = status;
    this.url = url;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "AbortError"
  );
}

export function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The operation was aborted", "AbortError");
}

/**
 * fetch() + JSON decoding with a timeout and correct propagation of caller
 * cancellation. Timeout uses DOMException("TimeoutError") so callers can
 * distinguish it from a user-initiated AbortError.
 */
export async function fetchJson<T>(
  url: string | URL,
  init: RequestInit = {},
  timeoutMs = 12_000,
): Promise<T> {
  const controller = new AbortController();
  const externalSignal = init.signal;

  if (externalSignal?.aborted) {
    throw abortReason(externalSignal);
  }

  const abortFromCaller = () => {
    if (externalSignal) controller.abort(abortReason(externalSignal));
  };
  externalSignal?.addEventListener("abort", abortFromCaller, { once: true });

  const timeout = setTimeout(() => {
    controller.abort(new DOMException("The request timed out", "TimeoutError"));
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new HttpError(String(url), response.status, response.statusText);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", abortFromCaller);
  }
}

/** POST a JSON body and decode a JSON response. */
export function postJson<T>(
  url: string | URL,
  body: unknown,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  return fetchJson<T>(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    },
    timeoutMs,
  );
}
