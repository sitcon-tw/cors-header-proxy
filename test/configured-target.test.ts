import { fetchMock, SELF } from "cloudflare:test";
import { expect, it, vi } from "vitest";

vi.mock("../src/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/config")>()),
  ALLOWED_TARGET_URLS: ["https://docs.example"],
}));

it.each(["https://docs.example", "https://docs.example/"])(
  "serves %s when the configured root URL has no trailing slash",
  async (target) => {
    fetchMock.activate();
    fetchMock.disableNetConnect();
    fetchMock.get("https://docs.example").intercept({ path: "/" }).reply(200, "root");

    const response = await SELF.fetch(`https://proxy.example/?url=${encodeURIComponent(target)}`, {
      headers: { Origin: "https://sitcon.org" },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("root");
    fetchMock.assertNoPendingInterceptors();
  },
);
