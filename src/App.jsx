import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import { analyse, stats, fmtDur, fmtHour, fmtAgo, META, pn, cn } from './lib/status'
import MapView from './MapView'

const UNDO_MS = 120000
const REPORT_KM = 1.2
const AROUND_KM = 25
const OUTISH = ['out', 'restoring', 'fading']

const secret = () => {
  let s = localStorage.getItem('bb-secret')
  if (!s) { s = crypto.randomUUID() + crypto.randomUUID(); localStorage.setItem('bb-secret', s) }
  return s
}
const sha = async (s) => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const epsOf = (d) => (d.ongoing ? [...d.episodes, d.ongoing] : d.episodes)
const VAPIDK = import.meta.env.VITE_VAPID_PUBLIC_KEY
const b64u = (s) => {
  const raw = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw.split('').map((c) => c.charCodeAt(0)))
}
const pkt = (iso, lang) => new Date(iso).toLocaleString(lang === 'ur' ? 'ur-PK' : 'en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
const NEN = {
  gAlertsTitle: 'Get official alerts (optional)',
  gAlertsBody: 'Electricity companies like IESCO and K-Electric can post transformer repairs and load shedding times. Leave your email to hear about them for your area. Location is still needed.',
  gMail: 'Email (optional)',
  gPush: 'Also send alerts to this phone',
  badMail: 'That email does not look right.',
  noticeTitle: 'Official notices',
  verified: '(verified provider)',
  noticeNote: 'Posted by electricity companies registered and approved on BijliBoard. Community reports are separate.',
  stripLabel: 'Official notice',
  kinds: { repair: 'Transformer / repair', loadshed: 'Load shedding', other: 'Notice' },
  forProviders: 'Electricity company? Post notices here',
  until: (a) => 'until ' + a,
  range: (a, b) => a + ' to ' + b,
  demo: '(demo notice, not real)',
}
const NUR = {
  gAlertsTitle: 'سرکاری الرٹس حاصل کریں (اختیاری)',
  gAlertsBody: 'آئیسکو اور کے الیکٹرک جیسی بجلی کمپنیاں ٹرانسفارمر کی مرمت اور لوڈ شیڈنگ کے اوقات پوسٹ کر سکتی ہیں۔ اپنے علاقے کی اطلاع کے لیے ای میل لکھیں۔ لوکیشن پھر بھی ضروری ہے۔',
  gMail: 'ای میل (اختیاری)',
  gPush: 'اس فون پر بھی الرٹس بھیجیں',
  badMail: 'یہ ای میل درست نہیں لگ رہی۔',
  noticeTitle: 'سرکاری نوٹس',
  verified: '(تصدیق شدہ کمپنی)',
  noticeNote: 'یہ نوٹس بجلی بورڈ پر رجسٹرڈ اور منظور شدہ بجلی کمپنیاں پوسٹ کرتی ہیں۔ عوامی رپورٹس الگ ہیں۔',
  stripLabel: 'سرکاری نوٹس',
  kinds: { repair: 'ٹرانسفارمر / مرمت', loadshed: 'لوڈ شیڈنگ', other: 'نوٹس' },
  forProviders: 'بجلی کمپنی ہیں؟ یہاں نوٹس پوسٹ کریں',
  until: (a) => a + ' تک',
  range: (a, b) => a + ' سے ' + b + ' تک',
  demo: '(ڈیمو نوٹس، اصلی نہیں)',
}
const NN = { en: NEN, ur: NUR }
const UR_ORG = { 'IESCO (demo)': 'آئیسکو (ڈیمو)', IESCO: 'آئیسکو', 'K-Electric': 'کے الیکٹرک', LESCO: 'لیسکو', FESCO: 'فیسکو', MEPCO: 'میپکو', PESCO: 'پیسکو', GEPCO: 'گیپکو', HESCO: 'حیسکو', SEPCO: 'سیپکو', QESCO: 'کیسکو', TESCO: 'ٹیسکو' }
const orgName = (o, lang) => (lang === 'ur' ? (UR_ORG[o] || o) : o)
const areaLbl = (n, lang) => {
  const a = n.area_label || n.city || ''
  if (lang !== 'ur') return a
  const k = a.indexOf(' (all areas)')
  if (k > 0) return cn(a.slice(0, k), 'ur') + ' (تمام علاقے)'
  return pn(a, 'ur') !== a ? pn(a, 'ur') : cn(a, 'ur')
}
const noticeMsg = (n, lang) => {
  if (lang === 'ur' && n.message.indexOf('DEMO NOTICE') === 0) {
    return n.kind === 'loadshed'
      ? 'ڈیمو نوٹس، اصلی اعلان نہیں۔ یہ دکھاتا ہے کہ پورے شہر کے لیے لوڈ شیڈنگ کے اوقات کیسے نظر آئیں گے۔ ہم تکلیف پر معذرت خواہ ہیں۔'
      : 'ڈیمو نوٹس، اصلی اعلان نہیں۔ یہ دکھاتا ہے کہ بجلی کمپنی ٹرانسفارمر کی مرمت کے بارے میں آپ کے علاقے کو بحالی کے متوقع وقت اور معذرت کے ساتھ کیسے آگاہ کرتی ہے۔'
  }
  return n.message
}
const errText = (m, t) => (String(m).indexOf('duplicate') >= 0 ? t.dupes : String(m).indexOf('rate limit: too many') >= 0 ? t.rateMany : String(m).indexOf('rate limit') >= 0 ? t.rateAreas : t.sendFail)
const sc = (n) => Number(n.toFixed(1))
const km = (a, b, c, d) => {
  const p = Math.PI / 180, x = (c - a) * p, y = (d - b) * p
  const h = Math.sin(x / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin(y / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}
const eyebrow = 'text-[11px] uppercase tracking-[0.14em] text-ink2'

const cellOf = (lat, lng) => Math.floor(lat * 100) + '_' + Math.floor(lng * 100)
const cellBox = (key) => {
  const p = key.split('_')
  const x = Number(p[0]), y = Number(p[1])
  return { lat: (x + 0.5) / 100, lng: (y + 0.5) / 100 }
}
const nameCache = () => { try { return JSON.parse(localStorage.getItem('bb-names2') || '{}') } catch (e) { return {} } }
async function geocode(lat, lng, lang) {
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&accept-language=' + (lang === 'ur' ? 'ur' : 'en') + '&lat=' + lat + '&lon=' + lng)
    if (!r.ok) throw new Error('geocode')
    const j = await r.json()
    const a = j.address || {}
    const name = a.neighbourhood || a.suburb || a.quarter || a.hamlet || a.village || a.city_district || a.town || a.road || j.name || ''
    const city = a.city || a.town || a.county || a.state_district || a.state || ''
    if (name) return { name: name, city: city }
  } catch (e) {}
  return null
}

const T = {
  en: {
    tagline: 'Live power cuts on your street, reported by neighbours',
    areasOut: 'areas out', lang: 'اردو', stats: 'Stats',
    gateTitle: 'See power cuts on your street',
    gateBody: 'BijliBoard puts people within about 1 km of each other in one group. Allow location so the map opens on your street and your report counts. We save only the 1 km square, never your exact position.',
    gateAllow: 'Use my location', gateSkip: 'Just look around', gateWait: 'Finding you...',
    gateBlocked: 'Location is blocked in your browser. Allow it in the site settings, or just look around.',
    locate: 'Find me', locating: 'Finding you...',
    nearFail: 'Could not get your location. Allow it in your browser, or tap the map to look at any street.',
    yourArea: 'Your area', viewing: 'Viewing', jump: 'Jump to an area',
    sizeNote: 'Everyone inside this ~1 km square is one group.', tapMap: 'Tap anywhere on the map to see that street.',
    finding: 'Finding the street name...', otherAreas: 'Other areas',
    needLoc: 'Turn on location to report from your street.', enableLoc: 'Turn on location', goMe: 'Go to my location',
    farFrom: (n) => 'You are about ' + n + ' km from this area. Reports must come from people nearby.',
    demoTip: 'Judges: turn on Demo mode at the bottom to try reporting from anywhere.',
    around: 'Active areas near you', noAround: 'No other active areas within 25 km.', kmAway: (n) => n + ' km',
    step2: 'What is happening at your place?',
    lightGone: 'Light gone', meToo: 'Me too: light is gone here', back: 'Light is back', stillOut: 'Still out here too',
    fadeYes: 'Yes, power is back here', fadeNo: 'Still out here',
    youReported: 'You reported light gone. Tap the green button when power comes back.',
    youBack: 'You confirmed power is back. Waiting for a neighbour to confirm too.',
    sentOut: 'Report sent. When enough neighbours report within 15 min, the area turns red for everyone.',
    sentBack: 'Thanks! Restoration report sent.', simSent: 'Simulated neighbour added.',
    undo: 'Oops, undo my report', undone: 'Report removed.', undoFail: 'Too late to undo (2 minute limit).',
    dupes: 'You already sent this a moment ago. Wait a few minutes.',
    rateMany: 'Too many reports from this device. Try again in a while.',
    rateAreas: 'One device cannot report from many areas in an hour.',
    sendFail: 'Could not send. Please try again.',
    wait: 'Please wait...',
    share: 'WhatsApp', shareImg: 'Share image', makingImg: 'Making...', imgSaved: 'Image saved.', imgFail: 'Could not make the image.',
    copy: 'Copy link', copied: 'Link copied.', copyFail: 'Could not copy. Copy the address bar instead.',
    howTitle: 'How it works',
    how: [
      'Allow location. You join the people within about 1 km of you, and the map opens on your street.',
      'Tap "Light gone" when your power cuts. When 3 neighbours in the same square report within 15 min, the square turns red for everyone.',
      'When light returns, 2 neighbours tap "Light is back". If nobody confirms for 45 min, it shows "Maybe restored?" so anyone can confirm.',
    ],
    last7: 'Last 7 days', outages: 'outages', avg: 'average length', ongoing: 'ongoing',
    usually: (a, b) => <>Usually loses power around <b>{a} to {b}</b>.</>,
    rankTitle: 'Most affected this week',
    rankDesc: 'Ranked by number of outages, then total time without power. Includes simulated demo history.',
    demoOff: 'Demo mode (for judges)', demoOn: 'Demo mode is ON (tap to turn off)',
    simDesc: 'Adds one labeled simulated neighbour. While demo mode is on you can report from anywhere, and your reports are marked simulated.',
    simOut: 'Simulate neighbour: light gone', simBack: 'Simulate neighbour: light is back',
    simIncl: (n) => 'Includes ' + n + ' simulated report(s)',
    footer: 'Only the 1 km square is saved, never your exact location. Community-reported, not official utility data. Demo history and demo-mode reports are simulated and labeled.',
    install: 'Install', offline: 'You are offline. Showing the last loaded data.', quiet: 'No reports in the last 24 hours. Be the first.',
    todayN: (n) => 'Today: ' + n,
    dmGate: 'Demo mode (for judges)', dmGateNote: 'Real use needs your location and real neighbours. Demo mode only shows dummy data.',
    dmTitle: 'Demo mode, for judges',
    dmBody1: 'Everything you see and tap here is dummy data. Demo reports are marked simulated and never count as real outages.',
    dmBody2: 'Real BijliBoard needs real phones, real reports from neighbours, and your location, because only people within about 1 km of a street can report for it.',
    dmOk: 'Got it, show me the demo',
    dmBanner: 'Demo mode: dummy data for judges. Real use needs real devices, real reports and location.', dmExit: 'Exit',
    remindTitle: 'Forget to tap "Light is back"?', remindBody: 'If you are still marked as out after about 30 minutes, we will remind you with a one-tap link.',
    remindEmail: 'Email (optional)', remindBtn: 'Remind me', remindOn: 'Reminder is on. We will nudge you if you forget.',
    noPush: 'Notifications are blocked or not supported here. Add an email instead, or allow notifications in your browser.', badEmail: 'That email does not look right.',
    backPrompt: 'Is your power back? Tap the green button to tell your neighbours.',
    tryDemo: 'Try demo mode (for judges)', gateDemo: 'Try the demo (judges)',
    demoBanner: 'Demo mode: your reports are marked simulated and can be sent from anywhere.', demoExit: 'Exit',
    playDemo: 'Play 20-second demo', playing: 'Playing demo...',
    demo1: 'Neighbour 1 reports: light gone. One report is not enough.',
    demo2: 'Neighbour 2 reports. Still unverified.',
    demo3: 'Neighbour 3 reports. The area turns red for everyone.',
    demo4: 'Power returns. Neighbour 1 confirms.',
    demo5: 'Neighbour 2 confirms. The area is green again.',
    etaTitle: (avg, left) => (left ? 'Past outages here lasted about ' + avg + '. Often back within ' + left + '.' : 'Already longer than the usual ' + avg + ' here.'),
    etaNote: 'Estimate from past community reports, not a promise.',
    watch: 'Alert me when this area changes', watching: 'Alerts are on for this area', watchNote: 'Alerts work while BijliBoard is open in a browser tab.', watchDenied: 'Notifications are blocked in your browser.',
    notifyOut: (n) => 'Power cut confirmed in ' + n, notifyBack: (n) => 'Power is back in ' + n,
    act: (name, kind, sim, ago) => name + ' · ' + (kind === 'out' ? 'light gone' : 'power back') + (sim ? ' (demo)' : '') + ' · ' + ago,
    back2map: 'Back to the map',
    statsTitle: 'Pakistan this week', statsSub: 'Community-reported outages over the last 7 days.',
    kOut: 'Areas out now', kRep: 'Outage reports', kTrack: 'Areas tracked',
    rightNow: 'Right now', noneOut: 'No area is confirmed out at the moment.',
    mostOut: 'Most outages', whenRep: 'When outages start (your local time)',
    statsNote: (n) => 'Community-reported, not official utility data.' + (n > 0 ? ' Includes ' + n + ' simulated demo reports, labelled as demo data.' : ''),
    sub: {
      ok: () => 'No active outage reports here.',
      unconfirmed: (d) => 'Report strength ' + sc(d.score) + ' of 3. Turns red at 3 within 15 min.',
      out: (d, s) => d.confirms + ' neighbours confirmed. Out for ' + s + ' so far.',
      restoring: (d, s) => 'Restore confirmation ' + sc(d.restoreScore) + ' of 2. Out for ' + s + '.',
      fading: () => 'No new reports for 45+ minutes. Is the power back here? Tap below to tell us.',
      stale: () => 'Old outage reports expired with no activity for 3 hours.',
    },
    labels: null,
    shareText: (name, city, label, extra, link) => 'BijliBoard | ' + name + (city ? ', ' + city : '') + ': ' + label.toUpperCase() + extra + '. Community-reported, not official. ' + link,
    shareExtra: (d, s) => ' - ' + d.confirms + ' confirmed, ' + s + ' so far',
  },
  ur: {
    tagline: 'آپ کی گلی میں بجلی کی بندش، پڑوسیوں کی رپورٹس سے',
    areasOut: 'علاقوں میں بجلی بند', lang: 'English', stats: 'اعداد و شمار',
    gateTitle: 'اپنی گلی میں بجلی کی بندش دیکھیں',
    gateBody: 'بجلی بورڈ تقریباً 1 کلومیٹر کے اندر رہنے والے لوگوں کو ایک گروپ میں رکھتا ہے۔ لوکیشن کی اجازت دیں تاکہ نقشہ آپ کی گلی پر کھلے اور آپ کی رپورٹ شمار ہو۔ ہم صرف 1 کلومیٹر کا خانہ محفوظ کرتے ہیں، آپ کی اصل لوکیشن نہیں۔',
    gateAllow: 'میری لوکیشن استعمال کریں', gateSkip: 'بس دیکھنا ہے', gateWait: 'تلاش ہو رہی ہے...',
    gateBlocked: 'براؤزر میں لوکیشن بلاک ہے۔ سائٹ سیٹنگز میں اجازت دیں، یا بس دیکھیں۔',
    locate: 'میرا علاقہ', locating: 'تلاش ہو رہی ہے...',
    nearFail: 'آپ کی لوکیشن نہیں ملی۔ براؤزر میں اجازت دیں، یا نقشے پر دبا کر کوئی بھی گلی دیکھیں۔',
    yourArea: 'آپ کا علاقہ', viewing: 'آپ دیکھ رہے ہیں', jump: 'کسی علاقے پر جائیں',
    sizeNote: 'اس تقریباً 1 کلومیٹر کے خانے میں سب لوگ ایک گروپ ہیں۔', tapMap: 'نقشے پر کہیں بھی دبائیں اور اس گلی کو دیکھیں۔',
    finding: 'گلی کا نام تلاش ہو رہا ہے...', otherAreas: 'دیگر علاقے',
    needLoc: 'اپنی گلی سے رپورٹ کرنے کے لیے لوکیشن آن کریں۔', enableLoc: 'لوکیشن آن کریں', goMe: 'میری لوکیشن پر جائیں',
    farFrom: (n) => 'آپ اس علاقے سے تقریباً ' + n + ' کلومیٹر دور ہیں۔ رپورٹ قریبی لوگ ہی دے سکتے ہیں۔',
    demoTip: 'ججز: نیچے ڈیمو موڈ آن کریں تاکہ کہیں سے بھی رپورٹ آزما سکیں۔',
    around: 'آپ کے قریب فعال علاقے', noAround: '25 کلومیٹر میں کوئی اور فعال علاقہ نہیں۔', kmAway: (n) => n + ' کلومیٹر',
    step2: 'آپ کے ہاں کیا ہو رہا ہے؟',
    lightGone: 'بجلی چلی گئی', meToo: 'میرے ہاں بھی بجلی نہیں ہے', back: 'بجلی آ گئی', stillOut: 'یہاں ابھی بھی بجلی نہیں',
    fadeYes: 'ہاں، یہاں بجلی آ گئی ہے', fadeNo: 'یہاں ابھی بھی بند ہے',
    youReported: 'آپ نے بجلی جانے کی رپورٹ دی ہے۔ بجلی آنے پر سبز بٹن دبائیں۔',
    youBack: 'آپ نے بحالی کی تصدیق کر دی ہے۔ ایک اور پڑوسی کی تصدیق کا انتظار ہے۔',
    sentOut: 'رپورٹ بھیج دی گئی۔ 15 منٹ میں کافی پڑوسیوں کی رپورٹ پر علاقہ سب کے لیے سرخ ہو جائے گا۔',
    sentBack: 'شکریہ! بحالی کی رپورٹ بھیج دی گئی۔', simSent: 'نمونہ پڑوسی شامل ہو گیا۔',
    undo: 'غلطی ہو گئی، رپورٹ واپس لیں', undone: 'رپورٹ ہٹا دی گئی۔', undoFail: 'اب واپس نہیں ہو سکتی (2 منٹ کی حد)۔',
    dupes: 'آپ یہ ابھی بھیج چکے ہیں۔ چند منٹ انتظار کریں۔',
    rateMany: 'اس ڈیوائس سے بہت زیادہ رپورٹس ہو گئیں۔ کچھ دیر بعد دوبارہ کوشش کریں۔',
    rateAreas: 'ایک ڈیوائس ایک گھنٹے میں کئی علاقوں سے رپورٹ نہیں کر سکتی۔',
    sendFail: 'رپورٹ نہیں بھیجی جا سکی۔ دوبارہ کوشش کریں۔',
    wait: 'براہ کرم انتظار کریں...',
    share: 'واٹس ایپ', shareImg: 'تصویر شیئر کریں', makingImg: 'بن رہی ہے...', imgSaved: 'تصویر محفوظ ہو گئی۔', imgFail: 'تصویر نہیں بن سکی۔',
    copy: 'لنک کاپی', copied: 'لنک کاپی ہو گیا۔', copyFail: 'کاپی نہیں ہوا۔ ایڈریس بار سے کاپی کریں۔',
    howTitle: 'یہ کیسے کام کرتا ہے',
    how: [
      'لوکیشن کی اجازت دیں۔ آپ اپنے قریب 1 کلومیٹر کے لوگوں کے گروپ میں شامل ہو جاتے ہیں اور نقشہ آپ کی گلی پر کھلتا ہے۔',
      'بجلی جائے تو "بجلی چلی گئی" دبائیں۔ اسی خانے کے 3 پڑوسی 15 منٹ میں رپورٹ کریں تو خانہ سب کے لیے سرخ ہو جاتا ہے۔',
      'بجلی آنے پر 2 پڑوسی "بجلی آ گئی" دباتے ہیں۔ 45 منٹ تک کوئی تصدیق نہ ہو تو "شاید بحال ہو گئی؟" نظر آتا ہے تاکہ کوئی بھی تصدیق کر سکے۔',
    ],
    last7: 'پچھلے 7 دن', outages: 'بندشیں', avg: 'اوسط دورانیہ', ongoing: 'جاری',
    usually: (a, b) => <>عموماً بجلی <b>{a} سے {b}</b> کے درمیان جاتی ہے۔</>,
    rankTitle: 'اس ہفتے سب سے زیادہ متاثر',
    rankDesc: 'بندشوں کی تعداد اور پھر کل دورانیے کے مطابق ترتیب۔ نمونہ ڈیمو ہسٹری شامل ہے۔',
    demoOff: 'ڈیمو موڈ (ججز کے لیے)', demoOn: 'ڈیمو موڈ آن ہے (بند کرنے کے لیے دبائیں)',
    simDesc: 'ایک نمونہ پڑوسی کی رپورٹ شامل کرتا ہے (واضح لیبل کے ساتھ)۔ ڈیمو موڈ میں آپ کہیں سے بھی رپورٹ کر سکتے ہیں اور آپ کی رپورٹس نمونہ شمار ہوتی ہیں۔',
    simOut: 'نمونہ پڑوسی: بجلی چلی گئی', simBack: 'نمونہ پڑوسی: بجلی آ گئی',
    simIncl: (n) => n + ' نمونہ رپورٹ شامل ہے',
    footer: 'صرف 1 کلومیٹر کا خانہ محفوظ ہوتا ہے، آپ کی اصل لوکیشن نہیں۔ یہ عوامی رپورٹس پر مبنی ہے، سرکاری ڈیٹا نہیں۔ ڈیمو ہسٹری اور ڈیمو موڈ کی رپورٹس نمونہ ہیں اور ان پر لیبل لگا ہے۔',
    install: 'انسٹال', offline: 'آپ آف لائن ہیں۔ آخری لوڈ شدہ ڈیٹا دکھایا جا رہا ہے۔', quiet: 'پچھلے 24 گھنٹوں میں کوئی رپورٹ نہیں۔ پہلے آپ بنیں۔',
    todayN: (n) => 'آج: ' + n,
    dmGate: 'ڈیمو موڈ (ججز کے لیے)', dmGateNote: 'اصل استعمال کے لیے آپ کی لوکیشن اور اصل پڑوسی چاہئیں۔ ڈیمو موڈ صرف نمونہ ڈیٹا دکھاتا ہے۔',
    dmTitle: 'ڈیمو موڈ، ججز کے لیے',
    dmBody1: 'یہاں جو کچھ نظر آتا ہے اور جو آپ دباتے ہیں وہ سب نمونہ ڈیٹا ہے۔ ڈیمو رپورٹس پر "نمونہ" کا لیبل ہوتا ہے اور وہ اصل بندش میں شمار نہیں ہوتیں۔',
    dmBody2: 'اصل بجلی بورڈ کے لیے اصل فون، پڑوسیوں کی اصل رپورٹس اور آپ کی لوکیشن ضروری ہے، کیونکہ کسی گلی کی رپورٹ صرف تقریباً 1 کلومیٹر کے اندر موجود لوگ دے سکتے ہیں۔',
    dmOk: 'سمجھ گیا، ڈیمو دکھائیں',
    dmBanner: 'ڈیمو موڈ: ججز کے لیے نمونہ ڈیٹا۔ اصل استعمال کے لیے اصل ڈیوائسز، اصل رپورٹس اور لوکیشن چاہیے۔', dmExit: 'بند کریں',
    remindTitle: 'کہیں "بجلی آ گئی" دبانا بھول تو نہیں گئے؟', remindBody: 'اگر تقریباً 30 منٹ بعد بھی آپ بند شمار ہوں تو ہم ایک ٹیپ والے لنک کے ساتھ یاد دلائیں گے۔',
    remindEmail: 'ای میل (اختیاری)', remindBtn: 'مجھے یاد دلائیں', remindOn: 'یاد دہانی آن ہے۔ بھول جائیں تو ہم بتا دیں گے۔',
    noPush: 'نوٹیفکیشنز بلاک ہیں یا یہاں سپورٹ نہیں۔ ای میل لکھیں، یا براؤزر میں نوٹیفکیشنز کی اجازت دیں۔', badEmail: 'یہ ای میل درست نہیں لگ رہی۔',
    backPrompt: 'کیا بجلی آ گئی؟ پڑوسیوں کو بتانے کے لیے سبز بٹن دبائیں۔',
    tryDemo: 'ڈیمو موڈ آزمائیں (ججز کے لیے)', gateDemo: 'ڈیمو آزمائیں (ججز)',
    demoBanner: 'ڈیمو موڈ: آپ کی رپورٹس نمونہ شمار ہوتی ہیں اور کہیں سے بھی بھیجی جا سکتی ہیں۔', demoExit: 'بند کریں',
    playDemo: '20 سیکنڈ کا ڈیمو چلائیں', playing: 'ڈیمو چل رہا ہے...',
    demo1: 'پہلا پڑوسی رپورٹ کرتا ہے: بجلی چلی گئی۔ ایک رپورٹ کافی نہیں۔',
    demo2: 'دوسرا پڑوسی رپورٹ کرتا ہے۔ ابھی غیر تصدیق شدہ۔',
    demo3: 'تیسرا پڑوسی رپورٹ کرتا ہے۔ علاقہ سب کے لیے سرخ ہو گیا۔',
    demo4: 'بجلی آ گئی۔ پہلا پڑوسی تصدیق کرتا ہے۔',
    demo5: 'دوسرا پڑوسی تصدیق کرتا ہے۔ علاقہ پھر سبز ہو گیا۔',
    etaTitle: (avg, left) => (left ? 'یہاں پچھلی بندشیں تقریباً ' + avg + ' رہیں۔ اکثر ' + left + ' میں بحال ہو جاتی ہے۔' : 'یہاں بندش معمول کے ' + avg + ' سے طویل ہو چکی ہے۔'),
    etaNote: 'یہ پچھلی عوامی رپورٹس کا اندازہ ہے، وعدہ نہیں۔',
    watch: 'اس علاقے میں تبدیلی پر مجھے بتائیں', watching: 'اس علاقے کے الرٹس آن ہیں', watchNote: 'الرٹس تب کام کرتے ہیں جب بجلی بورڈ کسی ٹیب میں کھلا ہو۔', watchDenied: 'براؤزر میں نوٹیفکیشنز بلاک ہیں۔',
    notifyOut: (n) => n + ' میں بجلی کی بندش کی تصدیق ہو گئی', notifyBack: (n) => n + ' میں بجلی بحال ہو گئی',
    act: (name, kind, sim, ago) => name + ' · ' + (kind === 'out' ? 'بجلی گئی' : 'بجلی آئی') + (sim ? ' (ڈیمو)' : '') + ' · ' + ago,
    back2map: 'نقشے پر واپس',
    statsTitle: 'اس ہفتے پاکستان', statsSub: 'پچھلے 7 دن کی عوامی رپورٹس پر مبنی بندشیں۔',
    kOut: 'ابھی بند علاقے', kRep: 'بندش کی رپورٹس', kTrack: 'زیر نگرانی علاقے',
    rightNow: 'ابھی', noneOut: 'اس وقت کوئی علاقہ تصدیق شدہ بند نہیں۔',
    mostOut: 'سب سے زیادہ بندشیں', whenRep: 'بندش کب شروع ہوتی ہے (آپ کا مقامی وقت)',
    statsNote: (n) => 'یہ عوامی رپورٹس پر مبنی ہے، سرکاری ڈیٹا نہیں۔' + (n > 0 ? ' اس میں ' + n + ' نمونہ ڈیمو رپورٹس شامل ہیں جن پر لیبل لگا ہے۔' : ''),
    sub: {
      ok: () => 'یہاں بندش کی کوئی فعال رپورٹ نہیں۔',
      unconfirmed: (d) => 'رپورٹ کی طاقت 3 میں سے ' + sc(d.score) + '۔ 15 منٹ میں 3 تک پہنچنے پر سرخ ہو جائے گا۔',
      out: (d, s) => d.confirms + ' پڑوسیوں نے تصدیق کی۔ اب تک ' + s + ' سے بند۔',
      restoring: (d, s) => 'بحالی کی تصدیق 2 میں سے ' + sc(d.restoreScore) + '۔ ' + s + ' بند رہی۔',
      fading: () => '45 منٹ سے زیادہ ہو گئے کوئی نئی رپورٹ نہیں۔ کیا یہاں بجلی آ گئی ہے؟ نیچے بتائیں۔',
      stale: () => 'پرانی رپورٹس 3 گھنٹے بعد ختم ہو گئیں۔',
    },
    labels: {
      ok: 'بجلی موجود ہے', unconfirmed: 'غیر تصدیق شدہ رپورٹ', out: 'بجلی بند ہے',
      restoring: 'بحال ہو رہی ہے', fading: 'شاید بحال ہو گئی؟', stale: 'کوئی حالیہ رپورٹ نہیں',
    },
    shareText: (name, city, label, extra, link) => 'بجلی بورڈ | ' + name + (city ? ', ' + city : '') + ': ' + label + extra + '۔ یہ عوامی رپورٹس ہیں، سرکاری ڈیٹا نہیں۔ ' + link,
    shareExtra: (d, s) => ' - ' + d.confirms + ' تصدیق شدہ، ' + s + ' سے',
  },
}

async function drawCard(info) {
  try {
    await document.fonts.load('400 96px "Fraunces Variable"')
    await document.fonts.load('500 30px "Inter Variable"')
  } catch (e) {}
  const W = 1080, H = 1350
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  g.fillStyle = '#EFEDE6'; g.fillRect(0, 0, W, H)
  g.strokeStyle = '#D4D1C7'; g.lineWidth = 2; g.strokeRect(48, 48, W - 96, H - 96)
  g.fillStyle = '#17191A'
  g.font = '500 26px "Inter Variable", sans-serif'
  g.fillText('B I J L I B O A R D', 96, 128)
  g.fillStyle = '#5E6360'
  g.font = '400 26px "Inter Variable", sans-serif'
  g.fillText('Live community outage report', 96, 168)
  g.fillStyle = '#17191A'
  let size = 104
  g.font = '400 ' + size + 'px "Fraunces Variable", Georgia, serif'
  while (g.measureText(info.name).width > W - 192 && size > 44) {
    size -= 6
    g.font = '400 ' + size + 'px "Fraunces Variable", Georgia, serif'
  }
  g.fillText(info.name, 96, 430)
  g.fillStyle = '#5E6360'
  g.font = '400 36px "Inter Variable", sans-serif'
  g.fillText(info.city || '', 96, 486)
  g.strokeStyle = '#D4D1C7'
  g.beginPath(); g.moveTo(96, 560); g.lineTo(W - 96, 560); g.stroke()
  g.fillStyle = info.hex
  g.beginPath(); g.arc(122, 680, 26, 0, Math.PI * 2); g.fill()
  g.fillStyle = '#17191A'
  g.font = '400 76px "Fraunces Variable", Georgia, serif'
  g.fillText(info.label, 172, 706)
  g.fillStyle = '#5E6360'
  g.font = '400 38px "Inter Variable", sans-serif'
  let y = 800
  info.lines.forEach((ln) => { g.fillText(ln, 96, y); y += 62 })
  g.fillStyle = '#5E6360'
  g.font = '400 26px "Inter Variable", sans-serif'
  g.fillText('Community-reported, not official utility data.', 96, H - 168)
  g.fillStyle = '#17191A'
  g.font = '500 34px "Inter Variable", sans-serif'
  g.fillText('bijliboard.vercel.app', 96, H - 110)
  return new Promise((res) => c.toBlob(res, 'image/png'))
}

async function drawCard2(info) {
  const ur = info.lang === 'ur'
  const F = ur ? '"Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif' : '"Inter Variable", sans-serif'
  const FH = ur ? F : '"Fraunces Variable", Georgia, serif'
  try {
    await document.fonts.load('400 40px "Noto Naskh Arabic"', 'اردو')
    await document.fonts.load('400 96px "Fraunces Variable"')
    await document.fonts.load('500 30px "Inter Variable"')
  } catch (e) {}
  const W = 1080, H = 1350
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  const X = ur ? W - 96 : 96
  g.direction = ur ? 'rtl' : 'ltr'
  g.textAlign = ur ? 'right' : 'left'
  g.fillStyle = '#EFEDE6'; g.fillRect(0, 0, W, H)
  g.strokeStyle = '#D4D1C7'; g.lineWidth = 2; g.strokeRect(48, 48, W - 96, H - 96)
  g.fillStyle = '#17191A'
  g.font = '500 28px ' + F
  g.fillText(info.brand, X, 128)
  g.fillStyle = '#5E6360'
  g.font = '400 28px ' + F
  g.fillText(info.sub, X, 176)
  g.fillStyle = '#17191A'
  let size = 104
  g.font = '400 ' + size + 'px ' + FH
  while (g.measureText(info.name).width > W - 192 && size > 44) {
    size -= 6
    g.font = '400 ' + size + 'px ' + FH
  }
  g.fillText(info.name, X, 430)
  g.fillStyle = '#5E6360'
  g.font = '400 38px ' + F
  g.fillText(info.city || '', X, 496)
  g.strokeStyle = '#D4D1C7'
  g.beginPath(); g.moveTo(96, 560); g.lineTo(W - 96, 560); g.stroke()
  g.fillStyle = info.hex
  g.beginPath(); g.arc(ur ? W - 122 : 122, 680, 26, 0, Math.PI * 2); g.fill()
  g.fillStyle = '#17191A'
  g.font = '400 76px ' + FH
  g.fillText(info.label, ur ? W - 172 : 172, 706)
  g.fillStyle = '#5E6360'
  g.font = '400 40px ' + F
  let y = 810
  info.lines.forEach((ln) => { g.fillText(ln, X, y); y += ur ? 72 : 62 })
  g.fillStyle = '#5E6360'
  g.font = '400 28px ' + F
  g.fillText(info.note, X, H - 170)
  g.fillStyle = '#17191A'
  g.font = '500 34px "Inter Variable", sans-serif'
  g.direction = 'ltr'
  g.fillText('bijliboard.vercel.app', X, H - 110)
  return new Promise((res) => c.toBlob(res, 'image/png'))
}

function Bars({ n, of, color }) {
  return (
    <div className="flex gap-1.5 mt-4">
      {Array.from({ length: of }).map((_, i) => (
        <span key={i} className="h-1 flex-1 transition-all duration-500" style={{ background: i < n ? color : 'var(--border)' }} />
      ))}
    </div>
  )
}

function Fold({ title, children, open, onToggle }) {
  return (
    <details open={open} onToggle={onToggle} className="group border-t border-line">
      <summary className="cursor-pointer list-none py-4 flex items-center justify-between font-display text-lg">
        {title}
        <span className="text-ink2 text-sm transition group-open:rotate-180">⌄</span>
      </summary>
      <div className="pb-5">{children}</div>
    </details>
  )
}

export default function App() {
  const [cells, setCells] = useState({})
  const [reports, setReports] = useState([])
  const [selKey, setSelKey] = useState(null)
  const [names, setNames] = useState(nameCache)
  const [now, setNow] = useState(Date.now())
  const [tick, setTick] = useState(0)
  const [judge, setJudge] = useState(false)
  const [demoNote, setDemoNote] = useState(false)
  const [notices, setNotices] = useState([])
  const [gMail, setGMail] = useState(localStorage.getItem('bb-mail') || '')
  const [gPush, setGPush] = useState(true)
  const [gErr, setGErr] = useState('')
  const [myId, setMyId] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [installEvt, setInstallEvt] = useState(null)
  const [view, setView] = useState(location.hash === '#stats' ? 'stats' : 'map')
  const [geo, setGeo] = useState('ask')
  const [gate, setGate] = useState(true)
  const [me, setMe] = useState(null)
  const [focus, setFocus] = useState(null)
  const linkKey = useRef(new URLSearchParams(location.search).get('c'))
  useEffect(() => { sha(secret()).then(setMyId) }, [])
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [lang, setLang] = useState(() => localStorage.getItem('bb-lang2') || ((navigator.language || '').toLowerCase().startsWith('ur') ? 'ur' : 'en'))
  const t = T[lang]
  const N = NN[lang]

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = (e) => setDark(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr'
    localStorage.setItem('bb-lang2', lang)
    document.title = lang === 'ur' ? 'بجلی بورڈ | آپ کی گلی میں بجلی کی بندش' : 'BijliBoard | live power cuts on your street'
  }, [lang])
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 5000)
    const k = setInterval(() => setTick((n) => n + 1), 4000)
    return () => { clearInterval(i); clearInterval(k) }
  }, [])
  useEffect(() => {
    const h = () => setView(location.hash === '#stats' ? 'stats' : 'map')
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    const ip = (e) => { e.preventDefault(); setInstallEvt(e) }
    addEventListener('hashchange', h)
    addEventListener('online', on)
    addEventListener('offline', off)
    addEventListener('beforeinstallprompt', ip)
    return () => {
      removeEventListener('hashchange', h)
      removeEventListener('online', on)
      removeEventListener('offline', off)
      removeEventListener('beforeinstallprompt', ip)
    }
  }, [])

  const add = (row) => setReports((r) => (r.some((x) => x.id === row.id) ? r : [...r, row]))
  const remove = (id) => setReports((r) => r.filter((x) => x.id !== id))

  const selectKey = (k, fly) => {
    setSelKey(k)
    setView('map')
    const u = new URL(location.href)
    u.searchParams.set('c', k)
    u.searchParams.delete('l')
    u.hash = ''
    history.replaceState(null, '', u)
    if (fly) { const b = cellBox(k); setFocus({ lat: b.lat, lng: b.lng, z: 15, n: Date.now() }) }
  }
  const toTop = () => { const el = document.getElementById('bb-top'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  const askLoc = (force) => {
    if (!navigator.geolocation) { setGeo('denied'); return }
    setGeo('wait')
    navigator.geolocation.getCurrentPosition((p) => {
      const m = { lat: p.coords.latitude, lng: p.coords.longitude }
      setMe(m); setGeo('ok'); setGate(false); saveSub(m)
      if (force || !linkKey.current) {
        selectKey(cellOf(m.lat, m.lng), false)
        setFocus({ lat: m.lat, lng: m.lng, z: 15, n: Date.now() })
      }
    }, () => setGeo('denied'), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 })
  }

  useEffect(() => {
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' }).then((p) => {
        if (p.state === 'granted') { setGate(false); askLoc(false) }
        else if (p.state === 'denied') setGeo('denied')
      }).catch(() => {})
    }
  }, [])

  useEffect(() => {
    supabase.from('cells').select('*').limit(2000).then(({ data }) => {
      const map = {}
      ;(data || []).forEach((c) => { map[c.cell] = c })
      setCells(map)
      setSelKey((cur) => {
        if (cur) return cur
        if (linkKey.current) { const b = cellBox(linkKey.current); setFocus({ lat: b.lat, lng: b.lng, z: 15, n: Date.now() }); return linkKey.current }
        const list = Object.values(map)
        const pick = list.find((c) => c.name === 'Attock City') || list[0]
        if (pick) { setFocus({ lat: Number(pick.lat), lng: Number(pick.lng), z: 13, n: Date.now() }); return pick.cell }
        return null
      })
    })
    const since = new Date(Date.now() - 7 * 864e5).toISOString()
    supabase.from('reports').select('*').gte('created_at', since).limit(1000)
      .then(({ data }) => setReports(data || []))
    const ch = supabase.channel('reports-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reports' }, (p) => add(p.new))
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'reports' }, (p) => remove(p.old.id))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cells' }, (p) => setCells((c) => Object.assign({}, c, { [p.new.cell]: p.new })))
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [])

  useEffect(() => {
    const nk = lang + ':' + selKey
    if (!selKey || names[nk]) return
    if (cells[selKey] && (lang !== 'ur' || pn(cells[selKey].name, 'ur') !== cells[selKey].name)) return
    const b = cellBox(selKey)
    const h = setTimeout(async () => {
      const g = await geocode(b.lat, b.lng, lang)
      const v = g || { name: (lang === 'ur' ? 'علاقہ ' : 'Area ') + b.lat.toFixed(2) + ', ' + b.lng.toFixed(2), city: '' }
      setNames((n) => {
        const x = Object.assign({}, n, { [nk]: v })
        try { localStorage.setItem('bb-names2', JSON.stringify(x)) } catch (e) {}
        return x
      })
    }, 600)
    return () => clearTimeout(h)
  }, [selKey, cells, lang])

  useEffect(() => {
    const load = () => supabase.from('notices').select('*').eq('cancelled', false).gt('ends_at', new Date().toISOString()).order('starts_at').limit(100).then(({ data }) => setNotices(data || []))
    load()
    const ch = supabase.channel('notices-live').on('postgres_changes', { event: '*', schema: 'public', table: 'notices' }, () => load()).subscribe()
    const iv = setInterval(load, 120000)
    return () => { supabase.removeChannel(ch); clearInterval(iv) }
  }, [])

  const saveSub = async (m) => {
    try {
      const em = (localStorage.getItem('bb-mail') || '').trim()
      let push = null
      if (localStorage.getItem('bb-pushok') === '1' && VAPIDK && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 6000))])
        if (reg) {
          const s = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPIDK) }))
          push = s.toJSON()
        }
      }
      if (!em && !push) return
      const g = await geocode(m.lat, m.lng)
      await supabase.rpc('save_subscriber', { p_device: await sha(secret()), p_email: em || null, p_cell: cellOf(m.lat, m.lng), p_city: g ? g.city : '', p_push: push })
    } catch (e) {}
  }

  const allowGate = async () => {
    const em = gMail.trim()
    if (em && (em.indexOf('@') < 2 || em.length > 200)) { setGErr(N.badMail); return }
    setGErr('')
    localStorage.setItem('bb-mail', em)
    localStorage.setItem('bb-pushok', gPush && VAPIDK ? '1' : '0')
    if (gPush && VAPIDK && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try { await Notification.requestPermission() } catch (e) {}
    }
    askLoc(true)
  }

  const dn = (c) => (lang === 'ur' ? (pn(c.name, 'ur') !== c.name ? pn(c.name, 'ur') : (names['ur:' + c.cell] ? names['ur:' + c.cell].name : c.name)) : c.name)
  const cellList = useMemo(() => Object.values(cells).map((c) => Object.assign({}, c, { lat: Number(c.lat), lng: Number(c.lng), nameEn: c.name, name: dn(c), city: cn(c.city, lang) })), [cells, names, lang])

  const selCell = useMemo(() => {
    if (!selKey) return null
    const c = cells[selKey]
    if (c) return Object.assign({}, c, { lat: Number(c.lat), lng: Number(c.lng), name: dn(c), city: cn(c.city, lang), cityEn: c.city })
    const b = cellBox(selKey)
    const n = names[lang + ':' + selKey] || names['en:' + selKey]
    const ne = names['en:' + selKey]
    return { cell: selKey, lat: b.lat, lng: b.lng, name: n ? n.name : '', city: n ? n.city : '', cityEn: ne ? ne.city : (n ? n.city : ''), virtual: true }
  }, [selKey, cells, names, lang])

  const info = useMemo(() => {
    const g = {}
    reports.forEach((r) => { if (r.cell) (g[r.cell] = g[r.cell] || []).push(r) })
    const keys = new Set(Object.keys(cells))
    if (selKey) keys.add(selKey)
    const out = {}
    keys.forEach((k) => { out[k] = analyse(g[k] || [], now) })
    return out
  }, [cells, reports, selKey, now])

  const ranking = useMemo(() => {
    return cellList.map((c) => {
      const d = info[c.cell]
      if (!d) return null
      const eps = epsOf(d)
      const total = eps.reduce((s, e) => s + ((e.end || now) - e.start), 0)
      return { loc: c, count: eps.length, total: total, out: OUTISH.includes(d.status) }
    }).filter(Boolean).sort((a, b) => b.count - a.count || b.total - a.total)
  }, [cellList, info, now])

  const nameOf = (key) => (cells[key] ? dn(cells[key]) : ((names[lang + ':' + key] || names['en:' + key]) ? (names[lang + ':' + key] || names['en:' + key]).name : '...'))

  const events = useMemo(() => {
    return reports
      .filter((r) => now - +new Date(r.created_at) < 864e5)
      .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
      .slice(0, 6)
  }, [reports, now])
  const today = useMemo(() => {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0)
    return reports.filter((r) => !r.is_sim && +new Date(r.created_at) >= +d0).length
  }, [reports, now])

  const outCount = Object.values(info).filter((i) => i.status === 'out').length
  const noticesHere = notices.filter((n) => {
    if (n.cells && n.cells.length) return n.cells.indexOf(selKey) >= 0
    const c = ((selCell && (selCell.cityEn !== undefined ? selCell.cityEn : selCell.city)) || '').toLowerCase(), nc = (n.city || '').toLowerCase()
    return !!c && !!nc && (c.indexOf(nc) >= 0 || nc.indexOf(c) >= 0)
  })
  const goOut = () => {
    const o = cellList.find((c) => info[c.cell] && info[c.cell].status === 'out')
    if (o) { selectKey(o.cell, true); toTop() }
  }
  const labelOf = (k) => (t.labels ? t.labels[k] : META[k].label)
  const startDemo = () => {
    setJudge(true); setGate(false); setDemoNote(true)
    const c = cellList.find((x) => x.nameEn === 'Attock City') || cellList[0]
    if (c) { selectKey(c.cell, true); toTop() }
  }
  const [watch, setWatch] = useState(() => { try { return JSON.parse(localStorage.getItem('bb-watch') || '[]') } catch (e) { return [] } })
  const prevSt = useRef({})
  const notify = async (title, body) => {
    try {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
      const reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null
      if (reg && reg.showNotification) reg.showNotification(title, { body: body, icon: '/icon-192.png', tag: 'bijli-' + title })
      else new Notification(title, { body: body, icon: '/icon-192.png' })
    } catch (e) {}
  }
  useEffect(() => {
    Object.keys(info).forEach((k) => {
      const s = info[k].status
      const p = prevSt.current[k]
      prevSt.current[k] = s
      if (!p || p === s || watch.indexOf(k) < 0) return
      if (s === 'out') notify(t.notifyOut(nameOf(k)), t.sub.out(info[k], fmtDur(now - info[k].since, lang)))
      else if (s === 'ok' && (p === 'out' || p === 'restoring' || p === 'fading')) notify(t.notifyBack(nameOf(k)), labelOf('ok'))
    })
  }, [info])
  const toggleWatch = async () => {
    if (!selKey) return true
    if (watch.indexOf(selKey) >= 0) {
      const w = watch.filter((x) => x !== selKey)
      setWatch(w); localStorage.setItem('bb-watch', JSON.stringify(w))
      return true
    }
    if (typeof Notification === 'undefined') return false
    let perm = Notification.permission
    if (perm === 'default') perm = await Notification.requestPermission()
    if (perm !== 'granted') return false
    const w = watch.concat([selKey])
    setWatch(w); localStorage.setItem('bb-watch', JSON.stringify(w))
    return true
  }
  const demoGo = () => {
    setJudge(true); setGate(false)
    const c = cellList.find((x) => x.nameEn === 'Attock City') || cellList[0]
    if (c) { selectKey(c.cell, true); toTop() }
  }

  const ensureCell = async () => {
    if (!selCell || cells[selKey]) return
    const nm = names['en:' + selKey] || (await geocode(selCell.lat, selCell.lng, 'en')) || { name: 'Area ' + selCell.lat.toFixed(2) + ', ' + selCell.lng.toFixed(2), city: '' }
    const row = { cell: selKey, lat: selCell.lat, lng: selCell.lng, name: nm.name, city: nm.city || '' }
    await supabase.from('cells').upsert(row, { onConflict: 'cell', ignoreDuplicates: true })
    setCells((c) => (c[selKey] ? c : Object.assign({}, c, { [selKey]: row })))
  }

  let barText = t.quiet
  if (!online) barText = t.offline
  else if (events.length) {
    const e = events[tick % events.length]
    barText = t.act(nameOf(e.cell), e.kind, e.is_sim, fmtAgo(now - +new Date(e.created_at), lang))
  }

  async function install() {
    if (!installEvt) return
    installEvt.prompt()
    try { await installEvt.userChoice } catch (e) {}
    setInstallEvt(null)
  }

  return (
    <div className="h-full flex flex-col">
      {gate && (
        <div className="fixed inset-0 z-[3000] bg-bg overflow-y-auto flex p-6">
          <div className="max-w-md w-full m-auto">
            <p className={eyebrow}>{lang === 'ur' ? 'بجلی بورڈ' : 'BijliBoard'}</p>
            <h2 className="font-display text-4xl leading-tight mt-2">{t.gateTitle}</h2>
            <p className="text-sm text-ink2 mt-4">{t.gateBody}</p>
            {geo === 'denied' && <p className="text-sm mt-4" style={{ color: 'var(--out)' }}>{t.gateBlocked}</p>}
            <div className="mt-5 border-t border-line pt-4 space-y-2">
              <p className="text-sm font-medium">{N.gAlertsTitle}</p>
              <p className="text-xs text-ink2">{N.gAlertsBody}</p>
              <input type="email" dir="ltr" value={gMail} onChange={(e) => setGMail(e.target.value)} placeholder={N.gMail} className="w-full border border-line bg-surface p-2.5 text-sm text-ink rounded-sm" />
              {VAPIDK && <label className="flex items-center gap-2 text-xs text-ink2"><input type="checkbox" checked={gPush} onChange={(e) => setGPush(e.target.checked)} /> {N.gPush}</label>}
              {gErr && <p className="text-xs" style={{ color: 'var(--out)' }}>{gErr}</p>}
            </div>
            <button onClick={allowGate} disabled={geo === 'wait'} className="w-full mt-6 rounded-sm py-4 text-base font-medium bg-accent">
              {geo === 'wait' ? t.gateWait : t.gateAllow}
            </button>
            <button onClick={startDemo} className="w-full mt-3 rounded-sm py-4 text-base font-medium border border-line bg-surface text-ink">{t.dmGate}</button>
            <p className="text-xs text-ink2 mt-2">{t.dmGateNote}</p>
            <button onClick={() => setGate(false)} className="w-full mt-3 py-2 text-sm text-ink2 underline">{t.gateSkip}</button>
            <button onClick={() => setLang(lang === 'en' ? 'ur' : 'en')} className="mt-6 text-xs text-ink2">{t.lang}</button>
          </div>
        </div>
      )}

      {demoNote && (
        <div className="fixed inset-0 z-[3500] bg-bg/90 flex items-center justify-center p-6">
          <div className="max-w-md w-full border border-line bg-surface p-6 rounded-sm">
            <p className={eyebrow}>{lang === 'ur' ? 'بجلی بورڈ' : 'BijliBoard'}</p>
            <h2 className="font-display text-3xl leading-tight mt-2">{t.dmTitle}</h2>
            <p className="text-sm mt-4">{t.dmBody1}</p>
            <p className="text-sm text-ink2 mt-3">{t.dmBody2}</p>
            <button onClick={() => setDemoNote(false)} className="w-full mt-6 rounded-sm py-3 text-base font-medium bg-accent">{t.dmOk}</button>
          </div>
        </div>
      )}
      <header className="flex items-center justify-between gap-3 px-4 h-14 border-b border-line bg-bg shrink-0">
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="font-display text-2xl whitespace-nowrap">
            {lang === 'ur' ? <>بجلی <span className="text-ink2">بورڈ</span></> : <>Bijli<span className="text-ink2">Board</span></>}
          </h1>
          <p className="hidden md:block text-xs text-ink2 truncate">{t.tagline}</p>
        </div>
        <div className="flex items-center gap-2 text-sm shrink-0">
          <button onClick={goOut} className="tabular px-2.5 py-1 border border-line bg-surface rounded-sm">
            <b style={{ color: 'var(--out)' }}>{outCount}</b> <span className="text-ink2">{t.areasOut}</span>
          </button>
          <a href="#stats" className="px-2.5 py-1 border border-line bg-surface rounded-sm">{t.stats}</a>
          <button onClick={() => setLang(lang === 'en' ? 'ur' : 'en')} className="px-2.5 py-1 border border-line bg-surface rounded-sm">{t.lang}</button>
        </div>
      </header>

      {noticesHere.length > 0 && view !== 'stats' && (
        <div className="shrink-0 flex items-center gap-3 px-4 py-1.5 text-xs border-b border-line bg-bg2">
          <span className="font-medium shrink-0" style={{ color: 'var(--verify)' }}>{N.stripLabel}</span>
          <span className="truncate">{orgName(noticesHere[0].org, lang) + ': ' + (N.kinds[noticesHere[0].kind] || N.kinds.other) + ' / ' + areaLbl(noticesHere[0], lang) + ' / ' + N.until(pkt(noticesHere[0].ends_at, lang))}</span>
          {noticesHere.length > 1 && <span className="text-ink2 shrink-0">{'+' + (noticesHere.length - 1)}</span>}
        </div>
      )}
      {judge && view !== 'stats' && (
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-1.5 text-xs border-b border-line bg-bg2">
          <span>{t.demoBanner}</span>
          <button onClick={() => setJudge(false)} className="underline shrink-0">{t.demoExit}</button>
        </div>
      )}
      {view === 'stats' ? (
        <StatsPage t={t} lang={lang} labelOf={labelOf} cellList={cellList} info={info} ranking={ranking} reports={reports} onPick={(k) => selectKey(k, true)} />
      ) : (
        <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {selCell && info[selKey] && (
            <Panel cell={selCell} d={info[selKey]} cellList={cellList} info={info} me={me} geo={geo} now={now} judge={judge} setJudge={setJudge}
              onSelect={(k) => { selectKey(k, true); toTop() }} onLocate={() => askLoc(true)} ensureCell={ensureCell}
              add={add} remove={remove} reports={reports} myId={myId} ranking={ranking} t={t} lang={lang} toTop={toTop} labelOf={labelOf} watching={watch.indexOf(selKey) >= 0} onWatch={toggleWatch} notices={noticesHere} />
          )}
          <div className="relative order-1 lg:order-2 h-[46vh] lg:h-auto lg:flex-1 shrink-0">
            <MapView cells={cellList} info={info} selKey={selKey} me={me} focus={focus} dark={dark} lang={lang}
              onPick={(lat, lng) => selectKey(cellOf(lat, lng), false)} onSelect={(k) => selectKey(k, false)} />
            <button onClick={() => askLoc(true)} className="absolute top-3 end-3 z-[500] px-3 py-2 text-sm border border-line bg-surface rounded-sm">
              {geo === 'wait' ? t.locating : t.locate}
            </button>
            <div className="absolute bottom-6 start-2 z-[500] flex flex-wrap gap-x-3 gap-y-1 bg-surface/90 px-3 py-2 text-xs border border-line rounded-sm">
              {['ok', 'unconfirmed', 'out', 'stale'].map((k) => (
                <span key={k} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: META[k].color }} />{labelOf(k)}
                </span>
              ))}
            </div>
          </div>
        </main>
      )}

      <footer className="shrink-0 h-9 flex items-center gap-3 px-4 border-t border-line bg-surface text-xs text-ink2">
        <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: online ? 'var(--ok)' : 'var(--out)' }} />
        <button onClick={() => { if (online && events.length) { selectKey(events[tick % events.length].cell, true); toTop() } }} className="flex-1 min-w-0 truncate text-start">{barText}</button>
        <span className="tabular hidden sm:inline shrink-0">{t.todayN(today)}</span>
        {installEvt && <button onClick={install} className="px-2 py-0.5 border border-line rounded-sm text-ink">{t.install}</button>}
      </footer>
    </div>
  )
}

