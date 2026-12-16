import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ErrorCaptureClient } from "../src/core/client";
import { CANARY_FLAG, CANARY_NAME, helloPayload, helloService, resetHelloForTests } from "../src/core/hello";

const ENDPOINT = "http://127.0.0.1:9/api/ingest/sdk";

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  resetHelloForTests();
  fetchMock = vi.fn(async () => new Response("{}", { status: 202 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  ErrorCaptureClient.getInstance()?.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const hellos = () => fetchMock.mock.calls.filter(([, init]) => JSON.parse(String(init?.body)).error?.name === CANARY_NAME);

describe("startup hello", () => {
  it("is a canary ingest recognises, with the fields the schema requires", () => {
    const { error } = helloPayload("bsk_live_a");
    expect(error.name).toBe("BugstackCanary");
    expect((error.metadata as Record<string, unknown>)[CANARY_FLAG]).toBe(true);
    expect(CANARY_FLAG).toBe("bugstackCanary");
    for (const f of ["id", "message", "route", "method", "timestamp"]) expect(error[f]).toBeTruthy();
  });

  it("uses a per-key service id that never contains the key", () => {
    expect(helloService("bsk_live_a")).not.toBe(helloService("bsk_live_b"));
    expect(helloService("bsk_live_a")).toMatch(/^hello-[0-9a-f]{16}$/);
  });

  it("sends one hello at startup, with the key in the header", async () => {
    ErrorCaptureClient.init({ apiKey: "bsk_live_a", endpoint: ENDPOINT, sendHello: true, debug: false });
    await vi.waitFor(() => expect(hellos()).toHaveLength(1));
    const [url, init] = hellos()[0]!;
    expect(url).toBe(ENDPOINT);
    expect((init!.headers as Record<string, string>)["X-BugStack-API-Key"]).toBe("bsk_live_a");
  });

  it("says hello once per key per process, however often init runs", async () => {
    ErrorCaptureClient.init({ apiKey: "bsk_live_a", endpoint: ENDPOINT, sendHello: true, debug: false });
    ErrorCaptureClient.init({ apiKey: "bsk_live_a", endpoint: ENDPOINT, sendHello: true, debug: false });
    await new Promise((r) => setTimeout(r, 10));
    expect(hellos()).toHaveLength(1);
  });

  it("stays quiet without a key, when turned off, under NODE_ENV=test, or in a browser", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    ErrorCaptureClient.init({ apiKey: "", endpoint: ENDPOINT, sendHello: true, debug: false });
    ErrorCaptureClient.init({ apiKey: "bsk_live_b", endpoint: ENDPOINT, sendHello: false, debug: false });
    ErrorCaptureClient.init({ apiKey: "bsk_live_c", endpoint: ENDPOINT, debug: false });
    vi.stubGlobal("window", {});
    ErrorCaptureClient.init({ apiKey: "bsk_live_d", endpoint: ENDPOINT, sendHello: true, debug: false });
    await new Promise((r) => setTimeout(r, 10));
    expect(hellos()).toHaveLength(0);
  });

  it("says once that a rejected key was rejected", async () => {
    fetchMock.mockImplementation(async () => new Response("{}", { status: 401 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    ErrorCaptureClient.init({ apiKey: "bsk_bad", endpoint: ENDPOINT, sendHello: true, debug: false });
    await vi.waitFor(() => expect(warn.mock.calls.flat().join(" ")).toContain("rejected the API key"));
  });
});
