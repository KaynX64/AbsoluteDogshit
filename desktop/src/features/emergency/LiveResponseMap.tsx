import { useEffect, useRef, useState } from 'react';
import { circle, divIcon, geoJSON, map, marker, type Circle, type LatLngTuple, type Map as LeafletMap, type Marker, type PathOptions } from 'leaflet';
import type { GeoJsonObject } from 'geojson';
import 'leaflet/dist/leaflet.css';
import { EMERGENCY_RESPONSE_MAP_LABEL } from '../../app/consoleNavigation';
import { API_BASE_URL } from '../../config/api';
import Icon from '../../shared/ui/Icon';
import { useResponderAccess } from './ResponderAccess';
import { responseMapPosition, type ResponseMapTarget } from './responseMapNavigation';
import basemap from './lingayen-basemap.geo.json';
import './live-response-map.css';

const campusCenter: LatLngTuple = [16.0307, 120.2291];
const campusZoom = 16;
const basemapStyles: Record<string, PathOptions> = {
  grounds: { color: '#b1be99', fillColor: '#d9e3c0', fillOpacity: .9, weight: 1 },
  water: { color: '#83b9cd', fillColor: '#a8cfe1', fillOpacity: .95, weight: 2 },
  building: { color: '#a99e8d', fillColor: '#cfc3b2', fillOpacity: .88, weight: 1 },
  path: { color: '#ae9d84', weight: 1.2, dashArray: '2 3' },
  road: { color: '#fffdf7', weight: 3 },
  mainRoad: { color: '#edc988', weight: 5 },
};

type Incident = {
  id: number;
  latitude: number | string | null;
  longitude: number | string | null;
  address: string | null;
  status: 'triggered' | 'acknowledged' | 'dispatched';
};
type Responder = {
  id: number;
  alertId: number;
  name: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  updatedAt: number;
};
type Snapshot = { incidents: Incident[]; responders: Responder[]; asOf: number };
type MapPoint = {
  key: string;
  kind: 'sos' | 'responder';
  name: string;
  detail: string;
  position: LatLngTuple | null;
  accuracy?: number;
  stale?: boolean;
};

function statusLabel(status: Incident['status']) {
  return { triggered: 'Triggered', acknowledged: 'Acknowledged', dispatched: 'Dispatched' }[status];
}

export default function LiveResponseMap({ target }: { target: ResponseMapTarget | null }) {
  const { canViewLiveMap } = useResponderAccess();
  return canViewLiveMap
    ? <AuthorizedMap target={target} />
    : <section className="live-response" data-workspace-view><h1>{EMERGENCY_RESPONSE_MAP_LABEL}</h1><p>Map access requires a current staff responder appointment.</p></section>;
}

