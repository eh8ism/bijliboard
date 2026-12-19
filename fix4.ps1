$app = "src\App.jsx"
$sf  = "src\lib\status.js"
$s  = Get-Content $app -Raw
$st = Get-Content $sf -Raw

if (-not $s.Contains('undo_report') -or -not $st.Contains('FADE')) {
  Write-Host "The Trust v2 update (undo, auto-fade, location) is not on disk yet. Run that earlier big paste first, then run this one." -ForegroundColor Red
  exit 1
}

# ---------- status.js: a restore from the same device cancels its own pending report ----------
if (-not $st.Contains('cancels its own pending')) {
  $st = $st.Replace("const w = wt(r)", "const w = wt(r)`n    if (r.kind !== 'out' && state !== 'out') { pend = pend.filter((p) => p.d !== r.device_id); continue } // restore cancels its own pending report")
}
if (-not $st.Contains('cancels its own pending')) { Write-Host "status.js patch did not apply. Paste me this line." -ForegroundColor Red; exit 1 }
Set-Content $sf $st -Encoding utf8 -NoNewline

# ---------- App.jsx ----------
if (-not $s.Contains('const iOut')) {
  $s = $s.Replace("const [judge, setJudge] = useState(false)", "const [judge, setJudge] = useState(false)`n  const [myId, setMyId] = useState('')`n  useEffect(() => { sha(secret()).then(setMyId) }, [])")
  $s = $s.Replace("add={add} remove={remove} ranking={ranking}", "add={add} remove={remove} reports={reports} myId={myId} ranking={ranking}")
  $s = $s.Replace("onSelect, add, remove, ranking, t, lang, toTop, labelOf })", "onSelect, add, remove, ranking, t, lang, toTop, labelOf, reports, myId })")

  $mine = @"
  const mine = myId ? reports.filter((r) => r.locality_id === sel.id && r.device_id === myId).reduce((a, r) => (!a || new Date(r.created_at) > new Date(a.created_at) ? r : a), null) : null
  const mineT = mine ? +new Date(mine.created_at) : 0
  const inEp = !!(isOut && d.since && mineT >= d.since)
  const iOut = !!mine && mine.kind === 'out' && (d.status === 'unconfirmed' ? now - mineT <= 15 * 60e3 : inEp)
  const iBack = !!mine && mine.kind === 'restored' && inEp
"@
  $s = $s.Replace("const fading = d.status === 'fading'", "const fading = d.status === 'fading'`n" + $mine.TrimEnd())

  $newBlock = @"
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
        
"@
  $pat = '(?s)\{!isOut \? \(.*?\)\}\s*(?=\{toast &&)'
  $nb = $newBlock
  $s = [regex]::Replace($s, $pat, [System.Text.RegularExpressions.MatchEvaluator]{ param($m) $nb })

  $script:k = 0
  $s = [regex]::Replace($s, "fadeNo: '[^']*',", [System.Text.RegularExpressions.MatchEvaluator]{
    param($m)
    $script:k++
    if ($script:k -eq 1) {
      $m.Value + " youReported: 'You reported light gone. Tap this green button when power comes back.', youBack: 'You confirmed power is back. Waiting for a neighbour to confirm too.',"
    } else {
      $m.Value + " youReported: 'آپ نے بجلی جانے کی رپورٹ دی ہے۔ بجلی آنے پر یہ سبز بٹن دبائیں۔', youBack: 'آپ نے بحالی کی تصدیق کر دی ہے۔ ایک اور پڑوسی کی تصدیق کا انتظار ہے۔',"
    }
  })
}

$ok = $s.Contains('const iOut') -and $s.Contains('{iOut ? (') -and $s.Contains('myId={myId}') -and $s.Contains('sha(secret()).then(setMyId)') -and ($s.Split('youReported').Count -ge 4)
Write-Host "patched OK: $ok" -ForegroundColor Cyan
if (-not $ok) { Write-Host "A patch did not apply. Paste me this line." -ForegroundColor Red; exit 1 }
Set-Content $app $s -Encoding utf8 -NoNewline

# ---------- SQL (safe to run twice) ----------
New-Item -ItemType Directory -Force supabase | Out-Null
@"
alter table reports add column if not exists near boolean not null default true;

create or replace function undo_report(p_id text, p_secret text) returns boolean
language plpgsql security definer set search_path = public as `$`$
declare n int;
begin
  delete from reports
   where id::text = p_id
     and created_at > now() - interval '2 minutes'
     and device_id = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex');
  get diagnostics n = row_count;
  return n > 0;
end `$`$;

revoke all on function undo_report(text, text) from public;
grant execute on function undo_report(text, text) to anon, authenticated;

select 'ok' as done;
"@ | Set-Content supabase\v2_trust.sql -Encoding utf8

Get-Content supabase\v2_trust.sql -Raw | Set-Clipboard
Start-Process "https://supabase.com/dashboard/project/incinbcjhoyjesuhjmyx/sql/new"
Write-Host ""
Write-Host "STEP 1: SQL is on your clipboard and Supabase is opening. Ctrl+V in the SQL Editor, click Run, wait for ok." -ForegroundColor Green
Write-Host "        (If you already ran it before, running it again is safe.)" -ForegroundColor Green
Read-Host "STEP 2: Press Enter here AFTER the SQL says ok"

npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "BUILD FAILED. Paste the error above to me." -ForegroundColor Red; exit 1 }

git add .
git commit -m "My-report-aware buttons: Light gone turns into green Light is back; restore cancels own pending report"

function Retry($label, [scriptblock]$cmd) {
  for ($i = 1; $i -le 6; $i++) {
    Write-Host "$label attempt $i of 6..." -ForegroundColor Cyan
    & $cmd
    if ($LASTEXITCODE -eq 0) { return $true }
    Start-Sleep -Seconds 5
  }
  return $false
}
$pushed = Retry 'git push' { git push }
$deployed = Retry 'vercel --prod' { vercel --prod }
if ($deployed) { Start-Process "https://bijliboard.vercel.app" } else { Write-Host "Deploy failed. Run: vercel --prod" -ForegroundColor Red }
if (-not $pushed) { Write-Host "Push failed. Run: git push" -ForegroundColor Yellow }
Remove-Item $PSCommandPath -ErrorAction SilentlyContinue
