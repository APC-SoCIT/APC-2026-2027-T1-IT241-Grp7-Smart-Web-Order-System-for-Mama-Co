import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin, Search, LocateFixed, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { STORE, DELIVERY_RADIUS_KM, distanceKm, zoneViewbox } from '../../lib/deliveryZone';

// Free map + geocoding: OpenStreetMap tiles and Nominatim (no API key).
// Nominatim asks for light use: we search only on Enter / button (no search-as-you-type)
// and reverse-geocode once after the pin stops moving.
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const DEFAULT_CENTER = [STORE.lat, STORE.lng]; // Fat Mama, Lipa City

const makePin = (color) => L.divIcon({
    className: '',
    html: '<div style="width:32px;height:32px;margin:-32px 0 0 -16px;position:relative"><div style="position:absolute;inset:0;background:' + color + ';border:3px solid #fff;border-radius:50% 50% 50% 0;transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,.4)"></div><div style="position:absolute;left:11px;top:9px;width:10px;height:10px;background:#fff;border-radius:50%"></div></div>',
    iconSize: [0, 0],
});
const pinIcon = makePin('#D4A843');
const pinIconOut = makePin('#DC2626');
const storeIcon = L.divIcon({
    className: '',
    html: '<div style="width:26px;height:26px;margin:-13px 0 0 -13px;background:#2C5F4F;border:3px solid #fff;border-radius:50%;box-shadow:0 1px 4px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;font-size:13px">🧁</div>',
    iconSize: [0, 0],
});
const zoneFields = (la, ln) => {
    const d = distanceKm(la, ln);
    return { distanceKm: d, inZone: d != null && d <= DELIVERY_RADIUS_KM };
};

function toFields(result) {
    const a = result.address || {};
    const street = [a.house_number, a.road].filter(Boolean).join(' ');
    const area = a.suburb || a.neighbourhood || a.quarter || a.village || a.city_district || '';
    const address = [street, area].filter(Boolean).join(', ') || (result.display_name || '').split(',').slice(0, 2).join(',').trim();
    return {
        address,
        city: a.city || a.town || a.municipality || a.county || '',
        province: a.state || a.region || a.province || '',
        zipCode: a.postcode || '',
        lat: Number(result.lat),
        lng: Number(result.lon),
    };
}

/**
 * Grab / foodpanda style address picker.
 * onPick({ address, city, province, zipCode, lat, lng }) fires whenever the pin settles.
 */
