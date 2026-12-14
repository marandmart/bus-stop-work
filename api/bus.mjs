// api/bus.mjs
// Vercel Serverless Function (Node.js runtime, Web Fetch API).
// Endpoints:
//   GET /api/bus?group=DowsLake
//   GET /api/bus?group=CM
//   GET /api/bus?group=DowsLake&format=json

import {
  normalizeGroupKey,
  fetchTripUpdates,
  resolveGroup,
  formatGroupText,
} from "../lib/oc-transpo.mjs";

const CACHE_HEADER = "public, s-maxage=30, stale-while-revalidate=30";

export async function GET(request) {
  const url = new URL(request.url);
  const group = normalizeGroupKey(url.searchParams.get("group"));
  const format = (url.searchParams.get("format") ?? "text").toLowerCase();

  if (!group) {
    return new Response("Invalid or missing group. Use ?group=DowsLake or ?group=CM\n", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const apiKey = process.env.OC_KEY;
  if (!apiKey) {
    return new Response("Server configuration error: missing OC_KEY.\n", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  try {
    const entities = await fetchTripUpdates(apiKey);
    const result = resolveGroup(entities, group);

    if (format === "json") {
      return Response.json(result, {
        status: 200,
        headers: { "Cache-Control": CACHE_HEADER },
      });
    }

    return new Response(`${formatGroupText(result)}\n`, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": CACHE_HEADER,
      },
    });
  } catch (err) {
    console.error("OC Transpo fetch failed:", err);
    return new Response("Transit feed temporarily unavailable.\n", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
