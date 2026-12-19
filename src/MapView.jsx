import { useEffect } from 'react'
import { MapContainer, TileLayer, CircleMarker, Tooltip, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { META } from './lib/status'

function Fly({ sel }) {
  const map = useMap()
  useEffect(() => {
    if (sel) map.flyTo([Number(sel.lat), Number(sel.lng)], 13, { duration: 1.1 })
  }, [sel?.id])
  return null
}

export default function MapView({ locs, info, sel, onSelect, dark }) {
  const start = sel ? [Number(sel.lat), Number(sel.lng)] : [30.4, 69.3]
  return (
    <MapContainer center={start} zoom={sel ? 13 : 5} className="h-full w-full" scrollWheelZoom>
      <TileLayer
        attribution="&copy; OpenStreetMap contributors"
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Fly sel={sel} />
      {locs.map((l) => {
        const st = info[l.id] ? info[l.id].status : 'ok'
        const m = META[st] || META.ok
        const color = dark ? m.hexD : m.hex
        const isSel = sel && sel.id === l.id
        const live = st === 'out' || st === 'unconfirmed' || st === 'restoring'
        return (
          <CircleMarker
            key={l.id + '-' + isSel + '-' + dark + '-' + st}
            center={[Number(l.lat), Number(l.lng)]}
            radius={isSel ? 14 : 10}
            pathOptions={{ color: color, fillColor: color, fillOpacity: 0.9, weight: isSel ? 4 : 2, className: live ? 'pulse-dot' : '' }}
            eventHandlers={{ click: () => onSelect(l.id) }}
          >
            <Tooltip permanent={isSel} direction="top" offset={[0, -8]}>{l.name}</Tooltip>
          </CircleMarker>
        )
      })}
    </MapContainer>
  )
}
