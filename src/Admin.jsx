import { useEffect, useMemo, useState } from 'react'
import { supabase } from './lib/supabase'

const eyebrow = 'text-[11px] uppercase tracking-[0.14em] text-ink2'
const btn = 'rounded-sm px-3 py-2 text-sm font-medium border border-line bg-surface'
const primary = 'w-full rounded-sm py-2.5 text-sm font-medium bg-accent'
const field = 'w-full border border-line bg-surface p-2.5 text-sm text-ink rounded-sm'
const th = 'py-2 pe-3 text-start text-xs font-normal text-ink2'
const kpi = 'border-t border-line pt-3'

export function Admin() {
  const [session, setSession] = useState(null)
  const [ready, setReady] = useState(false)
  const [isAdmin, setIsAdmin] = useState(null)
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const sub = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) { setIsAdmin(null); return }
    supabase.rpc('is_admin').then(({ data, error }) => setIsAdmin(error ? false : !!data))
  }, [session])

  async function login(e) {
    e.preventDefault()
    setErr('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pass })
    if (error) setErr(error.message)
  }

  let body = null
  if (!ready) body = <p className="p-6 text-ink2">Loading...</p>
  else if (!session) {
    body = (
      <form onSubmit={login} className="max-w-sm mx-auto px-5 pt-16 space-y-3">
        <p className={eyebrow}>Admin</p>
        <h2 className="font-display text-3xl">Sign in</h2>
        <input className={field} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className={field} type="password" placeholder="Password" value={pass} onChange={(e) => setPass(e.target.value)} />
        <button className={primary} type="submit">Sign in</button>
        {err && <p className="text-sm" style={{ color: 'var(--out)' }}>{err}</p>}
      </form>
    )
  } else if (isAdmin === null) body = <p className="p-6 text-ink2">Checking access...</p>
  else if (!isAdmin) {
    body = (
      <div className="max-w-sm mx-auto px-5 pt-16 space-y-3">
        <h2 className="font-display text-3xl">Not an admin</h2>
        <p className="text-sm text-ink2">Signed in as {session.user.email}, but this email is not in the admins table (lowercase, exact match).</p>
      </div>
    )
  } else body = <Dash />

  return (
    <div className="h-full overflow-y-auto bg-bg text-ink">
      <header className="flex items-center justify-between px-5 h-14 border-b border-line bg-bg sticky top-0 z-10">
        <h1 className="font-display text-2xl">Bijli<span className="text-ink2">Board</span> <span className="text-ink2 text-base">admin</span></h1>
        <div className="flex gap-2">
          <a href="/" className={btn}>Back to the map</a>
          {session && <button className={btn} onClick={() => supabase.auth.signOut()}>Sign out</button>}
        </div>
      </header>
      {body}
    </div>
  )
}

