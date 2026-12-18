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

export default function App() {
  const [locs, setLocs] = useState([])
  const [reports, setReports] = useState([])
  const [selId, setSelId] = useState(null)
  const [city, setCity] = useState('All')
  const [now, setNow] = useState(Date.now())
  const [judge, setJudge] = useState(false)
  const [dark, setDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 20000); return () => clearInterval(t) }, [])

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
      if (pick) {
        setSelId(pick.id)
        if (pick.id === want) setCity('All')
      }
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
          <h1 className="font-display text-xl font-bold tracking-tight">Bijli<span className="text-accent">Board</span></h1>
          <p className="text-xs text-ink2">Community-reported outage map for Pakistan. Not official utility data.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="tabular rounded-full px-3 py-1 border border-line bg-elevated">
            <b style={{ color: 'var(--out)' }}>{outCount}</b> areas out
          </span>
          <select value={city} onChange={(e) => onCity(e.target.value)}
            className="rounded-full px-3 py-1 border border-line bg-elevated text-ink">
            <option value="All">All cities</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button onClick={() => setJudge(!judge)}
            className={`rounded-full px-3 py-1 border border-line ${judge ? 'bg-accent text-bg' : 'bg-elevated'}`}>
            Judge Mode
          </button>
          <button onClick={() => setDark(!dark)} className="rounded-full px-3 py-1 border border-line bg-elevated">
            {dark ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <div className="h-[42vh] lg:h-auto lg:flex-1">
          <MapView locs={locs} info={info} sel={sel} onSelect={select} />
        </div>
        {sel && info[sel.id] && (
          <Panel locs={visible} sel={sel} d={info[sel.id]} now={now} judge={judge}
            onSelect={select} add={add} ranking={ranking} />
        )}
      </main>
    </div>
  )
}

