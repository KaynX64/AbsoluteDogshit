import React from 'react';
import { T, btnPrimary } from '../../theme';
import Icon from '../../shared/ui/Icon';
import type { AppointmentItem, DoctorViewMode } from './DoctorConsole';

const STATUS_STYLE = (status: string) => {
  switch (status) {
    case 'scheduled':
      return { text: 'AWAITING NURSE', bg: T.warningSoft, color: T.warning };
    case 'serving':
      return { text: 'IN CONSULTATION', bg: T.successSoft, color: T.success };
    case 'checked_in':
      return { text: 'TRIAGED · READY', bg: T.infoSoft, color: T.info };
    case 'completed':
      return { text: 'COMPLETED', bg: T.successSoft, color: T.success };
    case 'cancelled':
      return { text: 'CANCELLED', bg: T.dangerSoft, color: T.danger };
    case 'no_show':
      return { text: 'NO SHOW', bg: T.sage100, color: T.textSub };
    default:
      return { text: status.toUpperCase(), bg: T.sage100, color: T.textSub };
  }
};

interface Props {
  selectedApp: AppointmentItem | null;
  patientHeading: React.RefObject<HTMLHeadingElement | null>;
  handleViewPatientHistory: () => void;
  openPrescriptionHistory: (patientId: number, patientName: string) => Promise<void>;
  openClearanceHistory: (patientId: number, patientName: string) => Promise<void>;
  isBookingMode: boolean;
  openImmunizationModal: () => Promise<void>;
  bpSystolic: string;
  bpDiastolic: string;
  temperature: string;
  pulseRate: string;
  spo2: string;
  respRate: string;
  height: string;
  weight: string;
  isArchivedMode: boolean;
  handleStartConsultation: () => Promise<void>;
  queueExpanded: boolean;
  loadingAppointments: boolean;
  appointments: AppointmentItem[];
  queueToggle: React.RefObject<HTMLButtonElement | null>;
  setQueueExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  viewMode: DoctorViewMode;
  pendingPatientFocus: React.RefObject<number | null>;
  selectPatient: (app: AppointmentItem) => void;
}

