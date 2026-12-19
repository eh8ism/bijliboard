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
- Red with no new report for 45 minutes becomes amber "Maybe restored?" and anyone can confirm; after 3 hours with no activity it fades to grey "No recent reports".
- Reports from phones within 5 km of the area count fully; far or location-off reports count one third.
- 2-minute undo for your own report. The device ID is a hash of a secret kept on the phone, so nobody else can delete your report.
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


## Anti-prank limits
The location check stops remote pranks, but it is a deterrent, not proof: GPS can be faked, and one person standing in the area with several browser profiles could still look like several neighbours. Reports are rate-limited per device and an admin can review and delete them. A server-side IP limit is the next step.


## Street-level groups
- The map is split into 1 km squares. The square you stand in is your group: no sign-up, no joining.
- Allow location and the map opens on your street. Tap anywhere on the map to look at any other street.
- Only the 1 km square is stored, never your exact position. Street names come from OpenStreetMap.
- Reporting needs location (you must be within about 1.2 km of the square). Demo mode lets judges try it from anywhere; those reports are marked simulated.
- Limit: people on opposite sides of a square border are in different groups. The proximity check runs in the app, so it deters casual pranks but is not proof.

## Estimates and alerts
- "Kab aaye gi?": when an area is out and has at least 2 finished past outages, BijliBoard shows how long past outages there lasted and when power is often back. It is an estimate from community reports, not a promise.
- Alerts: "Alert me when this area changes" sends a browser notification when the area turns red or comes back. It works while BijliBoard is open in a tab. There is no push server and no account.
- Demo player: a 20-second scripted replay shows the whole mechanism on any area using labelled simulated neighbours.

## Reminders
- If you report light gone and forget to tap "Light is back", you can ask for a reminder. After about 30 minutes still marked as out, BijliBoard sends a push notification (and an email, if you gave one) with a one-tap link. At most 3 reminders, then it stops.
- Push uses Web Push (VAPID) and a Supabase Edge Function on a 5-minute schedule. No account is needed. On iPhone, push works only after "Add to Home Screen".
- Demo mode (for judges) is on the first screen: dummy data only, labelled. Real use needs real devices, real reports and location.
