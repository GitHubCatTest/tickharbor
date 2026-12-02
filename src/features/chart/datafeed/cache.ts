import { abortReason, isAbortError } from "./http";

export interface UniverseCacheOptions<T> {
  /** Small curated list used only while the network is unavailable. */
  fallback: readonly T[];
  /** Positive cache lifetime. Exchange symbol metadata changes infrequently. */
  ttlMs?: number;
  /** Initial retry delay after a network/API failure. */
  failureBackoffMs?: number;
  /** Maximum retry delay after repeated failures. */
  maxFailureBackoffMs?: number;
}

/** Reject the caller-facing promise without cancelling the shared upstream work. */
function withCallerCancellation<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortReason(signal));

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(abortReason(signal));
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        if (signal.aborted) reject(abortReason(signal));
        else resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
}

/**
 * Positive-cache + negative-backoff wrapper for exchange symbol universes.
 *
 * Search input can produce a burst of calls; all of them share one in-flight
 * request and one cached result instead of hitting the exchange per keystroke.
 * Caller cancellation rejects only that caller's view of the shared request:
 * the upstream fetch is allowed to finish and populate the cache for concurrent
 * or subsequent consumers. Unlike a permanent catch-and-fallback, failures are
 * retried after a short exponential backoff and stale successful data is
 * preferred when available.
 */
export class UniverseCache<T> {
  private value: T[] | null = null;
  private expiresAt = 0;
  private retryAt = 0;
  private failures = 0;
  private pending: Promise<T[]> | null = null;

  constructor(private readonly options: UniverseCacheOptions<T>) {}

  load(
    loader: (signal?: AbortSignal) => Promise<T[]>,
    signal?: AbortSignal,
  ): Promise<T[]> {
    const now = Date.now();
    if (this.value && now < this.expiresAt) {
      return withCallerCancellation(Promise.resolve(this.value), signal);
    }
    if (this.pending) return withCallerCancellation(this.pending, signal);
    if (now < this.retryAt) {
      return withCallerCancellation(
        Promise.resolve(this.value ?? [...this.options.fallback]),
        signal,
      );
    }

    // Intentionally do not pass one caller's AbortSignal into the shared
    // loader. Cancellation must not make unrelated consumers of the same
    // universe fail, and exchange metadata remains useful after an obsolete
    // search box query is cancelled.
    const pending = (async () => {
      try {
        const next = await loader();
        if (next.length === 0) {
          throw new Error("Exchange returned an empty symbol universe");
        }
        this.value = next;
        this.expiresAt = Date.now() + (this.options.ttlMs ?? 15 * 60_000);
        this.failures = 0;
        this.retryAt = 0;
        return next;
      } catch (error) {
        // Loader cancellation is control flow, not an exchange failure. This is
        // uncommon now that caller signals are detached, but keep the semantic
        // for loaders with their own internal abort behavior.
        if (isAbortError(error)) throw error;

        this.failures += 1;
        const base = this.options.failureBackoffMs ?? 30_000;
        const max = this.options.maxFailureBackoffMs ?? 5 * 60_000;
        this.retryAt =
          Date.now() + Math.min(max, base * 2 ** (this.failures - 1));

        if (this.value) return this.value;
        return [...this.options.fallback];
      } finally {
        this.pending = null;
      }
    })();

    this.pending = pending;
    return withCallerCancellation(pending, signal);
  }

  clear(): void {
    this.value = null;
    this.expiresAt = 0;
    this.retryAt = 0;
    this.failures = 0;
  }
}

/** Deduplicates identical in-flight requests without caching their payloads. */
export class InFlightCache {
  private readonly pending = new Map<string, Promise<unknown>>();

  load<T>(key: string, factory: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key);
    if (existing) return existing as Promise<T>;

    const promise = Promise.resolve()
      .then(factory)
      .finally(() => {
        if (this.pending.get(key) === promise) this.pending.delete(key);
      });
    this.pending.set(key, promise as Promise<unknown>);
    return promise;
  }
}
