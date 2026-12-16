import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { ErrorCaptureClient, usableApiKey } from "../src/core/client";
import type { CapturedError } from "../src/core/types";

afterEach(() => {
  vi.restoreAllMocks();
  ErrorCaptureClient.getInstance()?.destroy();
});

function err(id: string): CapturedError {
  return {
    id,
    name: "Error",
    message: `boom ${id}`,
    stack: `Error: boom ${id}\n    at f (/app/${id}.js:1:1)`,
    stackFrames: [],
    timestamp: new Date().toISOString(),
    environment: "production",
    fingerprint: `fp-${id}`,
  } as CapturedError;
}

describe("first-run signals", () => {
  it("treats an unset key as unusable", () => {
    expect(usableApiKey(undefined)).toBe(false);
    expect(usableApiKey("")).toBe(false);
    expect(usableApiKey("undefined")).toBe(false);
    expect(usableApiKey("bsk_abc")).toBe(true);
  });

  it("warns at init when the key is missing, even with debug off", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    ErrorCaptureClient.init({ apiKey: process.env.BUGSTACK_TEST_UNSET_KEY as string, endpoint: "http://127.0.0.1:9/x", debug: false });
    expect(warn.mock.calls.flat().join(" ")).toContain("No API key");
  });

  it("says once that the key was rejected, and stops sending", async () => {
    let hits = 0;
    const server = createServer((_req, res) => {
      hits += 1;
      res.statusCode = 401;
      res.end("{}");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const { port } = server.address() as AddressInfo;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const c = ErrorCaptureClient.init({ apiKey: "wrong", endpoint: `http://127.0.0.1:${port}/api/ingest/sdk`, debug: false });
      await c.reportError(err("a"));
      await c.reportError(err("b"));
      await new Promise((r) => setTimeout(r, 1500));
      expect(hits).toBe(1);
      expect(warn.mock.calls.flat().filter((m) => String(m).includes("rejected the API key"))).toHaveLength(1);
    } finally {
      server.close();
    }
  });
});
