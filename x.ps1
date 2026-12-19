$ErrorActionPreference = "Stop"
Set-Location E:\Dev\bijliboard

function Retry($sb) {
  for ($i = 1; $i -le 6; $i++) {
    try { & $sb; if ($LASTEXITCODE -eq 0 -or $null -eq $LASTEXITCODE) { return } } catch { }
    Write-Host "retry $i..." -ForegroundColor Yellow
    Start-Sleep -Seconds 5
  }
  Write-Host "FAILED after 6 attempts" -ForegroundColor Red
  exit 1
}

Retry { npm install @fontsource-variable/fraunces }

$main = Get-Content src\main.jsx -Raw
if (-not $main.Contains("@fontsource-variable/fraunces")) {
  $main = "import '@fontsource-variable/fraunces'`n" + $main
  Set-Content -Path src\main.jsx -Value $main -Encoding utf8
}
if (-not (Get-Content src\main.jsx -Raw).Contains("fraunces")) { Write-Host "main.jsx patch failed" -ForegroundColor Red; exit 1 }

$css = Get-Content src\index.css -Raw
$css = [regex]::Replace($css, "(?s)/\* ==BB-MINIMAL-START== \*/.*?/\* ==BB-MINIMAL-END== \*/", "")

$block = @"

/* ==BB-MINIMAL-START== */
:root {
  --bg: #EFEDE6; --bg2: #E7E4DB; --surface: #F8F7F3; --elevated: #FFFFFF;
  --text: #17191A; --text2: #5E6360; --border: #D4D1C7;
  --accent: #17191A; --on-accent: #F4F2EC;
  --ok: #3E7658; --out: #B3433A; --verify: #9A6B1F; --unconf: #7C817E;
  --on-status: #FFFFFF;
}
:root[data-theme="dark"] {
  --bg: #101211; --bg2: #151816; --surface: #171A19; --elevated: #1E2220;
  --text: #E8E6DF; --text2: #9DA39F; --border: #2B302D;
  --accent: #E8E6DF; --on-accent: #101211;
  --ok: #6FB08A; --out: #D9776D; --verify: #D1A04D; --unconf: #8E9591;
  --on-status: #101211;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #101211; --bg2: #151816; --surface: #171A19; --elevated: #1E2220;
    --text: #E8E6DF; --text2: #9DA39F; --border: #2B302D;
    --accent: #E8E6DF; --on-accent: #101211;
    --ok: #6FB08A; --out: #D9776D; --verify: #D1A04D; --unconf: #8E9591;
    --on-status: #101211;
  }
}

body { background: var(--bg) !important; background-image: none !important; }
body::before, body::after { display: none !important; }

h1, h2, h3, .font-display {
  font-family: "Fraunces Variable", Georgia, serif !important;
  font-weight: 400 !important;
  letter-spacing: -0.015em;
}
html[lang="ur"] h1, html[lang="ur"] h2, html[lang="ur"] h3, html[lang="ur"] .font-display {
  font-family: "Noto Naskh Arabic", serif !important;
  letter-spacing: 0;
}
.tabular { font-family: "Inter Variable", sans-serif !important; font-variant-numeric: tabular-nums; font-weight: 500; }

[class*="shadow"] { box-shadow: none !important; }
.rounded-3xl, .rounded-2xl, .rounded-xl, [class*="rounded-["] { border-radius: 4px !important; }
.rounded-lg, .rounded-md { border-radius: 3px !important; }
button, input, select { border-radius: 3px !important; }
button:hover, [role="button"]:hover, a:hover { transform: none !important; filter: none !important; box-shadow: none !important; }

.bg-accent { background: var(--accent) !important; color: var(--on-accent) !important; }
.bg-out, .bg-ok, .bg-verify { color: var(--on-status) !important; }
button { font-weight: 500; letter-spacing: 0.01em; }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }

.leaflet-container { background: var(--bg2) !important; }
.leaflet-tile-pane { filter: grayscale(1) contrast(0.92) brightness(1.04); }
:root[data-theme="dark"] .leaflet-tile-pane { filter: grayscale(1) invert(1) contrast(0.85) brightness(0.8); }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) .leaflet-tile-pane { filter: grayscale(1) invert(1) contrast(0.85) brightness(0.8); }
}
.leaflet-control-zoom a { background: var(--surface) !important; color: var(--text) !important; border-color: var(--border) !important; }
.leaflet-control-attribution { background: var(--surface) !important; color: var(--text2) !important; }
.leaflet-tooltip { background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: 3px; box-shadow: none; }
/* ==BB-MINIMAL-END== */
"@

Set-Content -Path src\index.css -Value ($css.TrimEnd() + "`n" + $block) -Encoding utf8
if (-not (Get-Content src\index.css -Raw).Contains("BB-MINIMAL-START")) { Write-Host "css patch failed" -ForegroundColor Red; exit 1 }

Write-Host "building..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "BUILD FAILED - paste the error to Claude" -ForegroundColor Red; exit 1 }

git add .
git commit -m "minimal paper-and-ink redesign: new palette, serif headings, flat style, quiet map"
Retry { git push }
Retry { vercel --prod }

Write-Host "DONE - open https://bijliboard.vercel.app in a private window" -ForegroundColor Green
Remove-Item $PSCommandPath -Force
