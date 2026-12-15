import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

import { ErrorCaptureClient } from "../src/core/client";
import type { CapturedError } from "../src/core/types";
import { sanitizeUrl, stripQuery } from "../src/core/utils/sanitize";
import { captureError } from "../src/adapters/generic/index";
import { bugstackErrorHandler } from "../src/adapters/express/index";
import { withBugStack } from "../src/adapters/nextjs/index";

function client(extra: Record<string, unknown> = {}): ErrorCaptureClient {
  return ErrorCaptureClient.init({ apiKey: "k", endpoint: "http://127.0.0.1:9/ingest", ...extra });
}

function captureReports(c: ErrorCaptureClient): CapturedError[] {
  const reported: CapturedError[] = [];
  vi.spyOn(c, "reportError").mockImplementation(async (e: CapturedError) => {
    reported.push(e);
    return true;
  });
  return reported;
}

afterEach(() => {
  vi.restoreAllMocks();
  ErrorCaptureClient.getInstance()?.destroy();
});

describe("sanitizeUrl", () => {
  it("redacts the values of query keys on the redact list and keeps the rest", () => {
    const c = client();
    expect(sanitizeUrl("https://app.example.com/api/users?token=abc123&page=2", c, true)).toBe(
      "https://app.example.com/api/users?token=[REDACTED]&page=2",
    );
    expect(sanitizeUrl("/reset?password=hunter2&next=%2Fhome", c, true)).toBe(
      "/reset?password=[REDACTED]&next=%2Fhome",
    );
  });

  it("redacts every query value when query capture is off", () => {
    const c = client({ captureQueryParams: false });
    expect(sanitizeUrl("https://a.example.com/x?email=a%40b.com&page=2", c, false)).toBe(
      "https://a.example.com/x?email=[REDACTED]&page=[REDACTED]",
    );
  });

  it("uses the app's own redact fields", () => {
    const c = client({ redactFields: ["email"] });
    expect(sanitizeUrl("/invite?email=a%40b.com&team=7", c, true)).toBe("/invite?email=[REDACTED]&team=7");
  });

  it("drops credentials and the fragment, and leaves a path with no query alone", () => {
    const c = client();
    expect(sanitizeUrl("https://user:pw@h.example.com/a?page=1#frag", c, true)).toBe("https://h.example.com/a?page=1");
    expect(sanitizeUrl("/plain/path", c, true)).toBe("/plain/path");
  });

  it("matches an encoded key against the redact list", () => {
    const c = client();
    expect(sanitizeUrl("/x?access%5Ftoken=zz", c, true)).toBe("/x?access%5Ftoken=[REDACTED]");
  });

  it("stripQuery cuts at the query or fragment", () => {
    expect(stripQuery("/a/b?c=1")).toBe("/a/b");
    expect(stripQuery("/a/b#c")).toBe("/a/b");
    expect(stripQuery("/a/b")).toBe("/a/b");
  });
});

describe("generic adapter (the plain Node install snippet)", () => {
  it("a route passed as req.url keeps only its path; a url has sensitive values redacted", async () => {
    const c = client();
    const reported = captureReports(c);
    await captureError(new Error("boom"), {
      route: "/api/orders?token=secret-value&page=3",
      url: "/api/orders?token=secret-value&page=3",
      method: "GET",
    });
    expect(reported).toHaveLength(1);
    expect(reported[0].metadata?.route).toBe("/api/orders");
    expect(reported[0].metadata?.url).toBe("/api/orders?token=[REDACTED]&page=3");
    expect(JSON.stringify(reported[0])).not.toContain("secret-value");
  });
});

describe("express adapter", () => {
  it("sends the url with sensitive query values redacted", async () => {
    const c = client();
    const reported = captureReports(c);
    const app = express();
    app.get("/boom", () => {
      throw new Error("boom");
    });
    app.use(bugstackErrorHandler());
    const server = app.listen(0);
    try {
      const port = (server.address() as AddressInfo).port;
      await fetch(`http://127.0.0.1:${port}/boom?api_token=secret-value&page=2`);
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      server.close();
    }
    expect(reported).toHaveLength(1);
    expect(reported[0].url).toBe("/boom?api_token=[REDACTED]&page=2");
    expect(reported[0].route).toBe("/boom");
    expect(JSON.stringify(reported[0])).not.toContain("secret-value");
  });
});

describe("next.js adapter", () => {
  it("sends the url with sensitive query values redacted", async () => {
    const c = client();
    const reported = captureReports(c);
    const handler = withBugStack(async () => {
      throw new Error("boom");
    });
    const req = new Request("https://app.example.com/api/pay?secret=secret-value&plan=pro");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await handler(req as any, undefined as any).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 20));
    expect(reported).toHaveLength(1);
    expect(reported[0].url).toBe("https://app.example.com/api/pay?secret=[REDACTED]&plan=pro");
    expect(JSON.stringify(reported[0])).not.toContain("secret-value");
  });
});