export default function AddressPicker({ lat, lng, onPick }) {
    const mapEl = useRef(null);
    const map = useRef(null);
    const marker = useRef(null);
    const timer = useRef(null);
    const onPickRef = useRef(onPick);
    onPickRef.current = onPick;
    const [query, setQuery] = useState('');
    const [busy, setBusy] = useState(false);
    const [results, setResults] = useState([]);
    const [label, setLabel] = useState('');
    const [pos, setPos] = useState(lat && lng ? { lat, lng } : null);
    const dist = pos ? distanceKm(pos.lat, pos.lng) : null;
    const inZone = dist != null && dist <= DELIVERY_RADIUS_KM;

    // Moves the pin, recolors it and warns when it lands outside the 5 km delivery circle.
    const placePin = (la, ln) => {
        const d = distanceKm(la, ln);
        const out = d != null && d > DELIVERY_RADIUS_KM;
        marker.current.setLatLng([la, ln]);
        marker.current.setIcon(out ? pinIconOut : pinIcon);
        setPos({ lat: la, lng: ln });
        if (out) toast.warning(`That spot is ${d.toFixed(1)} km away. We only deliver within ${DELIVERY_RADIUS_KM} km of Fat Mama Lipa.`, { id: 'zone-warning' });
    };

    const reverse = async (la, ln) => {
        setBusy(true);
        try {
            const r = await fetch(`${NOMINATIM}/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${la}&lon=${ln}`, { headers: { 'Accept-Language': 'en' } });
            if (!r.ok) throw new Error(`Geocoding failed (${r.status})`);
            const data = await r.json();
            if (data && !data.error) {
                const fields = { ...toFields(data), lat: la, lng: ln, ...zoneFields(la, ln) };
                setLabel(data.display_name || '');
                onPickRef.current(fields);
            } else {
                onPickRef.current({ lat: la, lng: ln, ...zoneFields(la, ln) });
                toast.info('Pin set. Please type the street address below.');
            }
        } catch {
            onPickRef.current({ lat: la, lng: ln, ...zoneFields(la, ln) });
            toast.warning('Could not look up the address. Please type it below.');
        } finally {
            setBusy(false);
        }
    };

    const movePin = (la, ln, zoom) => {
        placePin(la, ln);
        map.current.setView([la, ln], zoom ?? map.current.getZoom());
        clearTimeout(timer.current);
        timer.current = setTimeout(() => reverse(la, ln), 500);
    };

    useEffect(() => {
        const start = lat && lng ? [lat, lng] : DEFAULT_CENTER;
        // On phones, one-finger swipes should scroll the page, not pan the map (tap still places the pin; pinch zooms).
        map.current = L.map(mapEl.current, { zoomControl: true, zoomSnap: 0.5, dragging: !L.Browser.mobile }).setView(start, lat && lng ? 17 : 12);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap contributors',
        }).addTo(map.current);
        // 5 km delivery area around the store
        const zone = L.circle(DEFAULT_CENTER, { radius: DELIVERY_RADIUS_KM * 1000, color: '#2C5F4F', weight: 2, fillColor: '#D4A843', fillOpacity: 0.18, interactive: false }).addTo(map.current);
        L.marker(DEFAULT_CENTER, { icon: storeIcon, keyboard: false }).bindTooltip(`${STORE.name} · delivers within ${DELIVERY_RADIUS_KM} km`).addTo(map.current);
        const fitZone = () => { if (map.current && !(lat && lng)) map.current.fitBounds(zone.getBounds(), { padding: [4, 4] }); };
        fitZone();
        const startOut = lat && lng && distanceKm(lat, lng) > DELIVERY_RADIUS_KM;
        marker.current = L.marker(start, { draggable: true, icon: startOut ? pinIconOut : pinIcon }).addTo(map.current);
        marker.current.on('dragend', () => {
            const p = marker.current.getLatLng();
            movePin(p.lat, p.lng);
        });
        map.current.on('click', (e) => movePin(e.latlng.lat, e.latlng.lng));
        setTimeout(() => { if (!map.current) return; map.current.invalidateSize(); fitZone(); }, 200);
        return () => { clearTimeout(timer.current); map.current.remove(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Follow lat/lng changes from the page (e.g. a saved address picked from a list).
    useEffect(() => {
        if (!map.current || !marker.current || !(lat && lng)) return;
        const cur = marker.current.getLatLng();
        if (Math.abs(cur.lat - lat) < 1e-7 && Math.abs(cur.lng - lng) < 1e-7) return;
        const out = distanceKm(lat, lng) > DELIVERY_RADIUS_KM;
        marker.current.setLatLng([lat, lng]);
        marker.current.setIcon(out ? pinIconOut : pinIcon);
        map.current.setView([lat, lng], 16);
        setPos({ lat, lng });
    }, [lat, lng]);

    const search = async () => {
        const q = query.trim();
        if (!q) return;
        setBusy(true);
        try {
            const r = await fetch(`${NOMINATIM}/search?format=jsonv2&addressdetails=1&countrycodes=ph&limit=5&viewbox=${zoneViewbox()}&bounded=1&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'en' } });
            if (!r.ok) throw new Error(`Search failed (${r.status})`);
            const data = await r.json();
            setResults(Array.isArray(data) ? data : []);
            if (!Array.isArray(data) || !data.length) toast.info(`No match within our ${DELIVERY_RADIUS_KM} km delivery area. Try a landmark or barangay in Lipa, or drop the pin on the map.`);
        } catch {
            toast.error('Search failed. Check your connection or drop the pin on the map.');
        } finally {
            setBusy(false);
        }
    };

    const choose = (res) => {
        setResults([]);
        setQuery('');
        const fields = toFields(res);
        setLabel(res.display_name || '');
        placePin(fields.lat, fields.lng);
        map.current.setView([fields.lat, fields.lng], 17);
        onPickRef.current({ ...fields, ...zoneFields(fields.lat, fields.lng) });
    };

    const locate = () => {
        if (!navigator.geolocation) return toast.error('Your browser does not support location.');
        setBusy(true);
        navigator.geolocation.getCurrentPosition(
            (pos) => { setBusy(false); movePin(pos.coords.latitude, pos.coords.longitude, 17); },
            () => { setBusy(false); toast.error('Could not get your location. Allow location access or search instead.'); },
            { enableHighAccuracy: true, timeout: 10000 },
        );
    };

    return (<div className="space-y-3">
      <div className="flex gap-2 min-w-0">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"/>
          <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} placeholder="Search street, barangay or landmark in Lipa" className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#2C5F4F] text-sm"/>
        </div>
        <button type="button" onClick={search} disabled={busy} className="px-3 sm:px-4 py-2 bg-[#2C5F4F] hover:bg-[#1F4437] text-white rounded-md text-sm font-medium disabled:opacity-50">Search</button>
        <button type="button" onClick={locate} disabled={busy} title="Use my current location" aria-label="Use my current location" className="px-3 py-2.5 border border-[#2C5F4F] text-[#2C5F4F] hover:bg-emerald-50 rounded-md disabled:opacity-50"><LocateFixed className="w-4 h-4"/></button>
      </div>

      {results.length > 0 && (<ul className="border border-gray-200 rounded-md divide-y bg-white shadow-sm max-h-48 overflow-auto">
          {results.map((r) => (<li key={r.place_id}><button type="button" onClick={() => choose(r)} className="w-full text-left px-3 py-2 text-sm hover:bg-amber-50 flex gap-2"><MapPin className="w-4 h-4 text-[#D4A843] shrink-0 mt-0.5"/><span>{r.display_name}</span></button></li>))}
        </ul>)}

      <div className="relative rounded-lg overflow-hidden border border-gray-200">
        <div ref={mapEl} className="h-[220px] sm:h-[280px] w-full" style={{ zIndex: 0 }}/>
        {busy && (<div className="absolute top-2 right-2 bg-white/90 rounded-full px-3 py-1 text-xs flex items-center gap-1 shadow z-[500]"><Loader2 className="w-3 h-3 animate-spin"/> Finding address…</div>)}
      </div>
      {pos && dist != null && (inZone
            ? (<p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2 flex gap-2"><CheckCircle2 className="w-4 h-4 shrink-0"/>Within our delivery area ({dist.toFixed(1)} km from Fat Mama).</p>)
            : (<p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0"/>This spot is {dist.toFixed(1)} km from Fat Mama. We only deliver within {DELIVERY_RADIUS_KM} km of our Lipa City store. Please choose a location inside the circle.</p>))}
      <p className="text-xs text-gray-500">We deliver within the shaded {DELIVERY_RADIUS_KM} km circle around Fat Mama, Lipa City. Drag the pin or tap the map to set your exact delivery spot<span className="sm:hidden"> (pinch to zoom)</span>. The address below fills in automatically, and you can still edit it.</p>
      {label && (<p className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-md px-3 py-2 flex gap-2"><MapPin className="w-4 h-4 text-[#D4A843] shrink-0"/>{label}</p>)}
    </div>);
}
