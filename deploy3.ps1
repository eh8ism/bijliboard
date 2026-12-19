Get-Content supabase\v2_trust.sql -Raw | Set-Clipboard
Start-Process "https://supabase.com/dashboard/project/incinbcjhoyjesuhjmyx/sql/new"
Write-Host ""
Write-Host "STEP 1: The SQL is on your clipboard and Supabase is opening." -ForegroundColor Green
Write-Host "        Press Ctrl+V in the SQL Editor, click Run, wait for 'ok'." -ForegroundColor Green
Read-Host "STEP 2: Press Enter here AFTER the SQL says ok"

npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "BUILD FAILED. Paste the error above to me." -ForegroundColor Red; exit 1 }

git add .
git commit -m "Trust v2: auto-fade, undo, location-weighted reports"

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
