# BijliBoard

Live: https://bijliboard.vercel.app

A community-reported electricity outage map for Pakistan. Load-shedding and faults are daily life here, and there is no fast, trusted way to answer "is it just my street, or the whole area?" BijliBoard answers that in seconds. No app install, no AI.

Community-reported, not official utility data. Seeded history and demo-mode reports are simulated and always labelled.

## How it works

1. Allow location. The map opens on your street. You are in a group with everyone inside the same 1 km square.
2. Tap "Light gone" when your power cuts. One report is only an amber "Unverified report" and expires after 15 minutes.
3. When 3 different devices in the same square report within 15 minutes, the square turns red for everyone, live.
4. When power returns, 2 different devices tap "Light is back" and the square turns green.
5. Share the area on WhatsApp, as an image, or as a link (/?c=<square>) that opens straight on that street.

## Street-level groups

- The map is split into 1 km squares. No sign-up, no joining: the square you stand in is your group.
- Tap anywhere on the map to look at any other street. Street names come from OpenStreetMap.
- Only the 1 km square is stored, never your exact position.
- Reporting needs location: you must be within about 1.2 km of the square. Demo mode lets judges try it from anywhere, and those reports are marked simulated.
- Limit: people on opposite sides of a square border are in different groups.

## Official notices from electricity companies (pilot)

- Companies such as IESCO and K-Electric register at /#provider (pilot cities: Islamabad and Rawalpindi). A BijliBoard admin approves each company in /#admin before anything is public.
- An approved company posts a notice: transformer or repair work, load shedding, or other, with start time, expected end, and either the whole city or chosen areas. A sorry message with the times is filled in automatically and can be edited.
- People in those areas see an "Official notice" strip and a notice card on the map, labelled with the provider name.
- Two labelled demo notices from "IESCO (demo)" are kept on, so judges can see the feature without registering anyone. They are marked "demo notice, not real" and never send emails.
- Phone alerts (Web Push) and emails go to people who signed up on the first screen, within about a minute. Signing up is optional. Location is still needed.
- Honest limits: provider sign-in is a simple email and passcode, approved by hand, so treat it as a pilot and not as proof of identity. The email sender is on Resend's free test domain, so emails only reach the account owner until a domain is verified. Push alerts work for everyone who allowed them. Notices are posted by the companies themselves, never invented by BijliBoard.

## Why you can trust the map (trust engine)

- Status is computed from raw reports, not stored, so it cannot drift.
- The same device cannot send the same report for the same square within 10 minutes (database trigger), and is limited to 10 reports an hour and 3 squares an hour.
- Reports cannot be back-dated (row-level security checks created_at).
- Red with no new report for 45 minutes becomes amber "Maybe restored?" and anyone can confirm. After 3 hours with no activity it fades to grey "No recent reports".
- Reports from phones within 5 km count fully. Reports from farther away count one third.
- 2-minute undo for your own report. The device ID is a hash of a secret kept on the phone, so nobody else can remove your report.
- The admin view flags devices with 8 or more reports in 24 hours, or reports across 3 or more squares.

## Features

- Live map (Leaflet and OpenStreetMap), realtime through Supabase
- Street-level groups, "Find me", nearby active areas within 25 km
- "Kab aaye gi?" estimate: when an area is out and has at least 2 finished past outages, it shows how long past outages lasted. It is an estimate from community reports, not a promise.
- 7-day history per area: outage count, average length, usual blackout hours
- "Most affected this week" ranking and a national Stats page (/#stats)
- Urdu and English, with right-to-left layout
- Share as WhatsApp text, as an image card, or as a link
- Reminders: if you reported light gone and forget to tap "Light is back", BijliBoard reminds you by push (and by email if you gave one) after about 30 minutes, at most 3 times
- In-tab alerts: "Alert me when this area changes" notifies you while BijliBoard is open
- Installable as an app (PWA), light and dark themes that follow your phone
- Demo mode for judges, with a 20-second scripted demo
- Admin dashboard (/#admin, Supabase Auth, enforced by database policies): review and delete reports, flag devices, manage areas, approve electricity companies

## Demo mode (for judges)

Tap "Demo mode (for judges)" on the first screen. Everything is dummy data, clearly labelled. You can report from anywhere, add labelled simulated neighbours, and press "Play 20-second demo" to watch an area go green, amber, red and back to green. Real use needs real phones, real reports from neighbours, and location.

## Stack

Vite and React, Tailwind v4, Supabase (Postgres, row-level security, Realtime, Auth, Edge Functions, pg_cron), react-leaflet, Web Push (VAPID), Resend for email, Vercel. No AI services.

## Run locally

    npm install
    create .env.local with:
      VITE_SUPABASE_URL=...
      VITE_SUPABASE_ANON_KEY=...
      VITE_VAPID_PUBLIC_KEY=...   (optional, turns on push)
      VITE_EMAIL_REMINDERS=1      (optional, shows the email box)
    npm run dev

Run these in the Supabase SQL Editor, in order: supabase/schema.sql, v2_trust.sql, v3_reminders.sql, v4_providers.sql. The Edge Function in supabase/functions/reminders needs the secrets VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT and CRON_KEY (and RESEND_API_KEY for email). The v3 and v4 scripts schedule it with pg_cron.

## Honesty and limits

- BijliBoard shows what neighbours report. It does not read utility data, and it says so on every screen. Official notices are shown only when an approved company posts them, and they are labelled.
- Anti-prank checks are a deterrent, not proof. GPS can be faked, clearing browser storage creates a new device ID, and one person with several browser profiles could look like several neighbours. Reports are rate-limited per device and an admin can review and delete them. A server-side per-IP limit or a captcha is the next step.
- Status is computed in the browser from the last 7 days of reports (up to 1000 rows).
- The 10-minute duplicate rule blocks out, back, out within 10 minutes from one device.
- On iPhone, push works only after "Add to Home Screen" (iOS 16.4 or later). In-tab alerts only work while the site is open.
- Only one reminder per device and area at a time.
- Map tiles come straight from OpenStreetMap, which is fine for a demo.
- Outage apps exist in some form. The aim here is a fast, honest, street-level version that works without an account.
## Three screens
- People map: https://bijliboard.vercel.app/ (no account; Urdu and English; demo mode for judges on the first screen)
- Electricity company portal: https://bijliboard.vercel.app/#provider (companies register, get approved, post official notices)
- Admin: https://bijliboard.vercel.app/#admin (staff sign-in only; moderation, areas, provider approval)
A top bar on every page links the three. Access is enforced by Supabase sign-in and row-level security, not by hiding links.
