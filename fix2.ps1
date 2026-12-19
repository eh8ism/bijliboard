$f = "src\App.jsx"
$s = Get-Content $f -Raw

# 1. Space between the two Urdu words in the title
$s2 = [regex]::Replace($s, "(lang === 'ur' \? <>)([^<]+?)(<span className=""text-accent"">)", "`$1`$2{' '}`$3")
if ($s2 -eq $s -and -not $s.Contains("{' '}<span className=""text-accent"">")) {
  Write-Host "Title patch did not apply. Paste me this line." -ForegroundColor Red; exit 1
}
Set-Content $f $s2 -Encoding utf8 -NoNewline

# 2. Keep numbers and units in correct order in RTL
if ((Get-Content src\index.css -Raw) -notmatch 'rtl numbers fix') {
  Add-Content -Path src\index.css -Encoding utf8 -Value @"

/* ---------- rtl numbers fix ---------- */
.tabular { direction: ltr; unicode-bidi: isolate; }
"@
}

npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "BUILD FAILED. Paste the error above to me." -ForegroundColor Red; exit 1 }

git add .
git commit -m "Urdu title spacing, RTL number order"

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
