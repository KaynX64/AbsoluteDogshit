import { createContext, useContext } from 'react';
import type { LatLngTuple } from 'leaflet';
import { useResponderAccess } from './ResponderAccess';

export type ResponseMapTarget = {
  alertId: number;
  recordedPosition?: LatLngTuple;
};

export const ResponseMapNavigation = createContext<((target: ResponseMapTarget) => void) | null>(null);

export function useOpenResponseMap() {
  const openMap = useContext(ResponseMapNavigation);
  const { canViewLiveMap } = useResponderAccess();
  return canViewLiveMap ? openMap : null;
}

export function responseMapPosition(
  latitude: number | string | null | undefined,
  longitude: number | string | null | undefined,
): LatLngTuple | null {
  if (latitude == null || longitude == null || latitude === '' || longitude === '') return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)
    ? [lat, lng] : null;
}
