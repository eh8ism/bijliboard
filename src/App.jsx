import { useEffect, useMemo, useState } from 'react'
import { supabase } from './lib/supabase'
import { analyse, stats, fmtDur, fmtHour, META } from './lib/status'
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

const T = {
  en: {
    tagline: 'Community-reported outage map for Pakistan. Not official utility data.',
    areasOut: 'areas out', lang: 'اردو',
    step1: '1. Pick your area', locate: '📍 Find my area', locating: 'Finding you...',
    found: (n) => `Showing ${n}`,
    noNear: 'No area near you yet. Pick one from the list.',
    nearFail: 'Could not get your location. Pick your area from the list.',
    step2: '2. What is happening at your place?',
    lightGone: 'Light gone', meToo: 'Me too: light is gone here', back: 'Light is back', stillOut: 'Still out here too',
    fadeYes: 'Yes, power is back here', fadeNo: 'Still out here', youReported: 'You reported light gone. Tap this green button when power comes back.', youBack: 'You confirmed power is back. Waiting for a neighbour to confirm too.',
    sentOut: 'Report sent. When enough neighbours report within 15 min, the area turns red for everyone.',
    sentBack: 'Thanks! Restoration report sent.',
    simSent: 'Simulated neighbour added.',
    farNote: 'Sent, but it counts less: your location is off or you are far from this area. Allow location so your report counts fully.',
    undo: 'Oops, undo my report', undone: 'Report removed.', undoFail: 'Too late to undo (2 minute limit).',
    dupes: 'You already sent this a moment ago. Wait a few minutes.',
    share: 'WhatsApp', copy: 'Copy link', copied: 'Link copied.', copyFail: 'Could not copy. Copy the address bar instead.',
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
    simIncl: (n) => `Includes ${n} simulated report(s)`,
    footer: 'Community-reported, not official utility data. Demo history and demo-mode reports are simulated and labeled as such.',
    sub: {
      ok: () => 'No active outage reports here.',
      unconfirmed: (d) => `Report strength ${sc(d.score)} of 3. Turns red at 3 within 15 min (nearby neighbours count fully).`,
      out: (d, s) => `${d.confirms} neighbours confirmed. Out for ${s} so far.`,
      restoring: (d, s) => `Restore confirmation ${sc(d.restoreScore)} of 2. Out for ${s}.`,
      fading: () => 'No new reports for 45+ minutes. Is the power back here? Tap below to tell us.',
      stale: () => 'Old outage reports expired with no activity for 3 hours.',
    },
    labels: null,
    shareText: (name, city, label, extra, link) => `BijliBoard | ${name}, ${city}: ${label.toUpperCase()}${extra}. Community-reported, not official. ${link}`,
    shareExtra: (d, s) => ` - ${d.confirms} confirmed, ${s} so far`,
  },
  ur: {
    tagline: 'پاکستان کے لیے عوامی رپورٹس پر مبنی بجلی بندش کا نقشہ۔ سرکاری ڈیٹا نہیں۔',
    areasOut: 'علاقوں میں بجلی بند', lang: 'English',
    step1: '1. اپنا علاقہ چنیں', locate: '📍 میرا علاقہ تلاش کریں', locating: 'تلاش ہو رہی ہے...',
    found: (n) => `${n} دکھایا جا رہا ہے`,
    noNear: 'آپ کے قریب ابھی کوئی علاقہ نہیں۔ فہرست سے چنیں۔',
    nearFail: 'آپ کی لوکیشن نہیں ملی۔ فہرست سے علاقہ چنیں۔',
    step2: '2. آپ کے ہاں کیا ہو رہا ہے؟',
    lightGone: 'بجلی چلی گئی', meToo: 'میرے ہاں بھی بجلی نہیں ہے', back: 'بجلی آ گئی', stillOut: 'یہاں ابھی بھی بجلی نہیں',
    fadeYes: 'ہاں، یہاں بجلی آ گئی ہے', fadeNo: 'یہاں ابھی بھی بند ہے', youReported: 'آپ نے بجلی جانے کی رپورٹ دی ہے۔ بجلی آنے پر یہ سبز بٹن دبائیں۔', youBack: 'آپ نے بحالی کی تصدیق کر دی ہے۔ ایک اور پڑوسی کی تصدیق کا انتظار ہے۔',
    sentOut: 'رپورٹ بھیج دی گئی۔ 15 منٹ میں کافی پڑوسیوں کی رپورٹ پر علاقہ سب کے لیے سرخ ہو جائے گا۔',
    sentBack: 'شکریہ! بحالی کی رپورٹ بھیج دی گئی۔',
    simSent: 'نمونہ پڑوسی شامل ہو گیا۔',
    farNote: 'رپورٹ بھیج دی گئی مگر اس کا وزن کم ہے: آپ کی لوکیشن بند ہے یا آپ اس علاقے سے دور ہیں۔ لوکیشن کی اجازت دیں تاکہ رپورٹ پورا شمار ہو۔',
    undo: 'غلطی ہو گئی، رپورٹ واپس لیں', undone: 'رپورٹ ہٹا دی گئی۔', undoFail: 'اب واپس نہیں ہو سکتی (2 منٹ کی حد)۔',
    dupes: 'آپ یہ ابھی بھیج چکے ہیں۔ چند منٹ انتظار کریں۔',
    share: 'واٹس ایپ', copy: 'لنک کاپی', copied: 'لنک کاپی ہو گیا۔', copyFail: 'کاپی نہیں ہوا۔ ایڈریس بار سے کاپی کریں۔',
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
    simIncl: (n) => `${n} نمونہ رپورٹ شامل ہے`,
    footer: 'یہ عوامی رپورٹس پر مبنی ہے، سرکاری ڈیٹا نہیں۔ ڈیمو ہسٹری اور ڈیمو موڈ کی رپورٹس نمونہ ہیں اور ان پر لیبل لگا ہے۔',
    sub: {
      ok: () => 'یہاں بندش کی کوئی فعال رپورٹ نہیں۔',
      unconfirmed: (d) => `رپورٹ کی طاقت 3 میں سے ${sc(d.score)}۔ 15 منٹ میں 3 تک پہنچنے پر سرخ ہو جائے گا (قریبی پڑوسی پورے شمار ہوتے ہیں)۔`,
      out: (d, s) => `${d.confirms} پڑوسیوں نے تصدیق کی۔ اب تک ${s} سے بند۔`,
      restoring: (d, s) => `بحالی کی تصدیق 2 میں سے ${sc(d.restoreScore)}۔ ${s} بند رہی۔`,
      fading: () => '45 منٹ سے زیادہ ہو گئے کوئی نئی رپورٹ نہیں۔ کیا یہاں بجلی آ گئی ہے؟ نیچے بتائیں۔',
      stale: () => 'پرانی رپورٹس 3 گھنٹے بعد ختم ہو گئیں۔',
    },
    labels: {
      ok: 'بجلی موجود ہے', unconfirmed: 'غیر تصدیق شدہ رپورٹ', out: 'بجلی بند ہے',
      restoring: 'بحال ہو رہی ہے', fading: 'شاید بحال ہو گئی؟', stale: 'کوئی حالیہ رپورٹ نہیں',
    },
    shareText: (name, city, label, extra, link) => `بجلی بورڈ | ${name}, ${city}: ${label}${extra}۔ یہ عوامی رپورٹس ہیں، سرکاری ڈیٹا نہیں۔ ${link}`,
    shareExtra: (d, s) => ` - ${d.confirms} تصدیق شدہ، ${s} سے`,
  },
}

