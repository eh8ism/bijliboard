import { useEffect } from 'react'
import { MapContainer, TileLayer, CircleMarker, Rectangle, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { META } from './lib/status'

const boxOf = (key) => {
  const p = key.split('_')
  const x = Number(p[0]), y = Number(p[1])
  return { s: x / 100, w: y / 100, n: (x + 1) / 100, e: (y + 1) / 100, lat: (x + 0.5) / 100, lng: (y + 0.5) / 100 }
}

function Fly({ focus }) {
  const map = useMap()
  useEffect(() => {
    if (focus) map.flyTo([focus.lat, focus.lng], focus.z || 15, { duration: 1.1 })
  }, [focus && focus.n])
  return null
}

function Clicks({ onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) })
  return null
}

export default function MapView({ cells, info, selKey, me, focus, dark, lang, onPick, onSelect }) {
  const box = selKey ? boxOf(selKey) : null
  const selSt = selKey && info[selKey] ? info[selKey].status : 'ok'
  const selM = META[selSt] || META.ok
  const selColor = dark ? selM.hexD : selM.hex
  const ink = dark ? '#E8E6DF' : '#17191A'
  return (
    <MapContainer center={[30.4, 69.3]} zoom={5} className="h-full w-full" scrollWheelZoom>
      <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Fly focus={focus} />
      <Clicks onPick={onPick} />
      {box && (
        <Rectangle
          key={selKey + '-' + selSt + '-' + dark}
          bounds={[[box.s, box.w], [box.n, box.e]]}
          pathOptions={{ color: selColor, weight: 2, fillColor: selColor, fillOpacity: 0.12, interactive: false }}
        />
      )}
      {cells.map((c) => {
        const st = info[c.cell] ? info[c.cell].status : 'ok'
        const m = META[st] || META.ok
        const color = dark ? m.hexD : m.hex
        const isSel = selKey === c.cell
        const live = st === 'out' || st === 'unconfirmed' || st === 'restoring'
        return (
          <CircleMarker
            key={c.cell + '-' + isSel + '-' + dark + '-' + st}
            center={[c.lat, c.lng]}
            radius={isSel ? 12 : st === 'out' ? 12 : 9}
            bubblingMouseEvents={false}
            pathOptions={{ color: color, fillColor: color, fillOpacity: 0.9, weight: isSel ? 4 : 2, className: live ? 'pulse-dot' : '' }}
            eventHandlers={{ click: () => onSelect(c.cell) }}
          >
            <Tooltip permanent={isSel} direction="top" offset={[0, -8]}>{c.name}</Tooltip>
          </CircleMarker>
        )
      })}
      {me && (
        <CircleMarker center={[me.lat, me.lng]} radius={6} bubblingMouseEvents={false}
          pathOptions={{ color: dark ? '#101211' : '#FFFFFF', fillColor: ink, fillOpacity: 1, weight: 3 }}>
          <Tooltip direction="top" offset={[0, -6]}>{lang === 'ur' ? 'آپ' : 'You'}</Tooltip>
        </CircleMarker>
      )}
    </MapContainer>
  )
}
