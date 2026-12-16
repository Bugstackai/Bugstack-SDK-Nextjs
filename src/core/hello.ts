/**
 * The startup hello: one canary when the SDK starts on a server.
 *
 * Bugstack's setup waits on "Prove it works" until it has heard from the
 * app. Without this, a fresh deploy says nothing until a real error happens,
 * which can take days. The hello is a canary: Bugstack's ingest checks the
 * key, stamps a heartbeat for the key's project and stops, so it never
 * becomes an incident or starts a fix.
 *
 * The service id is a short hash of the key, so two projects in one
 * organization never overwrite each other's hello. Not a security hash; the
 * key itself only travels in the request header, as with every event.
 */

export const CANARY_NAME = "BugstackCanary";
export const CANARY_FLAG = "bugstackCanary";

/** Two 32-bit FNV-1a passes, 16 hex chars. Runs on Node and the edge alike. */
function shortHash(input: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

export function helloService(apiKey: string): string {
  return `hello-${shortHash(apiKey)}`;
}

export function helloPayload(apiKey: string): { error: Record<string, unknown> } {
  return {
    error: {
      id: "bugstack-hello",
      name: CANARY_NAME,
      message: "Bugstack SDK started",
      route: "/bugstack/hello",
      method: "GET",
      timestamp: new Date().toISOString(),
      metadata: { [CANARY_FLAG]: true, service: helloService(apiKey), sdk: "node" },
    },
  };
}

/** Keys that already said hello in this process (init can run more than once). */
const greeted = new Set<string>();

export function shouldSayHello(apiKey: string): boolean {
  if (greeted.has(apiKey)) return false;
  greeted.add(apiKey);
  return true;
}

/** Tests only. */
export function resetHelloForTests(): void {
  greeted.clear();
}
