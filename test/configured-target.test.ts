import { exports } from "cloudflare:workers";
import { expect, it, vi } from "vitest";
import { expectUpstreamRequests, reply } from "./upstream";

vi.mock("../src/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/config")>()),
  ALLOWED_TARGET_URLS: ["https://docs.example"],
}));

it.each(["https://docs.example", "https://docs.example/"])(
  "serves %s when the configured root URL has no trailing slash",
  async (target) => {
    reply("root");

    const response = await exports.default.fetch(
      `https://proxy.example/?url=${encodeURIComponent(target)}`,
      {
        headers: { Origin: "https://sitcon.org" },
      },
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("root");
    expectUpstreamRequests(["https://docs.example/"]);
  },
);
