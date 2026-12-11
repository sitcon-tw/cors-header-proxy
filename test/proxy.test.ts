import { fetchMock, SELF } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const SITE = "https://sitcon.org";
const SOUNDON = "https://feeds.soundon.fm/podcasts/429de7c0-0c71-4fc9-a2a3-fcc3a651988e.xml";
const ANCHOR = "https://anchor.fm/s/10a17491c/podcast/rss";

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
    expect(outgoingUrls()).toEqual([]);
  });

  it.each([404, 500])("preserves an upstream HTTP %i response", async (status) => {
    intercept(SOUNDON).reply(status, "upstream response");
    const response = await callProxy();
    expect(response.status).toBe(status);
    expect(await response.text()).toBe("upstream response");
  });

  it("reports an upstream connection failure as 502", async () => {
    intercept(SOUNDON).replyWithError(new Error("fixture connection failure"));
    const response = await callProxy();
    expect(response.status).toBe(502);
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
    expect(fetch).toHaveBeenCalledTimes(6);
  });
});
