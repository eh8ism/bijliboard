import { useEffect, useMemo, useState } from 'react'
import { supabase } from './lib/supabase'
import { analyse, stats, fmtDur, fmtHour, META } from './lib/status'
import MapView from './MapView'

const deviceId = () => {
  let id = localStorage.getItem('bb-device')
  if (!id) { id = crypto.randomUUID(); localStorage.setItem('bb-device', id) }
  return id
}

const epsOf = (d) => (d.ongoing ? [...d.episodes, d.ongoing] : d.episodes)

const T = {
  en: {
    tagline: 'Community-reported outage map for Pakistan. Not official utility data.',
    areasOut: 'areas out', allCities: 'All cities', judge: 'Judge Mode', light: 'Light', dark: 'Dark', lang: 'اردو',
    tabStatus: 'Status', tabRank: 'Most affected',
    lightGone: 'Light gone', meToo: 'Me too: light is gone here', back: 'Light is back', stillOut: 'Still out here too',
    share: 'Share on WhatsApp', copy: 'Copy link to this area', copied: 'Link copied.', copyFail: 'Could not copy. Copy the address bar instead.',
    dupes: 'You already sent this a moment ago. Wait a few minutes.',
    simTitle: 'Judge Mode', simDesc: 'Adds one labeled simulated neighbour, so a single person can watch the full cycle.',
    simOut: 'Simulate neighbour: light gone', simBack: 'Simulate neighbour: light is back',
    simIncl: (n) => `Includes ${n} simulated report(s)`,
    last7: 'Last 7 days', outages: 'outages', avg: 'average length', ongoing: 'ongoing',
    usually: (a, b) => <>Usually loses power around <b>{a} to {b}</b>.</>,
    rankTitle: 'Most affected this week',
    rankDesc: 'Ranked by number of outages, then total time without power. Includes simulated demo history.',
    footer: 'Community-reported, not official utility data. Demo history and Judge Mode reports are simulated and labeled as such.',
    sub: {
      ok: () => 'No active outage reports here.',
      unconfirmed: (d) => `${d.pending} of 3 reports. Turns red when 3 neighbours report within 15 min.`,
      out: (d, s) => `${d.confirms} neighbours confirmed. Out for ${s} so far.`,
      restoring: (d, s) => `${d.restores} of 2 restore confirmations. Out for ${s}.`,
      stale: () => 'Old outage reports expired with no activity for 6 hours.',
    },
    labels: null,
    shareText: (name, city, label, extra, link) => `BijliBoard | ${name}, ${city}: ${label.toUpperCase()}${extra}. Community-reported, not official. ${link}`,
    shareExtra: (d, s) => ` - ${d.confirms} confirmed, ${s} so far`,
  },
  ur: {
    tagline: 'پاکستان کے لیے عوامی رپورٹس پر مبنی بجلی بندش کا نقشہ۔ سرکاری ڈیٹا نہیں۔',
    areasOut: 'علاقوں میں بجلی بند', allCities: 'تمام شہر', judge: 'جج موڈ', light: 'روشن', dark: 'تاریک', lang: 'English',
    tabStatus: 'صورتحال', tabRank: 'سب سے زیادہ متاثر',
    lightGone: 'بجلی چلی گئی', meToo: 'میرے ہاں بھی بجلی نہیں ہے', back: 'بجلی آ گئی', stillOut: 'یہاں ابھی بھی بجلی نہیں',
    share: 'واٹس ایپ پر شیئر کریں', copy: 'اس علاقے کا لنک کاپی کریں', copied: 'لنک کاپی ہو گیا۔', copyFail: 'کاپی نہیں ہوا۔ ایڈریس بار سے کاپی کریں۔',
    dupes: 'آپ یہ ابھی بھیج چکے ہیں۔ چند منٹ انتظار کریں۔',
    simTitle: 'جج موڈ', simDesc: 'ایک نمونہ پڑوسی کی رپورٹ شامل کرتا ہے (واضح لیبل کے ساتھ) تاکہ ایک شخص پورا عمل دیکھ سکے۔',
    simOut: 'نمونہ پڑوسی: بجلی چلی گئی', simBack: 'نمونہ پڑوسی: بجلی آ گئی',
    simIncl: (n) => `${n} نمونہ رپورٹ شامل ہے`,
    last7: 'پچھلے 7 دن', outages: 'بندشیں', avg: 'اوسط دورانیہ', ongoing: 'جاری',
    usually: (a, b) => <>عموماً بجلی <b>{a} سے {b}</b> کے درمیان جاتی ہے۔</>,
    rankTitle: 'اس ہفتے سب سے زیادہ متاثر',
    rankDesc: 'بندشوں کی تعداد اور پھر کل دورانیے کے مطابق ترتیب۔ نمونہ ڈیمو ہسٹری شامل ہے۔',
    footer: 'یہ عوامی رپورٹس پر مبنی ہے، سرکاری ڈیٹا نہیں۔ ڈیمو ہسٹری اور جج موڈ کی رپورٹس نمونہ ہیں اور ان پر لیبل لگا ہے۔',
    sub: {
      ok: () => 'یہاں بندش کی کوئی فعال رپورٹ نہیں۔',
      unconfirmed: (d) => `3 میں سے ${d.pending} رپورٹس۔ 15 منٹ میں 3 پڑوسیوں کی رپورٹ پر سرخ ہو جائے گا۔`,
      out: (d, s) => `${d.confirms} پڑوسیوں نے تصدیق کی۔ اب تک ${s} سے بند۔`,
      restoring: (d, s) => `بحالی کی 2 میں سے ${d.restores} تصدیقات۔ ${s} بند رہی۔`,
      stale: () => 'پرانی رپورٹس 6 گھنٹے بعد ختم ہو گئیں۔',
    },
    labels: {
      ok: 'بجلی موجود ہے', unconfirmed: 'غیر تصدیق شدہ رپورٹ', out: 'بجلی بند ہے',
      restoring: 'بحال ہو رہی ہے', stale: 'کوئی حالیہ رپورٹ نہیں',
    },
    shareText: (name, city, label, extra, link) => `بجلی بورڈ | ${name}, ${city}: ${label}${extra}۔ یہ عوامی رپورٹس ہیں، سرکاری ڈیٹا نہیں۔ ${link}`,
    shareExtra: (d, s) => ` - ${d.confirms} تصدیق شدہ، ${s} سے`,
  },
}

