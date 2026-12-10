import { useEffect, useRef } from 'react';
import type { LatLngTuple } from 'leaflet';
import type { PreviewBounds, PreviewInput } from './ResponseMapPreview';
import mapDocument from './google-response-map.html?raw';

export type MapCamera = { position: LatLngTuple; zoom?: number } | { bounds: LatLngTuple[] };
export type MapPin = {
  key: string;
  kind: 'sos' | 'responder';
  position: LatLngTuple | null;
  accuracy?: number;
  stale?: boolean;
};

type Props = {
  active: boolean;
  apiKey: string;
  center: LatLngTuple;
  zoom: number;
  camera: MapCamera | null;
  points: MapPin[];
  selected: string | null;
  previewKey: string | null;
  ready: boolean;
  onSelect: (key: string) => void;
  onPreview: (key: string, input: PreviewInput, visible: boolean) => void;
  onPreviewAnchor: (key: string, bounds: PreviewBounds | null) => void;
  onDismissPreview: () => void;
  onStatus: (status: 'ready' | 'failed') => void;
};

export default function GoogleResponseMap({
  active, apiKey, center, zoom, camera, points, selected, previewKey, ready,
  onSelect, onPreview, onPreviewAnchor, onDismissPreview, onStatus,
}: Props) {
  const port = useRef<MessagePort | null>(null);
  const appliedCamera = useRef<MapCamera | null>(null);
  const pinIds = useRef(new Map<string, number>());
  const nextPinId = useRef(1);

  useEffect(() => () => port.current?.close(), []);

  useEffect(() => {
    if (!active || ready) return;
    const timer = setTimeout(() => onStatus('failed'), 15000);
    return () => clearTimeout(timer);
  }, [active, ready, onStatus]);

  useEffect(() => {
    if (!ready) return;
    const visibleIds = new Map<string, number>();
    // Keep names, case numbers, addresses and application IDs in the console.
    const pins = points.flatMap(point => {
      if (!point.position) return [];
      const id = pinIds.current.get(point.key) ?? nextPinId.current++;
      visibleIds.set(point.key, id);
      return [{
        id, kind: point.kind, position: point.position, stale: point.stale,
        selected: point.key === selected, accuracy: point.key === selected ? point.accuracy : undefined,
      }];
    });
    pinIds.current = visibleIds;
    port.current?.postMessage({ type: 'pins', pins });
  }, [points, ready, selected]);

  useEffect(() => {
    if (!ready) return;
    const id = active && previewKey ? pinIds.current.get(previewKey) ?? null : null;
    port.current?.postMessage({ type: 'preview', id });
  }, [active, points, previewKey, ready]);

  useEffect(() => {
    if (!active || !ready || !camera || appliedCamera.current === camera) return;
    port.current?.postMessage({ type: 'camera', camera });
    appliedCamera.current = camera;
  }, [active, camera, ready]);

  return (
    <iframe
      className="live-response__google-map"
      title="Google Maps of active SOS incidents and sharing responders"
      sandbox="allow-scripts allow-popups"
      aria-hidden={!ready}
      tabIndex={ready ? 0 : -1}
      srcDoc={mapDocument}
      onLoad={event => {
        const frame = event.currentTarget.contentWindow;
        if (!frame || port.current) return;
        const channel = new MessageChannel();
        port.current = channel.port1;
        channel.port1.onmessage = ({ data }) => {
          if (data?.type === 'ready' || data?.type === 'failed') onStatus(data.type);
          if (data?.type === 'dismiss-preview') onDismissPreview();
          if (!Number.isSafeInteger(data?.id)) return;
          for (const [key, id] of pinIds.current) {
            if (id !== data.id) continue;
            if (data.type === 'select') onSelect(key);
            if (data.type === 'preview' && (data.input === 'pointer' || data.input === 'focus')) {
              onPreview(key, data.input, data.visible === true);
            }
            if (data.type === 'preview-anchor') {
              const { bounds } = data;
              const valid = bounds && [bounds.left, bounds.top, bounds.right, bounds.bottom].every(Number.isFinite);
              onPreviewAnchor(key, valid ? bounds : null);
            }
            break;
          }
        };
        // The sandbox has an opaque origin. Transfer the port to this frame only.
        frame.postMessage({ apiKey, center, zoom }, '*', [channel.port2]);
      }}
    />
  );
}
