import { ALLOWED_FRONTEND_ORIGINS, ALLOWED_REDIRECT_ORIGINS, ALLOWED_TARGET_URLS } from "./config";

const allowedTargetHrefs = new Set(ALLOWED_TARGET_URLS.map((url) => new URL(url).href));
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;
const ALLOWED_METHODS = "GET, HEAD, OPTIONS";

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

function handleOptions(request: Request, headers: Headers): Response {
  if (request.headers.has("Access-Control-Request-Method")) {
    headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
    headers.set("Access-Control-Max-Age", "86400");
    const requestedHeaders = request.headers.get("Access-Control-Request-Headers");
    if (requestedHeaders) headers.set("Access-Control-Allow-Headers", requestedHeaders);
  } else {
    headers.set("Allow", ALLOWED_METHODS);
  }
  return new Response(null, { headers });
}

export default {
  async fetch(request): Promise<Response> {
    const origin = request.headers.get("Origin");
    const allowedOrigin = origin !== null && ALLOWED_FRONTEND_ORIGINS.has(origin);
    const headers = new Headers({ Vary: "Origin" });
    if (allowedOrigin) headers.set("Access-Control-Allow-Origin", origin);

    function errorResponse(status: number, message: string): Response {
      return new Response(request.method === "HEAD" ? null : message, { status, headers });
    }

    if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS") {
      headers.set("Allow", ALLOWED_METHODS);
      return new Response(null, { status: 405, statusText: "Method Not Allowed", headers });
    }
    if (!allowedOrigin) return errorResponse(403, "Forbidden: Origin not allowed or missing");
    if (request.method === "OPTIONS") return handleOptions(request, headers);

    const rawTargetUrl = new URL(request.url).searchParams.get("url");
    if (!rawTargetUrl) return errorResponse(400, "Missing 'url' parameter");
    const targetUrl = URL.parse(rawTargetUrl);
    if (!targetUrl) return errorResponse(400, "Invalid target URL");
    if (!allowedTargetHrefs.has(targetUrl.href)) {
      return errorResponse(403, "Forbidden: Target URL not allowed");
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
        return errorResponse(502, "Upstream request failed");
      }

      const location = upstream.headers.get("Location");
      if (!REDIRECT_STATUSES.has(upstream.status) || location === null) {
        copyHeaders(upstream.headers, headers, RESPONSE_HEADERS);
        return new Response(upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers,
        });
      }

      // Cancellation can fail if the upstream already closed the redirect body.
      await upstream.body?.cancel().catch(() => {});
      if (redirects >= MAX_REDIRECTS) return errorResponse(502, "Too many redirects");
      const nextUrl = URL.parse(location, currentUrl.href);
      if (!nextUrl) return errorResponse(502, "Invalid upstream redirect");
      if (nextUrl.protocol !== "https:" || !ALLOWED_REDIRECT_ORIGINS.has(nextUrl.origin)) {
        return errorResponse(403, "Forbidden: Redirect target origin not allowed");
      }
      currentUrl = nextUrl;
    }
  },
} satisfies ExportedHandler;
