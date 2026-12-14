# bus-stop-work

A lightweight Node.js CLI and Vercel serverless proxy that fetches real-time **OC Transpo** bus departures for two Ottawa stops and formats them for single-tap **Apple Watch Shortcuts**.

## Why This Exists

OC Transpo retired its legacy API 2.0 in April 2025 in favor of an official GTFS-RT `TripUpdates` feed. Because the feed is a ~6 MB city-wide payload, parsing it directly inside Apple Shortcuts (or on edge platforms with tight CPU limits like Cloudflare Workers Free's 10 ms cap) is slow or unreliable.

This project parses the city-wide feed server-side on Vercel Hobby (free, no card required), caches responses at the CDN edge for 30 seconds, and returns compact plain text that renders cleanly on an Apple Watch screen.

## Goals

- **Fast & single-tap on Apple Watch:** Two independent Shortcuts (`Get Contents of URL` → `Show Result`) with no auth headers so Vercel's CDN cache works out of the box.
- **Zero cost:** Runs on OC Transpo's free GTFS-RT developer key and Vercel Hobby.
- **Strictly separated stop groups (westbound Carling Ave — Routes 56 & 85):**
  - **`DowsLake`**: Primary stop **Dow's Lake A** (`stop_id: 10747`, stop code `3061`), with automatic fallback to **Carling / Sherwood** (`K1Y 4E4`, `stop_id: 642`, stop code `7367`) only when the primary stop returns zero upcoming arrivals.
  - **`CM`**: Sole stop **Carling / Melrose S** (`K1Y 4W7`, behind the University of Ottawa Heart Institute, `stop_id: 644`, stop code `7365`).
- **Accurate real-time filtering:** Excludes deleted entities, canceled trips, and skipped/no-data stop updates, formatted in `America/Toronto` local time.

## Project Structure

- `lib/oc-transpo.mjs` — Shared GTFS-RT fetcher, parser, stop group definitions, and Watch text formatter.
- `api/bus.mjs` — Vercel serverless endpoint (`GET /api/bus?group=DowsLake` or `GET /api/bus?group=CM`, optional `&format=json`).
- `next-bus.mjs` — Local CLI script for testing both stops directly from the terminal.

## Local Usage

1. Copy `.env.example` to `.env` and add your OC Transpo Primary subscription key:
   ```bash
   cp .env.example .env
   ```
2. Run the CLI (Node.js 20+):
   ```bash
   node next-bus.mjs            # both stops
   node next-bus.mjs DowsLake   # Dow's Lake A (with fallback)
   node next-bus.mjs CM         # Carling / Melrose S
   DEBUG=1 node next-bus.mjs    # inspect HTTP timing & matched stop_ids
   ```

## Deployment & Apple Watch Shortcuts

1. Deploy this repository to **Vercel Hobby** and set `OC_KEY` in Project Settings → Environment Variables.
2. Create two Apple Shortcuts with **Show on Apple Watch** enabled, each using two actions (`Get Contents of URL` → `Show Result`):
   - **Dows Lake:** `https://<your-project>.vercel.app/api/bus?group=DowsLake`
   - **CM:** `https://<your-project>.vercel.app/api/bus?group=CM`
