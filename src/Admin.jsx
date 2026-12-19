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

      <ProviderAdmin />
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

const ORGS = ['IESCO', 'K-Electric', 'LESCO', 'Other']
const PCITIES = ['Islamabad', 'Rawalpindi', 'Karachi', 'Lahore']
const KIND_LABEL = { repair: 'Transformer / repair work', loadshed: 'Load shedding', other: 'Other notice' }
const pad2 = (n) => String(n).padStart(2, '0')
const localIn = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
const pkt2 = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
const durTxt = (a, b) => {
  const m = Math.round((b - a) / 60000)
  if (m < 60) return m + ' min'
  const h = Math.floor(m / 60)
  return h + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '')
}

function ProviderAdmin() {
  const [rows, setRows] = useState([])
  const [msg, setMsg] = useState('')
  async function load() {
    const a = await supabase.from('providers').select('id,org,name,city,email,status,created_at').order('created_at', { ascending: false }).limit(50)
    setRows(a.data || [])
  }
  useEffect(() => { load() }, [])
  async function setStatus(id, status) {
    const a = await supabase.from('providers').update({ status: status }).eq('id', id).select('id')
    if (a.error || !a.data || a.data.length === 0) setMsg((a.error ? a.error.message : 'Not allowed.') + ' Run the v4 providers SQL first.')
    else { setMsg(''); load() }
  }
  const pend = rows.filter((r) => r.status === 'pending').length
  return (
    <section className="mt-6 border-t border-line pt-4">
      <div className={eyebrow}>Electricity providers ({pend} waiting for approval)</div>
      {msg && <p className="mt-3 text-sm border border-line bg-surface p-3 rounded-sm">{msg}</p>}
      {rows.length === 0 && <p className="text-sm text-ink2 mt-3">No registrations yet.</p>}
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 border-b border-line text-sm">
          <span>{r.org} <span className="text-ink2">{r.name} / {r.city} / {r.email}</span></span>
          <span className="flex items-center gap-3">
            <span className="text-ink2">{r.status}</span>
            {r.status !== 'approved' && <button onClick={() => setStatus(r.id, 'approved')} className="underline" style={{ color: 'var(--ok)' }}>Approve</button>}
            {r.status === 'approved' && <button onClick={() => setStatus(r.id, 'suspended')} className="underline" style={{ color: 'var(--out)' }}>Suspend</button>}
            {r.status === 'pending' && <button onClick={() => setStatus(r.id, 'rejected')} className="underline text-ink2">Reject</button>}
          </span>
        </div>
      ))}
    </section>
  )
}

