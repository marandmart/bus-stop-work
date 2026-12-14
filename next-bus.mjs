// next-bus.mjs
// Run both groups:   node next-bus.mjs
// Single group:      node next-bus.mjs DowsLake   (or "Dows Lake", or CM)
// Inspect raw feed:  DEBUG=1 node next-bus.mjs DowsLake

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  STOP_GROUPS,
  normalizeGroupKey,
  fetchTripUpdates,
  resolveGroup,
  formatGroupText,
} from "./lib/oc-transpo.mjs";

function loadDotEnvIfNeeded() {
  if (process.env.OC_KEY) return;
  const dir = path.dirname(fileURLToPath(import.meta.url));
  for (const name of [".env.local", ".env"]) {
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

loadDotEnvIfNeeded();

const API_KEY = process.env.OC_KEY;
const RAW_GROUP = process.argv.slice(2).join(" ").trim() || "all";
const DEBUG = process.env.DEBUG === "1";

if (!API_KEY) {
  console.error("Missing OC_KEY. Put OC_KEY=... in .env or pass OC_KEY env var.");
  process.exit(1);
}

const SELECTED_GROUP =
  RAW_GROUP.toLowerCase() === "all" ? "all" : normalizeGroupKey(RAW_GROUP);

if (!SELECTED_GROUP) {
  console.error(
    `Unknown group "${RAW_GROUP}". Use: all, DowsLake (or "Dows Lake"), or CM.`
  );
  process.exit(1);
}

const entities = await fetchTripUpdates(API_KEY, { debug: DEBUG });
const nowSec = Math.floor(Date.now() / 1000);
const groupKeys =
  SELECTED_GROUP === "all" ? Object.keys(STOP_GROUPS) : [SELECTED_GROUP];

for (const key of groupKeys) {
  const result = resolveGroup(entities, key, nowSec);
  const tag = result.usedFallback ? "FALLBACK" : "primary";
  console.log(
    `\n[${result.group} | ${tag} stop_id=${result.stopId} stop_code=${result.stopCode}]`
  );
  console.log(formatGroupText(result));
}