function Panel({ locs, sel, d, now, judge, onSelect, add, ranking }) {
  const [msg, setMsg] = useState('')
  const [tab, setTab] = useState('now')
  const m = META[d.status]
  const eps = epsOf(d)
  const st = useMemo(() => stats(eps), [d])
  const isOut = d.status === 'out' || d.status === 'restoring'
  const options = locs.some((l) => l.id === sel.id) ? locs : [sel, ...locs]

  const sub = {
    ok: 'No active outage reports here.',
    unconfirmed: `${d.pending} of 3 reports. Turns red when 3 neighbours report within 15 min.`,
    out: `${d.confirms} neighbours confirmed. Out for ${d.since ? fmtDur(now - d.since) : '-'} so far.`,
    restoring: `${d.restores} of 2 restore confirmations. Out for ${d.since ? fmtDur(now - d.since) : '-'}.`,
    stale: 'Old outage reports expired with no activity for 6 hours.',
  }[d.status]

  async function send(kind, sim = false) {
    setMsg('')
    const { data, error } = await supabase.from('reports')
      .insert({ locality_id: sel.id, kind, device_id: sim ? 'sim-' + crypto.randomUUID() : deviceId(), is_sim: sim })
      .select().single()
    if (error) setMsg(error.message.includes('duplicate') ? 'You already sent this a moment ago. Wait a few minutes.' : error.message)
    else add(data)
  }

  function share() {
    const link = `${location.origin}/?l=${sel.id}`
    const text = `BijliBoard | ${sel.name}, ${sel.city}: ${m.label.toUpperCase()}` +
      (d.status === 'out' ? ` - ${d.confirms} confirmed, ${fmtDur(now - d.since)} so far` : '') +
      `. Community-reported, not official. ${link}`
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank')
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${location.origin}/?l=${sel.id}`)
      setMsg('Link copied.')
    } catch { setMsg('Could not copy. Copy the address bar instead.') }
  }

  const btn = 'w-full rounded-xl py-3 font-semibold transition active:scale-[.98]'
  const tabBtn = (k) => `flex-1 rounded-lg py-2 text-sm font-semibold ${tab === k ? 'bg-accent text-bg' : 'text-ink2'}`

  return (
    <aside className="lg:w-[26rem] flex-1 lg:flex-none overflow-y-auto border-t lg:border-t-0 lg:border-l border-line bg-surface p-5 space-y-5">
      <div className="flex gap-1 rounded-xl border border-line bg-elevated p-1">
        <button onClick={() => setTab('now')} className={tabBtn('now')}>Status</button>
        <button onClick={() => setTab('rank')} className={tabBtn('rank')}>Most affected</button>
      </div>

      {tab === 'rank' ? (
        <div className="rounded-2xl border border-line p-5">
          <h2 className="font-display font-semibold">Most affected this week</h2>
          <p className="text-xs text-ink2 mb-3">Ranked by number of outages, then total time without power. Includes simulated demo history.</p>
          <ol className="space-y-2">
            {ranking.map((r, i) => (
              <li key={r.loc.id}>
                <button onClick={() => { onSelect(r.loc.id); setTab('now') }}
                  className="w-full flex items-center gap-3 rounded-xl bg-elevated p-3 text-left">
                  <span className="tabular w-6 text-ink2 font-bold">{i + 1}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{r.loc.name}</span>
                    <span className="block text-xs text-ink2">{r.loc.city}</span>
                  </span>
                  {r.out && <span className="h-2.5 w-2.5 rounded-full" style={{ background: 'var(--out)' }} />}
                  <span className="text-right">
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
              <span className="font-display text-2xl font-semibold">{m.label}</span>
            </div>
            <p className="text-sm text-ink2 mt-2">{sub}</p>
            {d.ongoing?.sim > 0 && <p className="text-xs mt-2" style={{ color: 'var(--verify)' }}>Includes {d.ongoing.sim} simulated report(s)</p>}
          </div>

          <div className="space-y-2">
            {!isOut ? (
              <button onClick={() => send('out')} className={btn} style={{ background: 'var(--out)', color: '#fff' }}>
                {d.status === 'unconfirmed' ? 'Me too: light is gone here' : 'Light gone'}
              </button>
            ) : (
              <>
                <button onClick={() => send('restored')} className={btn} style={{ background: 'var(--ok)', color: '#fff' }}>Light is back</button>
                <button onClick={() => send('out')} className={`${btn} border border-line bg-elevated`}>Still out here too</button>
              </>
            )}
            <button onClick={share} className={`${btn} border border-line bg-elevated`}>Share on WhatsApp</button>
            <button onClick={copyLink} className={`${btn} border border-line bg-elevated`}>Copy link to this area</button>
            {msg && <p className="text-sm" style={{ color: 'var(--out)' }}>{msg}</p>}
          </div>

          {judge && (
            <div className="rounded-2xl border border-dashed border-accent p-4 space-y-2">
              <p className="text-sm font-semibold">Judge Mode</p>
              <p className="text-xs text-ink2">Adds one labeled simulated neighbour, so a single person can watch the full cycle.</p>
              <button onClick={() => send(isOut ? 'restored' : 'out', true)} className={`${btn} bg-accent text-bg`}>
                Simulate neighbour: {isOut ? 'light is back' : 'light gone'}
              </button>
            </div>
          )}

          <div className="rounded-2xl border border-line p-5">
            <h2 className="font-display font-semibold mb-3">Last 7 days</h2>
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-xl bg-elevated p-3"><div className="tabular text-2xl font-bold">{st.count}</div><div className="text-xs text-ink2">outages</div></div>
              <div className="rounded-xl bg-elevated p-3"><div className="tabular text-2xl font-bold">{st.avg ? fmtDur(st.avg) : '-'}</div><div className="text-xs text-ink2">average length</div></div>
            </div>
            {st.peak && st.count >= 3 && (
              <p className="text-sm mt-3">Usually loses power around <b>{fmtHour(st.peak[0])} to {fmtHour(st.peak[1])}</b>.</p>
            )}
            <ul className="mt-3 space-y-1 text-sm text-ink2">
              {[...eps].reverse().slice(0, 5).map((e, i) => (
                <li key={i} className="flex justify-between">
                  <span>{new Date(e.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                  <span className="tabular">{e.end ? fmtDur(e.end - e.start) : 'ongoing'}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      <p className="text-xs text-ink2">
        Community-reported, not official utility data. Demo history and Judge Mode reports are simulated and labeled as such.
      </p>
    </aside>
  )
}
