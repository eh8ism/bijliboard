$f = "src\App.jsx"
$s = Get-Content $f -Raw

$s = $s.Replace("useState(() => localStorage.getItem('bb-lang') || (navigator.language || '').startsWith('ur') ? 'ur' : 'en')", "useState(() => localStorage.getItem('bb-lang2') || ((navigator.language || '').toLowerCase().startsWith('ur') ? 'ur' : 'en'))")
$s = $s.Replace("localStorage.setItem('bb-lang', lang)", "localStorage.setItem('bb-lang2', lang)")
$s = $s.Replace("const [dark, setDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches)", "const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)")

if (-not $s.Contains("mq.addEventListener")) {
  $s = $s.Replace("  const t = T[lang]`n", "  const t = T[lang]`n  useEffect(() => {`n    const mq = matchMedia('(prefers-color-scheme: dark)')`n    const on = (e) => setDark(e.matches)`n    mq.addEventListener('change', on)`n    return () => mq.removeEventListener('change', on)`n  }, [])`n")
}

$s = [regex]::Replace($s, '(?s)\s*<button onClick=\{\(\) => setDark\(!dark\)\}.*?</button>', '')
Set-Content $f $s -Encoding utf8 -NoNewline

$a = $s.Contains('bb-lang2')
$b = -not $s.Contains('setDark(!dark)')
$c = $s.Contains('mq.addEventListener')
Write-Host "lang fixed: $a | theme button gone: $b | system theme listener: $c" -ForegroundColor Cyan
if (-not ($a -and $b -and $c)) { Write-Host "A patch did not apply. Paste me this line." -ForegroundColor Red; exit 1 }

npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "BUILD FAILED. Paste the error above to me." -ForegroundColor Red; exit 1 }

git add .
git commit -m "Fix language default bug, follow system theme, remove theme button"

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
