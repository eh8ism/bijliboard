import { useEffect, useMemo, useState } from 'react'
import { supabase } from './lib/supabase'
import { analyse, stats, fmtDur, fmtHour, fmtAgo, META } from './lib/status'
import MapView from './MapView'

const NEAR_KM = 5
const UNDO_MS = 120000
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

let posCache = null
const getPos = () => new Promise((res) => {
  if (posCache && Date.now() - posCache.t < 3e5) return res(posCache)
  if (!navigator.geolocation) return res(null)
  navigator.geolocation.getCurrentPosition(
    (p) => { posCache = { lat: p.coords.latitude, lng: p.coords.longitude, t: Date.now() }; res(posCache) },
    () => res(null),
    { timeout: 4000, maximumAge: 300000 },
  )
})

const epsOf = (d) => (d.ongoing ? [...d.episodes, d.ongoing] : d.episodes)
const sc = (n) => Number(n.toFixed(1))

const km = (a, b, c, d) => {
  const p = Math.PI / 180, x = (c - a) * p, y = (d - b) * p
  const h = Math.sin(x / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin(y / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

const eyebrow = 'text-[11px] uppercase tracking-[0.14em] text-ink2'

const T = {
  en: {
    tagline: 'Community-reported outage map for Pakistan',
    areasOut: 'areas out', lang: 'اردو', stats: 'Stats',
    step1: 'Your area', locate: 'Find me', locating: 'Finding you...',
    found: (n) => 'Showing ' + n,
    noNear: 'No area near you yet. Pick one from the list.',
    nearFail: 'Could not get your location. Pick your area from the list.',
    step2: 'What is happening at your place?',
    lightGone: 'Light gone', meToo: 'Me too: light is gone here', back: 'Light is back', stillOut: 'Still out here too',
    fadeYes: 'Yes, power is back here', fadeNo: 'Still out here',
    youReported: 'You reported light gone. Tap the green button when power comes back.',
    youBack: 'You confirmed power is back. Waiting for a neighbour to confirm too.',
    sentOut: 'Report sent. When enough neighbours report within 15 min, the area turns red for everyone.',
    sentBack: 'Thanks! Restoration report sent.',
    simSent: 'Simulated neighbour added.',
    farNote: 'Sent, but it counts less: your location is off or you are far from this area. Allow location so your report counts fully.',
    undo: 'Oops, undo my report', undone: 'Report removed.', undoFail: 'Too late to undo (2 minute limit).',
    dupes: 'You already sent this a moment ago. Wait a few minutes.',
    share: 'WhatsApp', shareImg: 'Share image', makingImg: 'Making...', imgSaved: 'Image saved.', imgFail: 'Could not make the image.',
    copy: 'Copy link', copied: 'Link copied.', copyFail: 'Could not copy. Copy the address bar instead.',
    howTitle: 'How it works',
    how: [
      'Tap "Light gone" when your power cuts.',
      'When enough neighbours report within 15 min, the area turns red for everyone. Reports from phones near the area count fully, far ones count less.',
      'When light returns, 2 neighbours tap "Light is back". If nobody confirms for 45 min, it shows "Maybe restored?" so anyone can confirm.',
    ],
    last7: 'Last 7 days', outages: 'outages', avg: 'average length', ongoing: 'ongoing',
    usually: (a, b) => <>Usually loses power around <b>{a} to {b}</b>.</>,
    rankTitle: 'Most affected this week',
    rankDesc: 'Ranked by number of outages, then total time without power. Includes simulated demo history.',
    demoOff: 'Demo mode (for judges)', demoOn: 'Demo mode is ON (tap to turn off)',
    simDesc: 'Adds one labeled simulated neighbour. While demo mode is on, your own reports are also marked simulated.',
    simOut: 'Simulate neighbour: light gone', simBack: 'Simulate neighbour: light is back',
    simIncl: (n) => 'Includes ' + n + ' simulated report(s)',
    footer: 'Community-reported, not official utility data. Demo history and demo-mode reports are simulated and labeled as such.',
    install: 'Install', offline: 'You are offline. Showing the last loaded data.', quiet: 'No reports in the last 24 hours. Be the first.',
    todayN: (n) => 'Today: ' + n,
    act: (name, kind, sim, ago) => name + ' · ' + (kind === 'out' ? 'light gone' : 'power back') + (sim ? ' (demo)' : '') + ' · ' + ago,
    back2map: 'Back to the map',
    statsTitle: 'Pakistan this week', statsSub: 'Community-reported outages over the last 7 days.',
    kOut: 'Areas out now', kRep: 'Outage reports', kTrack: 'Areas tracked',
    rightNow: 'Right now', noneOut: 'No area is confirmed out at the moment.',
    mostOut: 'Most outages', whenRep: 'When outages start (your local time)',
    statsNote: (n) => 'Community-reported, not official utility data.' + (n > 0 ? ' Includes ' + n + ' simulated demo reports, labelled as demo data.' : ''),
    sub: {
      ok: () => 'No active outage reports here.',
      unconfirmed: (d) => 'Report strength ' + sc(d.score) + ' of 3. Turns red at 3 within 15 min (nearby neighbours count fully).',
      out: (d, s) => d.confirms + ' neighbours confirmed. Out for ' + s + ' so far.',
      restoring: (d, s) => 'Restore confirmation ' + sc(d.restoreScore) + ' of 2. Out for ' + s + '.',
      fading: () => 'No new reports for 45+ minutes. Is the power back here? Tap below to tell us.',
      stale: () => 'Old outage reports expired with no activity for 3 hours.',
    },
    labels: null,
    shareText: (name, city, label, extra, link) => 'BijliBoard | ' + name + ', ' + city + ': ' + label.toUpperCase() + extra + '. Community-reported, not official. ' + link,
    shareExtra: (d, s) => ' - ' + d.confirms + ' confirmed, ' + s + ' so far',
  },
  ur: {
    tagline: 'پاکستان کے لیے عوامی رپورٹس پر مبنی بجلی بندش کا نقشہ',
    areasOut: 'علاقوں میں بجلی بند', lang: 'English', stats: 'اعداد و شمار',
    step1: 'آپ کا علاقہ', locate: 'میرا علاقہ', locating: 'تلاش ہو رہی ہے...',
    found: (n) => n + ' دکھایا جا رہا ہے',
    noNear: 'آپ کے قریب ابھی کوئی علاقہ نہیں۔ فہرست سے چنیں۔',
    nearFail: 'آپ کی لوکیشن نہیں ملی۔ فہرست سے علاقہ چنیں۔',
    step2: 'آپ کے ہاں کیا ہو رہا ہے؟',
    lightGone: 'بجلی چلی گئی', meToo: 'میرے ہاں بھی بجلی نہیں ہے', back: 'بجلی آ گئی', stillOut: 'یہاں ابھی بھی بجلی نہیں',
    fadeYes: 'ہاں، یہاں بجلی آ گئی ہے', fadeNo: 'یہاں ابھی بھی بند ہے',
    youReported: 'آپ نے بجلی جانے کی رپورٹ دی ہے۔ بجلی آنے پر سبز بٹن دبائیں۔',
    youBack: 'آپ نے بحالی کی تصدیق کر دی ہے۔ ایک اور پڑوسی کی تصدیق کا انتظار ہے۔',
    sentOut: 'رپورٹ بھیج دی گئی۔ 15 منٹ میں کافی پڑوسیوں کی رپورٹ پر علاقہ سب کے لیے سرخ ہو جائے گا۔',
    sentBack: 'شکریہ! بحالی کی رپورٹ بھیج دی گئی۔',
    simSent: 'نمونہ پڑوسی شامل ہو گیا۔',
    farNote: 'رپورٹ بھیج دی گئی مگر اس کا وزن کم ہے: آپ کی لوکیشن بند ہے یا آپ اس علاقے سے دور ہیں۔ لوکیشن کی اجازت دیں تاکہ رپورٹ پورا شمار ہو۔',
    undo: 'غلطی ہو گئی، رپورٹ واپس لیں', undone: 'رپورٹ ہٹا دی گئی۔', undoFail: 'اب واپس نہیں ہو سکتی (2 منٹ کی حد)۔',
    dupes: 'آپ یہ ابھی بھیج چکے ہیں۔ چند منٹ انتظار کریں۔',
    share: 'واٹس ایپ', shareImg: 'تصویر شیئر کریں', makingImg: 'بن رہی ہے...', imgSaved: 'تصویر محفوظ ہو گئی۔', imgFail: 'تصویر نہیں بن سکی۔',
    copy: 'لنک کاپی', copied: 'لنک کاپی ہو گیا۔', copyFail: 'کاپی نہیں ہوا۔ ایڈریس بار سے کاپی کریں۔',
    howTitle: 'یہ کیسے کام کرتا ہے',
    how: [
      'بجلی جائے تو "بجلی چلی گئی" دبائیں۔',
      '15 منٹ میں کافی پڑوسیوں کی رپورٹ پر علاقہ سب کے لیے سرخ ہو جاتا ہے۔ علاقے کے قریب والے فون کی رپورٹ پوری شمار ہوتی ہے، دور والوں کی کم۔',
      'بجلی آنے پر 2 پڑوسی "بجلی آ گئی" دباتے ہیں۔ 45 منٹ تک کوئی تصدیق نہ ہو تو "شاید بحال ہو گئی؟" نظر آتا ہے تاکہ کوئی بھی تصدیق کر سکے۔',
    ],
    last7: 'پچھلے 7 دن', outages: 'بندشیں', avg: 'اوسط دورانیہ', ongoing: 'جاری',
    usually: (a, b) => <>عموماً بجلی <b>{a} سے {b}</b> کے درمیان جاتی ہے۔</>,
    rankTitle: 'اس ہفتے سب سے زیادہ متاثر',
    rankDesc: 'بندشوں کی تعداد اور پھر کل دورانیے کے مطابق ترتیب۔ نمونہ ڈیمو ہسٹری شامل ہے۔',
    demoOff: 'ڈیمو موڈ (ججز کے لیے)', demoOn: 'ڈیمو موڈ آن ہے (بند کرنے کے لیے دبائیں)',
    simDesc: 'ایک نمونہ پڑوسی کی رپورٹ شامل کرتا ہے (واضح لیبل کے ساتھ)۔ ڈیمو موڈ میں آپ کی اپنی رپورٹس بھی نمونہ شمار ہوتی ہیں۔',
    simOut: 'نمونہ پڑوسی: بجلی چلی گئی', simBack: 'نمونہ پڑوسی: بجلی آ گئی',
    simIncl: (n) => n + ' نمونہ رپورٹ شامل ہے',
    footer: 'یہ عوامی رپورٹس پر مبنی ہے، سرکاری ڈیٹا نہیں۔ ڈیمو ہسٹری اور ڈیمو موڈ کی رپورٹس نمونہ ہیں اور ان پر لیبل لگا ہے۔',
    install: 'انسٹال', offline: 'آپ آف لائن ہیں۔ آخری لوڈ شدہ ڈیٹا دکھایا جا رہا ہے۔', quiet: 'پچھلے 24 گھنٹوں میں کوئی رپورٹ نہیں۔ پہلے آپ بنیں۔',
    todayN: (n) => 'آج: ' + n,
    act: (name, kind, sim, ago) => name + ' · ' + (kind === 'out' ? 'بجلی گئی' : 'بجلی آئی') + (sim ? ' (ڈیمو)' : '') + ' · ' + ago,
    back2map: 'نقشے پر واپس',
    statsTitle: 'اس ہفتے پاکستان', statsSub: 'پچھلے 7 دن کی عوامی رپورٹس پر مبنی بندشیں۔',
    kOut: 'ابھی بند علاقے', kRep: 'بندش کی رپورٹس', kTrack: 'زیر نگرانی علاقے',
    rightNow: 'ابھی', noneOut: 'اس وقت کوئی علاقہ تصدیق شدہ بند نہیں۔',
    mostOut: 'سب سے زیادہ بندشیں', whenRep: 'بندش کب شروع ہوتی ہے (آپ کا مقامی وقت)',
    statsNote: (n) => 'یہ عوامی رپورٹس پر مبنی ہے، سرکاری ڈیٹا نہیں۔' + (n > 0 ? ' اس میں ' + n + ' نمونہ ڈیمو رپورٹس شامل ہیں جن پر لیبل لگا ہے۔' : ''),
    sub: {
      ok: () => 'یہاں بندش کی کوئی فعال رپورٹ نہیں۔',
      unconfirmed: (d) => 'رپورٹ کی طاقت 3 میں سے ' + sc(d.score) + '۔ 15 منٹ میں 3 تک پہنچنے پر سرخ ہو جائے گا (قریبی پڑوسی پورے شمار ہوتے ہیں)۔',
      out: (d, s) => d.confirms + ' پڑوسیوں نے تصدیق کی۔ اب تک ' + s + ' سے بند۔',
      restoring: (d, s) => 'بحالی کی تصدیق 2 میں سے ' + sc(d.restoreScore) + '۔ ' + s + ' بند رہی۔',
      fading: () => '45 منٹ سے زیادہ ہو گئے کوئی نئی رپورٹ نہیں۔ کیا یہاں بجلی آ گئی ہے؟ نیچے بتائیں۔',
      stale: () => 'پرانی رپورٹس 3 گھنٹے بعد ختم ہو گئیں۔',
    },
    labels: {
      ok: 'بجلی موجود ہے', unconfirmed: 'غیر تصدیق شدہ رپورٹ', out: 'بجلی بند ہے',
      restoring: 'بحال ہو رہی ہے', fading: 'شاید بحال ہو گئی؟', stale: 'کوئی حالیہ رپورٹ نہیں',
    },
    shareText: (name, city, label, extra, link) => 'بجلی بورڈ | ' + name + ', ' + city + ': ' + label + extra + '۔ یہ عوامی رپورٹس ہیں، سرکاری ڈیٹا نہیں۔ ' + link,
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
  while (g.measureText(info.name).width > W - 192 && size > 48) {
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
  const [locs, setLocs] = useState([])
  const [reports, setReports] = useState([])
  const [selId, setSelId] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [tick, setTick] = useState(0)
  const [judge, setJudge] = useState(false)
  const [myId, setMyId] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [installEvt, setInstallEvt] = useState(null)
  const [view, setView] = useState(location.hash === '#stats' ? 'stats' : 'map')
  useEffect(() => { sha(secret()).then(setMyId) }, [])
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [lang, setLang] = useState(() => localStorage.getItem('bb-lang2') || ((navigator.language || '').toLowerCase().startsWith('ur') ? 'ur' : 'en'))
  const t = T[lang]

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
  }, [lang])
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 20000)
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

  const select = (id) => {
    setSelId(id)
    setView('map')
    const u = new URL(location.href)
    u.searchParams.set('l', id)
    u.hash = ''
    history.replaceState(null, '', u)
  }
  const toTop = () => { const el = document.getElementById('bb-top'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  useEffect(() => {
    supabase.from('localities').select('*').order('name').then(({ data }) => {
      const list = data || []
      setLocs(list)
      const want = Number(new URLSearchParams(location.search).get('l'))
      const pick = list.find((l) => l.id === want) || list.find((l) => l.name === 'Attock City') || list[0]
      if (pick) setSelId(pick.id)
    })
    const since = new Date(Date.now() - 7 * 864e5).toISOString()
    supabase.from('reports').select('*').gte('created_at', since).limit(1000)
      .then(({ data }) => setReports(data || []))
    const ch = supabase.channel('reports-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reports' }, (p) => add(p.new))
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'reports' }, (p) => remove(p.old.id))
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [])

  const info = useMemo(() => {
    const g = {}
    reports.forEach((r) => (g[r.locality_id] ||= []).push(r))
    return Object.fromEntries(locs.map((l) => [l.id, analyse(g[l.id] || [], now)]))
  }, [locs, reports, now])

  const ranking = useMemo(() => {
    return locs.map((l) => {
      const d = info[l.id]
      if (!d) return null
      const eps = epsOf(d)
      const total = eps.reduce((s, e) => s + ((e.end ?? now) - e.start), 0)
      return { loc: l, count: eps.length, total, out: OUTISH.includes(d.status) }
    }).filter(Boolean).sort((a, b) => b.count - a.count || b.total - a.total)
  }, [locs, info, now])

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

  const sel = locs.find((l) => l.id === selId)
  const outCount = Object.values(info).filter((i) => i.status === 'out').length
  const goOut = () => {
    const o = locs.find((l) => info[l.id] && info[l.id].status === 'out')
    if (o) { select(o.id); toTop() }
  }
  const labelOf = (k) => (t.labels ? t.labels[k] : META[k].label)

  let barText = t.quiet
  if (!online) barText = t.offline
  else if (events.length) {
    const e = events[tick % events.length]
    const l = locs.find((x) => x.id === e.locality_id)
    barText = t.act(l ? l.name : '...', e.kind, e.is_sim, fmtAgo(now - +new Date(e.created_at), lang))
  }

  async function install() {
    if (!installEvt) return
    installEvt.prompt()
    try { await installEvt.userChoice } catch (e) {}
    setInstallEvt(null)
  }

  return (
    <div className="h-full flex flex-col">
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
          <button onClick={() => setLang(lang === 'en' ? 'ur' : 'en')} className="px-2.5 py-1 border border-line bg-surface rounded-sm">
            {t.lang}
          </button>
        </div>
      </header>

      {view === 'stats' ? (
        <StatsPage t={t} lang={lang} locs={locs} info={info} ranking={ranking} reports={reports} onPick={select} />
      ) : (
        <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {sel && info[sel.id] && (
            <Panel locs={locs} sel={sel} d={info[sel.id]} now={now} judge={judge} setJudge={setJudge}
              onSelect={select} add={add} remove={remove} reports={reports} myId={myId} ranking={ranking} t={t} lang={lang} toTop={toTop} labelOf={labelOf} />
          )}
          <div className="relative order-1 lg:order-2 h-[42vh] lg:h-auto lg:flex-1 shrink-0">
            <MapView locs={locs} info={info} sel={sel} dark={dark} onSelect={(id) => { select(id); toTop() }} />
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
        <span className="flex-1 min-w-0 truncate">{barText}</span>
        <span className="tabular hidden sm:inline shrink-0">{t.todayN(today)}</span>
        {installEvt && <button onClick={install} className="px-2 py-0.5 border border-line rounded-sm text-ink">{t.install}</button>}
      </footer>
    </div>
  )
}

function StatsPage({ t, lang, locs, info, ranking, reports, onPick }) {
  const outNow = locs.filter((l) => info[l.id] && info[l.id].status === 'out')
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
          <div className={kpi}><div className={eyebrow}>{t.kTrack}</div><div className="tabular font-display text-4xl mt-1">{locs.length}</div></div>
        </div>

        <div className="mt-10 border-t border-line pt-4">
          <div className={eyebrow}>{t.rightNow}</div>
          {outNow.length === 0 && <p className="text-ink2 mt-3 text-sm">{t.noneOut}</p>}
          {outNow.map((l) => (
            <button key={l.id} onClick={() => onPick(l.id)} className="w-full flex justify-between py-3 border-b border-line text-start">
              <span>{l.name}, {l.city}</span>
              <span style={{ color: 'var(--out)' }}>{META.out.label}</span>
            </button>
          ))}
        </div>

        <div className="mt-10 border-t border-line pt-4">
          <div className={eyebrow}>{t.mostOut}</div>
          {ranking.map((r) => (
            <button key={r.loc.id} onClick={() => onPick(r.loc.id)} className="w-full block py-2.5 text-start">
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
            <span>{fmtHour(0, 'en')}</span><span>{fmtHour(6, 'en')}</span><span>{fmtHour(12, 'en')}</span><span>{fmtHour(18, 'en')}</span><span>{fmtHour(23, 'en')}</span>
          </div>
        </div>

        <p className="text-xs text-ink2 mt-10">{t.statsNote(sims)}</p>
      </div>
    </div>
  )
}

function Panel({ locs, sel, d, now, judge, setJudge, onSelect, add, remove, ranking, t, lang, toTop, labelOf, reports, myId }) {
  const [toast, setToast] = useState(null)
  const [busy, setBusy] = useState(false)
  const [imgBusy, setImgBusy] = useState(false)
  const [near, setNear] = useState('')
  const [last, setLast] = useState(null)
  const [seen] = useState(() => !!localStorage.getItem('bb-seen'))
  const m = META[d.status]
  const label = labelOf(d.status)
  const eps = epsOf(d)
  const st = useMemo(() => stats(eps), [d])
  const isOut = OUTISH.includes(d.status)
  const fading = d.status === 'fading'
  const mine = myId ? reports.filter((r) => r.locality_id === sel.id && r.device_id === myId).reduce((a, r) => (!a || new Date(r.created_at) > new Date(a.created_at) ? r : a), null) : null
  const mineT = mine ? +new Date(mine.created_at) : 0
  const inEp = !!(isOut && d.since && mineT >= d.since)
  const iOut = !!mine && mine.kind === 'out' && (d.status === 'unconfirmed' ? now - mineT <= 15 * 60e3 : inEp)
  const iBack = !!mine && mine.kind === 'restored' && inEp
  const live = isOut || d.status === 'unconfirmed'
  const since = d.since ? fmtDur(now - d.since, lang) : '-'
  const sub = t.sub[d.status](d, since)
  const cities = [...new Set(locs.map((l) => l.city))].sort()
  const dateLoc = lang === 'ur' ? 'ur-PK' : undefined

  const say = (text, color = 'var(--ok)') => { setToast({ text, color }); setTimeout(() => setToast(null), 7000) }

  async function send(kind, sim = false) {
    if (busy) return
    setBusy(true); setToast(null)
    let device_id, is_sim = sim, isNear = true
    if (sim) {
      device_id = 'sim-' + crypto.randomUUID()
    } else {
      device_id = await sha(secret())
      if (judge) is_sim = true
      else {
        const p = await getPos()
        isNear = !!p && km(p.lat, p.lng, Number(sel.lat), Number(sel.lng)) <= NEAR_KM
      }
    }
    const { data, error } = await supabase.from('reports')
      .insert({ locality_id: sel.id, kind, device_id, is_sim, near: isNear })
      .select().single()
    setBusy(false)
    if (error) { say(error.message.includes('duplicate') ? t.dupes : error.message, 'var(--out)'); return }
    add(data)
    if (navigator.vibrate) navigator.vibrate(40)
    if (!sim) {
      setLast({ id: data.id })
      setTimeout(() => setLast((l) => (l && l.id === data.id ? null : l)), UNDO_MS)
    }
    if (sim) say(t.simSent)
    else if (!isNear) say(t.farNote, 'var(--verify)')
    else say(kind === 'out' ? t.sentOut : t.sentBack)
  }

  async function undo() {
    if (!last) return
    const { data, error } = await supabase.rpc('undo_report', { p_id: String(last.id), p_secret: secret() })
    if (error || !data) say(t.undoFail, 'var(--out)')
    else { remove(last.id); say(t.undone) }
    setLast(null)
  }

  function locate() {
    if (!navigator.geolocation) { setNear(t.nearFail); return }
    setNear(t.locating)
    navigator.geolocation.getCurrentPosition((p) => {
      let best = null, bd = 1e9
      locs.forEach((l) => {
        const x = km(p.coords.latitude, p.coords.longitude, Number(l.lat), Number(l.lng))
        if (x < bd) { bd = x; best = l }
      })
      if (best && bd <= 60) { onSelect(best.id); setNear(t.found(best.name)) } else setNear(t.noNear)
    }, () => setNear(t.nearFail), { timeout: 10000 })
  }

  function share() {
    const link = location.origin + '/?l=' + sel.id
    const extra = d.status === 'out' ? t.shareExtra(d, fmtDur(now - d.since, lang)) : ''
    window.open('https://wa.me/?text=' + encodeURIComponent(t.shareText(sel.name, sel.city, label, extra, link)), '_blank')
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(location.origin + '/?l=' + sel.id); say(t.copied) }
    catch (e) { say(t.copyFail, 'var(--out)') }
  }

  async function shareImage() {
    if (imgBusy) return
    setImgBusy(true)
    try {
      const lines = []
      if (d.since && isOut) lines.push('Out for about ' + fmtDur(now - d.since, 'en'))
      const n = d.status === 'out' ? d.confirms : d.status === 'restoring' ? d.restores : d.pending
      if (n > 0) lines.push(n + (n === 1 ? ' community report' : ' community reports'))
      lines.push('Checked ' + new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))
      const blob = await drawCard({ name: sel.name, city: sel.city, label: META[d.status].label, hex: META[d.status].hex, lines })
      const file = new File([blob], 'bijliboard-' + sel.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.png', { type: 'image/png' })
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: sel.name + ': ' + META[d.status].label + '. ' + location.origin + '/?l=' + sel.id })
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

  const big = 'w-full rounded-sm py-4 text-base font-medium transition active:scale-[.99]'
  const alt = 'w-full rounded-sm py-3 text-sm font-medium border border-line bg-surface'
  const small = 'flex-1 rounded-sm py-2.5 text-sm font-medium border border-line bg-surface'
  const fill = (c) => ({ background: c, color: 'var(--on-status)' })

  return (
    <aside className="order-2 lg:order-1 lg:w-[26rem] lg:overflow-y-auto lg:border-e border-line bg-bg px-5 py-5 space-y-6 shrink-0">
      <section id="bb-top" className="scroll-mt-2">
        <p className={eyebrow}>{t.step1}</p>
        <div className="flex gap-2 mt-2">
          <select value={sel.id} onChange={(e) => onSelect(+e.target.value)}
            className="flex-1 min-w-0 border border-line bg-surface p-2.5 text-sm text-ink rounded-sm">
            {cities.map((c) => (
              <optgroup key={c} label={c}>
                {locs.filter((l) => l.city === c).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </optgroup>
            ))}
          </select>
          <button onClick={locate} className="border border-line bg-surface px-3 text-sm rounded-sm whitespace-nowrap">{t.locate}</button>
        </div>
        {near && <p className="text-xs text-ink2 mt-2">{near}</p>}
      </section>

      <section className="border-t border-b border-line py-6">
        <p className={eyebrow}>{sel.city}</p>
        <h2 className="font-display text-4xl leading-tight mt-1">{sel.name}</h2>
        <div className="flex items-center gap-2.5 mt-4">
          <span className="relative flex h-3 w-3 shrink-0">
            {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: m.color }} />}
            <span className="relative inline-flex h-3 w-3 rounded-full" style={{ background: m.color }} />
          </span>
          <span className="text-lg font-medium">{label}</span>
        </div>
        <p className="text-sm text-ink2 mt-2">{sub}</p>
        {d.status === 'unconfirmed' && <Bars n={Math.floor(d.score + 1e-9)} of={3} color={m.color} />}
        {d.status === 'out' && <Bars n={Math.min(3, d.confirms)} of={3} color={m.color} />}
        {d.status === 'restoring' && <Bars n={d.restores} of={2} color={META.ok.color} />}
        {d.ongoing && d.ongoing.sim > 0 && <p className="text-xs mt-3" style={{ color: 'var(--verify)' }}>{t.simIncl(d.ongoing.sim)}</p>}
      </section>

      <section className="space-y-2">
        <p className={eyebrow}>{t.step2}</p>
        {iOut ? (
          <>
            <button disabled={busy} onClick={() => send('restored')} className={big} style={fill('var(--ok)')}>
              {fading ? t.fadeYes : t.back}
            </button>
            <p className="text-xs text-ink2 text-center">{t.youReported}</p>
          </>
        ) : iBack ? (
          <>
            <p className="rounded-sm p-3 text-sm border border-line bg-surface">{t.youBack}</p>
            <button disabled={busy} onClick={() => send('out')} className={alt}>
              {fading ? t.fadeNo : t.stillOut}
            </button>
          </>
        ) : !isOut ? (
          <button disabled={busy} onClick={() => send('out')} className={big} style={fill('var(--out)')}>
            {d.status === 'unconfirmed' ? t.meToo : t.lightGone}
          </button>
        ) : (
          <>
            <button disabled={busy} onClick={() => send('restored')} className={big} style={fill('var(--ok)')}>
              {fading ? t.fadeYes : t.back}
            </button>
            <button disabled={busy} onClick={() => send('out')} className={alt}>
              {fading ? t.fadeNo : t.stillOut}
            </button>
          </>
        )}
        {toast && (
          <p className="rounded-sm p-3 text-sm border" style={{ borderColor: toast.color, color: toast.color }}>{toast.text}</p>
        )}
        {last && (
          <button onClick={undo} className="w-full rounded-sm py-2.5 text-sm font-medium border border-dashed border-line bg-surface">{t.undo}</button>
        )}
        <div className="flex gap-2 pt-1">
          <button onClick={share} className={small}>{t.share}</button>
          <button onClick={shareImage} disabled={imgBusy} className={small}>{imgBusy ? t.makingImg : t.shareImg}</button>
          <button onClick={copyLink} className={small}>{t.copy}</button>
        </div>
      </section>

      {judge && (
        <section className="border border-dashed border-line p-4 space-y-2 rounded-sm">
          <p className="text-xs text-ink2">{t.simDesc}</p>
          <button disabled={busy} onClick={() => send(isOut ? 'restored' : 'out', true)} className="w-full rounded-sm py-3 text-sm font-medium bg-accent text-bg">
            {isOut ? t.simBack : t.simOut}
          </button>
        </section>
      )}

      <div>
        <Fold title={t.howTitle} open={!seen} onToggle={() => localStorage.setItem('bb-seen', '1')}>
          <ol className="space-y-3 text-sm">
            {t.how.map((x, i) => (
              <li key={i} className="flex gap-3">
                <span className="tabular h-6 w-6 shrink-0 rounded-full bg-accent text-bg grid place-items-center text-xs font-medium">{i + 1}</span>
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
              <li key={r.loc.id} className="border-t border-line first:border-t-0">
                <button onClick={() => { onSelect(r.loc.id); toTop() }} className="w-full flex items-center gap-3 py-3 text-start">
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
      </div>
    </aside>
  )
}