function AuthorizedMap({ target }: { target: ResponseMapTarget | null }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<'loading' | 'live' | 'unavailable' | 'denied'>('loading');
  const [selected, setSelected] = useState<string | null>(null);
  const mapRoot = useRef<HTMLDivElement>(null);
  const leaflet = useRef<LeafletMap | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const accuracyCircle = useRef<Circle | null>(null);
  const focusedTarget = useRef<ResponseMapTarget | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('valetudo_token');
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/emergency/live-response`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setSnapshot(null);
          setStatus('denied');
          return;
        }
        if (!response.ok) throw new Error('Snapshot unavailable');
        const data: Snapshot = await response.json();
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setStatus('live');
      } catch {
        if (controller.signal.aborted) return;
        setSnapshot(null);
        setStatus('unavailable');
      }
      timer = setTimeout(() => { void refresh(); }, 4000);
    }
    void refresh();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    const root = mapRoot.current;
    if (!root) return;
    const campusMap = map(root, { minZoom: 13, maxZoom: 20, preferCanvas: true, attributionControl: false })
      .setView(campusCenter, campusZoom);
    leaflet.current = campusMap;
    geoJSON(basemap as GeoJsonObject, {
      style: feature => ({ ...basemapStyles[feature?.properties?.kind], interactive: false }),
      onEachFeature(feature, layer) {
        if (feature.properties?.kind !== 'grounds' || feature.properties?.name !== 'Pangasinan State University') return;
        const label = document.createElement('span');
        label.textContent = 'Pangasinan State University';
        layer.bindTooltip(label, { permanent: true, direction: 'center', className: 'live-response__campus-label' });
      },
    }).addTo(campusMap);
    const observer = new ResizeObserver(() => campusMap.invalidateSize({ pan: false }));
    observer.observe(root);
    const currentMarkers = markers.current;
    return () => {
      observer.disconnect();
      currentMarkers.clear();
      accuracyCircle.current = null;
      leaflet.current = null;
      campusMap.remove();
    };
  }, []);

  const incidents: MapPoint[] = (snapshot?.incidents ?? []).map(incident => ({
    key: `sos-${incident.id}`, kind: 'sos', name: `SOS #${incident.id}`,
    detail: [statusLabel(incident.status), incident.address].filter(Boolean).join(' · '),
    position: responseMapPosition(incident.latitude, incident.longitude),
  }));
  const responders: MapPoint[] = snapshot?.responders.map(responder => {
    const age = Math.max(0, Math.floor((snapshot.asOf - responder.updatedAt) / 1000));
    const seen = age < 5 ? 'Just updated' : `Last seen ${age}s ago`;
    return {
      key: `responder-${responder.id}`, kind: 'responder',
      name: responder.name || `Responder #${responder.id}`,
      detail: `SOS #${responder.alertId} · ±${Math.max(1, Math.round(responder.accuracy))} m · ${seen}`,
      position: [responder.latitude, responder.longitude],
      accuracy: responder.accuracy, stale: age >= 15,
    };
  }) ?? [];
  const targetKey = target ? `sos-${target.alertId}` : null;
  const recorded: MapPoint | null = snapshot && target?.recordedPosition && !incidents.some(point => point.key === targetKey)
    ? { key: `sos-${target.alertId}`, kind: 'sos', name: `SOS #${target.alertId}`, detail: 'Reported location', position: target.recordedPosition }
    : null;
  const points = recorded ? [...incidents, ...responders, recorded] : [...incidents, ...responders];

  useEffect(() => {
    const campusMap = leaflet.current;
    if (!campusMap) return;
    if (target && focusedTarget.current !== target) {
      const requested = points.find(point => point.key === targetKey);
      if (requested?.position) {
        focusedTarget.current = target;
        setSelected(requested.key);
        campusMap.setView(requested.position, Math.max(17, campusMap.getZoom()), { animate: false });
      }
    }
    const visible = new Set<string>();
    for (const point of points) {
      if (!point.position) continue;
      visible.add(point.key);
      let pin = markers.current.get(point.key);
      if (!pin) {
        pin = marker(point.position, {
          alt: point.name, title: point.name,
          icon: divIcon({
            className: `live-response-pin live-response-pin--${point.kind}`,
            iconSize: [24, 24],
            html: point.kind === 'sos' ? '!' : '●',
          }),
        }).addTo(campusMap).on('click', () => setSelected(point.key));
        markers.current.set(point.key, pin);
      } else {
        pin.setLatLng(point.position);
      }
      const element = pin.getElement();
      element?.setAttribute('aria-label', point.name);
      element?.classList.toggle('is-stale', Boolean(point.stale));
      element?.classList.toggle('is-selected', point.key === selected);
    }
    for (const [key, pin] of markers.current) {
      if (visible.has(key)) continue;
      pin.remove();
      markers.current.delete(key);
    }
    accuracyCircle.current?.remove();
    accuracyCircle.current = null;
    const focus = points.find(point => point.key === selected);
    if (focus?.position && focus.accuracy != null) {
      accuracyCircle.current = circle(focus.position, {
        radius: focus.accuracy, color: '#226d80', fillOpacity: .12, weight: 1, interactive: false,
      }).addTo(campusMap);
    }
  }, [points, selected, target, targetKey]);

  function select(point: MapPoint) {
    setSelected(point.key);
    const campusMap = leaflet.current;
    if (point.position && campusMap) campusMap.setView(point.position, Math.max(17, campusMap.getZoom()));
  }

  function renderPoint(point: MapPoint) {
    return (
      <li key={point.key}>
        <button type="button" className="live-response__entry" aria-pressed={point.key === selected}
          disabled={!point.position} onClick={() => select(point)}>
          <span className={`live-response__symbol live-response__symbol--${point.kind}${point.stale ? ' is-stale' : ''}`} aria-hidden="true">
            <Icon name={point.kind === 'sos' ? 'emergency' : 'my_location'} size={18} />
          </span>
          <span><strong>{point.name}</strong><small>{point.detail}{!point.position && ' · Location unavailable'}</small></span>
        </button>
      </li>
    );
  }

  const statusText = {
    loading: 'Connecting…', live: 'Live updates', unavailable: 'Updates unavailable. Retrying…', denied: 'Map access ended',
  }[status];
  return (
    <section className="live-response" data-workspace-view>
      <header className="live-response__head">
        <div><h1>{EMERGENCY_RESPONSE_MAP_LABEL}</h1><p>PSU Lingayen campus</p></div>
        <span className={`live-response__status${status === 'live' ? ' is-live' : ''}`} role="status">{statusText}</span>
      </header>
      <div className="live-response__body">
        <div className="live-response__map-frame">
          <div ref={mapRoot} className="live-response__map" role="region" aria-label="Map of active SOS incidents and sharing responders" />
          <button className="live-response__reset" type="button" onClick={() => {
            leaflet.current?.setView(campusCenter, campusZoom);
            setSelected(null);
          }}>Campus view</button>
          <a className="live-response__attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>
        </div>
        <aside className="live-response__roster" aria-label="Map locations">
          {recorded && <section>
            <h2>Past incident</h2>
            <ul>{renderPoint(recorded)}</ul>
          </section>}
          <section>
            <h2>Active SOS <span>{incidents.length}</span></h2>
            {incidents.length ? <ul>{incidents.map(renderPoint)}</ul> : <p>{snapshot ? 'No active SOS incidents.' : 'No data available.'}</p>}
          </section>
          <section>
            <h2>Sharing responders <span>{responders.length}</span></h2>
            {responders.length ? <ul>{responders.map(renderPoint)}</ul> : <p>{snapshot ? 'Nobody is sharing a location.' : 'No data available.'}</p>}
          </section>
        </aside>
      </div>
    </section>
  );
}
