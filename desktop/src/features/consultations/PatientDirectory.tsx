import type { usePatientHistory } from './usePatientHistory';
import HistoryPageControls from './HistoryPageControls';
import React from 'react';
import { T, btnPrimary, btnGhost, inputStyle } from '../../theme';
import Icon from '../../shared/ui/Icon';

interface Props {
  handleSearchPatientDirectory: (e?: React.FormEvent) => Promise<void>;
  patientSearchQuery: string;
  setPatientSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  isSearchingPatients: boolean;
  searchResults: any[];
  selectedDirectoryPatient: any;
  loadPatientTimeline: (patient: any) => void;
  loadingTimeline: boolean;
  directoryTimeline: any[];
  openPrescriptionHistory: (patientId: number, patientName: string) => Promise<void>;
  openClearanceHistory: (patientId: number, patientName: string) => Promise<void>;
  timelinePage: ReturnType<typeof usePatientHistory>;
  handleOpenAttachment: (attachmentId: number, fileName: string, mimeType?: string) => Promise<void>;
  openingAttachmentId: number | null;
}

export default function PatientDirectory({
  handleSearchPatientDirectory,
  patientSearchQuery,
  setPatientSearchQuery,
  isSearchingPatients,
  searchResults,
  selectedDirectoryPatient,
  loadPatientTimeline,
  loadingTimeline,
  directoryTimeline,
  openPrescriptionHistory,
  openClearanceHistory,
  timelinePage,
  handleOpenAttachment,
  openingAttachmentId,
}: Props) {
  return (
    <section data-workspace-view className="doctor-directory" aria-label="Patient directory">
      <form
        onSubmit={handleSearchPatientDirectory}
        className="doctor-archive-search"
      >
        <input
          style={inputStyle}
          aria-label="Find a patient by ID, name, or email"
          placeholder="Patient ID, name, or email"
          value={patientSearchQuery}
          onChange={(e) => setPatientSearchQuery(e.target.value)}
        />
        <button type="submit" disabled={isSearchingPatients} style={btnPrimary}>
          {isSearchingPatients ? 'Searching…' : 'Search'}
        </button>
      </form>

      <div className="doctor-archive">
        <aside>
          <div
            style={{
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: 1.4,
              color: T.textMuted,
              textTransform: 'uppercase',
              marginBottom: 10,
            }}
          >
            Matched patients ({searchResults?.length ?? 0})
          </div>
          {!searchResults?.length ? (
            <p style={{ fontSize: 12, color: T.textMuted, lineHeight: 1.5 }}>
              {searchResults ? 'No matching patients.' : 'Search for a patient to see results.'}
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {searchResults.map((p) => {
                const isSel = selectedDirectoryPatient?.user_id === p.user_id;
                return (
                  <button
                    key={p.user_id}
                    type="button"
                    aria-pressed={isSel}
                    onClick={() => loadPatientTimeline(p)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: T.radius.md,
                      border: `1.5px solid ${isSel ? T.primary : T.border}`,
                      background: isSel ? T.primaryTint : T.surface,
                      cursor: 'pointer',
                      fontFamily: T.font,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 13.5,
                        fontWeight: 700,
                        color: T.text,
                      }}
                    >
                      {p.first_name} {p.last_name}
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: T.primary,
                        fontWeight: 700,
                        marginTop: 2,
                      }}
                    >
                      {p.identifier_no}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: T.textSub,
                        marginTop: 2,
                      }}
                    >
                      {p.affiliation}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        <div>
          {!selectedDirectoryPatient ? (
            <div
              style={{
                padding: '60px 20px',
                textAlign: 'center',
                color: T.textMuted,
                fontSize: 13,
                lineHeight: 1.6,
              }}
            >
              Select a patient from the search results to inspect their chronological
              EMR timeline.
            </div>
          ) : loadingTimeline && directoryTimeline.length === 0 ? (
            <p style={{ color: T.textSub, fontSize: 13 }}>
              Loading clinical timeline…
            </p>
          ) : (
            <div>
              <div
                style={{
                  background: T.sage100,
                  padding: '14px 18px',
                  borderRadius: T.radius.md,
                  marginBottom: 18,
                }}
              >
                <h4
                  style={{
                    margin: 0,
                    color: T.text,
                    fontSize: 15,
                    fontWeight: 800,
                  }}
                >
                  {selectedDirectoryPatient.first_name}{' '}
                  {selectedDirectoryPatient.last_name}
                  <span
                    style={{
                      color: T.primary,
                      marginLeft: 8,
                      fontSize: 13,
                    }}
                  >
                    ({selectedDirectoryPatient.identifier_no})
                  </span>
                </h4>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: T.textSub }}>
                  <b>Affiliation:</b> {selectedDirectoryPatient.affiliation} ·{' '}
                  <b>Blood:</b> {selectedDirectoryPatient.blood_type || 'Unknown'} ·{' '}
                  <b>Allergies:</b>{' '}
                  <span style={{ color: T.danger, fontWeight: 700 }}>
                    {selectedDirectoryPatient.allergies}
                  </span>
                </p>
                                    <button
                  type="button"
                  onClick={() =>
                    openPrescriptionHistory(
                      selectedDirectoryPatient.user_id,
                      `${selectedDirectoryPatient.first_name} ${selectedDirectoryPatient.last_name}`
                    )
                  }
                  style={{
                    ...btnGhost,
                    marginTop: 10,
                    color: T.primary,
                    borderColor: T.primaryTint,
                  }}
                  title="Prescriptions you issued to this patient"
                >
                  <Icon name="medication" size={14} /> My prescriptions
                </button>
                                    <button
                  type="button"
                  onClick={() =>
                    openClearanceHistory(
                      selectedDirectoryPatient.user_id,
                      `${selectedDirectoryPatient.first_name} ${selectedDirectoryPatient.last_name}`
                    )
                  }
                  style={{
                    ...btnGhost,
                    marginTop: 10,
                    marginLeft: 8,
                    color: T.primary,
                    borderColor: T.primaryTint,
                  }}
                  title="Clearances you issued to this patient"
                >
                  <Icon name="description" size={14} /> My clearances
                </button>
              </div>

              <div
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  letterSpacing: 1.4,
                  color: T.textMuted,
                  textTransform: 'uppercase',
                  marginBottom: 10,
                }}
              >
                Chronological encounter history ({directoryTimeline.length} loaded)
              </div>

              {directoryTimeline.length === 0 ? (
                !timelinePage.error && <p style={{ fontSize: 13, color: T.textSub }}>
                  No prior encounters on record.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {directoryTimeline.map((item) => (
                    <div
                      key={item.emr_id}
                      style={{
                        border: `1px solid ${T.border}`,
                        borderRadius: T.radius.md,
                        padding: 16,
                        background: T.surface,
                        boxShadow: T.shadow.xs,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          marginBottom: 8,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 800,
                            color: T.primary,
                          }}
                        >
                          {new Date(item.encounter_date).toLocaleDateString()} ·{' '}
                          {new Date(item.encounter_date).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span style={{ fontSize: 11.5, color: T.textSub }}>
                          Dr. {item.doctor_last_name}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 13,
                          marginBottom: 4,
                          color: T.text,
                        }}
                      >
                        <b>Complaint:</b> {item.chief_complaint}
                      </div>
                      <div
                        style={{
                          fontSize: 13,
                          marginBottom: 4,
                          color: T.info,
                        }}
                      >
                        <b>Diagnosis:</b> {item.diagnosis}
                      </div>
                      {item.treatment_plan && (
                        <div
                          style={{
                            fontSize: 12.5,
                            color: T.textSub,
                            marginBottom: 4,
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          <b>Plan:</b> {item.treatment_plan}
                        </div>
                      )}

                      {item.vitals && item.vitals.filter(Boolean).length > 0 && (
                        <div
                          style={{
                            display: 'flex',
                            gap: 6,
                            flexWrap: 'wrap',
                            marginTop: 8,
                          }}
                        >
                          {item.vitals
                            .filter(Boolean)
                            .map((v: any, vi: number) => (
                              <span
                                key={vi}
                                style={{
                                  fontSize: 11,
                                  background: T.sage100,
                                  color: T.textSub,
                                  padding: '3px 8px',
                                  borderRadius: T.radius.xs,
                                  fontFamily: T.mono,
                                  fontWeight: 600,
                                }}
                              >
                                {v.metric}:{' '}
                                <b style={{ color: T.text }}>
                                  {v.value} {v.unit}
                                </b>
                              </span>
                            ))}
                        </div>
                      )}

                      {item.attachments && item.attachments.length > 0 && (
                        <div
                          style={{
                            marginTop: 10,
                            paddingTop: 10,
                            borderTop: `1px dashed ${T.border}`,
                            display: 'flex',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          {item.attachments.map((att: any) => (
                            <button
                              key={att.attachment_id}
                              type="button"
                              onClick={() =>
                                handleOpenAttachment(att.attachment_id, att.file_name)
                              }
                              disabled={openingAttachmentId === att.attachment_id}
                              style={{
                                fontSize: 11.5,
                                color: T.info,
                                fontWeight: 700,
                                background: T.infoSoft,
                                padding: '4px 10px',
                                borderRadius: T.radius.xs,
                                border: `1px solid ${T.infoBorder}`,
                                cursor: 'pointer',
                              }}
                            >
                              <Icon name="attach_file" size={14} /> {att.file_name}{' '}
                              {openingAttachmentId === att.attachment_id
                                ? '(Loading…)'
                                : ''}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <HistoryPageControls page={timelinePage} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