export function Provider() {
  const [mode, setMode] = useState('login')
  const [auth, setAuth] = useState(() => { try { return JSON.parse(sessionStorage.getItem('bb-prov') || 'null') } catch (e) { return null } })
  const [f, setF] = useState({ org: 'IESCO', name: '', city: 'Islamabad', email: '', code: '' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!auth) return
    supabase.rpc('provider_login', { p_email: auth.email, p_code: auth.code }).then(({ data }) => {
      if (data) { const a = { email: auth.email, code: auth.code, info: data }; sessionStorage.setItem('bb-prov', JSON.stringify(a)); setAuth(a) }
    })
  }, [])

  async function register(e) {
    e.preventDefault(); setMsg('')
    if (!f.name.trim() || f.email.indexOf('@') < 2 || f.code.length < 6) { setMsg('Fill every field. The passcode needs 6 or more characters.'); return }
    setBusy(true)
    const { error } = await supabase.rpc('register_provider', { p_org: f.org, p_name: f.name.trim(), p_city: f.city, p_email: f.email.trim().toLowerCase(), p_code: f.code })
    setBusy(false)
    if (error) setMsg(error.message)
    else setMsg('Submitted. BijliBoard will verify your organisation. After approval, sign in here and post notices.')
  }
  async function login(e) {
    e.preventDefault(); setMsg(''); setBusy(true)
    const em = f.email.trim().toLowerCase()
    const { data, error } = await supabase.rpc('provider_login', { p_email: em, p_code: f.code })
    setBusy(false)
    if (error || !data) { setMsg('Wrong email or passcode.'); return }
    const a = { email: em, code: f.code, info: data }
    sessionStorage.setItem('bb-prov', JSON.stringify(a))
    setAuth(a)
  }
  function logout() { sessionStorage.removeItem('bb-prov'); setAuth(null); setMsg('') }

  let body
  if (!auth) {
    body = (
      <div className="space-y-4">
        <p className={eyebrow}>For electricity companies</p>
        <h2 className="font-display text-3xl">{mode === 'login' ? 'Provider sign in' : 'Register your company'}</h2>
        <p className="text-sm text-ink2">Pilot for Islamabad and Rawalpindi. Registered and approved companies can post transformer repairs, load shedding times and other notices. People in the area get them on the map, by email and as phone alerts.</p>
        <form onSubmit={mode === 'login' ? login : register} className="space-y-3">
          {mode === 'register' && (
            <>
              <select className={field} value={f.org} onChange={(e) => setF({ ...f, org: e.target.value })}>{ORGS.map((o) => <option key={o}>{o}</option>)}</select>
              <input className={field} placeholder="Office or contact name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
              <select className={field} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })}>{PCITIES.map((o) => <option key={o}>{o}</option>)}</select>
            </>
          )}
          <input className={field} type="email" placeholder="Official email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <input className={field} type="password" placeholder="Passcode (6+ characters)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
          <button className={primary} type="submit" disabled={busy}>{busy ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Send for approval'}</button>
        </form>
        {msg && <p className="text-sm border border-line bg-surface p-3 rounded-sm">{msg}</p>}
        <button className="text-sm underline text-ink2" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setMsg('') }}>
          {mode === 'login' ? 'New here? Register your company' : 'Already registered? Sign in'}
        </button>
      </div>
    )
  } else if (auth.info.status !== 'approved') {
    body = (
      <div className="space-y-3">
        <h2 className="font-display text-3xl">Waiting for approval</h2>
        <p className="text-sm text-ink2">{auth.info.org} ({auth.info.city}) is registered with status: {auth.info.status}. BijliBoard admins verify every provider before notices go public.</p>
      </div>
    )
  } else body = <PostForm auth={auth} />

  return (
    <div className="h-full overflow-y-auto bg-bg text-ink">
      <header className="flex items-center justify-between px-5 h-14 border-b border-line bg-bg sticky top-0 z-10">
        <h1 className="font-display text-2xl">Bijli<span className="text-ink2">Board</span> <span className="text-ink2 text-base">providers</span></h1>
        <div className="flex gap-2">
          <a href="/" className={btn}>Back to the map</a>
          {auth && <button className={btn} onClick={logout}>Sign out</button>}
        </div>
      </header>
      <div className="max-w-xl mx-auto px-5 pt-8 pb-16">{body}</div>
    </div>
  )
}

