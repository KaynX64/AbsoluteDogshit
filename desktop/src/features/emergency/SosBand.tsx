import { useEffect, useState } from 'react';
import { allergyIsReal, duration } from '../../shared/formatters';
import Icon from '../../shared/ui/Icon';
import { formatReportedTime } from './reportedTime';
import { useResponderAccess } from './ResponderAccess';
import { responseMapPosition, useOpenResponseMap } from './responseMapNavigation';
import { orderActiveSosAlerts, type SosAlert, type SosStatusUpdate } from './sosAlert';

const statusLabels: Record<string, string> = {
  triggered: 'Unacknowledged', acknowledged: 'Acknowledged', dispatched: 'Dispatched',
};

interface SosBandProps {
  id?: string;
  alerts: SosAlert[];
  isBusy: (alertId: number) => boolean;
  onStatusChange: (alert: SosAlert, status: SosStatusUpdate) => void;
}

export default function SosBand({ id, alerts, isBusy, onStatusChange }: SosBandProps) {
  const { tier } = useResponderAccess();
  const openMap = useOpenResponseMap();
  const visible = Boolean(tier && alerts.length);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!visible) return;
    const timer = window.setInterval(() => setTick(tick => tick + 1), 30000);
    return () => window.clearInterval(timer);
  }, [visible]);
  if (!visible) return null;

  const unacknowledged = alerts.filter(alert => alert.status === 'triggered').length;
  const orderedAlerts = orderActiveSosAlerts(alerts);

  return (
    <section id={id} className="sos-band" aria-label="Active SOS" aria-live="assertive">
      <header className="sos-band__header">
        <span className="sos-band__icon"><Icon name="sos" size={20} fill /></span>
        <div className="sos-band__heading">
          <h2>Active SOS</h2>
          <p>{alerts.length} open · {unacknowledged ? `${unacknowledged} awaiting acknowledgement` : 'all acknowledged'}</p>
        </div>
        <span className="sos-band__badge" data-tone={unacknowledged ? 'urgent' : undefined}>
          {unacknowledged ? 'Action needed' : 'Monitoring'}
        </span>
      </header>

      <ul className="sos-band__list">
        {orderedAlerts.map(alert => {
          const { alertId, status } = alert;
          const busy = isBusy(alertId);
          const redacted = tier !== 'clinical' || alert.medicalDetailsRedacted !== false;
          const hasAllergy = allergyIsReal(alert.allergies);
          const position = responseMapPosition(alert.latitude, alert.longitude);
          const coordinates = position?.map(value => value.toFixed(5)).join(', ');
          const details = [alert.notes, alert.formattedAddress, coordinates]
            .filter((value, index) => value && (index === 0 || !alert.notes?.includes(value)))
            .join(' · ');
          const reportedTime = formatReportedTime(alert.createdAt);
          const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(alert.createdAt)) / 60000));

          return (
            <li key={alertId} className="sos-band__card" data-status={status}>
              <div className="sos-band__body">
                <div className="sos-band__patient">
                  <div className="sos-band__identity">
                    <strong>{alert.patientName}</strong>
                    <span>{[alert.studentNo || alert.roleLabel || 'Verified user', alert.course].filter(Boolean).join(' · ')}</span>
                  </div>

                  <div className="sos-band__details">
                    {redacted ? (
                      <span className="sos-band__badge" data-tone="info">
                        <Icon name="lock" size={12} /> Medical details restricted
                      </span>
                    ) : (
                      <>
                        <span className="sos-band__badge" data-tone="neutral">
                          <Icon name="bloodtype" size={12} tone="danger" /> {alert.bloodType || 'Blood unknown'}
                        </span>
                        <span className="sos-band__badge" data-tone={hasAllergy ? 'danger' : 'neutral'}>
                          <Icon name="warning" size={12} /> {hasAllergy ? alert.allergies : 'No known allergies'}
                        </span>
                        {alert.emergencyContact && (
                          <span className="sos-band__badge" data-tone="neutral">Emergency contact · {alert.emergencyContact}</span>
                        )}
                      </>
                    )}
                    {alert.phone && (
                      <a href={`tel:${alert.phone}`} className="sos-band__badge" data-tone="info">
                        <Icon name="call" size={12} /> {alert.phone}
                      </a>
                    )}
                  </div>

                  {details && (
                    <p className="sos-band__notes">
                      <Icon name={alert.notes ? 'notes' : 'location_on'} size={14} />
                      <span>{details}</span>
                    </p>
                  )}
                </div>

                <div className="sos-band__timing">
                  <span className="sos-band__badge sos-band__status">{statusLabels[status] ?? status}</span>
                  {reportedTime !== '—' && (
                    <>
                      <span className="sos-band__elapsed" aria-live="off">{minutes < 1 ? 'Just now' : `${duration(minutes)} ago`}</span>
                      <time dateTime={alert.createdAt}>at {reportedTime} PHT</time>
                    </>
                  )}
                </div>
              </div>

              {(status === 'triggered' || tier === 'clinical' || (openMap && position)) && (
                <div className="sos-band__actions">
                  {status === 'triggered' && (
                    <button type="button" className="sos-band__button" data-action="acknowledged" disabled={busy} onClick={() => onStatusChange(alert, 'acknowledged')}>
                      <Icon name="pan_tool" size={14} /> Acknowledge
                    </button>
                  )}
                  {tier === 'clinical' && (
                    <>
                      {status !== 'dispatched' && (
                        <button type="button" className="sos-band__button" data-action="dispatched" disabled={busy} onClick={() => onStatusChange(alert, 'dispatched')}>
                          <Icon name="local_shipping" size={14} /> Dispatch
                        </button>
                      )}
                      <button type="button" className="sos-band__button" data-action="resolved" disabled={busy} onClick={() => onStatusChange(alert, 'resolved')}>
                        <Icon name="check" size={14} /> Resolve
                      </button>
                      <button type="button" className="sos-band__button" data-action="false_alarm" disabled={busy} onClick={() => onStatusChange(alert, 'false_alarm')}>
                        False alarm
                      </button>
                    </>
                  )}
                  {openMap && position && (
                    <button type="button" className="sos-band__button" data-action="map" onClick={() => openMap({ alertId })}>
                      <Icon name="map" size={14} /> Open map
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
