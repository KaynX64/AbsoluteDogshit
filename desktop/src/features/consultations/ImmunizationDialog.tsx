import Dialog from '../../shared/ui/Dialog';
import React from 'react';
import { T, btnPrimary, btnGhost, inputStyle } from '../../theme';
import Icon from '../../shared/ui/Icon';
import type { AppointmentItem } from './DoctorConsole';

const COMMON_VACCINES = [
  'COVID-19 Primary Series',
  'COVID-19 Booster',
  'Influenza (Flu) 2026',
  'Hepatitis B',
  'Tetanus Toxoid',
  'Measles-Mumps-Rubella (MMR)',
  'Varicella (Chickenpox)',
  'HPV',
  'Pneumococcal',
  'Rabies (Post-exposure)',
  'Meningococcal',
  'Typhoid',
];



interface Props {
  savingImmunizations: boolean;
  closeImmunizationModal: () => void;
  selectedApp: AppointmentItem;
  patientImmunizations: string[];
  loadingImmunizations: boolean;
  newImmunizations: string[];
  handleQuickAddImmunization: (name: string) => void;
  handleAddCustomImmunization: () => void;
  customImmunizationInput: string;
  setCustomImmunizationInput: React.Dispatch<React.SetStateAction<string>>;
  handleRemoveNewImmunization: (idx: number) => void;
  immunizationFeedback: { text: string; type: "success" | "error" } | null;
  handleSaveImmunizations: () => Promise<void>;
}