function StatsPage({ t, lang, labelOf, cellList, info, ranking, reports, onPick }) {
  const outNow = cellList.filter((c) => info[c.cell] && info[c.cell].status === 'out')
  const outs = reports.filter((r) => r.kind === 'out')
  const hrs = new Array(24).fill(0)
  outs.forEach((r) => { hrs[new Date(r.created_at).getHours()]++ })
  const maxH = Math.max(1, ...hrs)
  const maxC = Math.max(1, ranking.length ? ranking[0].count : 1)
  const sims = reports.filter((r) => r.is_sim).length
  const kpi = 'border-t border-line pt-3'
  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-2xl mx-auto px-5 pt-8 pb-12">
        <a href="#" className="text-sm text-ink2">{t.back2map}</a>
        <h2 className="font-display text-4xl mt-4">{t.statsTitle}</h2>
        <p className="text-ink2 mt-1">{t.statsSub}</p>
        <div className="grid grid-cols-3 gap-5 mt-8">
          <div className={kpi}><div className={eyebrow}>{t.kOut}</div><div className="tabular font-display text-4xl mt-1">{outNow.length}</div></div>
          <div className={kpi}><div className={eyebrow}>{t.kRep}</div><div className="tabular font-display text-4xl mt-1">{outs.length}</div></div>
          <div className={kpi}><div className={eyebrow}>{t.kTrack}</div><div className="tabular font-display text-4xl mt-1">{cellList.length}</div></div>
        </div>
        <div className="mt-10 border-t border-line pt-4">
          <div className={eyebrow}>{t.rightNow}</div>
          {outNow.length === 0 && <p className="text-ink2 mt-3 text-sm">{t.noneOut}</p>}
          {outNow.map((c) => (
            <button key={c.cell} onClick={() => onPick(c.cell)} className="w-full flex justify-between py-3 border-b border-line text-start">
              <span>{c.name}{c.city ? ', ' + c.city : ''}</span>
              <span style={{ color: 'var(--out)' }}>{labelOf('out')}</span>
            </button>
          ))}
        </div>
        <div className="mt-10 border-t border-line pt-4">
          <div className={eyebrow}>{t.mostOut}</div>
          {ranking.map((r) => (
            <button key={r.loc.cell} onClick={() => onPick(r.loc.cell)} className="w-full block py-2.5 text-start">
              <div className="flex justify-between text-sm">
                <span>{r.loc.name} <span className="text-ink2">{r.loc.city}</span></span>
                <span className="tabular">{r.count} <span className="text-ink2 ms-2">{fmtDur(r.total, lang)}</span></span>
              </div>
              <div className="h-1 bg-bg2 mt-2"><div className="h-1" style={{ width: (r.count / maxC * 100) + '%', background: 'var(--text)' }} /></div>
            </button>
          ))}
        </div>
        <div className="mt-10 border-t border-line pt-4">
          <div className={eyebrow}>{t.whenRep}</div>
          <div className="flex items-end gap-[3px] h-28 mt-4" dir="ltr">
            {hrs.map((v, i) => (
              <div key={i} title={fmtHour(i, lang) + ': ' + v} className="flex-1" style={{ height: Math.max(3, v / maxH * 100) + '%', background: 'var(--text)', opacity: v ? 0.85 : 0.15 }} />
            ))}
          </div>
          <div className="flex justify-between text-[11px] text-ink2 mt-2" dir="ltr">
            <span>{fmtHour(0, lang)}</span><span>{fmtHour(6, lang)}</span><span>{fmtHour(12, lang)}</span><span>{fmtHour(18, lang)}</span><span>{fmtHour(23, lang)}</span>
          </div>
        </div>
        <p className="text-xs text-ink2 mt-10">{t.statsNote(sims)}</p>
      </div>
    </div>
  )
}

