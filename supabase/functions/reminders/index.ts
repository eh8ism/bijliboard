// @ts-nocheck
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))
webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT'), Deno.env.get('VAPID_PUBLIC_KEY'), Deno.env.get('VAPID_PRIVATE_KEY'))
const SITE = Deno.env.get('SITE_URL') || 'https://bijliboard.vercel.app'
const RESEND = Deno.env.get('RESEND_API_KEY') || ''
const FROM = Deno.env.get('MAIL_FROM') || 'BijliBoard <onboarding@resend.dev>'
const MIN = 60000
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')

const KIND = { repair: 'Transformer / repair work', loadshed: 'Load shedding', other: 'Power notice' }
const pk = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function processNotices() {
  const n = await db.from('notices').select('*').eq('mailed', false).eq('cancelled', false).gt('ends_at', new Date().toISOString()).limit(2)
  let mails = 0, pushes = 0, done = 0
  for (const x of (n.data || [])) {
    const claim = await db.from('notices').update({ mailed: true }).eq('id', x.id).eq('mailed', false).select('id')
    if (!claim.data || claim.data.length === 0) continue
    done++
    let q = db.from('subscribers').select('device_id,email,push,cell,city').limit(3000)
    if (x.cells && x.cells.length) q = q.in('cell', x.cells)
    else q = q.ilike('city', '%' + x.city + '%')
    const s = (await q).data || []
    const kindLabel = KIND[x.kind] || 'Power notice'
    const area = x.area_label || x.city
    const title = x.org + ': ' + kindLabel + ' in ' + area
    const link = SITE + (x.cells && x.cells.length ? '/?c=' + encodeURIComponent(x.cells[0]) : '')
    const body = String(x.message).slice(0, 160)
    for (const r of s) {
      if (!r.push) continue
      try {
        await webpush.sendNotification(r.push, JSON.stringify({ title: title, body: body, url: link, tag: 'bb-n-' + x.id }))
        pushes++
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await db.from('subscribers').update({ push: null }).eq('device_id', r.device_id)
      }
    }
    if (RESEND) {
      const seen = new Set()
      const html = '<div style="font-family:Arial,sans-serif;max-width:520px">'
        + '<p style="color:#777;font-size:12px;margin:0">' + esc(x.org) + ' - notice posted via BijliBoard</p>'
        + '<h2 style="margin:6px 0">' + esc(kindLabel) + '</h2>'
        + '<p><b>Area:</b> ' + esc(area) + '<br><b>From:</b> ' + pk(x.starts_at) + '<br><b>Until:</b> ' + pk(x.ends_at) + '</p>'
        + '<p>' + esc(x.message) + '</p>'
        + '<p><a href="' + link + '">See the live status on BijliBoard</a></p>'
        + '<p style="color:#777;font-size:12px">You get this because you asked BijliBoard for area alerts. The provider is verified by BijliBoard admins. This is not an official utility system.</p></div>'
      for (const r of s) {
        if (!r.email || seen.has(r.email) || seen.size >= 60) continue
        seen.add(r.email)
        try {
          const m = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: FROM, to: [r.email], subject: title, html: html }),
          })
          if (m.ok) mails++
        } catch (e) {}
        await sleep(600)
      }
    }
  }
  return { notices: done, pushes: pushes, mails: mails }
}

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-key') !== Deno.env.get('CRON_KEY')) return new Response('forbidden', { status: 403 })
  if (new URL(req.url).searchParams.get('notices') === '1') {
    const o = await processNotices()
    return new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } })
  }
  const force = new URL(req.url).searchParams.get('force') === '1'
  const now = Date.now()
  const res0 = await db.from('reminders').select('*').eq('done', false).limit(200)
  const rows = res0.data || []
  let sent = 0
  for (const r of rows) {
    const made = +new Date(r.created_at)
    if (r.sent >= 3 || now - made > 12 * 60 * MIN) { await db.from('reminders').update({ done: true }).eq('id', r.id); continue }
    const q = await db.from('reports').select('kind,created_at').eq('device_id', r.device_id).eq('cell', r.cell).order('created_at', { ascending: false }).limit(1)
    const last = q.data && q.data[0]
    if (!last || last.kind !== 'out') { await db.from('reminders').update({ done: true }).eq('id', r.id); continue }
    const refT = r.last_sent ? +new Date(r.last_sent) : Math.max(+new Date(last.created_at), made)
    if (!force && now - refT < (r.sent === 0 ? 30 : 45) * MIN) continue

    const link = SITE + '/?c=' + encodeURIComponent(r.cell) + '&back=1'
    const title = 'Is your power back?'
    const body = (r.area_name || 'Your area') + ': you reported light gone. Tap to confirm if it is back. / کیا بجلی آ گئی؟'
    let ok = false
    let dead = false
    if (r.push) {
      try {
        await webpush.sendNotification(r.push, JSON.stringify({ title: title, body: body, url: link, tag: 'bb-' + r.cell }))
        ok = true
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) { dead = true; await db.from('reminders').update({ push: null }).eq('id', r.id) }
      }
    }
    if (r.email && RESEND) {
      try {
        const m = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: FROM,
            to: [r.email],
            subject: 'Is your power back in ' + (r.area_name || 'your area') + '?',
            html: '<p>You reported a power cut in <b>' + esc(r.area_name) + '</b>.</p><p><a href="' + link + '">Tap here to tell your neighbours if power is back</a></p><p style="color:#777;font-size:12px">You asked BijliBoard for this reminder. Community-reported, not official data.</p>',
          }),
        })
        if (m.ok) ok = true
      } catch (e) {}
    }
    if (!ok) {
      if (dead && !r.email) await db.from('reminders').update({ done: true }).eq('id', r.id)
      continue
    }
    sent++
    await db.from('reminders').update({ sent: r.sent + 1, last_sent: new Date().toISOString(), done: r.sent + 1 >= 3 }).eq('id', r.id)
  }
  return new Response(JSON.stringify({ checked: rows.length, sent: sent }), { headers: { 'Content-Type': 'application/json' } })
})