export default function ConsultationRoster({
  selectedApp,
  patientHeading,
  handleViewPatientHistory,
  openPrescriptionHistory,
  openClearanceHistory,
  isBookingMode,
  openImmunizationModal,
  bpSystolic,
  bpDiastolic,
  temperature,
  pulseRate,
  spo2,
  respRate,
  height,
  weight,
  isArchivedMode,
  handleStartConsultation,
  queueExpanded,
  loadingAppointments,
  appointments,
  queueToggle,
  setQueueExpanded,
  viewMode,
  pendingPatientFocus,
  selectPatient,
}: Props) {
  return (
    <aside className="doctor-context" aria-label="Patient context and queue">
      {/* Patient safety strip */}
      {selectedApp && (
        <section key={selectedApp.appointment_id} className="doctor-patient-card" data-workspace-view aria-labelledby="doctor-patient-name">
          <div className="doctor-patient-identity">
            <div className="doctor-patient-heading">
              <div className="doctor-patient-monogram" aria-hidden="true">
                {selectedApp.first_name?.trim().charAt(0)}{selectedApp.last_name?.trim().charAt(0)}
              </div>
              <div className="doctor-patient-title">
                <h2 id="doctor-patient-name" ref={patientHeading} tabIndex={-1}>
                  {selectedApp.first_name} {selectedApp.last_name}
                </h2>
                <div className="doctor-patient-meta">
                  <span>{selectedApp.student_no || 'Staff'}</span>
                  <span>{selectedApp.course || 'PSU Lingayen'}</span>
                </div>
              </div>
              <span
                style={{
                  background: STATUS_STYLE(selectedApp.status).bg,
                  color: STATUS_STYLE(selectedApp.status).color,
                  fontSize: 10.5,
                  fontWeight: 800,
                  letterSpacing: 0.3,
                  padding: '3px 10px',
                  borderRadius: T.radius.pill,
                }}
              >
                {STATUS_STYLE(selectedApp.status).text}
              </span>
            </div>

            <div className="doctor-patient-safety">
              {([
                ['Allergies', 'health_and_safety', selectedApp.allergies?.trim() || 'None reported'],
                ['Conditions', 'medical_information', selectedApp.chronic_conditions?.trim() || 'None'],
              ] as const).map(([label, icon, value]) => {
                const alert = label === 'Allergies' && !/^(none|none reported)$/i.test(value);
                return (
                  <div key={label} className="doctor-safety-item">
                    <Icon name={icon} size={16} />
                    {value.length > 56 ? (
                      <details className="doctor-safety-details">
                        <summary>
                          <strong>{label}</strong>
                          <span className="doctor-safety-preview" data-alert={alert}>{value.slice(0, 56)}…</span>
                        </summary>
                        <p data-alert={alert}>{value}</p>
                      </details>
                    ) : (
                      <div><strong>{label}</strong> <span data-alert={alert}>{value}</span></div>
                    )}
                  </div>
                );
              })}
            </div>
            <details className="doctor-patient-details">
              <summary>Patient details</summary>
              <div className="doctor-patient-facts">
                <span><b>Blood type</b> {selectedApp.blood_type || 'Not recorded'}</span>
                <span>
                  <b style={{ color: T.textSub }}>H:</b>{' '}
                  {selectedApp.height ? `${selectedApp.height} cm` : '—'}
                </span>
                <span>
                  <b style={{ color: T.textSub }}>W:</b>{' '}
                  {selectedApp.weight ? `${selectedApp.weight} kg` : '—'}
                </span>
                <span>
                  <b style={{ color: T.textSub }}>Sex:</b>{' '}
                  {selectedApp.sex || 'Not recorded'}
                </span>
                <span>
                  <b style={{ color: T.textSub }}>DOB / Age:</b>{' '}
                  {selectedApp.date_of_birth
                    ? `${selectedApp.date_of_birth.split('T')[0]}${selectedApp.age != null ? ` (${selectedApp.age} yrs)` : ''}`
                    : 'Not recorded'}
                </span>
                <span>
                  <b style={{ color: T.textSub }}>BMI:</b>{' '}
                  {selectedApp.bmi
                    ? `${selectedApp.bmi} · ${selectedApp.bmi_category || ''}`
                    : 'Not available'}
                </span>
                {selectedApp.health_profile_updated_at && (
                  <span style={{ color: T.textMuted, fontStyle: 'italic' }}>
                    Last verified:{' '}
                    {new Date(
                      selectedApp.health_profile_updated_at
                    ).toLocaleDateString()}
                  </span>
                )}
              </div>
            </details>
          </div>

          <details className="doctor-patient-details">
            <summary>Patient records</summary>
            <div className="doctor-patient-actions">
              <button
                type="button"
                onClick={handleViewPatientHistory}
                className="doctor-record-action"
              >
                <Icon name="article" size={14} /> Past EMR history
              </button>

              <button
                type="button"
                onClick={() =>
                  openPrescriptionHistory(
                    selectedApp.patient_id,
                    `${selectedApp.first_name} ${selectedApp.last_name}`
                  )
                }
                className="doctor-record-action"
                title="Prescriptions you issued to this patient"
              >
                <Icon name="medication" size={14} /> My prescriptions
              </button>


              <button
                type="button"
                onClick={() =>
                  openClearanceHistory(
                    selectedApp.patient_id,
                    `${selectedApp.first_name} ${selectedApp.last_name}`
                  )
                }
                className="doctor-record-action"
                title="Clearances you issued to this patient"
              >
                <Icon name="description" size={14} /> My clearances
              </button>

              {!isBookingMode && (
                <button
                  type="button"
                  onClick={openImmunizationModal}
                  className="doctor-record-action"
                  title="View and append immunization records"
                >
                  <Icon name="vaccines" size={14} /> Immunizations
                </button>
              )}

            </div>
          </details>
          <section className="doctor-vitals-strip" aria-labelledby="doctor-vitals-title">
            <div className="doctor-vitals-heading">
              <h3 id="doctor-vitals-title">Nurse-recorded vitals</h3>
              <span><Icon name="lock" size={13} /> Read only</span>
            </div>
            <dl className="doctor-vitals-grid">
              {[
                { label: 'BP sys', fullLabel: 'Systolic blood pressure', value: bpSystolic },
                { label: 'BP dia', fullLabel: 'Diastolic blood pressure', value: bpDiastolic },
                { label: 'Temp (°C)', value: temperature },
                { label: 'Pulse bpm', value: pulseRate },
                { label: 'SpO₂ %', value: spo2 },
                { label: 'Resp cpm', value: respRate },
                { label: 'Height cm', value: height },
                { label: 'Weight kg', value: weight },
              ].map(({ label, fullLabel, value }) => (
                <div key={label}>
                  <dt>{fullLabel ? <abbr title={fullLabel}>{label}</abbr> : label}</dt>
                  <dd data-missing={!value}>{value || 'Not recorded'}</dd>
                </div>
              ))}
            </dl>
          </section>
          {!isArchivedMode && !isBookingMode && selectedApp.status !== 'serving' && (
              <button
                type="button"
                onClick={handleStartConsultation}
                style={{ ...btnPrimary }}
              >
                ▶ Begin consultation
              </button>
          )}
        </section>
      )}

      <section data-workspace-view className="doctor-roster" aria-labelledby="doctor-roster-title" data-expanded={queueExpanded || !selectedApp}>
        <div className="doctor-roster-heading">
          <h2 id="doctor-roster-title">Patients</h2>
          {!loadingAppointments && <span>{appointments.length} {appointments.length === 1 ? 'record' : 'records'}</span>}
        </div>
        {selectedApp && (
          <button type="button" ref={queueToggle} className="doctor-roster-toggle" aria-controls="doctor-roster-list"
            aria-expanded={queueExpanded} onClick={() => setQueueExpanded((expanded) => !expanded)}>
            {queueExpanded ? 'Hide queue' : 'Change patient'}
            <Icon name={queueExpanded ? 'expand_less' : 'expand_more'} size={18} />
          </button>
        )}
        <div id="doctor-roster-list">
          {loadingAppointments ? (
            <p className="doctor-roster-empty" role="status">Loading patients…</p>
          ) : appointments.length === 0 ? (
            <p className="doctor-roster-empty">
              {viewMode === 'active' ? 'The consultation queue is empty.'
                : viewMode === 'scheduled' ? 'No upcoming bookings.'
                : 'No archived consultations.'}
            </p>
          ) : (
            <ul className="doctor-queue-grid">
              {appointments.map((app) => {
                const isSelected = selectedApp?.appointment_id === app.appointment_id;
                const badge = STATUS_STYLE(app.status);
                return (
                  <li key={app.appointment_id}>
                    <button type="button" className="doctor-queue-item" aria-pressed={isSelected}
                      onClick={() => {
                        const toggle = queueToggle.current;
                        const collapsible = Boolean(toggle?.getClientRects().length);
                        if (isSelected && !collapsible) return;
                        if (isSelected) {
                          toggle?.focus();
                        } else {
                          pendingPatientFocus.current = app.appointment_id;
                          selectPatient(app);
                        }
                        setQueueExpanded(false);
                      }}>
                      <span className="doctor-queue-top">
                        <strong className="doctor-queue-name">{app.first_name} {app.last_name}</strong>
                        <span className="doctor-queue-status" style={{ background: badge.bg, color: badge.color }}>
                          {badge.text}
                        </span>
                      </span>
                      <span className="doctor-queue-meta">
                        {viewMode === 'active' && (app.status === 'checked_in' || app.status === 'serving') && app.queue_ticket && <span className="doctor-queue-ticket">{app.queue_ticket}</span>}
                        <span>{app.appointment_type}</span>
                        <span>{[app.date_str, app.time_slot].filter(Boolean).join(' · ')}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </aside>
  );
}
