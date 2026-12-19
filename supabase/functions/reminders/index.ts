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

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-key') !== Deno.env.get('CRON_KEY')) return new Response('forbidden', { status: 403 })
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
