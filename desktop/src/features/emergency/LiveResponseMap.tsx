import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { circle, divIcon, geoJSON, map, marker, type Circle, type LatLngTuple, type Map as LeafletMap, type Marker, type PathOptions } from 'leaflet';
import type { GeoJsonObject } from 'geojson';
import 'leaflet/dist/leaflet.css';
import { EMERGENCY_RESPONSE_MAP_LABEL } from '../../app/consoleNavigation';
import { API_BASE_URL } from '../../config/api';
import Icon from '../../shared/ui/Icon';
import GoogleResponseMap, { type MapCamera, type MapPin } from './GoogleResponseMap';
import ResponseMapPreview, { RESPONSE_MAP_PREVIEW_ID, type PreviewBounds, type PreviewField, type PreviewInput } from './ResponseMapPreview';
import { useResponderAccess } from './ResponderAccess';
import { responseMapPosition, type ResponseMapTarget } from './responseMapNavigation';
import basemap from './lingayen-basemap.geo.json';
import './live-response-map.css';

const campusCenter: LatLngTuple = [16.0307, 120.2291];
const campusZoom = 16;
const googleMapsKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim();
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
  patient?: {
    name: string;
    studentNo: string | null;
    bloodType: string | null;
    allergies: string | null;
  };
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
type MapPoint = MapPin & { incidentId: number; name: string; detail: string; fields: PreviewField[] };

function statusLabel(status: Incident['status']) {
  return { triggered: 'Triggered', acknowledged: 'Acknowledged', dispatched: 'Dispatched' }[status];
}

function anchorIsVisible(anchor: PreviewBounds, clip: PreviewBounds) {
  if (anchor.left >= anchor.right || anchor.top >= anchor.bottom) return false;
  const x = (anchor.left + anchor.right) / 2;
  const y = (anchor.top + anchor.bottom) / 2;
  return x >= Math.max(clip.left, 0) && x < Math.min(clip.right, window.innerWidth)
    && y >= Math.max(clip.top, 0) && y < Math.min(clip.bottom, window.innerHeight);
}

type ResponseMapProps = { active: boolean; target: ResponseMapTarget | null };

export default function LiveResponseMap({ active, target }: ResponseMapProps) {
  const { canViewLiveMap } = useResponderAccess();
  return canViewLiveMap
    ? <AuthorizedMap active={active} target={target} />
    : active && <section className="live-response" data-workspace-view><h1>{EMERGENCY_RESPONSE_MAP_LABEL}</h1><p>Map access requires a current staff responder appointment.</p></section>;
}

