import { fetchMock, SELF } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const SITE = "https://sitcon.org";
const SOUNDON = "https://feeds.soundon.fm/podcasts/429de7c0-0c71-4fc9-a2a3-fcc3a651988e.xml";
const ANCHOR = "https://anchor.fm/s/10a17491c/podcast/rss";
const METHODS = "GET, HEAD, OPTIONS";

function callProxy(target: string | null = SOUNDON, init: RequestInit = {}) {
  const url = new URL("https://proxy.example/");
  if (target !== null) url.searchParams.set("url", target);
  return SELF.fetch(url.href, { headers: { Origin: SITE }, ...init });
}

function intercept(url: string, method = "GET") {
  const target = new URL(url);
  return fetchMock.get(target.origin).intercept({
    path: target.pathname + target.search,
    method,
    headers: { origin: target.origin },
  });
}

function outgoingUrls() {
  return vi.mocked(fetch).mock.calls.map(([input]) => new Request(input).url);
}

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
});
beforeEach(() => {
  vi.spyOn(globalThis, "fetch");
});
afterEach(() => {
  vi.restoreAllMocks();
  fetchMock.assertNoPendingInterceptors();
});

describe("target requests", () => {
  it.each([SOUNDON, ANCHOR])("serves %s and filters headers in both directions", async (target) => {
    intercept(target).reply(200, "sample response", {
      headers: {
        "Content-Type": "text/plain",
        "Set-Cookie": "upstream=value",
        "Access-Control-Allow-Origin": "*",
      },
    });
    const response = await callProxy(target, {
      headers: {
        Origin: SITE,
        Accept: "text/plain",
        Cookie: "local=value",
        Authorization: "test",
      },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("sample response");
    expect(response.headers.get("Content-Type")).toBe("text/plain");
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(response.headers.get("Vary")).toBe("Origin");
    expect(outgoingUrls()).toEqual([target]);
    const outgoing = new Request(...vi.mocked(fetch).mock.calls[0]);
    expect(outgoing.redirect).toBe("manual");
    expect(outgoing.headers.get("Accept")).toBe("text/plain");
    expect(outgoing.headers.has("Cookie")).toBe(false);
    expect(outgoing.headers.has("Authorization")).toBe(false);
  });

  it.each([
    [null, 400],
    ["not a URL", 400],
    [new URL("another.xml", SOUNDON).href, 403],
    [ANCHOR + "?preview=1", 403],
  ] as const)("rejects %s before making an upstream request", async (url, status) => {
    const response = await callProxy(url);
    expect(response.status).toBe(status);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(response.headers.get("Vary")).toBe("Origin");
    expect(outgoingUrls()).toEqual([]);
  });

  it.each([404, 500])("preserves an upstream HTTP %i response", async (status) => {
    intercept(SOUNDON).reply(status, "upstream response");
    const response = await callProxy();
    expect(response.status).toBe(status);
    expect(await response.text()).toBe("upstream response");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
  });

  it("reports an upstream connection failure as a readable 502", async () => {
    intercept(SOUNDON).replyWithError(new Error("fixture connection failure"));
    const response = await callProxy();
    expect(response.status).toBe(502);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(await response.text()).toBe("Upstream request failed");
  });
});

describe("redirects", () => {
  const relativeTarget = new URL("current.xml", SOUNDON).href;

  it.each([301, 302, 303, 307, 308])("follows a relative Location on %i", async (status) => {
    intercept(SOUNDON).reply(status, "", { headers: { Location: "current.xml" } });
    intercept(relativeTarget).reply(200, "sample response");
    const response = await callProxy();
    expect(await response.text()).toBe("sample response");
    expect(outgoingUrls()).toEqual([SOUNDON, relativeTarget]);
  });

  it("keeps HEAD and updates Origin when a 303 changes provider", async () => {
    intercept(SOUNDON, "HEAD").reply(303, "", { headers: { Location: ANCHOR } });
    intercept(ANCHOR, "HEAD").reply(200);
    const response = await callProxy(SOUNDON, { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(outgoingUrls()).toEqual([SOUNDON, ANCHOR]);
  });

  it.each([300, 304])("stops on %i even with a Location", async (status) => {
    intercept(SOUNDON).reply(status, "", { headers: { Location: ANCHOR } });
    const response = await callProxy();
    expect(response.status).toBe(status);
    expect(outgoingUrls()).toEqual([SOUNDON]);
  });

  it("stops on a redirect without a Location", async () => {
    intercept(SOUNDON).reply(302);
    expect((await callProxy()).status).toBe(302);
    expect(outgoingUrls()).toEqual([SOUNDON]);
  });

  it("rejects an unapproved later hop without sending it a request", async () => {
    intercept(SOUNDON).reply(302, "", { headers: { Location: "current.xml" } });
    intercept(relativeTarget).reply(302, "", {
      headers: { Location: "https://unlisted.example/target" },
    });
    const response = await callProxy();
    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(outgoingUrls()).toEqual([SOUNDON, relativeTarget]);
  });

  it("cancels the unused body and reports an invalid Location as 502", async () => {
    const cancel = vi.fn();
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(new ReadableStream({ cancel }), {
        status: 302,
        headers: { Location: "https://" },
      }),
    );
    const response = await callProxy();
    expect(response.status).toBe(502);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(cancel).toHaveBeenCalledOnce();
    expect(outgoingUrls()).toEqual([SOUNDON]);
  });

  it.each([
    [5, 200],
    [6, 502],
  ])("handles %i redirects in six upstream requests", async (count, status) => {
    intercept(SOUNDON)
      .reply(302, "", { headers: { Location: SOUNDON } })
      .times(count);
    if (count === 5) intercept(SOUNDON).reply(200, "sample response");
    const response = await callProxy();
    expect(response.status).toBe(status);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(fetch).toHaveBeenCalledTimes(6);
  });
});

describe("CORS and methods", () => {
  it.each(["GET", "OPTIONS"])("rejects missing and unapproved origins for %s", async (method) => {
    for (const headers of [new Headers(), new Headers({ Origin: "https://elsewhere.example" })]) {
      const response = await callProxy(SOUNDON, { method, headers });
      expect(response.status).toBe(403);
      expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
      expect(response.headers.get("Vary")).toBe("Origin");
    }
    expect(outgoingUrls()).toEqual([]);
  });

  it.each([SITE, "https://elsewhere.example"])(
    "returns 405 and Allow for POST from %s",
    async (origin) => {
      const response = await callProxy(SOUNDON, { method: "POST", headers: { Origin: origin } });
      expect(response.status).toBe(405);
      expect(response.headers.get("Allow")).toBe(METHODS);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
        origin === SITE ? SITE : null,
      );
      expect(outgoingUrls()).toEqual([]);
    },
  );

  it.each([null, "x-request-id"])(
    "handles preflight with request headers %s",
    async (requested) => {
      const headers = new Headers({ Origin: SITE, "Access-Control-Request-Method": "GET" });
      if (requested) headers.set("Access-Control-Request-Headers", requested);
      const response = await callProxy(null, { method: "OPTIONS", headers });
      expect(response.status).toBe(200);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
      expect(response.headers.get("Access-Control-Allow-Methods")).toBe(METHODS);
      expect(response.headers.get("Access-Control-Allow-Headers")).toBe(requested);
      expect(outgoingUrls()).toEqual([]);
    },
  );

  it("answers ordinary OPTIONS without an upstream request", async () => {
    const response = await callProxy(null, { method: "OPTIONS" });
    expect(response.headers.get("Allow")).toBe(METHODS);
    expect(response.headers.has("Access-Control-Allow-Methods")).toBe(false);
    expect(outgoingUrls()).toEqual([]);
  });
});
