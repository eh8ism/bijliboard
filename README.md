# BijliBoard

**Live: https://bijliboard.vercel.app**

A community-reported electricity outage map for Pakistan. Load-shedding and faults are daily life here, and there is no fast, trusted way to answer "is it just my street, or the whole area?" BijliBoard answers that in seconds, with no app install and no AI.

> Community-reported, not official utility data. Seeded history and Judge Mode reports are simulated and always labeled.

## How it works

1. Pick your area and tap **Light gone**.
2. One report is only an amber **Unverified report**. It expires after 15 minutes.
3. When **3 different devices** report within 15 minutes, the area turns **red** and the map updates live for everyone.
4. When power returns, **2 different devices** confirm **Light is back** and the area turns green.
5. Share the area on WhatsApp. The link (`/?l=<id>`) opens straight on that locality.

## Why you can trust the map (trust engine)

- Status is **computed from raw reports**, not stored, so it can't drift.
- The same device can't send the same report for the same area within 10 minutes (database trigger).
- Reports can't be back-dated (row-level security checks `created_at`).
- Red with no activity for 6 hours becomes grey "No recent reports".
- Admin view flags devices with 8+ reports in 24h or reports across 3+ areas.

## Features

- Live map (Leaflet + OpenStreetMap), realtime via Supabase
- 7-day history per area: outage count, average length, usual blackout hours
- "Most affected this week" ranking and city filter
- Per-area share links and WhatsApp share
- Light and dark themes
- **Judge Mode**: adds one labeled simulated neighbour so a single person can watch the whole cycle alone
- Admin dashboard (`/#admin`, Supabase Auth, enforced by database policies): review, delete, flag, add localities

## Stack

Vite + React, Tailwind v4, Supabase (Postgres, RLS, Realtime), react-leaflet, Vercel. No AI services.

## Run locally

```bash
npm install
# create .env.local with:
# VITE_SUPABASE_URL=...
# VITE_SUPABASE_ANON_KEY=...
npm run dev
```

Run `supabase/schema.sql` in the Supabase SQL Editor first.

## Honesty and limits

BijliBoard shows what neighbours report. It does not read utility data, and it says so on every screen. A determined attacker with many devices could still spam it, which is why reports are rate-limited per device and reviewable by an admin.