function Dots({ n, of, color }) {
  return (
    <div className="flex items-center gap-2 mt-3">
      {Array.from({ length: of }).map((_, i) => (
        <span key={i} className="h-3 flex-1 rounded-full transition-all duration-500"
          style={{ background: i < n ? color : 'rgba(128,128,128,.3)' }} />
      ))}
    </div>
  )
}

function Fold({ title, children, open, onToggle }) {
  return (
    <details open={open} onToggle={onToggle} className="group rounded-2xl border border-line bg-elevated">
      <summary className="cursor-pointer list-none p-4 font-display font-semibold flex items-center justify-between">
        {title}
        <span className="text-ink2 transition group-open:rotate-180">⌄</span>
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  )
}

export default function App() {
  const [locs, setLocs] = useState([])
  const [reports, setReports] = useState([])
  const [selId, setSelId] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [judge, setJudge] = useState(false)
  const [myId, setMyId] = useState('')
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
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 20000); return () => clearInterval(i) }, [])

  const add = (row) => setReports((r) => (r.some((x) => x.id === row.id) ? r : [...r, row]))
  const remove = (id) => setReports((r) => r.filter((x) => x.id !== id))

  const select = (id) => {
    setSelId(id)
    const u = new URL(location.href)
    u.searchParams.set('l', id)
    history.replaceState(null, '', u)
  }
  const toTop = () => document.getElementById('bb-top')?.scrollIntoView({ behavior: 'smooth', block: 'start' })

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

  const sel = locs.find((l) => l.id === selId)
  const outCount = Object.values(info).filter((i) => i.status === 'out').length
  const goOut = () => {
    const o = locs.find((l) => info[l.id]?.status === 'out')
    if (o) { select(o.id); toTop() }
  }
  const labelOf = (k) => (t.labels ? t.labels[k] : META[k].label)

  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line bg-surface">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight">
            {lang === 'ur' ? <>بجلی{' '}<span className="text-accent">بورڈ</span></> : <>Bijli<span className="text-accent">Board</span></>}
          </h1>
          <p className="text-xs text-ink2 truncate">{t.tagline}</p>
        </div>
        <div className="flex items-center gap-2 text-sm shrink-0">
          <button onClick={goOut} className="tabular rounded-full px-3 py-1 border border-line bg-elevated">
            <b style={{ color: 'var(--out)' }}>{outCount}</b> {t.areasOut}
          </button>
          <button onClick={() => setLang(lang === 'en' ? 'ur' : 'en')}
            className="rounded-full px-3 py-1 border border-accent bg-elevated font-semibold">
            {t.lang}
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
        {sel && info[sel.id] && (
          <Panel locs={locs} sel={sel} d={info[sel.id]} now={now} judge={judge} setJudge={setJudge}
            onSelect={select} add={add} remove={remove} reports={reports} myId={myId} ranking={ranking} t={t} lang={lang} toTop={toTop} labelOf={labelOf} />
        )}
        <div className="relative h-[55vh] lg:h-auto lg:flex-1 shrink-0">
          <MapView locs={locs} info={info} sel={sel} onSelect={(id) => { select(id); toTop() }} />
          <div className="absolute bottom-6 start-2 z-[500] flex flex-wrap gap-x-3 gap-y-1 rounded-xl bg-surface/90 px-3 py-2 text-xs border border-line">
            {['ok', 'unconfirmed', 'out', 'stale'].map((k) => (
              <span key={k} className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: META[k].color }} />{labelOf(k)}
              </span>
            ))}
          </div>
        </div>
      </main>
    </div>
  )
}

