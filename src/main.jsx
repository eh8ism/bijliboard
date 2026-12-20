import '@fontsource-variable/fraunces'
import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
const Admin = lazy(() => import('./Admin.jsx'))
const Provider = lazy(() => import('./Admin.jsx').then((m) => ({ default: m.Provider })))

function Root() {
  const [h, setH] = useState(location.hash)
  useEffect(() => {
    const f = () => setH(location.hash)
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return h === '#admin' || h === '#provider' ? <Suspense fallback={<p style={{ padding: 24 }}>Loading...</p>}>{h === '#admin' ? <Admin /> : <Provider />}</Suspense> : <App />
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}

createRoot(document.getElementById('root')).render(<StrictMode><Root /></StrictMode>)

