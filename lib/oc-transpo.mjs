// lib/oc-transpo.mjs
// Shared OC Transpo GTFS-RT TripUpdates fetcher, parser, and formatter.
// All stop_id values verified against OC Transpo GTFS stops.txt, trips.txt,
// and live TripUpdates JSON.

export const FEED_URL =
  "https://nextrip-public-api.azure-api.net/octranspo/gtfs-rt-tp/beta/v1/TripUpdates?format=json";

export const STOP_GROUPS = {
  DowsLake: {
    id: "DowsLake",
    label: "Dows Lake",
    primary: "10747", // stop_code 3061, DOW'S LAKE A (westbound: 56, 85)
    primaryCode: "3061",
    fallback: "642", // stop_code 7367, CARLING / SHERWOOD (K1Y 4E4, westbound: 56, 85)
    fallbackCode: "7367",
    fallbackLabel: "Carling / Sherwood (K1Y 4E4)",
  },
  CM: {
    id: "CM",
    label: "CM",
    primary: "644", // stop_code 7365, CARLING / MELROSE S (K1Y 4W7, westbound: 56, 85)
    primaryCode: "7365",
  },
};

const GROUP_ALIASES = new Map([
  ["dowslake", "DowsLake"],
  ["cm", "CM"],
]);

export function normalizeGroupKey(input) {
  if (!input) return null;
  const key = String(input).trim().toLowerCase().replace(/['\s_-]+/g, "");
  return GROUP_ALIASES.get(key) ?? null;
}

function isTripCanceled(rel) {
  if (rel === 3) return true;
  const s = String(rel ?? "").toUpperCase();
  return s === "3" || s === "CANCELED" || s === "CANCELLED";
}

function isStopSkippedOrNoData(rel) {
  if (rel === 1 || rel === 2) return true;
  const s = String(rel ?? "").toUpperCase();
  return s === "1" || s === "2" || s === "SKIPPED" || s === "NO_DATA";
}

function extractEventUnixTime(ev) {
  if (!ev) return NaN;
  if (ev.HasTime === false || ev.hasTime === false || ev.has_time === false) {
    return NaN;
  }
  const raw = ev.Time ?? ev.time;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : NaN;
}

export function formatTorontoTime(unixSec) {
  return new Date(unixSec * 1000).toLocaleTimeString("en-US", {
    timeZone: "America/Toronto",
    hour: "numeric",
    minute: "2-digit",
  });
}

export async function fetchTripUpdates(apiKey, { debug = false, timeoutMs = 15000 } = {}) {
  if (!apiKey) {
    throw new Error("Missing OC_KEY environment variable.");
  }

  const start = Date.now();
  const res = await fetch(FEED_URL, {
    headers: { "Ocp-Apim-Subscription-Key": apiKey },
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await res.text();
  if (debug) {
    console.log(
      `HTTP ${res.status} in ${Date.now() - start} ms (${(text.length / 1024).toFixed(1)} KB)`
    );
  }

  if (!res.ok) {
    throw new Error(`OC Transpo API HTTP ${res.status}: ${text.slice(0, 300)}`);
  }

  const data = JSON.parse(text);
  const entities = data.Entity ?? data.entity ?? [];

  if (debug) {
    console.log(
      `Top-level keys: ${Object.keys(data).join(", ")} | entities: ${entities.length}`
    );
    const targetIds = new Set(["10747", "642", "644"]);
    const matched = new Set();
    for (const item of entities) {
      const tu = item.TripUpdate ?? item.tripUpdate ?? item.trip_update;
      const updates =
        tu?.StopTimeUpdate ?? tu?.stopTimeUpdate ?? tu?.stop_time_update ?? [];
      for (const stu of updates) {
        const id = String(stu.StopId ?? stu.stopId ?? stu.stop_id ?? "");
        if (targetIds.has(id)) matched.add(id);
      }
    }
    console.log("Matched target stop_ids in feed:", [...matched]);
  }

  return entities;
}

export function getArrivalsForStop(entities, stopId, nowSec) {
  const target = String(stopId);
  const arrivals = [];

  for (const item of entities) {
    if (item.IsDeleted ?? item.isDeleted ?? item.is_deleted) continue;

    const tripUpdate = item.TripUpdate ?? item.tripUpdate ?? item.trip_update;
    if (!tripUpdate) continue;

    const trip = tripUpdate.Trip ?? tripUpdate.trip ?? {};
    const tripRel =
      trip.ScheduleRelationship ??
      trip.scheduleRelationship ??
      trip.schedule_relationship;
    if (isTripCanceled(tripRel)) continue;

    const route = String(trip.RouteId ?? trip.routeId ?? trip.route_id ?? "?");
    const updates =
      tripUpdate.StopTimeUpdate ??
      tripUpdate.stopTimeUpdate ??
      tripUpdate.stop_time_update ??
      [];

    for (const stu of updates) {
      const id = String(stu.StopId ?? stu.stopId ?? stu.stop_id ?? "");
      if (id !== target) continue;

      const stuRel =
        stu.ScheduleRelationship ??
        stu.scheduleRelationship ??
        stu.schedule_relationship;
      if (isStopSkippedOrNoData(stuRel)) continue;

      const arrival = stu.Arrival ?? stu.arrival;
      const departure = stu.Departure ?? stu.departure;
      let unixTime = extractEventUnixTime(arrival);
      if (!Number.isFinite(unixTime)) {
        unixTime = extractEventUnixTime(departure);
      }
      if (!Number.isFinite(unixTime) || unixTime < nowSec - 30) continue;

      const mins = Math.max(0, Math.round((unixTime - nowSec) / 60));
      arrivals.push({
        route,
        mins,
        unixTime,
        time: formatTorontoTime(unixTime),
      });
    }
  }

  return arrivals.sort((a, b) => a.unixTime - b.unixTime);
}

export function resolveGroup(entities, groupInput, nowSec = Math.floor(Date.now() / 1000)) {
  const groupKey = normalizeGroupKey(groupInput);
  const group = groupKey ? STOP_GROUPS[groupKey] : null;
  if (!group) {
    throw new Error(`Unknown group "${groupInput}". Use DowsLake or CM.`);
  }

  const primaryArrivals = getArrivalsForStop(entities, group.primary, nowSec);
  if (primaryArrivals.length > 0 || !group.fallback) {
    return {
      group: group.id,
      label: group.label,
      stopId: group.primary,
      stopCode: group.primaryCode,
      usedFallback: false,
      updatedAt: formatTorontoTime(nowSec),
      arrivals: primaryArrivals,
    };
  }

  return {
    group: group.id,
    label: group.fallbackLabel ?? group.label,
    stopId: group.fallback,
    stopCode: group.fallbackCode,
    usedFallback: true,
    updatedAt: formatTorontoTime(nowSec),
    arrivals: getArrivalsForStop(entities, group.fallback, nowSec),
  };
}

export function formatGroupText(result, { limit = 6 } = {}) {
  const header = result.usedFallback
    ? `${result.label} [Fallback]`
    : result.label;

  if (result.arrivals.length === 0) {
    return `${header}\nNo upcoming buses`;
  }

  const lines = result.arrivals.slice(0, limit).map((b) => {
    const eta = b.mins === 0 ? "Now" : `${b.mins} min`;
    return `${b.route} — ${eta} (${b.time})`;
  });

  return `${header}\n${lines.join("\n")}`;
}
