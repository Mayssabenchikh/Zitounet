/** Emprise WGS84 Tunisie (terrestre, Natural Earth / sources nationales). */
export const TUNISIA_MIN_LATITUDE = 30.23
export const TUNISIA_MAX_LATITUDE = 37.35
export const TUNISIA_MIN_LONGITUDE = 7.48
export const TUNISIA_MAX_LONGITUDE = 11.60

/** Cadre carte Leaflet légèrement élargi pour le pan/zoom. */
export const TUNISIA_MAP_BOUNDS: [[number, number], [number, number]] = [
  [TUNISIA_MIN_LATITUDE - 0.15, TUNISIA_MIN_LONGITUDE - 0.2],
  [TUNISIA_MAX_LATITUDE + 0.15, TUNISIA_MAX_LONGITUDE + 0.2],
]

export function isInTunisia(latitude: number, longitude: number) {
  return Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && latitude >= TUNISIA_MIN_LATITUDE
    && latitude <= TUNISIA_MAX_LATITUDE
    && longitude >= TUNISIA_MIN_LONGITUDE
    && longitude <= TUNISIA_MAX_LONGITUDE
}