function Panel({ cell, d, cellList, info, me, geo, now, judge, setJudge, onSelect, onLocate, ensureCell, add, remove, ranking, t, lang, toTop, labelOf, reports, myId, watching, onWatch, notices }) {
  const N = NN[lang]
  const [toast, setToast] = useState(null)
  const [busy, setBusy] = useState(false)
  const [imgBusy, setImgBusy] = useState(false)
  const [last, setLast] = useState(null)
  const [demo, setDemo] = useState(false)
  const [cap, setCap] = useState('')
  const [seen] = useState(() => !!localStorage.getItem('bb-seen'))
  const m = META[d.status]
  const label = labelOf(d.status)
  const eps = epsOf(d)
  const st = useMemo(() => stats(eps), [d])
  const isOut = OUTISH.includes(d.status)
  const fading = d.status === 'fading'
  const title = cell.name || t.finding
  const mine = myId ? reports.filter((r) => r.cell === cell.cell && r.device_id === myId).reduce((a, r) => (!a || new Date(r.created_at) > new Date(a.created_at) ? r : a), null) : null
  const mineT = mine ? +new Date(mine.created_at) : 0
  const inEp = !!(isOut && d.since && mineT >= d.since)
  const iOut = !!mine && mine.kind === 'out' && (d.status === 'unconfirmed' ? now - mineT <= 15 * 60e3 : inEp)
  const iBack = !!mine && mine.kind === 'restored' && inEp
  const live = isOut || d.status === 'unconfirmed'
  const since = d.since ? fmtDur(now - d.since, lang) : '-'
  const sub = t.sub[d.status](d, since)
  const dateLoc = lang === 'ur' ? 'ur-PK' : undefined
  const dist = me ? km(me.lat, me.lng, cell.lat, cell.lng) : null
  const canReport = judge || (dist !== null && dist <= REPORT_KM)
  const isMine = !!me && cellOf(me.lat, me.lng) === cell.cell
  const inList = cellList.some((c) => c.cell === cell.cell)
  const cities = [...new Set(cellList.map((c) => c.city || ''))].sort()
  const ref = me || cell
  const around = cellList
    .filter((c) => c.cell !== cell.cell && info[c.cell] && ['out', 'unconfirmed', 'restoring', 'fading'].indexOf(info[c.cell].status) >= 0)
    .map((c) => ({ c: c, dd: km(ref.lat, ref.lng, c.lat, c.lng) }))
    .filter((x) => x.dd <= AROUND_KM)
    .sort((a, b) => a.dd - b.dd)
    .slice(0, 6)

  const say = (text, color = 'var(--ok)') => { setToast({ text, color }); setTimeout(() => setToast(null), 7000) }

  async function send(kind, sim = false) {
    if (busy) return
    setBusy(true); setToast(null)
    await ensureCell()
    let device_id, is_sim = sim
    if (sim) device_id = 'sim-' + crypto.randomUUID()
    else { device_id = await sha(secret()); if (judge) is_sim = true }
    const { data, error } = await supabase.from('reports')
      .insert({ cell: cell.cell, kind, device_id, is_sim, near: true })
      .select().single()
    setBusy(false)
    if (error) { say(errText(error.message, t), 'var(--out)'); return }
    add(data)
    if (navigator.vibrate) navigator.vibrate(40)
    if (!sim) {
      setLast({ id: data.id })
      setTimeout(() => setLast((l) => (l && l.id === data.id ? null : l)), UNDO_MS)
    }
    if (sim) say(t.simSent)
    else say(kind === 'out' ? t.sentOut : t.sentBack)
  }

  async function undo() {
    if (!last) return
    const { data, error } = await supabase.rpc('undo_report', { p_id: String(last.id), p_secret: secret() })
    if (error || !data) say(t.undoFail, 'var(--out)')
    else { remove(last.id); say(t.undone) }
    setLast(null)
  }

  function share() {
    const link = location.origin + '/?c=' + cell.cell
    const extra = d.status === 'out' ? t.shareExtra(d, fmtDur(now - d.since, lang)) : ''
    window.open('https://wa.me/?text=' + encodeURIComponent(t.shareText(title, cell.city, label, extra, link)), '_blank')
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(location.origin + '/?c=' + cell.cell); say(t.copied) }
    catch (e) { say(t.copyFail, 'var(--out)') }
  }

  async function shareImage() {
    if (imgBusy) return
    setImgBusy(true)
    try {
      const lines = []
      if (d.since && isOut) lines.push(lang === 'ur' ? 'تقریباً ' + fmtDur(now - d.since, 'ur') + ' سے بجلی بند' : 'Out for about ' + fmtDur(now - d.since, 'en'))
      const n = d.status === 'out' ? d.confirms : d.status === 'restoring' ? d.restores : d.pending
      if (n > 0) lines.push(lang === 'ur' ? n + ' عوامی رپورٹس' : n + (n === 1 ? ' community report' : ' community reports'))
      lines.push((lang === 'ur' ? 'چیک کیا گیا: ' : 'Checked ') + new Date().toLocaleString(lang === 'ur' ? 'ur-PK' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }))
      const blob = await drawCard2({ lang: lang, brand: lang === 'ur' ? 'بجلی بورڈ' : 'B I J L I B O A R D', sub: lang === 'ur' ? 'عوامی رپورٹس پر مبنی بندش کی تازہ صورتحال' : 'Live community outage report', note: lang === 'ur' ? 'عوامی رپورٹس پر مبنی، سرکاری ڈیٹا نہیں۔' : 'Community-reported, not official utility data.', name: title, city: cell.city, label: label, hex: META[d.status].hex, lines: lines })
      const file = new File([blob], 'bijliboard-' + cell.cell + '.png', { type: 'image/png' })
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: title + ': ' + label + '. ' + location.origin + '/?c=' + cell.cell })
      } else {
        const u = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = u; a.download = file.name; a.click()
        setTimeout(() => URL.revokeObjectURL(u), 4000)
        say(t.imgSaved)
      }
    } catch (e) {
      if (!e || e.name !== 'AbortError') say(t.imgFail, 'var(--out)')
    }
    setImgBusy(false)
  }

  const doneEps = eps.filter((e) => e.end)
  const etaLeft = d.status === 'out' && d.since && doneEps.length >= 2 ? st.avg - (now - d.since) : 0
  const eta = d.status === 'out' && doneEps.length >= 2 && st.avg > 0
    ? t.etaTitle(fmtDur(st.avg, lang), etaLeft > 0 ? fmtDur(etaLeft, lang) : '')
    : ''

  async function doWatch() {
    const ok = await onWatch()
    if (ok === false) say(t.watchDenied, 'var(--out)')
  }

  async function playDemo() {
    if (demo) return
    setDemo(true); setToast(null)
    await ensureCell()
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const plan = isOut
      ? [['restored', 0, t.demo4], ['restored', 2200, t.demo5]]
      : [['out', 0, t.demo1], ['out', 2200, t.demo2], ['out', 2200, t.demo3], ['restored', 5000, t.demo4], ['restored', 2200, t.demo5]]
    for (let i = 0; i < plan.length; i++) {
      await wait(plan[i][1])
      setCap(plan[i][2])
      const { data, error } = await supabase.from('reports')
        .insert({ cell: cell.cell, kind: plan[i][0], device_id: 'sim-' + crypto.randomUUID(), is_sim: true, near: true })
        .select().single()
      if (error) { say(errText(error.message, t), 'var(--out)'); break }
      add(data)
      if (navigator.vibrate) navigator.vibrate(25)
    }
    await wait(3500)
    setCap(''); setDemo(false)
  }

  const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY
  const MAILON = !!import.meta.env.VITE_EMAIL_REMINDERS
  const [mail, setMail] = useState('')
  const [remBusy, setRemBusy] = useState(false)
  const [, setRemTick] = useState(0)
  const remOn = (() => { try { return JSON.parse(localStorage.getItem('bb-rem') || '[]').indexOf(cell.cell) >= 0 } catch (e) { return false } })()
  const askBack = iOut && new URLSearchParams(location.search).get('back') === '1'
  const showRemind = !!VAPID && iOut && !judge

  const b64 = (s) => {
    const raw = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
    return Uint8Array.from(raw.split('').map((c) => c.charCodeAt(0)))
  }

  async function remind() {
    if (remBusy) return
    setRemBusy(true)
    const addr = mail.trim()
    if (addr && (addr.indexOf('@') < 2 || addr.length > 200)) { setRemBusy(false); say(t.badEmail, 'var(--out)'); return }
    let sub = null
    try {
      if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
        const perm = await Notification.requestPermission()
        if (perm === 'granted') {
          const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 6000))])
          if (reg) sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID) }))
        }
      }
    } catch (e) {}
    if (!sub && !addr) { setRemBusy(false); say(t.noPush, 'var(--out)'); return }
    const row = { device_id: await sha(secret()), cell: cell.cell, area_name: title, push: sub ? sub.toJSON() : null, email: addr || null }
    const { error } = await supabase.from('reminders').insert(row)
    setRemBusy(false)
    if (error && error.code !== '23505') { say(errText(error.message, t), 'var(--out)'); return }
    try {
      const l = JSON.parse(localStorage.getItem('bb-rem') || '[]')
      l.push(cell.cell)
      localStorage.setItem('bb-rem', JSON.stringify(l))
    } catch (e) {}
    setRemTick((x) => x + 1)
    say(t.remindOn)
  }

  const big = 'w-full rounded-sm py-4 text-base font-medium transition active:scale-[.99]'
  const alt = 'w-full rounded-sm py-3 text-sm font-medium border border-line bg-surface'
  const small = 'flex-1 rounded-sm py-2.5 text-sm font-medium border border-line bg-surface'
  const fill = (c) => ({ background: c, color: 'var(--on-status)' })

  return (
    <aside className="order-2 lg:order-1 lg:w-[26rem] lg:overflow-y-auto lg:border-e border-line bg-bg px-5 py-5 space-y-6 shrink-0">
      <section id="bb-top" className="scroll-mt-2">
        <p className={eyebrow}>{t.jump}</p>
        <div className="flex gap-2 mt-2">
          <select value={inList ? cell.cell : ''} onChange={(e) => e.target.value && onSelect(e.target.value)}
            className="flex-1 min-w-0 border border-line bg-surface p-2.5 text-sm text-ink rounded-sm">
            {!inList && <option value="">{title}</option>}
            {cities.map((c) => (
              <optgroup key={c || 'x'} label={c || t.otherAreas}>
                {cellList.filter((x) => (x.city || '') === c).sort((a, b) => a.name.localeCompare(b.name)).map((x) => <option key={x.cell} value={x.cell}>{x.name}</option>)}
              </optgroup>
            ))}
          </select>
          <button onClick={onLocate} className="border border-line bg-surface px-3 text-sm rounded-sm whitespace-nowrap">{geo === 'wait' ? t.locating : t.locate}</button>
        </div>
        {geo === 'denied' && <p className="text-xs text-ink2 mt-2">{t.nearFail}</p>}
        {geo !== 'denied' && <p className="text-xs text-ink2 mt-2">{t.tapMap}</p>}
      </section>

      <section className="border-t border-b border-line py-6">
        <p className={eyebrow}>{isMine ? t.yourArea : t.viewing}{cell.city ? ' · ' + cell.city : ''}</p>
        <h2 className="font-display text-4xl leading-tight mt-1">{title}</h2>
        <p className="text-xs text-ink2 mt-1">{t.sizeNote}</p>
        <div className="flex items-center gap-2.5 mt-4">
          <span className="relative flex h-3 w-3 shrink-0">
            {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: m.color }} />}
            <span className="relative inline-flex h-3 w-3 rounded-full" style={{ background: m.color }} />
          </span>
          <span className="text-lg font-medium">{label}</span>
        </div>
        <p className="text-sm text-ink2 mt-2">{sub}</p>
        {askBack && <p className="text-sm mt-3 border-s-2 ps-3 font-medium" style={{ borderColor: 'var(--ok)' }}>{t.backPrompt}</p>}
        {eta && <p className="text-sm mt-3">{eta} <span className="text-xs text-ink2">{t.etaNote}</span></p>}
        {cap && <p className="text-sm mt-3 border-s-2 ps-3 font-medium" style={{ borderColor: m.color }}>{cap}</p>}
        {d.status === 'unconfirmed' && <Bars n={Math.floor(d.score + 1e-9)} of={3} color={m.color} />}
        {d.status === 'out' && <Bars n={Math.min(3, d.confirms)} of={3} color={m.color} />}
        {d.status === 'restoring' && <Bars n={d.restores} of={2} color={META.ok.color} />}
        {d.ongoing && d.ongoing.sim > 0 && <p className="text-xs mt-3" style={{ color: 'var(--verify)' }}>{t.simIncl(d.ongoing.sim)}</p>}
      </section>

      {notices && notices.length > 0 && (
        <section className="space-y-3">
          <p className={eyebrow}>{N.noticeTitle}</p>
          {notices.slice(0, 4).map((n) => (
            <div key={n.id} className="border border-line bg-surface rounded-sm p-4 space-y-1.5" style={{ borderInlineStartStyle: 'solid', borderInlineStartWidth: 3, borderInlineStartColor: 'var(--verify)' }}>
              <p className="text-xs text-ink2">{orgName(n.org, lang) + ' ' + (n.org.indexOf('demo') >= 0 ? N.demo : N.verified) + ' / ' + (N.kinds[n.kind] || N.kinds.other)}</p>
              <p className="text-sm font-medium">{areaLbl(n, lang)}</p>
              <p className="text-sm">{noticeMsg(n, lang)}</p>
              <p className="text-xs text-ink2">{N.range(pkt(n.starts_at, lang), pkt(n.ends_at, lang))}</p>
            </div>
          ))}
          <p className="text-xs text-ink2">{N.noticeNote}</p>
        </section>
      )}

      <section className="space-y-2">
        <p className={eyebrow}>{t.step2}</p>
        {!canReport ? (
          <div className="border border-line bg-surface rounded-sm p-4 space-y-3">
            <p className="text-sm">{me ? t.farFrom(dist.toFixed(1)) : t.needLoc}</p>
            <button onClick={onLocate} className={alt}>{me ? t.goMe : t.enableLoc}</button>
            <button onClick={() => setJudge(true)} className={alt}>{t.tryDemo}</button>
            <p className="text-xs text-ink2">{t.demoTip}</p>
          </div>
        ) : iOut ? (
          <>
            <button disabled={busy} onClick={() => send('restored')} className={big} style={fill('var(--ok)')}>{fading ? t.fadeYes : t.back}</button>
            <p className="text-xs text-ink2 text-center">{t.youReported}</p>
          </>
        ) : iBack ? (
          <>
            <p className="rounded-sm p-3 text-sm border border-line bg-surface">{t.youBack}</p>
            <button disabled={busy} onClick={() => send('out')} className={alt}>{fading ? t.fadeNo : t.stillOut}</button>
          </>
        ) : !isOut ? (
          <button disabled={busy} onClick={() => send('out')} className={big} style={fill('var(--out)')}>
            {d.status === 'unconfirmed' ? t.meToo : t.lightGone}
          </button>
        ) : (
          <>
            <button disabled={busy} onClick={() => send('restored')} className={big} style={fill('var(--ok)')}>{fading ? t.fadeYes : t.back}</button>
            <button disabled={busy} onClick={() => send('out')} className={alt}>{fading ? t.fadeNo : t.stillOut}</button>
          </>
        )}
        {toast && <p className="rounded-sm p-3 text-sm border" style={{ borderColor: toast.color, color: toast.color }}>{toast.text}</p>}
        {showRemind && (
          <div className="border border-line bg-surface rounded-sm p-4 space-y-3">
            <p className="text-sm font-medium">{t.remindTitle}</p>
            <p className="text-xs text-ink2">{t.remindBody}</p>
            {remOn ? <p className="text-sm" style={{ color: 'var(--ok)' }}>{t.remindOn}</p> : (
              <>
                {MAILON && <input type="email" dir="ltr" value={mail} onChange={(e) => setMail(e.target.value)} placeholder={t.remindEmail} className="w-full border border-line bg-bg p-2.5 text-sm text-ink rounded-sm" />}
                <button disabled={remBusy} onClick={remind} className="w-full rounded-sm py-2.5 text-sm font-medium bg-accent">{remBusy ? t.wait : t.remindBtn}</button>
              </>
            )}
          </div>
        )}
        {last && <button onClick={undo} className="w-full rounded-sm py-2.5 text-sm font-medium border border-dashed border-line bg-surface">{t.undo}</button>}
        <button onClick={doWatch} className={alt}>{watching ? t.watching : t.watch}</button>
        {watching && <p className="text-xs text-ink2">{t.watchNote}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={share} className={small}>{t.share}</button>
          <button onClick={shareImage} disabled={imgBusy} className={small}>{imgBusy ? t.makingImg : t.shareImg}</button>
          <button onClick={copyLink} className={small}>{t.copy}</button>
        </div>
      </section>

      {judge && (
        <section className="border border-dashed border-line p-4 space-y-2 rounded-sm">
          <button disabled={demo || busy} onClick={playDemo} className="w-full rounded-sm py-3 text-sm font-medium border border-line bg-surface">{demo ? t.playing : t.playDemo}</button>
          <p className="text-xs text-ink2">{t.simDesc}</p>
          <button disabled={busy} onClick={() => send(isOut ? 'restored' : 'out', true)} className="w-full rounded-sm py-3 text-sm font-medium bg-accent">
            {isOut ? t.simBack : t.simOut}
          </button>
        </section>
      )}

      <div>
        <Fold title={t.around}>
          {around.length === 0 && <p className="text-sm text-ink2">{t.noAround}</p>}
          {around.map((x) => {
            const mm = META[info[x.c.cell].status]
            return (
              <button key={x.c.cell} onClick={() => onSelect(x.c.cell)} className="w-full flex items-center gap-3 py-2.5 border-t border-line first:border-t-0 text-start">
                <span className="h-2 w-2 rounded-full shrink-0" style={{ background: mm.color }} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium truncate">{x.c.name}</span>
                  <span className="block text-xs text-ink2">{labelOf(info[x.c.cell].status)}</span>
                </span>
                <span className="tabular text-xs text-ink2">{t.kmAway(x.dd.toFixed(1))}</span>
              </button>
            )
          })}
        </Fold>

        <Fold title={t.howTitle} open={!seen} onToggle={() => localStorage.setItem('bb-seen', '1')}>
          <ol className="space-y-3 text-sm">
            {t.how.map((x, i) => (
              <li key={i} className="flex gap-3">
                <span className="tabular h-6 w-6 shrink-0 rounded-full bg-accent grid place-items-center text-xs font-medium">{i + 1}</span>
                <span>{x}</span>
              </li>
            ))}
          </ol>
        </Fold>

        <Fold title={t.last7}>
          <div className="grid grid-cols-2 gap-5">
            <div><div className="tabular font-display text-3xl">{st.count}</div><div className="text-xs text-ink2">{t.outages}</div></div>
            <div><div className="tabular font-display text-3xl">{st.avg ? fmtDur(st.avg, lang) : '-'}</div><div className="text-xs text-ink2">{t.avg}</div></div>
          </div>
          {st.peak && st.count >= 3 && <p className="text-sm mt-4">{t.usually(fmtHour(st.peak[0], lang), fmtHour(st.peak[1], lang))}</p>}
          <ul className="mt-4 space-y-1.5 text-sm text-ink2">
            {[...eps].reverse().slice(0, 5).map((e, i) => (
              <li key={i} className="flex justify-between">
                <span>{new Date(e.start).toLocaleString(dateLoc, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                <span className="tabular">{e.end ? fmtDur(e.end - e.start, lang) : t.ongoing}</span>
              </li>
            ))}
          </ul>
        </Fold>

        <Fold title={t.rankTitle}>
          <p className="text-xs text-ink2 mb-3">{t.rankDesc}</p>
          <ol>
            {ranking.map((r, i) => (
              <li key={r.loc.cell} className="border-t border-line first:border-t-0">
                <button onClick={() => onSelect(r.loc.cell)} className="w-full flex items-center gap-3 py-3 text-start">
                  <span className="tabular w-5 text-ink2 text-sm">{i + 1}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium truncate">{r.loc.name}</span>
                    <span className="block text-xs text-ink2">{r.loc.city}</span>
                  </span>
                  {r.out && <span className="h-2 w-2 rounded-full" style={{ background: 'var(--out)' }} />}
                  <span className="text-end">
                    <span className="block tabular text-sm font-medium">{r.count}</span>
                    <span className="block tabular text-xs text-ink2">{fmtDur(r.total, lang)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </Fold>
      </div>

      <div className="space-y-2 pb-2">
        <button onClick={() => setJudge(!judge)} className="text-xs underline text-ink2">{judge ? t.demoOn : t.demoOff}</button>
        <p className="text-xs text-ink2">{t.footer}</p>
        <a href="#provider" className="text-xs underline text-ink2 block">{N.forProviders}</a>
      </div>
    </aside>
  )
}