function PostForm({ auth }) {
  const info = auth.info
  const [cells, setCells] = useState([])
  const [mine, setMine] = useState([])
  const [kind, setKind] = useState('repair')
  const [wide, setWide] = useState(true)
  const [pick, setPick] = useState([])
  const [areaTxt, setAreaTxt] = useState('')
  const [start, setStart] = useState(localIn(new Date()))
  const [end, setEnd] = useState(localIn(new Date(Date.now() + 2 * 3600e3)))
  const [text, setText] = useState('')
  const [edited, setEdited] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  async function loadMine() {
    const a = await supabase.from('notices').select('*').eq('provider_id', info.id).order('created_at', { ascending: false }).limit(8)
    setMine(a.data || [])
  }
  useEffect(() => {
    supabase.from('cells').select('*').ilike('city', '%' + info.city + '%').order('name').limit(500).then((r) => setCells(r.data || []))
    loadMine()
  }, [])

  const autoLabel = wide ? info.city + ' (all areas)' : cells.filter((c) => pick.indexOf(c.cell) >= 0).map((c) => c.name).join(', ')
  const label = areaTxt.trim() || autoLabel || info.city
  const a0 = new Date(start), b0 = new Date(end)
  const valid = !isNaN(a0) && !isNaN(b0) && b0 > a0
  const autoText = () => {
    if (!valid) return ''
    const s = pkt2(a0), e2 = pkt2(b0), d = durTxt(a0, b0)
    if (kind === 'repair') return 'A transformer fault / repair work is affecting ' + label + '. Our team is working on it. Expected restoration: ' + e2 + ' (about ' + d + '). We sincerely apologise for the inconvenience.'
    if (kind === 'loadshed') return 'Scheduled load shedding in ' + label + ' from ' + s + ' to ' + e2 + ' (' + d + '). We apologise for the inconvenience.'
    return 'Notice for ' + label + ' from ' + s + ' to ' + e2 + '. We apologise for the inconvenience.'
  }
  useEffect(() => { if (!edited) setText(autoText()) }, [kind, start, end, wide, pick, areaTxt, cells])

  async function post(e) {
    e.preventDefault(); setMsg('')
    if (!valid) { setMsg('The end time must be after the start time.'); return }
    if (!wide && pick.length === 0) { setMsg('Pick at least one area, or choose the whole city.'); return }
    if (text.trim().length < 10) { setMsg('Write a message of at least 10 characters.'); return }
    setBusy(true)
    const { error } = await supabase.rpc('post_notice', {
      p_email: auth.email, p_code: auth.code, p_kind: kind, p_cells: wide ? [] : pick,
      p_area: label, p_message: text.trim(), p_start: a0.toISOString(), p_end: b0.toISOString(),
    })
    setBusy(false)
    if (error) { setMsg(error.message); return }
    setMsg('Published. People in this area see it now. Emails and phone alerts go out within about a minute.')
    setEdited(false)
    loadMine()
  }
  async function cancel(id) {
    await supabase.rpc('cancel_notice', { p_email: auth.email, p_code: auth.code, p_id: id })
    loadMine()
  }
  const toggle = (k) => setPick((p) => (p.indexOf(k) >= 0 ? p.filter((x) => x !== k) : p.concat([k])))

  return (
    <div className="space-y-5">
      <div>
        <p className={eyebrow}>{info.org} / {info.city}</p>
        <h2 className="font-display text-3xl mt-1">Post a notice</h2>
      </div>
      <form onSubmit={post} className="space-y-3">
        <select className={field} value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.keys(KIND_LABEL).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={wide} onChange={(e) => setWide(e.target.checked)} /> Whole city ({info.city})</label>
        {!wide && (
          <div className="max-h-48 overflow-y-auto border border-line bg-surface rounded-sm p-3 space-y-1.5">
            {cells.length === 0 && <p className="text-xs text-ink2">No areas found for this city yet.</p>}
            {cells.map((c) => (
              <label key={c.cell} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pick.indexOf(c.cell) >= 0} onChange={() => toggle(c.cell)} /> {c.name}</label>
            ))}
          </div>
        )}
        <input className={field} placeholder="Area names shown to the public (optional)" value={areaTxt} onChange={(e) => setAreaTxt(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-ink2">Starts<input type="datetime-local" className={field} value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label className="text-xs text-ink2">Expected end<input type="datetime-local" className={field} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        </div>
        <textarea className={field} rows={5} value={text} onChange={(e) => { setText(e.target.value); setEdited(true) }} />
        <button type="button" className="text-xs underline text-ink2" onClick={() => { setEdited(false); setText(autoText()) }}>Reset to the template message</button>
        <button className={primary} type="submit" disabled={busy}>{busy ? 'Publishing...' : 'Publish notice and alert people'}</button>
      </form>
      {msg && <p className="text-sm border border-line bg-surface p-3 rounded-sm">{msg}</p>}
      <div>
        <div className={eyebrow}>Your recent notices</div>
        {mine.length === 0 && <p className="text-sm text-ink2 mt-3">Nothing posted yet.</p>}
        {mine.map((n) => {
          const live = !n.cancelled && new Date(n.ends_at) > new Date()
          return (
            <div key={n.id} className="py-3 border-b border-line text-sm">
              <div className="flex justify-between gap-3">
                <span className="font-medium">{KIND_LABEL[n.kind]} / {n.area_label}</span>
                <span className="text-ink2 shrink-0">{n.cancelled ? 'cancelled' : live ? 'live' : 'ended'}</span>
              </div>
              <p className="text-xs text-ink2 mt-1">{pkt2(n.starts_at)} to {pkt2(n.ends_at)}</p>
              {live && <button onClick={() => cancel(n.id)} className="text-xs underline mt-1" style={{ color: 'var(--out)' }}>Cancel this notice</button>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
