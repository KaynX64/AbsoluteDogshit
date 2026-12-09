import { useActionFeedback } from '../../shared/ui/feedback';
import { useEffect, useRef, useState } from 'react';
import { subscribeToDesktopEvents, useDesktopSocket } from '../../platform/realtime/desktopRealtime';
import { T, btnPrimary, btnGhost } from '../../theme';
import { API_BASE_URL } from '../../config/api';
import { CLIENT_INSTANCE_ID } from '../../platform/realtime/clientInstance';
import Icon from '../../shared/ui/Icon';
import { formatReportedTime } from './reportedTime';
import { useResponderAccess } from './ResponderAccess';

export default function ResponderConsole() {
  const { notify, notice } = useActionFeedback();
  const [activeAlerts, setActiveAlerts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const { tier, refreshAccess, canUpdateStatus } = useResponderAccess();
  const [updating, setUpdating] = useState<Set<number>>(new Set());
  const inFlight = useRef(new Set<number>());
  const [sendingTestSos, setSendingTestSos] = useState(false);
  const testSosInFlight = useRef(false);

  /* ── Audio alarm (identical) ─────────────────────────────── */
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

  const alertRequest = useRef<AbortController | null>(null);
  const fetchAlerts = async (silent = false, replace = true) => {
    if (!tier) return;
    if (alertRequest.current && !replace) return;
    alertRequest.current?.abort();
    const request = new AbortController();
    alertRequest.current = request;
    if (!silent) setLoading(true);
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(`${API_BASE_URL}/api/emergency/active`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      if (res.status === 401 || res.status === 403) {
        setActiveAlerts([]);
        await refreshAccess(true);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (!request.signal.aborted && Array.isArray(data)) setActiveAlerts(data);
    } catch (err) {
      if (!request.signal.aborted) console.error('Failed to fetch alerts:', err);
    } finally {
      if (alertRequest.current === request) {
        alertRequest.current = null;
        setLoading(false);
      }
    }
  };

  const socket = useDesktopSocket();
  useEffect(() => {
    setActiveAlerts([]);
    if (!tier) return;
    fetchAlerts(false);

    const unsubscribe = subscribeToDesktopEvents(socket, (on) => {
      on('emergency:new_alert', (newAlert: any) => {
        playEmergencyAlarm();
        if (window.electronAPI?.showNotification) {
          window.electronAPI.showNotification({
            title: `SOS: ${newAlert.patientName || 'Campus incident'}`,
            body: `Location: ${newAlert.latitude?.toFixed(5)}, ${newAlert.longitude?.toFixed(5)}. Blood: ${newAlert.bloodType}. Allergies: ${newAlert.allergies}`,
          });
        }
        fetchAlerts(true);
      });

      on('emergency:status_change', (data: { alertId: number; status: string }) => {
        setActiveAlerts((prev) => {
          if (data.status === 'resolved' || data.status === 'false_alarm') {
            return prev.filter((a) => Number(a.alert_id) !== Number(data.alertId));
          }
          return prev.map((a) =>
            Number(a.alert_id) === Number(data.alertId) ? { ...a, status: data.status } : a
          );
        });
        fetchAlerts(true);
      });

      on('reconnect', () => fetchAlerts(true));
    });

    const interval = setInterval(() => fetchAlerts(true, false), 3000);

    return () => {
      const pending = alertRequest.current;
      alertRequest.current = null;
      pending?.abort();
      clearInterval(interval);
      unsubscribe();
    };
  }, [socket, tier]);

  const updateStatus = async (alertId: number, status: string) => {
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
      fetchAlerts(true);
    } catch (err) {
      notify('Could not update the SOS status. Try again.', true);
      fetchAlerts(true);
    } finally {
      inFlight.current.delete(alertId);
      setUpdating(new Set(inFlight.current));
    }
  };

  const handleTestDirectNotification = () => {
    playEmergencyAlarm();
    if (window.electronAPI?.showNotification) {
      window.electronAPI.showNotification({
        title: 'LeoVital HealthLink — SOS alert test',
        body: 'Daniella Movida (BSIT) reported a medical emergency at PSU Lingayen Library. Allergies: Penicillin.',
      });
    } else {
      notify('Desktop notifications are unavailable.', true);
    }
  };

  const handleTestFullStackSOS = async () => {
    if (testSosInFlight.current) return;
    const token = localStorage.getItem('valetudo_token');
    if (!token) {
      notify('Sign in again before sending a test SOS.', true);
      return;
    }
    testSosInFlight.current = true;
    setSendingTestSos(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/emergency/sos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          latitude: 16.029851,
          longitude: 120.228543,
          notes: 'SIMULATED SOS: PSU Lingayen Administration Building',
        }),
      });
      const receipt = await res.json().catch(() => null);
      if (!res.ok) throw new Error(receipt?.message || receipt?.error || `Server returned HTTP ${res.status}.`);
      if (!Number.isInteger(receipt?.alertId)) throw new Error('The server did not return an alert ID.');
      notify(`Test SOS #${receipt.alertId} accepted. Check notifications from another eligible responder account.`);
      void fetchAlerts(true);
    } catch (err) {
      notify(`Could not confirm the test SOS. ${err instanceof Error ? err.message : 'Check the server connection.'}`, true);
    } finally {
      testSosInFlight.current = false;
      setSendingTestSos(false);
    }
  };

  /* ── Status pill helper ─────────────────────────────────── */
  const statusStyle = (s: string) => {
    switch (s) {
      case 'triggered':    return { bg: T.dangerSoft,  color: T.danger,  label: 'TRIGGERED' };
      case 'acknowledged': return { bg: T.warningSoft, color: T.warning, label: 'ACKNOWLEDGED' };
      case 'dispatched':   return { bg: T.infoSoft,    color: T.info,    label: 'DISPATCHED' };
      default:             return { bg: T.sage100,     color: T.textSub, label: s.toUpperCase() };
    }
  };

  /* ═══════════════════════════════════════════════════════════════ */
  /* RENDER                                                          */
  /* ═══════════════════════════════════════════════════════════════ */

  return (
    <div style={{ width: '100%' }}>
      {notice}
      {/* ── Page header ─────────────────────────────────── */}
      <div className="vd-page-head" data-workspace-view>
        <div className="vd-page-head-eyebrow">PSU Quick-Response Unit</div>
        <h1 className="vd-page-head-title">Campus emergency dispatch</h1>
        <p className="vd-page-head-sub">
          PSU Lingayen Campus Security & Medical Quick-Response Unit · Live on-duty · auto-syncing
        </p>
      </div>

      {/* ── TEST HARNESS (dev only) ─────────────────────── */}
      {import.meta.env.DEV && (
        <div data-workspace-view style={{
          display: 'flex', justifyContent: 'space-between',
          alignItems: 'center', gap: 12, marginBottom: 20,
          padding: '12px 16px',
          background: T.sage100,
          borderRadius: T.radius.md,
          border: `1px dashed ${T.sage300}`,
          flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 15 }}><Icon name="build" size={14} />️</span>
            <span style={{
              fontSize: 11, fontWeight: 800, letterSpacing: 1.2,
              color: T.textSub, textTransform: 'uppercase',
            }}>
              Dispatch test harness (dev only)
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={handleTestDirectNotification}
              style={{
                padding: '6px 14px', borderRadius: T.radius.pill,
                background: T.surface, color: T.textSub,
                border: `1px solid ${T.border}`,
                fontSize: 12, fontWeight: 700, cursor: 'pointer',
                fontFamily: T.font,
              }}
            >
              <Icon name="science" size={14} /> Test OS tray banner
            </button>
            <button
              type="button"
              onClick={handleTestFullStackSOS}
              disabled={sendingTestSos}
              style={{
                padding: '6px 14px', borderRadius: T.radius.pill,
                background: T.dangerSoft, color: T.danger,
                border: `1px solid ${T.dangerBorder}`,
                fontSize: 12, fontWeight: 700, cursor: sendingTestSos ? 'wait' : 'pointer',
                fontFamily: T.font,
              }}
            >
              <Icon name="emergency" size={14} /> {sendingTestSos ? 'Sending test SOS…' : 'Trigger live SOS'}
            </button>
          </div>
        </div>
      )}

      {/* ── Status strip ────────────────────────────────── */}
      <div style={{
        display: 'flex', justifyContent: 'space-between',
        alignItems: 'center', gap: 12, marginBottom: 22, flexWrap: 'wrap',
      }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{
            padding: '10px 18px', borderRadius: T.radius.md,
            background: T.surface, border: `1px solid ${T.border}`,
            minWidth: 120,
          }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1.2, color: T.textMuted, textTransform: 'uppercase' }}>
              Active incidents
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: T.danger, marginTop: 2 }}>
              {activeAlerts.length}
            </div>
          </div>
          <div style={{
            padding: '10px 18px', borderRadius: T.radius.md,
            background: T.surface, border: `1px solid ${T.border}`,
            minWidth: 120,
          }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1.2, color: T.textMuted, textTransform: 'uppercase' }}>
              Units available
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: T.primary, marginTop: 2 }}>3</div>
          </div>
          <div style={{
            padding: '10px 18px', borderRadius: T.radius.md,
            background: T.surface, border: `1px solid ${T.border}`,
            minWidth: 120,
          }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1.2, color: T.textMuted, textTransform: 'uppercase' }}>
              Campus
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: T.text, marginTop: 2 }}>Lingayen</div>
          </div>
        </div>

        <button type="button" onClick={() => fetchAlerts(false)} style={btnGhost}>
          <Icon name="refresh" size={14} /> Refresh
        </button>
      </div>

      {/* ── Alert list / empty state ───────────────────── */}
      {loading && activeAlerts.length === 0 ? (
        <div data-workspace-view style={{ padding: '60px 20px', textAlign: 'center', color: T.textSub, fontSize: 13 }}>
          Checking dispatch telemetry…
        </div>
      ) : activeAlerts.length === 0 ? (
        <div data-workspace-view style={{
          padding: '60px 40px', textAlign: 'center',
          background: T.successSoft,
          border: `1px solid ${T.successBorder}`,
          borderRadius: T.radius.xl,
        }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}><Icon name="shield" size={14} />️</div>
          <div style={{ fontSize: 17, fontWeight: 800, color: T.success, marginBottom: 6 }}>
            All clear
          </div>
          <div style={{ fontSize: 13, color: T.success, opacity: 0.8, fontWeight: 600 }}>
            No active SOS emergencies across PSU Lingayen Campus.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {activeAlerts.map((a) => {
            const s = statusStyle(a.status);
            const lat = Number(a.latitude);
            const lng = Number(a.longitude);
            const hasCoords = !isNaN(lat) && !isNaN(lng) && (lat !== 0 || lng !== 0);
            const allergyIsWarning = a.allergies && a.allergies !== 'None' && a.allergies !== 'None listed';

            return (
              <div
                key={a.alert_id}
                style={{
                  background: T.surface,
                  border: `1.5px solid ${T.dangerBorder}`,
                  borderRadius: T.radius.xl,
                  padding: '22px 24px',
                  boxShadow: T.shadow.sm,
                }}
              >
                {/* Header row */}
                <div style={{
                  display: 'flex', justifyContent: 'space-between',
                  alignItems: 'flex-start', gap: 14, marginBottom: 18,
                  flexWrap: 'wrap',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 260 }}>
                    <div style={{
                      width: 44, height: 44, borderRadius: T.radius.md,
                      background: T.dangerSoft, color: T.danger,
                      display: 'grid', placeItems: 'center', fontSize: 22,
                      flexShrink: 0,
                    }}>
                      <Icon name="emergency" size={14} />
                    </div>
                    <div>
                      <div style={{ fontSize: 17, fontWeight: 800, color: T.text }}>
                        {a.first_name} {a.last_name}
                      </div>
                      <div style={{ fontSize: 12, color: T.textSub, marginTop: 3, fontFamily: T.mono }}>
                        {a.studentNo || a.identifier_no || 'Verified user'}
                        {a.phone && <span style={{ marginLeft: 8, color: T.textMuted }}>· {a.phone}</span>}
                      </div>
                    </div>
                  </div>

                  <span style={{
                    padding: '5px 14px', borderRadius: T.radius.pill,
                    background: s.bg, color: s.color,
                    fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6,
                  }}>
                    {s.label}
                  </span>
                </div>

                {/* Medical grid */}
                <div style={{
                  display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: 12, marginBottom: 16,
                  padding: '14px 18px',
                  background: T.sage50,
                  borderRadius: T.radius.lg,
                  border: `1px solid ${T.borderSoft}`,
                }}>
                  <div>
                    <div style={{
                      fontSize: 10, fontWeight: 800, letterSpacing: 1.2,
                      color: T.textMuted, textTransform: 'uppercase', marginBottom: 4,
                    }}>
                      Blood type
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: T.text }}>
                      {tier === 'clinical' && a.medicalDetailsRedacted === false ? (a.blood_type || 'Unknown') : 'Restricted'}
                    </div>
                  </div>
                  <div>
                    <div style={{
                      fontSize: 10, fontWeight: 800, letterSpacing: 1.2,
                      color: T.textMuted, textTransform: 'uppercase', marginBottom: 4,
                    }}>
                      Known allergy
                    </div>
                    <div style={{
                      fontSize: 14, fontWeight: 800,
                      color: allergyIsWarning ? T.danger : T.success,
                    }}>
                      {tier === 'clinical' && a.medicalDetailsRedacted === false ? (allergyIsWarning ? `${a.allergies}` : (a.allergies || 'None listed')) : 'Restricted'}
                    </div>
                  </div>
                  <div>
                    <div style={{
                      fontSize: 10, fontWeight: 800, letterSpacing: 1.2,
                      color: T.textMuted, textTransform: 'uppercase', marginBottom: 4,
                    }}>
                      Reported (PHT)
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: T.text }}>
                      {formatReportedTime(a.created_at)}
                    </div>
                  </div>
                </div>

                {/* GPS row (clickable, opens Google Maps) */}
                <a
                  href={hasCoords ? `https://www.google.com/maps?q=${lat},${lng}` : undefined}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'flex', justifyContent: 'space-between',
                    alignItems: 'center', gap: 12,
                    padding: '12px 18px',
                    background: T.primaryTint,
                    borderRadius: T.radius.md,
                    marginBottom: 16,
                    textDecoration: 'none',
                    cursor: hasCoords ? 'pointer' : 'default',
                    border: `1px solid ${T.sage300}`,
                  }}
                >
                  <div>
                    <div style={{
                      fontSize: 10, fontWeight: 800, letterSpacing: 1.2,
                      color: T.primarySoft, textTransform: 'uppercase',
                      marginBottom: 3,
                    }}>
                      GPS coordinates
                    </div>
                    <div style={{
                      fontFamily: T.mono, fontSize: 13, fontWeight: 700,
                      color: T.primary,
                    }}>
                      {hasCoords ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : 'Not available'}
                    </div>
                  </div>
                  {hasCoords && (
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      fontSize: 12, fontWeight: 700, color: T.primary,
                    }}>
                      Open in Maps <Icon name="north_east" size={14} />
                    </span>
                  )}
                </a>

                {/* Action row */}
                <div style={{
                  display: 'flex', gap: 10, flexWrap: 'wrap',
                  alignItems: 'center', justifyContent: 'flex-end',
                }}>
                  {a.status === 'triggered' && (
                    <button
                      type="button"
                      disabled={updating.has(a.alert_id)}
                      onClick={() => updateStatus(a.alert_id, 'acknowledged')}
                      style={{
                        padding: '10px 20px', borderRadius: T.radius.pill,
                        background: T.warningSoft, color: T.warning,
                        border: `1px solid ${T.warningBorder}`,
                        fontSize: 13, fontWeight: 700, cursor: 'pointer',
                        fontFamily: T.font,
                      }}
                    >
                      Acknowledge
                    </button>
                  )}
                  {tier === 'clinical' && a.status !== 'dispatched' && (
                    <button
                      type="button"
                      disabled={updating.has(a.alert_id)}
                      onClick={() => updateStatus(a.alert_id, 'dispatched')}
                      style={{ ...btnPrimary, padding: '10px 20px' }}
                    >
                      Dispatch team
                    </button>
                  )}
                  {tier === 'clinical' && <button
                    type="button"
                    disabled={updating.has(a.alert_id)}
                    onClick={() => updateStatus(a.alert_id, 'resolved')}
                    style={{
                      padding: '10px 18px', borderRadius: T.radius.pill,
                      background: T.successSoft, color: T.success,
                      border: `1px solid ${T.successBorder}`,
                      fontSize: 13, fontWeight: 700, cursor: 'pointer',
                      fontFamily: T.font,
                    }}
                  >
                    Resolve
                  </button>}
                  {tier === 'clinical' && <button
                    type="button"
                    disabled={updating.has(a.alert_id)}
                    onClick={() => updateStatus(a.alert_id, 'false_alarm')}
                    style={{
                      padding: '10px 16px', borderRadius: T.radius.pill,
                      background: 'transparent', color: T.textMuted,
                      border: `1px solid ${T.border}`,
                      fontSize: 12.5, fontWeight: 600, cursor: 'pointer',
                      fontFamily: T.font,
                    }}
                  >
                    False alarm
                  </button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
