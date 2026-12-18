import { useEffect } from 'react'
import { MapContainer, TileLayer, CircleMarker, Tooltip, useMap } from 'react-leaflet'
import { META } from './lib/status'

function Fly({ sel }) {
  const map = useMap()
  useEffect(() => {
    if (sel) map.flyTo([sel.lat, sel.lng], Math.max(map.getZoom(), 10), { duration: 0.8 })
  }, [sel?.id])
  return null
}

export default function MapView({ locs, info, sel, onSelect }) {
  return (
    <MapContainer center={[30.4, 69.3]} zoom={5} className="h-full w-full">
      <TileLayer
        attribution='&copy; OpenStreetMap contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Fly sel={sel} />
      {locs.map((l) => {
        const s = info[l.id]?.status || 'ok'
        const hex = META[s].hex
        const active = sel?.id === l.id
        return (
          <CircleMarker
            key={l.id}
            center={[l.lat, l.lng]}
            radius={s === 'out' ? 17 : 13}
            pathOptions={{ color: active ? '#202D32' : hex, weight: active ? 3 : 2, fillColor: hex, fillOpacity: 0.65 }}
            eventHandlers={{ click: () => onSelect(l.id) }}
          >
            <Tooltip>{l.name}: {META[s].label}</Tooltip>
          </CircleMarker>
        )
      })}
    </MapContainer>
  )
}
