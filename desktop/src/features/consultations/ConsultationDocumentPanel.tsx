import { navigateTabs } from '../../shared/ui/tabKeyboard';
import ConsultationDocuments from './ConsultationDocuments';
import React from 'react';
import PrescriptionGenerator from '../documents/PrescriptionGenerator';
import { btnPrimary } from '../../theme';
import type { AppointmentItem } from './DoctorConsole';

interface Props {
  activeWorkspacePanel: "encounter" | "documents" | "dental";
  isArchivedMode: boolean;
  docType: "rx" | "clearance";
  setDocType: React.Dispatch<React.SetStateAction<"rx" | "clearance">>;
  selectedApp: AppointmentItem;
  openIssuedPdf: (kind: "prescriptions" | "clearances", id: number, onError?: (message: string) => void) => Promise<boolean>;
  handleDownloadPdf: (kind: "prescriptions" | "clearances", id: number, onError?: (message: string) => void) => Promise<void>;
  signatureStatus: "error" | "checking" | "enrolled" | "missing";
  setShowSignature: React.Dispatch<React.SetStateAction<boolean>>;
  setFeedbackMsg: React.Dispatch<React.SetStateAction<{ text: string; type: "success" | "error"; pdfKind?: "prescriptions" | "clearances"; pdfId?: number } | null>>;
  showRxHistoryModal: boolean;
  openPrescriptionHistory: (patientId: number, patientName: string) => Promise<void>;
  patientReviewName: string;
  clearancePurpose: string;
  setClearancePurpose: React.Dispatch<React.SetStateAction<string>>;
  setClearancePurposeOther: React.Dispatch<React.SetStateAction<string>>;
  clearancePurposeOther: string;
  setClearanceExpiryDate: React.Dispatch<React.SetStateAction<string>>;
  clearanceExpiryDate: string;
  clearanceRemarks: string;
  setClearanceRemarks: React.Dispatch<React.SetStateAction<string>>;
  setClearanceError: React.Dispatch<React.SetStateAction<string>>;
  setClearanceConfirmation: React.Dispatch<React.SetStateAction<boolean>>;
  isIssuingClearance: boolean;
}