function Panel({ locs, sel, d, now, judge, setJudge, onSelect, add, remove, ranking, t, lang, toTop, labelOf, reports, myId }) {
  const [toast, setToast] = useState(null)
  const [busy, setBusy] = useState(false)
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
  const since = d.since ? fmtDur(now - d.since) : '-'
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
    navigator.vibrate?.(40)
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
    const link = `${location.origin}/?l=${sel.id}`
    const extra = d.status === 'out' ? t.shareExtra(d, fmtDur(now - d.since)) : ''
    window.open('https://wa.me/?text=' + encodeURIComponent(t.shareText(sel.name, sel.city, label, extra, link)), '_blank')
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(`${location.origin}/?l=${sel.id}`); say(t.copied) }
    catch { say(t.copyFail, 'var(--out)') }
  }

  const big = 'w-full rounded-2xl py-5 text-lg font-bold transition active:scale-[.98]'
  const small = 'flex-1 rounded-xl py-3 font-semibold border border-line bg-elevated'

  return (
    <aside className="lg:w-[28rem] lg:overflow-y-auto lg:border-e border-line bg-surface p-4 space-y-4 shrink-0">
      <section id="bb-top" className="space-y-2 scroll-mt-2">
        <p className="text-sm font-semibold text-ink2">{t.step1}</p>
        <div className="flex gap-2">
          <select value={sel.id} onChange={(e) => onSelect(+e.target.value)}
            className="flex-1 min-w-0 rounded-xl border border-line bg-elevated p-3 text-ink">
            {cities.map((c) => (
              <optgroup key={c} label={c}>
                {locs.filter((l) => l.city === c).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </optgroup>
            ))}
          </select>
          <button onClick={locate} className="rounded-xl border border-accent bg-elevated px-3 font-semibold whitespace-nowrap">{t.locate}</button>
        </div>
        {near && <p className="text-xs text-ink2">{near}</p>}
      </section>

      <section className="rounded-2xl border p-5 transition-colors duration-500"
        style={{ borderColor: `color-mix(in srgb, ${m.color} 55%, transparent)`, background: `color-mix(in srgb, ${m.color} 14%, transparent)` }}>
        <div className="flex items-center gap-3">
          <span className="relative flex h-4 w-4 shrink-0">
            {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: m.color }} />}
            <span className="relative inline-flex h-4 w-4 rounded-full" style={{ background: m.color }} />
          </span>
          <div className="min-w-0">
            <div className="font-display text-2xl font-bold leading-tight">{label}</div>
            <div className="text-sm text-ink2">{sel.name}, {sel.city}</div>
          </div>
        </div>
        <p className="text-sm mt-3">{sub}</p>
        {d.status === 'unconfirmed' && <Dots n={Math.floor(d.score + 1e-9)} of={3} color={m.color} />}
        {d.status === 'out' && <Dots n={Math.min(3, d.confirms)} of={3} color={m.color} />}
        {d.status === 'restoring' && <Dots n={d.restores} of={2} color={META.ok.color} />}
        {d.ongoing?.sim > 0 && <p className="text-xs mt-2" style={{ color: 'var(--verify)' }}>{t.simIncl(d.ongoing.sim)}</p>}
      </section>

      <section className="space-y-2">
        <p className="text-sm font-semibold text-ink2">{t.step2}</p>
        {iOut ? (
          <>
            <button disabled={busy} onClick={() => send('restored')} className={big} style={{ background: 'var(--ok)', color: '#fff' }}>
              {fading ? t.fadeYes : t.back}
            </button>
            <p className="text-xs text-ink2 text-center">{t.youReported}</p>
          </>
        ) : iBack ? (
          <>
            <p className="rounded-xl p-3 text-sm border border-line bg-elevated">{t.youBack}</p>
            <button disabled={busy} onClick={() => send('out')} className={big + ' !py-3 !text-base border border-line bg-elevated'}>
              {fading ? t.fadeNo : t.stillOut}
            </button>
          </>
        ) : !isOut ? (
          <button disabled={busy} onClick={() => send('out')} className={big} style={{ background: 'var(--out)', color: '#fff' }}>
            {d.status === 'unconfirmed' ? t.meToo : t.lightGone}
          </button>
        ) : (
          <>
            <button disabled={busy} onClick={() => send('restored')} className={big} style={{ background: 'var(--ok)', color: '#fff' }}>
              {fading ? t.fadeYes : t.back}
            </button>
            <button disabled={busy} onClick={() => send('out')} className={big + ' !py-3 !text-base border border-line bg-elevated'}>
              {fading ? t.fadeNo : t.stillOut}
            </button>
          </>
        )}
        {toast && (
          <p className="rounded-xl p-3 text-sm border" style={{ borderColor: toast.color, color: toast.color }}>{toast.text}</p>
        )}
        {last && (
          <button onClick={undo} className="w-full rounded-xl py-3 font-semibold border border-dashed border-line bg-elevated">{t.undo}</button>
        )}
        <div className="flex gap-2 pt-1">
          <button onClick={share} className={small}>{t.share}</button>
          <button onClick={copyLink} className={small}>{t.copy}</button>
        </div>
      </section>

      {judge && (
        <section className="rounded-2xl border border-dashed border-accent p-4 space-y-2">
          <p className="text-xs text-ink2">{t.simDesc}</p>
          <button disabled={busy} onClick={() => send(isOut ? 'restored' : 'out', true)} className={`${big} !py-3 !text-base bg-accent text-bg`}>
            {isOut ? t.simBack : t.simOut}
          </button>
        </section>
      )}

      <Fold title={t.howTitle} open={!seen} onToggle={() => localStorage.setItem('bb-seen', '1')}>
        <ol className="space-y-2 text-sm">
          {t.how.map((x, i) => (
            <li key={i} className="flex gap-3">
              <span className="tabular h-6 w-6 shrink-0 rounded-full bg-accent text-bg grid place-items-center font-bold">{i + 1}</span>
              <span>{x}</span>
            </li>
          ))}
        </ol>
      </Fold>

      <Fold title={t.last7}>
        <div className="grid grid-cols-2 gap-3 text-center">
          <div className="rounded-xl bg-surface p-3"><div className="tabular text-2xl font-bold">{st.count}</div><div className="text-xs text-ink2">{t.outages}</div></div>
          <div className="rounded-xl bg-surface p-3"><div className="tabular text-2xl font-bold">{st.avg ? fmtDur(st.avg) : '-'}</div><div className="text-xs text-ink2">{t.avg}</div></div>
        </div>
        {st.peak && st.count >= 3 && <p className="text-sm mt-3">{t.usually(fmtHour(st.peak[0]), fmtHour(st.peak[1]))}</p>}
        <ul className="mt-3 space-y-1 text-sm text-ink2">
          {[...eps].reverse().slice(0, 5).map((e, i) => (
            <li key={i} className="flex justify-between">
              <span>{new Date(e.start).toLocaleString(dateLoc, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>
              <span className="tabular">{e.end ? fmtDur(e.end - e.start) : t.ongoing}</span>
            </li>
          ))}
        </ul>
      </Fold>

      <Fold title={t.rankTitle}>
        <p className="text-xs text-ink2 mb-3">{t.rankDesc}</p>
        <ol className="space-y-2">
          {ranking.map((r, i) => (
            <li key={r.loc.id}>
              <button onClick={() => { onSelect(r.loc.id); toTop() }}
                className="w-full flex items-center gap-3 rounded-xl bg-surface p-3 text-start">
                <span className="tabular w-6 text-ink2 font-bold">{i + 1}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{r.loc.name}</span>
                  <span className="block text-xs text-ink2">{r.loc.city}</span>
                </span>
                {r.out && <span className="h-2.5 w-2.5 rounded-full" style={{ background: 'var(--out)' }} />}
                <span className="text-end">
                  <span className="block tabular font-bold">{r.count}</span>
                  <span className="block tabular text-xs text-ink2">{fmtDur(r.total)}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </Fold>

      <div className="space-y-2 pb-2">
        <button onClick={() => setJudge(!judge)} className="text-xs underline text-ink2">{judge ? t.demoOn : t.demoOff}</button>
        <p className="text-xs text-ink2">{t.footer}</p>
      </div>
    </aside>
  )
}