export default function ImmunizationDialog({
  savingImmunizations,
  closeImmunizationModal,
  selectedApp,
  patientImmunizations,
  loadingImmunizations,
  newImmunizations,
  handleQuickAddImmunization,
  handleAddCustomImmunization,
  customImmunizationInput,
  setCustomImmunizationInput,
  handleRemoveNewImmunization,
  immunizationFeedback,
  handleSaveImmunizations,
}: Props) {
  return (
    <Dialog label="Immunizations" size="wide" busy={savingImmunizations} onDismiss={closeImmunizationModal}>
      <div
        className="modal-card"
        style={{ maxWidth: 660, padding: 0, overflow: 'hidden' }}
      >
        {/* Header */}
        <div
          style={{
            padding: '22px 26px 18px',
            borderBottom: `1px solid ${T.border}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              minWidth: 0,
            }}
          >
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: T.radius.md,
                background: T.primaryTint,
                display: 'grid',
                placeItems: 'center',
                fontSize: 20,
                flexShrink: 0,
              }}
            >
              <Icon name="vaccines" size={14} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 tabIndex={-1} data-dialog-initial
                style={{
                  margin: 0,
                  fontSize: 17,
                  fontWeight: 800,
                  color: T.text,
                }}
              >
                Immunization records
              </h3>
              <p
                style={{
                  margin: '3px 0 0',
                  fontSize: 12.5,
                  color: T.textSub,
                }}
              >
                {selectedApp.first_name} {selectedApp.last_name} ·{' '}
                {selectedApp.student_no || 'PSU Member'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={savingImmunizations}
            onClick={closeImmunizationModal}
            style={{
              background: 'none',
              border: 'none',
              fontSize: 20,
              cursor: 'pointer',
              color: T.textSub,
              lineHeight: 1,
              padding: 4,
            }}
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            padding: '20px 26px',
            maxHeight: '66vh',
            overflowY: 'auto',
          }}
        >
          {/* Currently on record */}
          <div style={{ marginBottom: 22 }}>
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                letterSpacing: 1.4,
                color: T.textMuted,
                textTransform: 'uppercase',
                marginBottom: 10,
              }}
            >
              Currently on record ({patientImmunizations.length})
            </div>

            {loadingImmunizations ? (
              <div
                style={{
                  fontSize: 13,
                  color: T.textMuted,
                  padding: '12px 0',
                }}
              >
                Loading records…
              </div>
            ) : patientImmunizations.length === 0 ? (
              <div
                style={{
                  padding: '14px 18px',
                  background: T.sage50,
                  border: `1px dashed ${T.border}`,
                  borderRadius: T.radius.md,
                  fontSize: 12.5,
                  color: T.textMuted,
                  fontStyle: 'italic',
                }}
              >
                No immunization records yet. Add the first one below.
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {patientImmunizations.map((imm, idx) => (
                  <span
                    key={idx}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 12px',
                      background: T.successSoft,
                      color: T.success,
                      border: `1px solid ${T.successBorder}`,
                      borderRadius: T.radius.pill,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    <Icon name="check" size={14} /> {imm}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Quick-add */}
          <div style={{ marginBottom: 22 }}>
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                letterSpacing: 1.4,
                color: T.textMuted,
                textTransform: 'uppercase',
                marginBottom: 10,
              }}
            >
              Quick-add common vaccines
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {COMMON_VACCINES.map((v) => {
                const lower = v.toLowerCase();
                const disabled =
                  patientImmunizations.some(
                    (p) => p.toLowerCase() === lower
                  ) ||
                  newImmunizations.some((p) => p.toLowerCase() === lower);
                return (
                  <button
                    key={v}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleQuickAddImmunization(v)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: T.radius.pill,
                      border: `1px solid ${
                        disabled ? T.borderSoft : T.border
                      }`,
                      background: disabled ? T.sage50 : T.surface,
                      color: disabled ? T.textFaint : T.text,
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: disabled ? 'not-allowed' : 'pointer',
                      fontFamily: T.font,
                      transition: 'all 120ms ease',
                    }}
                  >
                    + {v}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom input */}
          <div style={{ marginBottom: 22 }}>
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                letterSpacing: 1.4,
                color: T.textMuted,
                textTransform: 'uppercase',
                marginBottom: 10,
              }}
            >
              Or type a custom entry
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddCustomImmunization();
              }}
              style={{ display: 'flex', gap: 8 }}
            >
              <input
                style={{ ...inputStyle, flex: 1 }}
                placeholder="e.g. Anti-rabies dose 2 of 3"
                value={customImmunizationInput}
                onChange={(e) => setCustomImmunizationInput(e.target.value)}
                maxLength={120}
              />
              <button
                type="submit"
                disabled={!customImmunizationInput.trim()}
                style={{
                  ...btnPrimary,
                  padding: '10px 20px',
                  opacity: customImmunizationInput.trim() ? 1 : 0.5,
                  cursor: customImmunizationInput.trim()
                    ? 'pointer'
                    : 'not-allowed',
                }}
              >
                Add
              </button>
            </form>
          </div>

          {/* Pending additions */}
          {newImmunizations.length > 0 && (
            <div
              style={{
                padding: 16,
                background: T.primaryTint,
                borderRadius: T.radius.md,
                border: `1px solid ${T.sage300}`,
              }}
            >
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 800,
                  letterSpacing: 1.4,
                  color: T.primary,
                  textTransform: 'uppercase',
                  marginBottom: 10,
                }}
              >
                Pending additions ({newImmunizations.length})
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {newImmunizations.map((imm, idx) => (
                  <span
                    key={idx}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '6px 8px 6px 12px',
                      background: T.surface,
                      color: T.primary,
                      border: `1px solid ${T.sage300}`,
                      borderRadius: T.radius.pill,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    {imm}
                    <button
                      type="button"
                      onClick={() => handleRemoveNewImmunization(idx)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: T.textSub,
                        fontSize: 13,
                        lineHeight: 1,
                        padding: 0,
                        width: 16,
                        height: 16,
                        display: 'grid',
                        placeItems: 'center',
                        borderRadius: '50%',
                        fontFamily: T.font,
                      }}
                      title="Remove"
                    >
                      <Icon name="close" size={14} />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {immunizationFeedback && (
            <div role={immunizationFeedback.type === 'error' ? 'alert' : 'status'}
              style={{
                marginTop: 16,
                padding: '12px 16px',
                borderRadius: T.radius.md,
                fontSize: 12.5,
                fontWeight: 600,
                background:
                  immunizationFeedback.type === 'success'
                    ? T.successSoft
                    : T.dangerSoft,
                color:
                  immunizationFeedback.type === 'success'
                    ? T.success
                    : T.danger,
                border: `1px solid ${
                  immunizationFeedback.type === 'success'
                    ? T.successBorder
                    : T.dangerBorder
                }`,
              }}
            >
              {immunizationFeedback.text}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '16px 26px',
            borderTop: `1px solid ${T.border}`,
            background: T.sage50,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: 11.5,
              color: T.textMuted,
              fontStyle: 'italic',
            }}
          >
            Records are appended — existing entries are preserved.
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              onClick={closeImmunizationModal}
              style={btnGhost}
              disabled={savingImmunizations}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveImmunizations}
              disabled={savingImmunizations || newImmunizations.length === 0}
              style={{
                ...btnPrimary,
                opacity:
                  savingImmunizations || newImmunizations.length === 0
                    ? 0.5
                    : 1,
                cursor:
                  savingImmunizations || newImmunizations.length === 0
                    ? 'not-allowed'
                    : 'pointer',
              }}
            >
              {savingImmunizations
                ? 'Saving…'
                : `Save ${newImmunizations.length} new record${
                    newImmunizations.length === 1 ? '' : 's'
                  }`}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