export default function App() {
  const [locs, setLocs] = useState([])
  const [reports, setReports] = useState([])
  const [selId, setSelId] = useState(null)
  const [city, setCity] = useState('All')
  const [now, setNow] = useState(Date.now())
  const [judge, setJudge] = useState(false)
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

  const select = (id) => {
    setSelId(id)
    const u = new URL(location.href)
    u.searchParams.set('l', id)
    history.replaceState(null, '', u)
  }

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
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [])

  const info = useMemo(() => {
    const g = {}
    reports.forEach((r) => (g[r.locality_id] ||= []).push(r))
    return Object.fromEntries(locs.map((l) => [l.id, analyse(g[l.id] || [], now)]))
  }, [locs, reports, now])

  const cities = useMemo(() => [...new Set(locs.map((l) => l.city))].sort(), [locs])
  const visible = useMemo(() => (city === 'All' ? locs : locs.filter((l) => l.city === city)), [locs, city])

  const ranking = useMemo(() => {
    return visible.map((l) => {
      const d = info[l.id]
      if (!d) return null
      const eps = epsOf(d)
      const total = eps.reduce((s, e) => s + ((e.end ?? now) - e.start), 0)
      return { loc: l, count: eps.length, total, out: d.status === 'out' || d.status === 'restoring' }
    }).filter(Boolean).sort((a, b) => b.count - a.count || b.total - a.total)
  }, [visible, info, now])

  const onCity = (c) => {
    setCity(c)
    const pool = c === 'All' ? locs : locs.filter((l) => l.city === c)
    if (pool.length && !pool.some((l) => l.id === selId)) select(pool[0].id)
  }

  const sel = locs.find((l) => l.id === selId)
  const outCount = Object.values(info).filter((i) => i.status === 'out').length

  return (
    <div className="h-full flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-line bg-surface">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight">
            {lang === 'ur' ? <>بجلی{' '}<span className="text-accent">بورڈ</span></> : <>Bijli<span className="text-accent">Board</span></>}
          </h1>
          <p className="text-xs text-ink2">{t.tagline}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="tabular rounded-full px-3 py-1 border border-line bg-elevated">
            <b style={{ color: 'var(--out)' }}>{outCount}</b> {t.areasOut}
          </span>
          <select value={city} onChange={(e) => onCity(e.target.value)}
            className="rounded-full px-3 py-1 border border-line bg-elevated text-ink">
            <option value="All">{t.allCities}</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button onClick={() => setJudge(!judge)}
            className={`rounded-full px-3 py-1 border border-line ${judge ? 'bg-accent text-bg' : 'bg-elevated'}`}>
            {t.judge}
          </button>
          <button onClick={() => setLang(lang === 'en' ? 'ur' : 'en')}
            className="rounded-full px-3 py-1 border border-accent bg-elevated font-semibold">
            {t.lang}
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <div className="h-[42vh] lg:h-auto lg:flex-1">
          <MapView locs={locs} info={info} sel={sel} onSelect={select} />
        </div>
        {sel && info[sel.id] && (
          <Panel locs={visible} sel={sel} d={info[sel.id]} now={now} judge={judge}
            onSelect={select} add={add} ranking={ranking} t={t} lang={lang} />
        )}
      </main>
    </div>
  )
}

