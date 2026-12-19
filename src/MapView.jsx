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

export default function MapView({ locs, info, sel, onSelect }) {
  const start = sel ? [Number(sel.lat), Number(sel.lng)] : [30.4, 69.3]
  return (
    <MapContainer center={start} zoom={sel ? 13 : 5} className="h-full w-full" scrollWheelZoom>
      <TileLayer
        attribution='&copy; OpenStreetMap contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Fly sel={sel} />
      {locs.map((l) => {
        const st = info[l.id]?.status || 'ok'
        const color = META[st]?.color || '#888'
        const isSel = sel?.id === l.id
        const live = st === 'out' || st === 'unconfirmed' || st === 'restoring'
        return (
          <CircleMarker
            key={`${l.id}-${isSel}`}
            center={[Number(l.lat), Number(l.lng)]}
            radius={isSel ? 15 : 11}
            pathOptions={{ color, fillColor: color, fillOpacity: 0.85, weight: isSel ? 5 : 3, className: live ? 'pulse-dot' : '' }}
            eventHandlers={{ click: () => onSelect(l.id) }}
          >
            <Tooltip permanent={isSel} direction="top" offset={[0, -8]}>{l.name}</Tooltip>
          </CircleMarker>
        )
      })}
    </MapContainer>
  )
}
