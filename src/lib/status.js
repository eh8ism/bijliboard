export const WINDOW = 15 * 60e3
export const NEED_OUT = 3
export const NEED_RESTORE = 2
export const FADE = 45 * 60e3
export const EXPIRE = 3 * 3600e3
export const FAR_W = 0.34
const EPS = 1e-9
const wt = (r) => (r.near === false ? FAR_W : 1)
const sum = (xs) => xs.reduce((a, b) => a + b, 0)

export const META = {
  ok: { label: 'Power on', color: 'var(--ok)', hex: '#3E7658', hexD: '#6FB08A' },
  unconfirmed: { label: 'Unverified report', color: 'var(--verify)', hex: '#9A6B1F', hexD: '#D1A04D' },
  out: { label: 'Light gone', color: 'var(--out)', hex: '#B3433A', hexD: '#D9776D' },
  restoring: { label: 'Restoring (verifying)', color: 'var(--verify)', hex: '#9A6B1F', hexD: '#D1A04D' },
  fading: { label: 'Maybe restored?', color: 'var(--verify)', hex: '#9A6B1F', hexD: '#D1A04D' },
  stale: { label: 'No recent reports', color: 'var(--unconf)', hex: '#7C817E', hexD: '#8E9591' },
}

export function analyse(reports, now = Date.now()) {
  const evs = reports
    .map((r) => ({ ...r, t: +new Date(r.created_at) }))
    .sort((a, b) => a.t - b.t)
  let state = 'ok', since = null, last = 0, cur = null
  let pend = [], outDev = new Set(), restDev = new Map()
  const episodes = []

  for (const r of evs) {
    const w = wt(r)
    if (r.kind !== 'out' && state !== 'out') { pend = pend.filter((p) => p.d !== r.device_id); continue }
    if (r.kind === 'out') {
      if (state === 'out') {
        outDev.add(r.device_id); last = r.t
        restDev = new Map()
        if (r.is_sim) cur.sim++
        continue
      }
      pend = pend.filter((p) => r.t - p.t <= WINDOW && p.d !== r.device_id)
      pend.push({ d: r.device_id, t: r.t, s: r.is_sim, w })
      if (sum(pend.map((p) => p.w)) >= NEED_OUT - EPS) {
        state = 'out'; since = pend[0].t; last = r.t
        outDev = new Set(pend.map((p) => p.d)); restDev = new Map()
        cur = { start: since, end: null, sim: pend.filter((p) => p.s).length }
        pend = []
      }
    } else if (state === 'out') {
      restDev.set(r.device_id, Math.max(restDev.get(r.device_id) || 0, w)); last = r.t
      if (sum([...restDev.values()]) >= NEED_RESTORE - EPS) {
        cur.end = r.t; episodes.push(cur); cur = null
        state = 'ok'; since = r.t; outDev = new Set(); restDev = new Map()
      }
    }
  }

  const livePend = pend.filter((p) => now - p.t <= WINDOW)
  const score = sum(livePend.map((p) => p.w))
  const restoreScore = sum([...restDev.values()])
  let status
  if (state === 'out') {
    const age = now - last
    status = age > EXPIRE ? 'stale' : age > FADE ? 'fading' : restDev.size > 0 ? 'restoring' : 'out'
  } else {
    status = livePend.length ? 'unconfirmed' : 'ok'
  }
  return {
    status, since,
    confirms: outDev.size, restores: Math.floor(restoreScore + EPS), restoreScore,
    pending: livePend.length, score,
    episodes, ongoing: state === 'out' && status !== 'stale' ? cur : null,
  }
}

export function stats(eps) {
  const done = eps.filter((e) => e.end)
  const avg = done.length ? done.reduce((s, e) => s + (e.end - e.start), 0) / done.length : 0
  const hrs = Array(24).fill(0)
  eps.forEach((e) => hrs[new Date(e.start).getHours()]++)
  let best = 0, bi = 0
  for (let h = 0; h < 24; h++) {
    const c = hrs[h] + hrs[(h + 1) % 24]
    if (c > best) { best = c; bi = h }
  }
  return { count: eps.length, avg, peak: best > 0 ? [bi, (bi + 2) % 24] : null }
}

export const fmtDur = (ms, lang = 'en') => {
  const m = Math.max(1, Math.round(ms / 60000))
  if (lang === 'ur') {
    if (m < 60) return m + ' منٹ'
    const h = Math.floor(m / 60), r = m % 60
    return r ? h + ' گھنٹے ' + r + ' منٹ' : h + ' گھنٹے'
  }
  return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'
}

export const fmtHour = (h, lang = 'en') => {
  if (lang === 'ur') {
    const part = h < 12 ? 'صبح' : h < 16 ? 'دوپہر' : h < 20 ? 'شام' : 'رات'
    return (h % 12 || 12) + ' ' + part
  }
  return (h % 12 || 12) + ' ' + (h < 12 ? 'AM' : 'PM')
}

export const fmtAgo = (ms, lang = 'en') => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return lang === 'ur' ? 'ابھی' : 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return lang === 'ur' ? m + ' منٹ پہلے' : m + ' min ago'
  const h = Math.round(m / 60)
  if (h < 24) return lang === 'ur' ? h + ' گھنٹے پہلے' : h + ' h ago'
  const d = Math.round(h / 24)
  return lang === 'ur' ? d + ' دن پہلے' : d + ' d ago'
}

export const UR_AREA = {
  'Attock City': 'اٹک شہر', 'Madina Town': 'مدینہ ٹاؤن', 'Blue Area': 'بلیو ایریا',
  'E-11': 'ای-11', 'F-10': 'ایف-10', 'F-6': 'ایف-6', 'F-7': 'ایف-7', 'G-9': 'جی-9', 'G-11': 'جی-11', 'I-8': 'آئی-8',
  'DHA Phase 6': 'ڈی ایچ اے فیز 6', 'Gulshan-e-Iqbal': 'گلشنِ اقبال', 'Johar Town': 'جوہر ٹاؤن', 'Model Town': 'ماڈل ٹاؤن',
  'Multan Cantt': 'ملتان چھاؤنی', 'Hayatabad': 'حیات آباد', 'Satellite Town': 'سیٹلائٹ ٹاؤن',
  'Adiala Road': 'اڈیالہ روڈ', 'Chaklala': 'چکلالہ', 'Committee Chowk': 'کمیٹی چوک', 'Raja Bazaar': 'راجہ بازار',
  'Saddar': 'صدر', 'Westridge': 'ویسٹ رج',
}
export const UR_CITY = {
  Attock: 'اٹک', Faisalabad: 'فیصل آباد', Islamabad: 'اسلام آباد', Karachi: 'کراچی', Lahore: 'لاہور',
  Multan: 'ملتان', Peshawar: 'پشاور', Quetta: 'کوئٹہ', Rawalpindi: 'راولپنڈی',
}
export const pn = (name, lang) => {
  if (lang !== 'ur' || !name) return name
  if (UR_AREA[name]) return UR_AREA[name]
  if (name.indexOf('Area ') === 0) return 'علاقہ ' + name.slice(5)
  return name
}
export const cn = (city, lang) => (lang === 'ur' && UR_CITY[city] ? UR_CITY[city] : city)