function Panel({ locs, sel, d, now, judge, onSelect, add, ranking, t, lang }) {
  const [msg, setMsg] = useState('')
  const [tab, setTab] = useState('now')
  const m = META[d.status]
  const label = t.labels ? t.labels[d.status] : m.label
  const eps = epsOf(d)
  const st = useMemo(() => stats(eps), [d])
  const isOut = d.status === 'out' || d.status === 'restoring'
  const options = locs.some((l) => l.id === sel.id) ? locs : [sel, ...locs]
  const since = d.since ? fmtDur(now - d.since) : '-'
  const sub = t.sub[d.status](d, since)
  const dateLoc = lang === 'ur' ? 'ur-PK' : undefined

  async function send(kind, sim = false) {
    setMsg('')
    const { data, error } = await supabase.from('reports')
      .insert({ locality_id: sel.id, kind, device_id: sim ? 'sim-' + crypto.randomUUID() : deviceId(), is_sim: sim })
      .select().single()
    if (error) setMsg(error.message.includes('duplicate') ? t.dupes : error.message)
    else add(data)
  }

  function share() {
    const link = `${location.origin}/?l=${sel.id}`
    const extra = d.status === 'out' ? t.shareExtra(d, fmtDur(now - d.since)) : ''
    window.open('https://wa.me/?text=' + encodeURIComponent(t.shareText(sel.name, sel.city, label, extra, link)), '_blank')
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${location.origin}/?l=${sel.id}`)
      setMsg(t.copied)
    } catch { setMsg(t.copyFail) }
  }

  const btn = 'w-full rounded-xl py-3 font-semibold transition active:scale-[.98]'
  const tabBtn = (k) => `flex-1 rounded-lg py-2 text-sm font-semibold ${tab === k ? 'bg-accent text-bg' : 'text-ink2'}`

  return (
    <aside className="lg:w-[26rem] flex-1 lg:flex-none overflow-y-auto border-t lg:border-t-0 lg:border-s border-line bg-surface p-5 space-y-5">
      <div className="flex gap-1 rounded-xl border border-line bg-elevated p-1">
        <button onClick={() => setTab('now')} className={tabBtn('now')}>{t.tabStatus}</button>
        <button onClick={() => setTab('rank')} className={tabBtn('rank')}>{t.tabRank}</button>
      </div>

      {tab === 'rank' ? (
        <div className="rounded-2xl border border-line p-5">
          <h2 className="font-display font-semibold">{t.rankTitle}</h2>
          <p className="text-xs text-ink2 mb-3">{t.rankDesc}</p>
          <ol className="space-y-2">
            {ranking.map((r, i) => (
              <li key={r.loc.id}>
                <button onClick={() => { onSelect(r.loc.id); setTab('now') }}
                  className="w-full flex items-center gap-3 rounded-xl bg-elevated p-3 text-start">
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
        </div>
      ) : (
        <>
          <select value={sel.id} onChange={(e) => onSelect(+e.target.value)}
            className="w-full rounded-xl border border-line bg-elevated p-3 text-ink">
            {options.map((l) => <option key={l.id} value={l.id}>{l.name}, {l.city}</option>)}
          </select>

          <div className="rounded-2xl p-5 border border-line bg-elevated">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full" style={{ background: m.color }} />
              <span className="font-display text-2xl font-semibold">{label}</span>
            </div>
            <p className="text-sm text-ink2 mt-2">{sub}</p>
            {d.ongoing?.sim > 0 && <p className="text-xs mt-2" style={{ color: 'var(--verify)' }}>{t.simIncl(d.ongoing.sim)}</p>}
          </div>

          <div className="space-y-2">
            {!isOut ? (
              <button onClick={() => send('out')} className={btn} style={{ background: 'var(--out)', color: '#fff' }}>
                {d.status === 'unconfirmed' ? t.meToo : t.lightGone}
              </button>
            ) : (
              <>
                <button onClick={() => send('restored')} className={btn} style={{ background: 'var(--ok)', color: '#fff' }}>{t.back}</button>
                <button onClick={() => send('out')} className={`${btn} border border-line bg-elevated`}>{t.stillOut}</button>
              </>
            )}
            <button onClick={share} className={`${btn} border border-line bg-elevated`}>{t.share}</button>
            <button onClick={copyLink} className={`${btn} border border-line bg-elevated`}>{t.copy}</button>
            {msg && <p className="text-sm" style={{ color: 'var(--out)' }}>{msg}</p>}
          </div>

          {judge && (
            <div className="rounded-2xl border border-dashed border-accent p-4 space-y-2">
              <p className="text-sm font-semibold">{t.simTitle}</p>
              <p className="text-xs text-ink2">{t.simDesc}</p>
              <button onClick={() => send(isOut ? 'restored' : 'out', true)} className={`${btn} bg-accent text-bg`}>
                {isOut ? t.simBack : t.simOut}
              </button>
            </div>
          )}

          <div className="rounded-2xl border border-line p-5">
            <h2 className="font-display font-semibold mb-3">{t.last7}</h2>
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-xl bg-elevated p-3"><div className="tabular text-2xl font-bold">{st.count}</div><div className="text-xs text-ink2">{t.outages}</div></div>
              <div className="rounded-xl bg-elevated p-3"><div className="tabular text-2xl font-bold">{st.avg ? fmtDur(st.avg) : '-'}</div><div className="text-xs text-ink2">{t.avg}</div></div>
            </div>
            {st.peak && st.count >= 3 && (
              <p className="text-sm mt-3">{t.usually(fmtHour(st.peak[0]), fmtHour(st.peak[1]))}</p>
            )}
            <ul className="mt-3 space-y-1 text-sm text-ink2">
              {[...eps].reverse().slice(0, 5).map((e, i) => (
                <li key={i} className="flex justify-between">
                  <span>{new Date(e.start).toLocaleString(dateLoc, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                  <span className="tabular">{e.end ? fmtDur(e.end - e.start) : t.ongoing}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      <p className="text-xs text-ink2">{t.footer}</p>
    </aside>
  )
}