function AuthorizedMap({ active, target }: ResponseMapProps) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<'loading' | 'live' | 'unavailable' | 'denied'>('loading');
  const [selected, setSelected] = useState<string | null>(null);
  const [focusedIncident, setFocusedIncident] = useState<number | null>(null);
  const [camera, setCamera] = useState<MapCamera | null>(null);
  const [hoveredPreview, setHoveredPreview] = useState<string | null>(null);
  const [focusedPreview, setFocusedPreview] = useState<string | null>(null);
  const previewKey = active ? hoveredPreview ?? focusedPreview : null;
  const hoverOwner = useRef<string | null>(null);
  const previewLeave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const googleAnchor = useRef<{ key: string; bounds: PreviewBounds | null } | null>(null);
  const mapFrame = useRef<HTMLDivElement>(null);
  const roster = useRef<HTMLElement>(null);
  const [googleState, setGoogleState] = useState<'idle' | 'loading' | 'ready' | 'failed'>(active ? 'loading' : 'idle');
  const googleReady = googleState === 'ready' && status !== 'denied';
  const reportGoogleStatus = useCallback((next: 'ready' | 'failed') => {
    setGoogleState(current => current === 'idle' ? current : next);
  }, []);
  const mapRoot = useRef<HTMLDivElement>(null);
  const leaflet = useRef<LeafletMap | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const accuracyCircle = useRef<Circle | null>(null);
  const focusedTarget = useRef<ResponseMapTarget | null>(null);

  const holdPreview = useCallback(() => clearTimeout(previewLeave.current), []);
  const dismissPreview = useCallback(() => {
    holdPreview();
    hoverOwner.current = null;
    setHoveredPreview(null);
    setFocusedPreview(null);
  }, [holdPreview]);
  const reportPreview = useCallback((key: string, input: PreviewInput, visible: boolean) => {
    if (input === 'focus') {
      setFocusedPreview(current => visible ? key : current === key ? null : current);
      return;
    }
    if (visible) {
      holdPreview();
      hoverOwner.current = key;
      setHoveredPreview(key);
    } else if (hoverOwner.current === key) {
      holdPreview();
      // Leave space for the pointer to cross from a pin or row onto the card.
      previewLeave.current = setTimeout(() => {
        hoverOwner.current = null;
        setHoveredPreview(null);
      }, 180);
    }
  }, [holdPreview]);
  const reportGoogleAnchor = useCallback((key: string, bounds: PreviewBounds | null) => {
    googleAnchor.current = { key, bounds };
  }, []);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismissPreview();
    };
    if (active) window.addEventListener('keydown', escape);
    else dismissPreview();
    return () => {
      holdPreview();
      window.removeEventListener('keydown', escape);
    };
  }, [active, dismissPreview, holdPreview]);

  useEffect(() => {
    if (!active) {
      setSnapshot(null);
      setStatus(current => current === 'denied' ? current : 'loading');
      return;
    }
    setGoogleState(current => current === 'failed' ? 'loading' : current);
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
          setGoogleState('idle');
          return;
        }
        if (!response.ok) throw new Error('Snapshot unavailable');
        const data: Snapshot = await response.json();
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setStatus('live');
        setGoogleState(current => current === 'idle' ? 'loading' : current);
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
  }, [active]);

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

  const incidents = useMemo<MapPoint[]>(() => {
    const counts = new Map<number, number>();
    for (const responder of snapshot?.responders ?? []) {
      counts.set(responder.alertId, (counts.get(responder.alertId) ?? 0) + 1);
    }
    return (snapshot?.incidents ?? []).map(incident => {
      const label = statusLabel(incident.status);
      const address = incident.address?.trim();
      const position = responseMapPosition(incident.latitude, incident.longitude);
      const { patient } = incident;
      const studentNo = patient?.studentNo?.trim();
      return {
        key: `sos-${incident.id}`, incidentId: incident.id, kind: 'sos', name: `SOS #${incident.id}`,
        detail: [label, address].filter(Boolean).join(' · '),
        position,
        fields: [
          ...(patient ? [
            { label: 'Patient name', value: patient.name.trim() || 'Not recorded' },
            ...(studentNo ? [{ label: 'Student number', value: studentNo }] : []),
            { label: 'Blood type', value: patient.bloodType?.trim() || 'Not recorded', sectionStart: true },
            { label: 'Allergies', value: patient.allergies?.trim() || 'Not recorded' },
          ] : [{ label: 'Patient details', value: 'Unavailable from server' }]),
          {
            label: 'Coordinates', sectionStart: true,
            value: position ? position.map(coordinate => coordinate.toFixed(6)).join(', ') : 'Unavailable',
          },
          ...(address ? [{ label: 'Reported location', value: address }] : []),
          { label: 'Status', value: label, sectionStart: true },
          { label: 'Sharing responders', value: String(counts.get(incident.id) ?? 0) },
        ],
      };
    });
  }, [snapshot]);
  const responders = useMemo<MapPoint[]>(() => snapshot?.responders.map(responder => {
    const age = Math.max(0, Math.floor((snapshot.asOf - responder.updatedAt) / 1000));
    const lastUpdate = age < 5 ? 'Just updated' : `${age}s ago`;
    const accuracy = `±${Math.max(1, Math.round(responder.accuracy))} m`;
    return {
      key: `responder-${responder.id}`, incidentId: responder.alertId, kind: 'responder',
      name: responder.name || `Responder #${responder.id}`,
      detail: `SOS #${responder.alertId} · ${accuracy} · ${age < 5 ? lastUpdate : `Last seen ${lastUpdate}`}`,
      position: [responder.latitude, responder.longitude],
      accuracy: responder.accuracy, stale: age >= 15,
      fields: [
        { label: 'Incident', value: `SOS #${responder.alertId}` },
        { label: 'GPS accuracy', value: accuracy },
        { label: 'Last update', value: lastUpdate },
      ],
    };
  }) ?? [], [snapshot]);
  const targetKey = target ? `sos-${target.alertId}` : null;
  const recorded = useMemo<MapPoint | null>(() => snapshot && target?.recordedPosition && !incidents.some(point => point.key === targetKey)
    ? {
        key: `sos-${target.alertId}`, incidentId: target.alertId, kind: 'sos', name: `SOS #${target.alertId}`,
        detail: 'Reported location', position: target.recordedPosition, fields: [{ label: 'Status', value: 'Closed incident' }],
      }
    : null, [incidents, snapshot, target, targetKey]);
  const focused = incidents.find(point => point.incidentId === focusedIncident);
  const visibleResponders = useMemo(() => focused
    ? responders.filter(point => point.incidentId === focused.incidentId)
    : responders, [focused, responders]);
  const points = useMemo(() => !active ? [] : focused
    ? [focused, ...visibleResponders]
    : [...incidents, ...visibleResponders, ...(recorded ? [recorded] : [])],
  [active, focused, incidents, recorded, visibleResponders]);
  const previewPoint = previewKey
    ? incidents.find(point => point.key === previewKey)
      ?? visibleResponders.find(point => point.key === previewKey)
      ?? (recorded?.key === previewKey ? recorded : null)
    : null;
  const previewOnMap = points.some(point => point.key === previewKey && point.position);

  useEffect(() => {
    if (previewKey && !previewPoint) dismissPreview();
  }, [dismissPreview, previewKey, previewPoint]);

  function getPreviewAnchor(): PreviewBounds | null {
    if (!previewPoint) return null;
    const { key } = previewPoint;
    const frame = mapFrame.current;
    if (previewOnMap && frame) {
      const clip = frame.getBoundingClientRect();
      let bounds: PreviewBounds | undefined;
      if (googleReady) {
        if (googleAnchor.current?.key !== key) return null;
        const anchor = googleAnchor.current.bounds;
        if (anchor) {
          const x = clip.left + frame.clientLeft;
          const y = clip.top + frame.clientTop;
          bounds = { left: anchor.left + x, right: anchor.right + x, top: anchor.top + y, bottom: anchor.bottom + y };
        }
      } else {
        bounds = markers.current.get(key)?.getElement()?.getBoundingClientRect();
      }
      if (bounds && anchorIsVisible(bounds, clip)) return bounds;
    }
    const list = roster.current;
    const row = list?.querySelector(`[data-map-point="${CSS.escape(key)}"]`)?.getBoundingClientRect();
    return row && list && anchorIsVisible(row, list.getBoundingClientRect()) ? row : null;
  }

  function fitIncident(incident: MapPoint) {
    if (!incident.position) return;
    const bounds = [incident.position];
    for (const responder of responders) {
      if (responder.incidentId === incident.incidentId && responder.position) bounds.push(responder.position);
    }
    setCamera(bounds.length > 1 ? { bounds } : { position: incident.position });
  }

  useEffect(() => {
    if (!active || !snapshot) return;
    if (target && focusedTarget.current !== target) {
      const requested = incidents.find(point => point.key === targetKey) ?? recorded;
      if (requested?.position) {
        focusedTarget.current = target;
        setSelected(requested.key);
        setFocusedIncident(requested === recorded ? null : requested.incidentId);
        fitIncident(requested);
        return;
      }
    }

    const incident = incidents.find(point => point.key === selected);
    if (incident && incident.incidentId !== focusedIncident) {
      setFocusedIncident(incident.incidentId);
      fitIncident(incident);
      return;
    }

    if (focusedIncident == null || focused) return;
    // Once the SOS closes, clear its selection and return to the active overview.
    setFocusedIncident(null);
    setSelected(null);
    setCamera({ position: campusCenter, zoom: campusZoom });
  });

  useEffect(() => {
    const campusMap = leaflet.current;
    if (!campusMap || !camera) return;
    if ('bounds' in camera) {
      campusMap.fitBounds(camera.bounds, { padding: [44, 44], maxZoom: 18, animate: false });
    } else {
      campusMap.setView(camera.position, camera.zoom ?? Math.max(17, campusMap.getZoom()));
    }
  }, [camera]);

  useEffect(() => {
    const campusMap = leaflet.current;
    if (!campusMap) return;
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
        const element = pin.getElement();
        element?.addEventListener('pointerenter', () => reportPreview(point.key, 'pointer', true));
        element?.addEventListener('pointerleave', () => reportPreview(point.key, 'pointer', false));
        element?.addEventListener('focus', () => {
          if (element.matches(':focus-visible')) reportPreview(point.key, 'focus', true);
        });
        element?.addEventListener('blur', () => reportPreview(point.key, 'focus', false));
        markers.current.set(point.key, pin);
      } else {
        pin.setLatLng(point.position);
      }
      const element = pin.getElement();
      element?.setAttribute('aria-label', point.name);
      element?.classList.toggle('is-stale', Boolean(point.stale));
      element?.classList.toggle('is-selected', point.key === selected);
      const previewed = point.key === previewKey;
      pin.setZIndexOffset(previewed ? 1000 : 0);
      element?.classList.toggle('is-previewed', previewed);
      if (previewed) element?.setAttribute('aria-describedby', RESPONSE_MAP_PREVIEW_ID);
      else element?.removeAttribute('aria-describedby');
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
        radius: focus.accuracy, color: '#196bb6', fillOpacity: .12, weight: 1, interactive: false,
      }).addTo(campusMap);
    }
  }, [points, previewKey, reportPreview, selected]);

  function select(point: MapPoint) {
    if (!point.position) return;
    setSelected(point.key);
    if (point.kind === 'responder') {
      setCamera({ position: point.position });
    } else {
      setFocusedIncident(point === recorded ? null : point.incidentId);
      fitIncident(point);
    }
  }

  function renderPoint(point: MapPoint) {
    return (
      <li key={point.key}>
        <button type="button" className="live-response__entry" data-map-point={point.key}
          aria-pressed={point.key === selected} aria-disabled={!point.position || undefined}
          aria-describedby={point.key === previewKey ? RESPONSE_MAP_PREVIEW_ID : undefined}
          onPointerEnter={() => reportPreview(point.key, 'pointer', true)}
          onPointerLeave={() => reportPreview(point.key, 'pointer', false)}
          onFocus={event => {
            if (event.currentTarget.matches(':focus-visible')) reportPreview(point.key, 'focus', true);
          }}
          onBlur={() => reportPreview(point.key, 'focus', false)}
          onClick={() => select(point)}>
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
    <section className="live-response" data-workspace-view hidden={!active}>
      <header className="live-response__head">
        <div><h1>{EMERGENCY_RESPONSE_MAP_LABEL}</h1><p>PSU Lingayen campus</p></div>
        <span className={`live-response__status${status === 'live' ? ' is-live' : ''}`} role="status">{statusText}</span>
      </header>
      <div className="live-response__body">
        <div ref={mapFrame} className="live-response__map-frame">
          <div ref={mapRoot} className="live-response__map" aria-hidden={googleReady}
            role="region" aria-label="Map of active SOS incidents and sharing responders" />
          {googleMapsKey && status !== 'denied' && (googleState === 'loading' || googleReady) && (
            <GoogleResponseMap active={active} apiKey={googleMapsKey} center={campusCenter} zoom={campusZoom} camera={camera}
              points={points} selected={selected} previewKey={previewKey} ready={googleReady}
              onSelect={setSelected} onPreview={reportPreview} onPreviewAnchor={reportGoogleAnchor}
              onDismissPreview={dismissPreview} onStatus={reportGoogleStatus} />
          )}
          <div className="live-response__controls">
            {focused?.position && <button type="button" onClick={() => fitIncident(focused)}>Fit response</button>}
            <button className="live-response__reset" type="button" onClick={() => {
              setFocusedIncident(null);
              setCamera({ position: campusCenter, zoom: campusZoom });
              setSelected(null);
            }}>Campus view</button>
          </div>
          {googleState === 'failed' && <p className="live-response__map-notice" role="status">
            Google Maps unavailable. Showing the campus map.
          </p>}
          {!googleReady && (
            <a className="live-response__attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              © OpenStreetMap contributors
            </a>
          )}
        </div>
        <aside ref={roster} className="live-response__roster" aria-label="Map locations">
          {recorded && <section>
            <h2>Past incident</h2>
            <ul>{renderPoint(recorded)}</ul>
          </section>}
          <section>
            <h2>Active SOS <span>{incidents.length}</span></h2>
            {incidents.length ? <ul>{incidents.map(renderPoint)}</ul> : <p>{snapshot ? 'No active SOS incidents.' : 'No data available.'}</p>}
          </section>
          <section>
            <h2>{focused ? `Responding to SOS #${focused.incidentId}` : 'Sharing responders'} <span>{visibleResponders.length}</span></h2>
            {visibleResponders.length ? <ul>{visibleResponders.map(renderPoint)}</ul> : <p>{snapshot ? 'Nobody is sharing a location.' : 'No data available.'}</p>}
          </section>
        </aside>
      </div>
      <div className="vd-sr-only" aria-live="polite">
        {previewPoint && focusedPreview === previewKey && document.activeElement?.classList.contains('live-response__google-map')
          ? [previewPoint.name, ...previewPoint.fields.map(field => `${field.label} ${field.value}`)].join('. ')
          : ''}
      </div>
      {previewPoint && (
        <ResponseMapPreview kind={previewPoint.kind} name={previewPoint.name} fields={previewPoint.fields}
          stale={previewPoint.stale} getAnchor={getPreviewAnchor} onPointerEnter={holdPreview}
          onPointerLeave={() => reportPreview(previewPoint.key, 'pointer', false)} />
      )}
    </section>
  );
}
