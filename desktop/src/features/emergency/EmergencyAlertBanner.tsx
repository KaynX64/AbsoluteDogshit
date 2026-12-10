import { useEffect, useRef, useState } from 'react';
import { useActionFeedback } from '../../shared/ui/feedback';
import { useResponderAccess } from './ResponderAccess';
import SosBand from './SosBand';
import { activeSosAlert, type SosAlert, type SosStatusUpdate } from './sosAlert';
import { subscribeToDesktopEvents, useDesktopSocket } from '../../platform/realtime/desktopRealtime';
import { API_BASE_URL } from '../../config/api';
import { CLIENT_INSTANCE_ID } from '../../platform/realtime/clientInstance';

export default function EmergencyAlertBanner() {
  const { notify, notice } = useActionFeedback();
  const [alerts, setAlerts] = useState<SosAlert[]>([]);
  const { tier, refreshAccess, canUpdateStatus } = useResponderAccess();
  const [updating, setUpdating] = useState<Set<number>>(new Set());
  const inFlight = useRef(new Set<number>());
  const refreshAlerts = useRef<(() => Promise<void>) | null>(null);
  const socket = useDesktopSocket();

  // Synthesize an audible emergency alert chime using Web Audio API
  const playEmergencyAlarm = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();

      // --- CUSTOMIZE YOUR BEEPS HERE ---
      const beepCount = 7;           // Number of times it beeps
      const beepDuration = 0.6;     // How long each beep lasts (in seconds)
      const gapDuration = 0.3;      // The silence between beeps (in seconds)
      // ---------------------------------

      const startTime = audioCtx.currentTime;

      for (let i = 0; i < beepCount; i++) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();

        // Calculate when this specific beep should start
        const timeOffset = i * (beepDuration + gapDuration);

        osc.frequency.setValueAtTime(850, startTime + timeOffset); // 850 Hz tone
        osc.connect(gain);
        gain.connect(audioCtx.destination);

        // Schedule the start and stop for this beep
        osc.start(startTime + timeOffset);
        osc.stop(startTime + timeOffset + beepDuration);

        // Clean up the audio context after the very last beep finishes
        if (i === beepCount - 1) {
          osc.onended = () => { void audioCtx.close().catch(() => {}); };
        }
      }
    } catch (err) {
      console.error('Audio playback failed:', err);
    }
  };

  useEffect(() => {
    const token = localStorage.getItem('valetudo_token');
    if (!token || !tier) {
      setAlerts([]);
      return;
    }

    let accessGranted = true;
    let request: AbortController | undefined;
    let alertVersion = 0;

    const clearAccess = () => {
      accessGranted = false;
      setAlerts([]);
      void refreshAccess(true);
    };

    const fetchActiveAlerts = async () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const options = {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      };
      try {
        const snapshotVersion = alertVersion;
        const res = await fetch(`${API_BASE_URL}/api/emergency/active`, options);
        if (controller.signal.aborted) return;
        if (res.status === 401 || res.status === 403) {
          clearAccess();
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (snapshotVersion !== alertVersion) {
          void fetchActiveAlerts();
          return;
        }
        if (Array.isArray(data)) setAlerts(data.map(activeSosAlert));
      } catch (_) {}
    };

    refreshAlerts.current = fetchActiveAlerts;
    void fetchActiveAlerts();
    const unsubscribe = subscribeToDesktopEvents(socket, (on) => {
      on('reconnect', fetchActiveAlerts);
      on('emergency:new_alert', (newAlert: SosAlert) => {
        if (!accessGranted) return;
        alertVersion += 1;
        playEmergencyAlarm();

        // Trigger native OS system tray notification. Lock-screen privacy: the
        // OS notification carries the location only — no medical details and no
        // blood/allergy data for ANY recipient tier.
        if ((window as any).electronAPI?.showNotification) {
          (window as any).electronAPI.showNotification({
            title: `SOS: ${newAlert.patientName} (${newAlert.roleLabel || 'PSU Member'})`,
            body: `Location: ${newAlert.formattedAddress || `${Number(newAlert.latitude).toFixed(5)}, ${Number(newAlert.longitude).toFixed(5)}`}. Open the console for details.`,
          });
        }

        // Immediately display the red banner at the top of the UI
        setAlerts((prev) => [newAlert, ...prev.filter((a) => a.alertId !== newAlert.alertId)]);
      });

      on('emergency:status_change', ({ alertId, status }: { alertId: number; status: string }) => {
        if (!accessGranted) return;
        alertVersion += 1;
        setAlerts((prev) =>
          prev
            .map((a) => (Number(a.alertId) === Number(alertId) ? { ...a, status } : a))
            .filter((a) => (status !== 'resolved' && status !== 'false_alarm' ? true : Number(a.alertId) !== Number(alertId)))
        );
      });
    });

    return () => {
      request?.abort();
      accessGranted = false;
      if (refreshAlerts.current === fetchActiveAlerts) refreshAlerts.current = null;
      unsubscribe();
    };
  }, [socket, tier, refreshAccess]);

  const updateStatus = async (alertId: number, status: SosStatusUpdate) => {
    if (!canUpdateStatus(status) || inFlight.current.has(alertId)) return;
    inFlight.current.add(alertId);
    setUpdating(new Set(inFlight.current));
    const token = localStorage.getItem('valetudo_token');
    try {
      const response = await fetch(`${API_BASE_URL}/api/emergency/${alertId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Instance-Id': CLIENT_INSTANCE_ID,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        if (response.status === 401 || response.status === 403) await refreshAccess(true);
        throw new Error(body.error || 'The server rejected the status update.');
      }
      await refreshAlerts.current?.();
    } catch (err: any) {
      notify(`Could not update the SOS status. ${err.message}`, true);
    } finally {
      inFlight.current.delete(alertId);
      setUpdating(new Set(inFlight.current));
    }
  };

  // Display alerts only after live responder access has been confirmed.
  if (!tier || (alerts.length === 0 && !notice)) return null;

  return (
    <div className="sos-banner">
      {notice}
      <SosBand
        alerts={alerts}
        isBusy={alertId => updating.has(alertId)}
        onStatusChange={(alert, status) => void updateStatus(alert.alertId, status)}
      />
    </div>
  );
}