export default function ConsultationDocumentPanel({
  activeWorkspacePanel,
  isArchivedMode,
  docType,
  setDocType,
  selectedApp,
  openIssuedPdf,
  handleDownloadPdf,
  signatureStatus,
  setShowSignature,
  setFeedbackMsg,
  showRxHistoryModal,
  openPrescriptionHistory,
  patientReviewName,
  clearancePurpose,
  setClearancePurpose,
  setClearancePurposeOther,
  clearancePurposeOther,
  setClearanceExpiryDate,
  clearanceExpiryDate,
  clearanceRemarks,
  setClearanceRemarks,
  setClearanceError,
  setClearanceConfirmation,
  isIssuingClearance,
}: Props) {
  return (
    <section data-workspace-view id="doctor-document-panel" className="doctor-panel doctor-document-panel"
      role="tabpanel" aria-labelledby="doctor-tab-documents" tabIndex={0} hidden={activeWorkspacePanel !== 'documents'}>
      <div className="doctor-panel-header">
        <h3 id="doctor-document-title" className="doctor-panel-title">
          {isArchivedMode ? 'Issued documents' : 'Document issuance'}
        </h3>
        <div className="doctor-document-types" role="tablist" aria-label="Document type"
          onKeyDown={event => navigateTabs(event, false)}
        >
          {[
            { id: 'rx' as const, label: 'Prescription' },
            { id: 'clearance' as const, label: 'Clearance' },
          ].map((tab) => {
            const isActive = docType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`doctor-document-tab-${tab.id}`}
                aria-controls={`doctor-document-${tab.id}`}
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setDocType(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div id="doctor-document-rx" role="tabpanel" aria-labelledby="doctor-document-tab-rx"
        tabIndex={0} hidden={docType !== 'rx'}>
        {isArchivedMode ? <ConsultationDocuments
          key={`rx-${selectedApp.appointment_id}`}
          patientId={selectedApp.patient_id} appointmentId={selectedApp.appointment_id}
          kind="prescriptions" active={activeWorkspacePanel === 'documents' && docType === 'rx'}
          onViewPdf={openIssuedPdf} onDownloadPdf={handleDownloadPdf}
        /> : <PrescriptionGenerator
          key={selectedApp?.appointment_id}
          active={docType === 'rx'}
          patientUserId={selectedApp?.patient_id ?? 0}
          appointmentId={selectedApp?.appointment_id}
          verifiedPatient={{
            first_name: selectedApp?.first_name || '',
            last_name: selectedApp?.last_name || '',
            student_no: selectedApp?.student_no || '',
            course: selectedApp?.course || '',
            allergies: selectedApp?.allergies || 'None',
            date_of_birth: selectedApp?.date_of_birth,
            age: selectedApp?.age,
            sex: selectedApp?.sex,
          }}
          initialNotes={isArchivedMode ? selectedApp?.past_dietary_notes : undefined}
          isArchived={isArchivedMode}
          signatureEnrolled={
            signatureStatus === 'checking' || signatureStatus === 'error'
              ? null
              : signatureStatus === 'enrolled'
          }
          onSignatureRequired={() => setShowSignature(true)}
          onPrescriptionIssued={(info) => {
            setFeedbackMsg({
              text: `Prescription #${info.prescriptionId} recorded and signed.`,
              type: 'success',
              pdfKind: 'prescriptions',
              pdfId: info.prescriptionId,
            });
            if (showRxHistoryModal && selectedApp) void openPrescriptionHistory(selectedApp.patient_id, patientReviewName);
            if (info.pdfAvailable) void openIssuedPdf('prescriptions', info.prescriptionId);
          }}
          onPrescriptionError={(message) => {
            setFeedbackMsg({ text: message, type: 'error' });
          }}
        />}
      </div>
      <div id="doctor-document-clearance" className="doctor-clearance-fields" role="tabpanel"
        aria-labelledby="doctor-document-tab-clearance" tabIndex={0} hidden={docType !== 'clearance'}>
        {isArchivedMode ? <ConsultationDocuments
          key={`clearance-${selectedApp.appointment_id}`}
          patientId={selectedApp.patient_id} appointmentId={selectedApp.appointment_id}
          kind="clearances" active={activeWorkspacePanel === 'documents' && docType === 'clearance'}
          onViewPdf={openIssuedPdf} onDownloadPdf={handleDownloadPdf}
        /> : <>
          <div>
            <label htmlFor="clearance-purpose">Clearance purpose</label>
            <select
              className="field-input"
              id="clearance-purpose" value={clearancePurpose}
              disabled={isArchivedMode}
              onChange={(e) => {
                setClearancePurpose(e.target.value);
                if (e.target.value !== 'Other') setClearancePurposeOther('');
              }}
            >
              <option value="">Select a purpose</option>
              <option value="On-the-Job Training (OJT) Medical Clearance">
                On-the-Job Training (OJT) Medical Clearance
              </option>
              <option value="SCUAA / Sports Athletic Meet Participation">
                SCUAA / Sports Athletic Meet Participation
              </option>
              <option value="Academic Readmission / Excuse Certificate">
                Academic Readmission / Excuse Certificate
              </option>
              <option value="Annual Campus Physical Examination">
                Annual Campus Physical Examination
              </option>
              <option value="Other">Other</option>
            </select>
          </div>
          {clearancePurpose === 'Other' && (
            <div>
              <label htmlFor="clearance-purpose-other">Specify purpose</label>
              <input
                className="field-input"
                id="clearance-purpose-other"
                type="text"
                value={clearancePurposeOther}
                onChange={(e) => setClearancePurposeOther(e.target.value)}
                maxLength={100}
                placeholder="Enter clearance purpose"
                disabled={isArchivedMode}
              />
            </div>
          )}

          <div>
            <div className="doctor-clearance-validity">
              <label htmlFor="clearance-expiry">Validity / expiration date</label>
              {!isArchivedMode && (
                <div className="doctor-clearance-shortcuts">
                  {[
                    { label: '+30d', days: 30 },
                    { label: '+6mo', months: 6 },
                    { label: '+1y', years: 1 },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        const d = new Date();
                        if (opt.days) d.setDate(d.getDate() + opt.days);
                        if (opt.months) d.setMonth(d.getMonth() + opt.months);
                        if (opt.years)
                          d.setFullYear(d.getFullYear() + opt.years);
                        setClearanceExpiryDate(
                          d.toISOString().split('T')[0]
                        );
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <input
              className="field-input"
              type="date"
              id="clearance-expiry" value={clearanceExpiryDate}
              disabled={isArchivedMode}
              readOnly={isArchivedMode}
              onChange={(e) => setClearanceExpiryDate(e.target.value)}
              required
            />
          </div>

          <div className="doctor-clearance-remarks">
            <label htmlFor="clearance-remarks">Clinical fitness statement</label>
            <textarea
              className="field-input"
              rows={5}
              id="clearance-remarks" value={clearanceRemarks}
              disabled={isArchivedMode}
              readOnly={isArchivedMode}
              onChange={(e) => setClearanceRemarks(e.target.value)}
            />
          </div>

          <button
            type="button"
            className="doctor-clearance-submit"
            onClick={() => { setClearanceError(''); setClearanceConfirmation(true); }}
            disabled={
              !selectedApp ||
              isIssuingClearance ||
              selectedApp.status === 'scheduled' ||
              isArchivedMode
            }
            style={{
              ...btnPrimary,
              opacity:
                !selectedApp ||
                isIssuingClearance ||
                selectedApp.status === 'scheduled' ||
                isArchivedMode
                  ? 0.5
                  : 1,
              cursor:
                !selectedApp ||
                isIssuingClearance ||
                selectedApp.status === 'scheduled' ||
                isArchivedMode
                  ? 'not-allowed'
                  : 'pointer',
            }}
          >
            {isArchivedMode
              ? 'Clearance already archived'
              : isIssuingClearance
              ? 'Signing & spooling…'
              : '️ Issue, sign & print clearance'}
          </button>
        </>}
      </div>
    </section>
  );
}
