// Fat Mama delivers only within 5 km of the Lipa City store
// (Villa Lourdes, Purok 4, Mataas Na Lupa, Lipa City, Batangas).
export const STORE = { lat: 13.9397, lng: 121.1474, name: 'Fat Mama – Lipa City' };
export const DELIVERY_RADIUS_KM = 5;

export function distanceKm(lat, lng) {
    if (lat == null || lng == null || Number.isNaN(Number(lat)) || Number.isNaN(Number(lng))) return null;
    const R = 6371;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(Number(lat) - STORE.lat);
    const dLng = toRad(Number(lng) - STORE.lng);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(STORE.lat)) * Math.cos(toRad(Number(lat))) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

export function isInDeliveryZone(lat, lng) {
    const d = distanceKm(lat, lng);
    return d != null && d <= DELIVERY_RADIUS_KM;
}

// Returns an error message, or '' when the pinned spot can be delivered to.
export function deliveryZoneError(lat, lng) {
    const d = distanceKm(lat, lng);
    if (d == null) return 'Please pin your delivery location on the map.';
    if (d > DELIVERY_RADIUS_KM) return `This address is ${d.toFixed(1)} km away. We only deliver within ${DELIVERY_RADIUS_KM} km of our Lipa City store.`;
    return '';
}

// Bounding box around the delivery circle (for biasing address search): "left,top,right,bottom"
export function zoneViewbox() {
    const dLat = DELIVERY_RADIUS_KM / 111;
    const dLng = DELIVERY_RADIUS_KM / (111 * Math.cos((STORE.lat * Math.PI) / 180));
    return `${STORE.lng - dLng},${STORE.lat + dLat},${STORE.lng + dLng},${STORE.lat - dLat}`;
}
