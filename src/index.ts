import { ALLOWED_FRONTEND_ORIGINS, ALLOWED_REDIRECT_ORIGINS, ALLOWED_TARGET_URLS } from "./config";

const allowedTargetHrefs = new Set(ALLOWED_TARGET_URLS.map((url) => new URL(url).href));
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

const REQUEST_HEADERS = ["accept", "accept-language", "content-type", "user-agent"];
const RESPONSE_HEADERS = [
  "cache-control",
  "content-encoding",
  "content-type",
  "date",
  "expires",
  "last-modified",
  "pragma",
];

function copyHeaders(source: Headers, destination: Headers, names: string[]) {
  for (const name of names) {
    const value = source.get(name);
    if (value) destination.set(name, value);
  }
}

export default {
  async fetch(request): Promise<Response> {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,HEAD,OPTIONS",
      "Access-Control-Max-Age": "86400",
    };

    async function handleRequest(request: Request) {
      const origin = request.headers.get("Origin");
      if (!origin || !ALLOWED_FRONTEND_ORIGINS.has(origin)) {
        return new Response("Forbidden: Origin not allowed or missing", {
          status: 403,
        });
      }

      const rawTargetUrl = new URL(request.url).searchParams.get("url");
      if (!rawTargetUrl) return new Response("Missing 'url' parameter", { status: 400 });
      const targetUrl = URL.parse(rawTargetUrl);
      if (!targetUrl) return new Response("Invalid target URL", { status: 400 });
      if (!allowedTargetHrefs.has(targetUrl.href)) {
        return new Response("Forbidden: Target URL not allowed", { status: 403 });
      }

      const outgoingHeaders = new Headers();
      copyHeaders(request.headers, outgoingHeaders, REQUEST_HEADERS);
      let currentUrl = targetUrl;
      for (let redirects = 0; ; redirects++) {
        outgoingHeaders.set("Origin", currentUrl.origin);
        let upstream: Response;
        try {
          upstream = await fetch(currentUrl.href, {
            method: request.method,
            headers: outgoingHeaders,
            redirect: "manual",
          });
        } catch {
          return new Response("Upstream request failed", { status: 502 });
        }

        const location = upstream.headers.get("Location");
        if (!REDIRECT_STATUSES.has(upstream.status) || location === null) {
          const headers = new Headers({ "Access-Control-Allow-Origin": origin, Vary: "Origin" });
          copyHeaders(upstream.headers, headers, RESPONSE_HEADERS);
          return new Response(upstream.body, {
            status: upstream.status,
            statusText: upstream.statusText,
            headers,
          });
        }

        // Cancellation can fail if the upstream already closed the redirect body.
        await upstream.body?.cancel().catch(() => {});
        if (redirects >= MAX_REDIRECTS) return new Response("Too many redirects", { status: 502 });
        const nextUrl = URL.parse(location, currentUrl.href);
        if (!nextUrl) return new Response("Invalid upstream redirect", { status: 502 });
        if (nextUrl.protocol !== "https:" || !ALLOWED_REDIRECT_ORIGINS.has(nextUrl.origin)) {
          return new Response("Forbidden: Redirect target origin not allowed", { status: 403 });
        }
        currentUrl = nextUrl;
      }
    }

    async function handleOptions(request: Request) {
      const origin = request.headers.get("Origin");
      if (!origin || !ALLOWED_FRONTEND_ORIGINS.has(origin)) {
        return new Response("Forbidden: Origin not allowed or missing", {
          status: 403,
        });
      }

      const requestedHeaders = request.headers.get("Access-Control-Request-Headers");
      if (
        origin !== null &&
        request.headers.get("Access-Control-Request-Method") !== null &&
        requestedHeaders !== null
      ) {
        // Handle CORS preflight requests.
        return new Response(null, {
          headers: {
            ...corsHeaders,
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Headers": requestedHeaders,
          },
        });
      } else {
        // Handle standard OPTIONS request.
        return new Response(null, {
          headers: {
            Allow: "GET, HEAD, OPTIONS",
          },
        });
      }
    }

    if (request.method === "OPTIONS") {
      // Handle CORS preflight requests
      return handleOptions(request);
    } else if (request.method === "GET" || request.method === "HEAD") {
      // Handle requests to the API server
      return handleRequest(request);
    } else {
      return new Response(null, {
        status: 405,
        statusText: "Method Not Allowed",
      });
    }
  },
} satisfies ExportedHandler;