function Dash() {
  const [reports, setReports] = useState([])
  const [cells, setCells] = useState([])
  const [counts, setCounts] = useState({ all: 0, real: 0 })
  const [realOnly, setRealOnly] = useState(true)
  const [flagOnly, setFlagOnly] = useState(false)
  const [msg, setMsg] = useState('')
  const [f, setF] = useState({ name: '', city: '', lat: '', lng: '' })

  async function load() {
    const since = new Date(Date.now() - 7 * 864e5).toISOString()
    const a = await supabase.from('reports').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(1000)
    const b = await supabase.from('cells').select('*').limit(2000)
    const c1 = await supabase.from('reports').select('*', { count: 'exact', head: true })
    const c2 = await supabase.from('reports').select('*', { count: 'exact', head: true }).eq('is_sim', false)
    setReports(a.data || [])
    setCells(b.data || [])
    setCounts({ all: c1.count || 0, real: c2.count || 0 })
  }
  useEffect(() => { load() }, [])

  const names = useMemo(() => {
    const m = {}
    cells.forEach((c) => { m[c.cell] = c })
    return m
  }, [cells])
  const label = (k) => (names[k] ? names[k].name + (names[k].city ? ', ' + names[k].city : '') : (k || 'unknown'))

  const sus = useMemo(() => {
    const day = Date.now() - 864e5
    const g = {}
    reports.filter((r) => !r.is_sim && +new Date(r.created_at) >= day).forEach((r) => {
      const x = g[r.device_id] || (g[r.device_id] = { id: r.device_id, n: 0, cells: new Set() })
      x.n++
      x.cells.add(r.cell)
    })
    return Object.values(g).filter((x) => x.n >= 8 || x.cells.size >= 3)
  }, [reports])
  const flagged = useMemo(() => new Set(sus.map((x) => x.id)), [sus])

  const d0 = new Date(); d0.setHours(0, 0, 0, 0)
  const realToday = reports.filter((r) => !r.is_sim && +new Date(r.created_at) >= +d0).length
  const rows = reports.filter((r) => (!realOnly || !r.is_sim) && (!flagOnly || flagged.has(r.device_id))).slice(0, 80)
  const areas = [...cells].sort((a, b) => (a.city || '').localeCompare(b.city || '') || a.name.localeCompare(b.name))

  async function delReport(id) {
    const { error } = await supabase.from('reports').delete().eq('id', id)
    if (error) setMsg(error.message)
    else setReports((r) => r.filter((x) => x.id !== id))
  }
  async function delDevice(dev) {
    if (!confirm('Delete ALL reports from this device?')) return
    const { error } = await supabase.from('reports').delete().eq('device_id', dev)
    if (error) setMsg(error.message)
    else { setReports((r) => r.filter((x) => x.device_id !== dev)); setMsg('Device reports deleted.') }
  }
  async function addArea(e) {
    e.preventDefault()
    const lat = parseFloat(f.lat), lng = parseFloat(f.lng)
    if (!f.name.trim() || isNaN(lat) || isNaN(lng)) { setMsg('Name, latitude and longitude are required.'); return }
    const key = Math.floor(lat * 100) + '_' + Math.floor(lng * 100)
    const row = { cell: key, lat: (Math.floor(lat * 100) + 0.5) / 100, lng: (Math.floor(lng * 100) + 0.5) / 100, name: f.name.trim(), city: f.city.trim() }
    const { error } = await supabase.from('cells').upsert(row, { onConflict: 'cell', ignoreDuplicates: true })
    if (error) setMsg(error.message)
    else { setMsg('Area added (or it already existed): ' + key); setF({ name: '', city: '', lat: '', lng: '' }); load() }
  }
  async function renameArea(c) {
    const name = prompt('New name for this area', c.name)
    if (!name || !name.trim()) return
    const a = await supabase.from('cells').update({ name: name.trim() }).eq('cell', c.cell).select()
    if (a.error || !a.data || a.data.length === 0) setMsg((a.error ? a.error.message : 'Not allowed yet.') + ' Run the admin SQL for areas, then try again.')
    else { setMsg('Renamed.'); load() }
  }
  async function delArea(c) {
    if (!confirm('Delete area ' + c.name + ' and all its reports?')) return
    const a = await supabase.from('cells').delete().eq('cell', c.cell).select()
    if (a.error || !a.data || a.data.length === 0) { setMsg((a.error ? a.error.message : 'Not allowed yet.') + ' Run the admin SQL for areas, then try again.'); return }
    await supabase.from('reports').delete().eq('cell', c.cell)
    setMsg('Deleted ' + c.name + '.')
    load()
  }

  return (
    <div className="max-w-4xl mx-auto px-5 pt-8 pb-16">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-4xl">Overview</h2>
        <button onClick={load} className={btn}>Refresh</button>
      </div>
      {msg && <p className="mt-4 text-sm border border-line bg-surface p-3 rounded-sm">{msg}</p>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 mt-6">
        <div className={kpi}><div className={eyebrow}>All reports</div><div className="tabular font-display text-4xl mt-1">{counts.all}</div></div>
        <div className={kpi}><div className={eyebrow}>Real reports</div><div className="tabular font-display text-4xl mt-1">{counts.real}</div></div>
        <div className={kpi}><div className={eyebrow}>Real today</div><div className="tabular font-display text-4xl mt-1">{realToday}</div></div>
        <div className={kpi}><div className={eyebrow}>Areas</div><div className="tabular font-display text-4xl mt-1">{cells.length}</div></div>
      </div>

      <section className="mt-10 border-t border-line pt-4">
        <div className={eyebrow}>Suspicious devices (24h: 8+ reports or 3+ areas)</div>
        {sus.length === 0 && <p className="text-sm text-ink2 mt-3">None right now.</p>}
        {sus.map((x) => (
          <div key={x.id} className="flex items-center justify-between py-3 border-b border-line text-sm">
            <span className="tabular">{String(x.id).slice(0, 8)} <span className="text-ink2">{x.n} reports, {x.cells.size} areas</span></span>
            <button onClick={() => delDevice(x.id)} className="underline" style={{ color: 'var(--out)' }}>Delete all</button>
          </div>
        ))}
      </section>

      <section className="mt-10 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className={eyebrow}>Recent reports</div>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={realOnly} onChange={(e) => setRealOnly(e.target.checked)} /> Real only</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={flagOnly} onChange={(e) => setFlagOnly(e.target.checked)} /> Flagged only</label>
          </div>
        </div>
        <div className="overflow-x-auto mt-3">
          <table className="w-full text-sm min-w-[640px]">
            <thead><tr><th className={th}>Time</th><th className={th}>Area</th><th className={th}>Kind</th><th className={th}>Near</th><th className={th}>Source</th><th className={th}>Device</th><th className={th}></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="py-2 pe-3 whitespace-nowrap">{new Date(r.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
                  <td className="pe-3">{label(r.cell)}</td>
                  <td className="pe-3" style={{ color: r.kind === 'out' ? 'var(--out)' : 'var(--ok)' }}>{r.kind === 'out' ? 'light gone' : 'power back'}</td>
                  <td className="pe-3">{r.near ? 'near' : 'far'}</td>
                  <td className="pe-3">{r.is_sim ? 'demo' : 'real'}</td>
                  <td className="pe-3 tabular text-ink2">{String(r.device_id).slice(0, 6)}{flagged.has(r.device_id) ? ' (flagged)' : ''}</td>
                  <td><button onClick={() => delReport(r.id)} className="underline text-ink2">Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="text-sm text-ink2 mt-3">No reports match.</p>}
        </div>
      </section>

      <section className="mt-10 border-t border-line pt-4">
        <div className={eyebrow}>Areas</div>
        <form onSubmit={addArea} className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3">
          <input className={field} placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input className={field} placeholder="City" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
          <input className={field} placeholder="Latitude" value={f.lat} onChange={(e) => setF({ ...f, lat: e.target.value })} />
          <input className={field} placeholder="Longitude" value={f.lng} onChange={(e) => setF({ ...f, lng: e.target.value })} />
          <button className={primary} type="submit">Add area</button>
        </form>
        <div className="max-h-96 overflow-y-auto mt-4">
          {areas.map((c) => (
            <div key={c.cell} className="flex items-center justify-between py-2.5 border-t border-line text-sm">
              <span>{c.name} <span className="text-ink2">{c.city}</span></span>
              <span className="flex gap-4">
                <button onClick={() => renameArea(c)} className="underline text-ink2">Rename</button>
                <button onClick={() => delArea(c)} className="underline" style={{ color: 'var(--out)' }}>Delete</button>
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export default Admin
