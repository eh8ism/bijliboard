import { useEffect, useMemo, useState } from 'react'
import { supabase } from './lib/supabase'

const short = (s) => (s || '').slice(0, 8)
const ago = (t) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 60000))
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`
}

export default function Admin() {
  const [session, setSession] = useState(undefined)
  const [isAdmin, setIsAdmin] = useState(null)
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [locs, setLocs] = useState([])
  const [reports, setReports] = useState([])
  const [flaggedOnly, setFlaggedOnly] = useState(false)
  const [form, setForm] = useState({ name: '', city: '', lat: '', lng: '' })

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  async function loadAll() {
    const since = new Date(Date.now() - 7 * 864e5).toISOString()
    const [l, r] = await Promise.all([
      supabase.from('localities').select('*').order('name'),
      supabase.from('reports').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(1000),
    ])
    setLocs(l.data || [])
    setReports(r.data || [])
  }

  useEffect(() => {
    if (!session) { setIsAdmin(null); return }
    supabase.from('admins').select('email').then(({ data }) => {
      const ok = !!data?.length
      setIsAdmin(ok)
      if (ok) loadAll()
    })
  }, [session])

  async function login(e) {
    e.preventDefault()
    setErr('')
    const { error } = await supabase.auth.signInWithPassword({ email, password: pass })
    if (error) setErr(error.message)
  }

  const name = useMemo(() => Object.fromEntries(locs.map((l) => [l.id, `${l.name}, ${l.city}`])), [locs])

  const flags = useMemo(() => {
    const day = Date.now() - 864e5
    const by = {}
    reports.filter((r) => !r.is_sim && new Date(r.created_at) > day).forEach((r) => {
      const o = (by[r.device_id] ||= { n: 0, areas: new Set() })
      o.n++; o.areas.add(r.locality_id)
    })
    const out = {}
    Object.entries(by).forEach(([d, o]) => {
      if (o.n >= 8) out[d] = `${o.n} reports in 24h`
      else if (o.areas.size >= 3) out[d] = `${o.areas.size} different areas in 24h`
    })
    return out
  }, [reports])

  const real = reports.filter((r) => !r.is_sim)
  const rows = (flaggedOnly ? reports.filter((r) => flags[r.device_id]) : reports).slice(0, 200)

  async function del(ids) {
    setNote('')
    const { data, error } = await supabase.from('reports').delete().in('id', ids).select('id')
    if (error || !data?.length) setNote('Delete failed: ' + (error?.message || 'not allowed (check admin SQL)'))
    else { setReports((r) => r.filter((x) => !ids.includes(x.id))); setNote(`Deleted ${data.length} report(s).`) }
  }

  async function addLoc(e) {
    e.preventDefault()
    setNote('')
    const row = { name: form.name.trim(), city: form.city.trim(), lat: parseFloat(form.lat), lng: parseFloat(form.lng) }
    if (!row.name || !row.city || isNaN(row.lat) || isNaN(row.lng)) { setNote('Fill all four fields (lat/lng as numbers).'); return }
    const { error } = await supabase.from('localities').insert(row)
    if (error) setNote('Add failed: ' + error.message)
    else { setForm({ name: '', city: '', lat: '', lng: '' }); setNote('Locality added.'); loadAll() }
  }

  const box = 'rounded-2xl border border-line bg-elevated p-5'
  const inp = 'rounded-xl border border-line bg-surface p-3 text-ink w-full'

  let body
  if (session === undefined) body = <p className="text-ink2">Loading...</p>
  else if (!session) body = (
    <form onSubmit={login} className={`${box} max-w-sm mx-auto space-y-3`}>
      <h2 className="font-display text-xl font-semibold">Admin login</h2>
      <input className={inp} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input className={inp} type="password" placeholder="Password" value={pass} onChange={(e) => setPass(e.target.value)} />
      <button className="w-full rounded-xl py-3 font-semibold bg-accent text-bg">Sign in</button>
      {err && <p className="text-sm" style={{ color: 'var(--out)' }}>{err}</p>}
    </form>
  )
  else if (isAdmin === null) body = <p className="text-ink2">Checking access...</p>
  else if (!isAdmin) body = (
    <div className={`${box} max-w-sm mx-auto space-y-3`}>
      <p>This account is not an admin.</p>
      <button onClick={() => supabase.auth.signOut()} className="rounded-xl border border-line px-4 py-2">Sign out</button>
    </div>
  )
  else body = (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
        {[
          ['Reports (7d)', reports.length],
          ['Real', real.length],
          ['Simulated', reports.length - real.length],
          ['Real devices', new Set(real.map((r) => r.device_id)).size],
        ].map(([k, v]) => (
          <div key={k} className={box}><div className="tabular text-3xl font-bold">{v}</div><div className="text-xs text-ink2">{k}</div></div>
        ))}
      </div>

      <div className={box}>
        <h2 className="font-display font-semibold mb-2">Suspicious devices ({Object.keys(flags).length})</h2>
        {Object.keys(flags).length === 0 && <p className="text-sm text-ink2">None flagged right now.</p>}
        <ul className="space-y-2">
          {Object.entries(flags).map(([d, why]) => (
            <li key={d} className="flex items-center justify-between gap-3 text-sm">
              <span><b className="tabular">{short(d)}</b> <span className="text-ink2">{why}</span></span>
              <button className="rounded-lg px-3 py-1 text-white" style={{ background: 'var(--out)' }}
                onClick={() => confirm(`Delete all reports from ${short(d)}?`) && del(reports.filter((r) => r.device_id === d).map((r) => r.id))}>
                Delete all
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className={box}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display font-semibold">Recent reports</h2>
          <label className="text-sm flex items-center gap-2">
            <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} /> Flagged only
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-ink2"><tr><th className="py-1">When</th><th>Area</th><th>Kind</th><th>Device</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="py-2 tabular whitespace-nowrap">{ago(r.created_at)}</td>
                  <td>{name[r.locality_id] || r.locality_id}</td>
                  <td style={{ color: r.kind === 'out' ? 'var(--out)' : 'var(--ok)' }}>{r.kind}</td>
                  <td className="tabular">{r.is_sim ? <span style={{ color: 'var(--verify)' }}>sim</span> : short(r.device_id)}{flags[r.device_id] && ' ⚠'}</td>
                  <td className="text-right"><button className="text-ink2 underline" onClick={() => del([r.id])}>delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <form onSubmit={addLoc} className={`${box} space-y-3`}>
        <h2 className="font-display font-semibold">Add locality</h2>
        <div className="grid grid-cols-2 gap-3">
          <input className={inp} placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className={inp} placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          <input className={inp} placeholder="Latitude" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} />
          <input className={inp} placeholder="Longitude" value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} />
        </div>
        <button className="rounded-xl px-5 py-3 font-semibold bg-accent text-bg">Add</button>
      </form>
      {note && <p className="text-sm">{note}</p>}
    </div>
  )

  return (
    <div className="h-full overflow-y-auto">
      <header className="flex items-center justify-between px-5 py-3 border-b border-line bg-surface">
        <h1 className="font-display text-xl font-bold">Bijli<span className="text-accent">Board</span> admin</h1>
        <div className="flex gap-2 text-sm">
          <a href="#" onClick={() => { location.hash = '' }} className="rounded-full px-3 py-1 border border-line bg-elevated">Back to map</a>
          {session && <button onClick={() => supabase.auth.signOut()} className="rounded-full px-3 py-1 border border-line bg-elevated">Sign out</button>}
        </div>
      </header>
      <div className="p-5 max-w-4xl mx-auto">{body}</div>
    </div>
  )
}
