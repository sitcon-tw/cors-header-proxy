import { afterEach, beforeEach, expect, vi } from "vitest";

export const upstream = vi.fn<(request: Request) => Promise<Response>>();

beforeEach(() => {
  upstream.mockReset().mockRejectedValue(new Error("Unexpected upstream request"));
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    upstream(new Request(input, init)),
  );
});

afterEach(() => vi.unstubAllGlobals());

// workerd streams belong to the request that creates them.
export function reply(body: string | null, init?: ResponseInit) {
  upstream.mockImplementationOnce(async () => new Response(body, init));
}

export function expectUpstreamRequests(urls: string[], method = "GET") {
  expect(
    upstream.mock.calls.map(([request]) => [
      request.url,
      request.method,
      request.headers.get("Origin"),
    ]),
  ).toEqual(urls.map((url) => [url, method, new URL(url).origin]));
}
