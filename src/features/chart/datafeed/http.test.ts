import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson, HttpError } from "./http";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchJson", () => {
  it("throws an HttpError with status context for non-2xx responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response("{}", { status: 451, statusText: "Unavailable For Legal Reasons" }),
    ));

    const error = await fetchJson("https://example.test/data").catch((e) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 451 });
    expect(error.message).toContain("451");
  });

  it("propagates caller cancellation as AbortError", async () => {
    vi.stubGlobal("fetch", vi.fn((_url: string | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
          once: true,
        });
      }),
    ));

    const controller = new AbortController();
    const pending = fetchJson("https://example.test/data", { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects immediately when the caller signal is already aborted", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const controller = new AbortController();
    controller.abort();

    await expect(
      fetchJson("https://example.test/data", { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
