import { afterEach, describe, expect, it, vi } from "vitest";
import { ManagedSocket, notifyListeners } from "./ws";

class ControlledWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: ControlledWebSocket[] = [];

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readonly sent: string[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    ControlledWebSocket.instances.push(this);
  }

  send(payload: string): void {
    this.sent.push(payload);
  }

  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }

  openNow(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  emit(data: string): void {
    this.onmessage?.({ data });
  }
}

afterEach(() => {
  ControlledWebSocket.instances = [];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ManagedSocket", () => {
  it("queues outbound payloads while connecting and flushes them on open", () => {
    vi.stubGlobal("WebSocket", ControlledWebSocket);
    const socket = new ManagedSocket("wss://example.test", { onMessage: () => {} });

    socket.send({ op: "subscribe" });
    const ws = ControlledWebSocket.instances[0];
    expect(ws.sent).toEqual([]);

    ws.openNow();
    expect(ws.sent).toEqual([JSON.stringify({ op: "subscribe" })]);
  });

  it("ignores non-JSON keep-alives and parses JSON messages", () => {
    vi.stubGlobal("WebSocket", ControlledWebSocket);
    const seen: unknown[] = [];
    const socket = new ManagedSocket("wss://example.test", {
      onMessage: (message) => seen.push(message),
    });
    socket.open();
    const ws = ControlledWebSocket.instances[0];
    ws.openNow();

    ws.emit("pong");
    ws.emit("not json");
    ws.emit(JSON.stringify({ ok: true }));

    expect(seen).toEqual([{ ok: true }]);
  });

  it("keeps dispatching messages after a consumer handler throws", () => {
    vi.stubGlobal("WebSocket", ControlledWebSocket);
    vi.spyOn(console, "error").mockImplementation(() => {});
    let calls = 0;
    const socket = new ManagedSocket("wss://example.test", {
      onMessage: () => {
        calls += 1;
        throw new Error("consumer failure");
      },
    });
    socket.open();
    const ws = ControlledWebSocket.instances[0];
    ws.openNow();

    ws.emit("{}");
    ws.emit("{}");

    expect(calls).toBe(2);
  });
});

describe("notifyListeners", () => {
  it("isolates a throwing subscriber from later subscribers", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[] = [];
    notifyListeners([
      () => { throw new Error("bad consumer"); },
      (value: string) => seen.push(value),
    ], "tick");

    expect(seen).toEqual(["tick"]);
  });
});
