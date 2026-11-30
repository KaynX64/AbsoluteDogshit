import AttachmentPreviewDialog from './AttachmentPreviewDialog';
import ImmunizationDialog from './ImmunizationDialog';
import ConsultationDocumentPanel from './ConsultationDocumentPanel';
import ConsultationRoster from './ConsultationRoster';
import PatientDirectory from './PatientDirectory';
import { usePreviewResource } from '../../shared/ui/usePreviewResource';
import { useTabMotion } from '../../shared/ui/selectionMotion';
import { navigateTabs } from '../../shared/ui/tabKeyboard';
import Dialog from '../../shared/ui/Dialog';
import EncounterEditor from './EncounterEditor';
import type { ToothCondition, ToothRecord } from './Odontogram';
import Odontogram from './Odontogram';
import PrescriptionHistory, { type PrescriptionHistoryRow } from './PrescriptionHistory';
import ClearanceHistory, { type ClearanceHistoryRow } from './ClearanceHistory';
import PastEmrHistory from './PastEmrHistory';
// desktop/src/features/consultations/DoctorConsole.tsx
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { subscribeToDesktopEvents, useDesktopSocket } from '../../platform/realtime/desktopRealtime';
import AnalyticsDashboard from '../analytics/AnalyticsDashboard';
import EmergencyAlertBanner from '../emergency/EmergencyAlertBanner';
import { queueOfflineMutation } from '../../platform/offline/offlineQueue';
import { T, btnPrimary, btnGhost } from '../../theme';
import { API_BASE_URL } from '../../config/api';
import SignatureEnrollment from '../documents/SignatureEnrollment';
import Icon from '../../shared/ui/Icon';
import ClinicalReview, { type ReviewField } from './ClinicalReview';
import './DoctorConsole.css';
import { usePatientHistory } from './usePatientHistory';

/* ── ODONTOGRAM TYPES (declared before use) ─────────────────── */
export type DoctorViewMode =
  | 'active'
  | 'scheduled'
  | 'history'
  | 'archive'
  | 'analytics';

export interface AppointmentItem {
  appointment_id: number;
  time_slot: string;
  date_str: string;
  date_time: string;
  appointment_type: string;
  status: string;
  notes: string;
  cancelled_reason?: string;
  patient_id: number;
  first_name: string;
  last_name: string;
  phone: string;
  student_no: string;
  course: string;
  blood_type: string;
  allergies: string;
  chronic_conditions: string;
  height: number;
  weight: number;
  sex?: 'MALE' | 'FEMALE' | null;
  date_of_birth?: string | null;
  age?: number | null;
  bmi?: number | null;
  bmi_category?: string | null;
  health_profile_updated_at?: string;
  queue_ticket?: string;
  queue_status?: string;
  past_chief_complaint?: string;
  past_diagnosis?: string;
  past_treatment?: string;
  past_dental_chart?: Record<number, ToothRecord> | null;
  past_clinical_notes?: string;
  past_dietary_notes?: string;
}

interface DoctorConsoleProps {
  viewMode?: DoctorViewMode;
  onViewModeChange?: (m: DoctorViewMode) => void;
  currentRole?: string;
}

const LEGACY_SAMPLE_COMPLAINT =
  'Moderate grade fever (38.4 C), sore throat, rhinorrhea, and non-productive hacking cough x 3 days.';
const LEGACY_SAMPLE_DIAGNOSIS =
  'Acute Viral Upper Respiratory Tract Infection / Pharyngitis (ICD-10 J06.9).';
const LEGACY_SAMPLE_TREATMENT = [
  '1. Paracetamol 500mg tab 1 tab q4h PRN for fever > 37.8 C.',
  '2. Cetirizine 10mg tab once daily at bedtime x 5 days.',
  '3. Warm salt water gargles TID; increase oral hydration to 2.5L/day.',
  '4. Advised rest and excuse slip issued for classes.',
].join('\n');

/* Strip any legacy inline odontogram text out of treatment plans */
function stripLegacyOdontogram(text: string): string {
  return (text || '').replace(/\n*\[DENTAL ODONTOGRAM CHART\]:[^\n]*/g, '').trim();
}

function isDefaultDiagnosis(text: string): boolean {
  return text.trim().replace(/[.\s]+$/, '') === LEGACY_SAMPLE_DIAGNOSIS.replace(/[.\s]+$/, '');
}

export default function DoctorConsole({
  viewMode: controlledView,
  currentRole,
}: DoctorConsoleProps = {}) {
  const [internalView] = useState<DoctorViewMode>('active');
  const viewMode = controlledView ?? internalView;
  const [showSignature, setShowSignature] = useState(false);
  const [signatureStatus, setSignatureStatus] = useState<'checking' | 'enrolled' | 'missing' | 'error'>('checking');
  const [signatureStatusError, setSignatureStatusError] = useState<string | null>(null);

  /* Safe dentist detection: prop first, then JWT fallback */
  const isDentist = currentRole
    ? currentRole === 'DENTIST'
    : (() => {
        try {
          const token = localStorage.getItem('valetudo_token');
          if (!token) return false;
          const payload = JSON.parse(atob(token.split('.')[1]));
          return (
            payload.roles?.includes('DENTIST') &&
            !payload.roles?.includes('DOCTOR')
          );
        } catch {
          return false;
        }
      })();

  /* ── Appointments state ─────────────────────────────────────── */
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [selectedApp, setSelectedApp] = useState<AppointmentItem | null>(null);
  const [loadingAppointments, setLoadingAppointments] = useState(false);
  const selectedAppointmentId = useRef<number | null>(null);
  const appointmentRequest = useRef(0);

  /* ── Encounter form state ───────────────────────────────────── */
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [encounterError, setEncounterError] = useState('');
  const [clearanceError, setClearanceError] = useState('');
  const [encounterConfirmation, setEncounterConfirmation] = useState(false);
  const [clearanceConfirmation, setClearanceConfirmation] = useState(false);
  const [isSubmittingEMR, setIsSubmittingEMR] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{
    text: string;
    type: 'success' | 'error';
    pdfKind?: 'prescriptions' | 'clearances';
    pdfId?: number;
  } | null>(null);

  const [attachedFile, setAttachedFile] = useState<File | null>(null);

  /* ── Attachment preview modal ──────────────────────────────── */
  const preview = usePreviewResource();
  const [previewModal, setPreviewModal] = useState<{
    url: string;
    fileName: string;
    mimeType: string;
  } | null>(null);

  /* ── In-consultation diagnostic attachments ───────────────── */
  const [priorAttachments, setPriorAttachments] = useState<{ patientId: number; items: any[] } | null>(null);
  const activePatientAttachments = priorAttachments?.patientId === selectedApp?.patient_id ? priorAttachments?.items ?? [] : [];
  const attachmentRequest = useRef<AbortController | null>(null);
  useEffect(() => () => attachmentRequest.current?.abort(), []);
  const [openingAttachmentId, setOpeningAttachmentId] = useState<number | null>(null);
  useEffect(() => {
    preview.clear();
    setPreviewModal(null);
    setOpeningAttachmentId(null);
  }, [selectedApp?.appointment_id, viewMode]);

  /* ── Odontogram state ──────────────────────────────────────── */
  const [dentalChartData, setDentalChartData] = useState<Record<number, ToothRecord>>({});
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null);

  /* ── Vitals state ──────────────────────────────────────────── */
  const [bpSystolic, setBpSystolic] = useState('');
  const [bpDiastolic, setBpDiastolic] = useState('');
  const [temperature, setTemperature] = useState('');
  const [pulseRate, setPulseRate] = useState('');
  const [spo2, setSpo2] = useState('');
  const [respRate, setRespRate] = useState('');
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');

  /* ── Issuance tab state ────────────────────────────────────── */
  const [docType, setDocType] = useState<'rx' | 'clearance'>('rx');
  const [workspacePanel, setWorkspacePanel] = useState<'encounter' | 'documents' | 'dental'>('documents');
  const [queueExpanded, setQueueExpanded] = useState(false);
  const queueToggle = useRef<HTMLButtonElement>(null);
  const patientHeading = useRef<HTMLHeadingElement>(null);
  const pendingPatientFocus = useRef<number | null>(null);
  const workspaceStart = useRef<HTMLDivElement>(null);
  const encounterFileInput = useRef<HTMLInputElement>(null);
  const [clearancePurpose, setClearancePurpose] = useState('');
  const [clearancePurposeOther, setClearancePurposeOther] = useState('');
  const [clearanceRemarks, setClearanceRemarks] = useState('');
  const [isIssuingClearance, setIsIssuingClearance] = useState(false);
  const [clearanceExpiryDate, setClearanceExpiryDate] = useState('');

  useLayoutEffect(() => {
    if (!selectedApp || pendingPatientFocus.current !== selectedApp.appointment_id) return;
    pendingPatientFocus.current = null;
    patientHeading.current?.focus({ preventScroll: true });
    patientHeading.current?.scrollIntoView({ block: 'start' });
  }, [selectedApp?.appointment_id]);

  useEffect(() => {
    let active = true;

    const checkSignatureStatus = async () => {
      try {
        const token = localStorage.getItem('valetudo_token');
        if (!token) throw new Error('Your session is unavailable. Please sign in again.');

        const res = await fetch(`${API_BASE_URL}/api/signature/me/status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not verify signature status.');

        if (active) {
          setSignatureStatus(data.enrolled ? 'enrolled' : 'missing');
          setSignatureStatusError(null);
        }
      } catch (error) {
        if (active) {
          setSignatureStatus('error');
          setSignatureStatusError(
            error instanceof Error ? error.message : 'Could not verify signature status.'
          );
        }
      }
    };

    void checkSignatureStatus();
    return () => {
      active = false;
    };
  }, []);

  /* ── History modal ─────────────────────────────────────────── */
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const historyPage = usePatientHistory(showHistoryModal ? selectedApp?.patient_id : undefined);
  const { records: patientHistory, loading: loadingHistory } = historyPage;

  /* ── Prescription history modal (issuer-only) ──────────────── */
  const [showRxHistoryModal, setShowRxHistoryModal] = useState(false);
  const [rxHistory, setRxHistory] = useState<PrescriptionHistoryRow[]>([]);
  const [loadingRxHistory, setLoadingRxHistory] = useState(false);
  const [rxHistoryPatientName, setRxHistoryPatientName] = useState('');
  const [rxHistoryError, setRxHistoryError] = useState<string | null>(null);

  /* ── Clearance history modal (issuer-only) ─────────────────── */
  const [showClrHistoryModal, setShowClrHistoryModal] = useState(false);
  const [clrHistory, setClrHistory] = useState<ClearanceHistoryRow[]>([]);
  const [loadingClrHistory, setLoadingClrHistory] = useState(false);
  const [clrHistoryPatientName, setClrHistoryPatientName] = useState('');
  const [clrHistoryError, setClrHistoryError] = useState<string | null>(null);

  /* ── Archive (patient directory) state ────────────────────── */
  const [patientSearchQuery, setPatientSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[] | null>(null);
  const [isSearchingPatients, setIsSearchingPatients] = useState(false);
  const [selectedDirectoryPatient, setSelectedDirectoryPatient] = useState<any | null>(null);
  const timelinePage = usePatientHistory(selectedDirectoryPatient?.user_id);
  const { records: directoryTimeline, loading: loadingTimeline } = timelinePage;

  /* ── Immunization modal state (single source of truth) ────── */
  const [showImmunizationModal, setShowImmunizationModal] = useState(false);
  const [patientImmunizations, setPatientImmunizations] = useState<string[]>([]);
  const [newImmunizations, setNewImmunizations] = useState<string[]>([]);
  const [customImmunizationInput, setCustomImmunizationInput] = useState('');
  const [loadingImmunizations, setLoadingImmunizations] = useState(false);
  const [savingImmunizations, setSavingImmunizations] = useState(false);
  const [immunizationFeedback, setImmunizationFeedback] = useState<{
    text: string;
    type: 'success' | 'error';
  } | null>(null);

  /* ═══════════════════════════════════════════════════════════ */
  /* DATA FETCHERS                                               */
  /* ═══════════════════════════════════════════════════════════ */

  const fetchAppointments = async (mode = viewMode, retainSelection = true) => {
    if (mode === 'analytics' || mode === 'archive') return;
    const request = ++appointmentRequest.current;
    if (!retainSelection) setLoadingAppointments(true);
    const token = localStorage.getItem('valetudo_token');
    let url = `${API_BASE_URL}/api/appointments/today?filter=active`;
    if (mode === 'history') url = `${API_BASE_URL}/api/appointments/today?filter=history`;
    else if (mode === 'scheduled') url = `${API_BASE_URL}/api/appointments/today?filter=scheduled`;

    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (request !== appointmentRequest.current) return;
      if (Array.isArray(data)) {
        const unique = Array.from(
          new Map(data.map((item: AppointmentItem) => [item.appointment_id, item])).values()
        ) as AppointmentItem[];
        setAppointments(unique);

        if (unique.length > 0) {
          const updated = retainSelection && unique.find((a) => a.appointment_id === selectedAppointmentId.current);
          if (updated) setSelectedApp(updated);
          else selectPatient(unique[0]);
        } else {
          selectedAppointmentId.current = null;
          setSelectedApp(null);
          resetForm();
        }
      }
    } catch (err) {
      console.error('Error fetching appointments:', err);
    } finally {
      if (request === appointmentRequest.current) setLoadingAppointments(false);
    }
  };

  const socket = useDesktopSocket();
  useEffect(() => {
    fetchAppointments(viewMode, false);
    const unsubscribe = subscribeToDesktopEvents(socket, (on) => {
      on('appointment:booked', () => fetchAppointments(viewMode, true));
      on('appointment:status_changed', (evt: any) => {
        fetchAppointments(viewMode, true);
        if (evt?.status === 'checked_in' && window.electronAPI?.showNotification) {
          window.electronAPI.showNotification({
            title: 'Patient Triaged & Ready',
            body: 'A student booked under your care has been checked in by the triage nurse.',
          });
        }
      });
      on('queue:updated', () => fetchAppointments(viewMode, true));
      on('appointment:cancelled', () => fetchAppointments(viewMode, true));

      on('reconnect', () => fetchAppointments(viewMode, true));
    });

    return () => {
      appointmentRequest.current += 1;
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, socket]);

  useEffect(() => {
  const handleConflict = (e: Event) => {
    const customEvent = e as CustomEvent;
    const conflicts = customEvent.detail || [];

    if (conflicts.length > 0) {
      // Show a prominent UI warning to the doctor
      setFeedbackMsg({
        text: `Offline Sync Conflict: ${conflicts.length} record(s) were modified by someone else while you were offline, or failed to process. Please review the patient's current status manually.`,
        type: 'error' // Assuming your feedbackMsg supports 'error' type styling
      });
    }
  };

  window.addEventListener('offline-sync-conflict', handleConflict);
  return () => window.removeEventListener('offline-sync-conflict', handleConflict);
}, []);

  const resetForm = () => {
    setChiefComplaint('');
    setDiagnosis('');
    setTreatmentPlan('');
    setClinicalNotes('');
    setEncounterConfirmation(false);
    setAttachedFile(null);
    setFeedbackMsg(null);
    setDentalChartData({});
    setSelectedTooth(null);
    setPriorAttachments(null);
  };

  const selectPatient = (app: AppointmentItem) => {
    selectedAppointmentId.current = app.appointment_id;
    setWorkspacePanel('documents');
    setSelectedApp(app);
    setClearanceConfirmation(false);
    setClearancePurpose('');
    setClearancePurposeOther('');
    setClearanceRemarks('');
    setClearanceExpiryDate('');

    let rawComplaint = app.past_chief_complaint || app.notes || '';
    if (rawComplaint.includes('[TRIAGE VITALS]')) {
      rawComplaint = rawComplaint.replace(/\[TRIAGE VITALS\][^\n]*\n?/, '').trim();
    }
    setChiefComplaint(
      rawComplaint.trim() === LEGACY_SAMPLE_COMPLAINT ? '' : rawComplaint
    );
    const pastDiagnosis = app.past_diagnosis || '';
    setDiagnosis(isDefaultDiagnosis(pastDiagnosis) ? '' : pastDiagnosis);
    const pastTreatment = stripLegacyOdontogram(app.past_treatment || '');
    setTreatmentPlan(
      pastTreatment.trim() === LEGACY_SAMPLE_TREATMENT ? '' : pastTreatment
    );
    setClinicalNotes(app.past_clinical_notes || '');
    setEncounterConfirmation(false);
    setBpSystolic('');
    setBpDiastolic('');
    setTemperature('');
    setPulseRate('');
    setSpo2('');
    setRespRate('');
    setHeight('');
    setWeight('');
    setAttachedFile(null);
    setFeedbackMsg(null);
    setSelectedTooth(null);

    /* Restore dentist-only odontogram when the server provided one */
    setDentalChartData(isDentist && app.past_dental_chart ? app.past_dental_chart : {});

    /* Check-in prepends a single triage line ahead of the appointment notes. */
    const triageNote = app.notes?.split('\n', 1)[0];
    if (triageNote?.startsWith('[TRIAGE VITALS] ')) {
      const bpMatch = triageNote.match(/BP:\s*(\d+)\/(\d+)/);
      if (bpMatch) {
        setBpSystolic(bpMatch[1]);
        setBpDiastolic(bpMatch[2]);
      }
      const tempMatch = triageNote.match(/Temp:\s*([0-9.]+)/);
      if (tempMatch) setTemperature(tempMatch[1]);
      const pulseMatch = triageNote.match(/Pulse:\s*(\d+)/);
      if (pulseMatch) setPulseRate(pulseMatch[1]);
      const spo2Match = triageNote.match(/SpO2:\s*([0-9.]+|—)/i);
      if (spo2Match) setSpo2(spo2Match[1] === '—' ? '' : spo2Match[1]);
      const respRateMatch = triageNote.match(/Resp:\s*([0-9.]+|—)/i);
      if (respRateMatch) setRespRate(respRateMatch[1] === '—' ? '' : respRateMatch[1]);
      const heightMatch = triageNote.match(/Height:\s*([0-9.]+|—)/);
      if (heightMatch) setHeight(heightMatch[1] === '—' ? '' : heightMatch[1]);
      const weightMatch = triageNote.match(/Weight:\s*([0-9.]+|—)/);
      if (weightMatch) setWeight(weightMatch[1] === '—' ? '' : weightMatch[1]);
    }

    fetchActivePatientAttachments(app.patient_id);
  };

  const fetchActivePatientAttachments = async (patientId: number) => {
    attachmentRequest.current?.abort();
    const controller = new AbortController();
    attachmentRequest.current = controller;
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/appointments/patient/${patientId}/history?view=attachments`,
        { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }
      );
      if (!res.ok) return;
      const rows = await res.json();
      if (controller.signal.aborted) return;
      // Older servers return encounters for this URL.
      const items = rows.flatMap((row: any) => Array.isArray(row.attachments)
        ? row.attachments.map((attachment: any) => ({ ...attachment, encounter_date: row.encounter_date }))
        : [row]);
      setPriorAttachments({ patientId, items });
    } catch {
      if (!controller.signal.aborted) setPriorAttachments(null);
    }
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* ATTACHMENT PREVIEW                                          */
  /* ═══════════════════════════════════════════════════════════ */

  const handleOpenAttachment = async (
    attachmentId: number,
    fileName: string,
    mimeType?: string
  ) => {
    const signal = preview.begin();
    setOpeningAttachmentId(attachmentId);
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/documents/attachments/${attachmentId}/download`,
        { headers: { Authorization: `Bearer ${token}` }, signal }
      );
      if (!res.ok) throw new Error('Failed to download/decrypt diagnostic file.');
      const blob = await res.blob();
      const detectedMime =
        mimeType ||
        res.headers.get('content-type') ||
        (fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

      const typedBlob = new Blob([blob], { type: detectedMime });
      const url = preview.publish(typedBlob, signal);
      if (url) setPreviewModal({ url, fileName, mimeType: detectedMime });
    } catch (err: any) {
      if (!signal.aborted) setFeedbackMsg({ type: 'error', text: `Could not open ${fileName}. ${err.message}` });
    } finally {
      if (!signal.aborted) setOpeningAttachmentId(null);
    }
  };

  const handleClosePreviewModal = () => {
    preview.clear();
    setOpeningAttachmentId(null);
    setPreviewModal(null);
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* ODONTOGRAM                                                  */
  /* ═══════════════════════════════════════════════════════════ */

  const handleToothConditionChange = (condition: ToothCondition) => {
    if (!selectedTooth) return;
    setDentalChartData((prev) => ({
      ...prev,
      [selectedTooth]: {
        number: selectedTooth,
        condition,
        notes: prev[selectedTooth]?.notes || '',
      },
    }));
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* CONSULTATION LIFECYCLE                                      */
  /* ═══════════════════════════════════════════════════════════ */

  const handleStartConsultation = async () => {
    if (!selectedApp) return;
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/appointments/${selectedApp.appointment_id}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ status: 'serving' }),
        }
      );
      if (res.ok) {
        setSelectedApp({ ...selectedApp, status: 'serving' });
        fetchAppointments('active', true);
        setFeedbackMsg({ text: '▶ Consultation in progress.', type: 'success' });
      } else {
        const errData = await res.json();
        setFeedbackMsg({
          text: errData.error || 'Failed to begin consultation.',
          type: 'error',
        });
      }
    } catch (err: any) {
      setFeedbackMsg({ text: err.message, type: 'error' });
    }
  };

  const handleFinishConsultation = async (
    e?: React.FormEvent,
    confirmed = false
  ) => {
    e?.preventDefault();
    if (!selectedApp || isBookingMode || isSubmittingEMR) return;
    if (!confirmed) {
      setEncounterError('');
      setEncounterConfirmation(true);
      return;
    }
    if (encounterFields.some(({ error }) => error)) return;
    setEncounterError('');
    setIsSubmittingEMR(true);
    setFeedbackMsg(null);
    const token = localStorage.getItem('valetudo_token');

    const chartedTeeth = Object.values(dentalChartData).filter(
      (t) => t.condition !== 'sound'
    );

    const encounterPayload = {
      patient_user_id: selectedApp.patient_id,
      appointment_id: selectedApp.appointment_id,
      chief_complaint: chiefComplaint.trim(),
      diagnosis: diagnosis.trim(),
      treatment_plan: treatmentPlan.trim(),
      notes: clinicalNotes.trim(),
      dental_chart:
        isDentist && chartedTeeth.length > 0 ? dentalChartData : undefined,
    };

    const saveOffline = async () => {
      if (attachedFile) {
        setEncounterError('Attachments require a server connection. Reconnect before finalizing or remove the attachment to save the encounter offline.');
        return;
      }
      try {
        await queueOfflineMutation({
          table_name: 'EMR_RECORDS',
          record_uuid: crypto.randomUUID(),
          action: 'CREATE',
          payload: encounterPayload,
        });
        setEncounterConfirmation(false);
        setSelectedApp({ ...selectedApp, status: 'completed' });
        resetForm();
        setFeedbackMsg({ text: 'Encounter saved to the encrypted offline queue.', type: 'success' });
      } catch (error) {
        setEncounterError(error instanceof Error ? error.message : 'Could not save the offline encounter.');
      }
    };

    try {
      if (!navigator.onLine) {
        await saveOffline();
        return;
      }
      const res = await fetch(
        `${API_BASE_URL}/api/appointments/${selectedApp.appointment_id}/complete`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(encounterPayload),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to complete encounter.');

      let fileSuccess = false;
      if (attachedFile && data.emrId) {
        try {
          const formData = new FormData();
          formData.append('file', attachedFile);
          const uploadRes = await fetch(
            `${API_BASE_URL}/api/documents/emr/${data.emrId}/attachments`,
            {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
              body: formData,
            }
          );
          if (uploadRes.ok) fileSuccess = true;
        } catch (_) {
          /* attachment upload is best-effort */
        }
      }

      setEncounterConfirmation(false);
      await fetchAppointments('active', false);
      resetForm();
      setFeedbackMsg({
        text: fileSuccess
          ? 'Encounter finalized, lab file uploaded to MinIO S3, and patient discharged.'
          : 'Encounter finalized and patient discharged to History Archive.',
        type: 'success',
      });
    } catch (err: any) {
      /* Only a real network failure (fetch TypeError) is queued offline.
         Server rejections must be shown, not silently queued. */
      if (!(err instanceof TypeError)) {
        setEncounterError(err.message || 'Could not finalize the encounter. Try again.');
        return;
      }

      await saveOffline();
    } finally {
      setIsSubmittingEMR(false);
    }
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* HISTORY MODAL                                               */
  /* ═══════════════════════════════════════════════════════════ */

  const handleViewPatientHistory = () => {
    if (selectedApp) setShowHistoryModal(true);
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* PRESCRIPTION HISTORY (issuer-only)                          */
  /* ═══════════════════════════════════════════════════════════ */

  const openPrescriptionHistory = async (patientId: number, patientName: string) => {
    setRxHistoryPatientName(patientName);
    setRxHistory([]);
    setRxHistoryError(null);
    setShowRxHistoryModal(true);
    setLoadingRxHistory(true);
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/documents/prescriptions/patient/${patientId}`,
        { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data)) {
        throw new Error((data && data.error) || `HTTP ${res.status}`);
      }
      setRxHistory(data);
    } catch (err: any) {
      setRxHistoryError(
        'Could not load prescription history: ' + (err?.message || 'Network error')
      );
    } finally {
      setLoadingRxHistory(false);
    }
  };


  const openClearanceHistory = async (patientId: number, patientName: string) => {
    setClrHistoryPatientName(patientName);
    setClrHistory([]);
    setClrHistoryError(null);
    setShowClrHistoryModal(true);
    setLoadingClrHistory(true);
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/documents/clearances/patient/${patientId}`,
        { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data)) {
        throw new Error((data && data.error) || `HTTP ${res.status}`);
      }
      setClrHistory(data);
    } catch (err: any) {
      setClrHistoryError(
        'Could not load clearance history: ' + (err?.message || 'Network error')
      );
    } finally {
      setLoadingClrHistory(false);
    }
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* PATIENT DIRECTORY (ARCHIVE TAB)                             */
  /* ═══════════════════════════════════════════════════════════ */

const handleSearchPatientDirectory = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!patientSearchQuery.trim()) return;
    setIsSearchingPatients(true);
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/appointments/patients/search?query=${encodeURIComponent(
          patientSearchQuery.trim()
        )}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        setSearchResults(await res.json());
        return;
      }
      throw new Error('Server returned non-200');
    } catch (err) {
      // Feature 6: Offline SQLite Fallback for Patient Search
      if (window.electronAPI?.offlineSearchPatients) {
        try {
          const offlineMatches = await window.electronAPI.offlineSearchPatients(patientSearchQuery.trim());
          const mapped = offlineMatches.map((p: any) => ({
            ...p,
            identifier_no: p.student_no,
            affiliation: p.course,
          }));
          setSearchResults(mapped);
          return;
        } catch (sqliteErr) {
          console.error('[SQLite Search Error]:', sqliteErr);
        }
      }
      console.error('Failed to search patients:', err);
    } finally {
      setIsSearchingPatients(false);
    }
  };

  const loadPatientTimeline = (patient: any) => {
    setSelectedDirectoryPatient(patient);
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* IMMUNIZATION MODAL HANDLERS                                 */
  /* ═══════════════════════════════════════════════════════════ */

  const openImmunizationModal = async () => {
    if (!selectedApp || isBookingMode) return;
    setShowImmunizationModal(true);
    setPatientImmunizations([]);
    setNewImmunizations([]);
    setCustomImmunizationInput('');
    setImmunizationFeedback(null);
    setLoadingImmunizations(true);

    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/profile/patient/${selectedApp.patient_id}/immunizations`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const data = await res.json();
        setPatientImmunizations(
          Array.isArray(data.immunizations) ? data.immunizations : []
        );
      } else {
        const err = await res.json().catch(() => ({}));
        setImmunizationFeedback({
          text: '' + (err.error || 'Failed to load immunization records.'),
          type: 'error',
        });
      }
    } catch (err: any) {
      setImmunizationFeedback({
        text: 'Network error: ' + err.message,
        type: 'error',
      });
    } finally {
      setLoadingImmunizations(false);
    }
  };

  const closeImmunizationModal = () => {
    setShowImmunizationModal(false);
    setPatientImmunizations([]);
    setNewImmunizations([]);
    setCustomImmunizationInput('');
    setImmunizationFeedback(null);
  };

  const handleQuickAddImmunization = (name: string) => {
    const lower = name.toLowerCase();
    if (
      patientImmunizations.some((p) => p.toLowerCase() === lower) ||
      newImmunizations.some((p) => p.toLowerCase() === lower)
    ) {
      return;
    }
    setNewImmunizations((prev) => [...prev, name]);
    setImmunizationFeedback(null);
  };

  const handleAddCustomImmunization = () => {
    const trimmed = customImmunizationInput.trim();
    if (!trimmed) return;

    const lower = trimmed.toLowerCase();
    if (
      patientImmunizations.some((p) => p.toLowerCase() === lower) ||
      newImmunizations.some((p) => p.toLowerCase() === lower)
    ) {
      setImmunizationFeedback({
        text: 'That immunization is already on record or already queued for this visit.',
        type: 'error',
      });
      return;
    }

    setNewImmunizations((prev) => [...prev, trimmed]);
    setCustomImmunizationInput('');
    setImmunizationFeedback(null);
  };

  const handleRemoveNewImmunization = (idx: number) => {
    setNewImmunizations((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveImmunizations = async () => {
    if (!selectedApp || newImmunizations.length === 0) return;
    setSavingImmunizations(true);
    setImmunizationFeedback(null);
    const token = localStorage.getItem('valetudo_token');

    try {
      const mergedList = Array.from(
        new Set([...patientImmunizations, ...newImmunizations])
      );
      const res = await fetch(
        `${API_BASE_URL}/api/profile/patient/${selectedApp.patient_id}/immunizations`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            immunizations: mergedList,
            appointment_id: selectedApp.appointment_id,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save immunization records.');

      setPatientImmunizations(
        Array.isArray(data.immunizations) ? data.immunizations : mergedList
      );
      setNewImmunizations([]);
      setImmunizationFeedback({ text: '' + data.message, type: 'success' });
      setFeedbackMsg({ text: `${data.message}`, type: 'success' });
    } catch (err: any) {
      setImmunizationFeedback({ text: '' + err.message, type: 'error' });
    } finally {
      setSavingImmunizations(false);
    }
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* PDF DOWNLOAD                                                */
  /* ═══════════════════════════════════════════════════════════ */

  const handleDownloadPdf = async (
    kind: 'prescriptions' | 'clearances',
    id: number,
    onError?: (message: string) => void
  ) => {
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(`${API_BASE_URL}/api/documents/${kind}/${id}/pdf`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const message = 'PDF download failed: ' + (err.error || `HTTP ${res.status}`);
        if (onError) onError(message);
        else setFeedbackMsg({ text: message, type: 'error' });
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = url;
      a.download =
        kind === 'prescriptions'
          ? `prescription-${id}.pdf`
          : `clearance-${id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      const message = 'Network error fetching PDF: ' + err.message;
      if (onError) onError(message);
      else setFeedbackMsg({ text: message, type: 'error' });
    }
  };


  /* Opens the server-generated PDF (same file as "Download PDF") in the preview window */
  const openIssuedPdf = async (
    kind: 'prescriptions' | 'clearances',
    id: number,
    onError?: (message: string) => void
  ): Promise<boolean> => {
    const signal = preview.begin();
    setOpeningAttachmentId(null);
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(`${API_BASE_URL}/api/documents/${kind}/${id}/pdf`, {
        signal,
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const blob = new Blob([await res.blob()], { type: 'application/pdf' });
      const url = preview.publish(blob, signal);
      if (!url) return false;
      const fileName =
        kind === 'prescriptions' ? `prescription-${id}.pdf` : `clearance-${id}.pdf`;
      setPreviewModal({ url, fileName, mimeType: 'application/pdf' });
      return true;
    } catch (err: any) {
      if (!signal.aborted) {
        if (onError) onError(`The PDF could not be opened (${err.message}).`);
        else setFeedbackMsg({ type: 'error', text: `Issued successfully. The PDF could not be opened (${err.message}). Download it from issuance history.` });
      }
      return false;
    }
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* CLEARANCE ISSUANCE                                          */
  /* ═══════════════════════════════════════════════════════════ */

  const patientReviewName = [selectedApp?.first_name, selectedApp?.last_name].filter(Boolean).join(' ');
  const encounterFields: ReviewField[] = [
    { label: 'Chief complaint', value: chiefComplaint.trim(), input: 'encounter-complaint', error: chiefComplaint.trim() ? undefined : 'Enter a chief complaint.' },
    { label: 'Diagnosis', value: diagnosis.trim(), input: 'encounter-diagnosis', error: diagnosis.trim() ? undefined : 'Enter a diagnosis.' },
    { label: 'Treatment plan', value: treatmentPlan.trim(), input: 'encounter-plan' },
    { label: 'Clinical notes', value: clinicalNotes.trim(), input: 'encounter-notes' },
    { label: 'Attachment', value: attachedFile?.name || '' },
    ...(isDentist ? [{ label: 'Dental chart', value: Object.values(dentalChartData)
      .filter(({ condition }) => condition !== 'sound').map(({ number, condition }) => 'Tooth ' + number + ' · ' + condition).join('\n') }] : []),
  ];
  const finalClearancePurpose =
    clearancePurpose === 'Other' ? clearancePurposeOther.trim() : clearancePurpose.trim();
  const clearanceFields: ReviewField[] = [
    { label: 'Purpose', value: finalClearancePurpose, input: 'clearance-purpose', error: finalClearancePurpose ? undefined : 'Enter a purpose.' },
    { label: 'Clinical fitness statement', value: clearanceRemarks.trim(), input: 'clearance-remarks', error: clearanceRemarks.trim() ? undefined : 'Enter a clinical fitness statement.' },
    { label: 'Expiry date', value: clearanceExpiryDate, input: 'clearance-expiry', error: clearanceExpiryDate ? undefined : 'Enter an expiry date.' },
  ];

  const handlePrintClearance = async () => {
    if (!selectedApp || isBookingMode || isIssuingClearance || clearanceFields.some(({ error }) => error)) return;
    setClearanceError('');
    setIsIssuingClearance(true);
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(`${API_BASE_URL}/api/documents/clearances`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          user_id: selectedApp.patient_id,
          appointment_id: selectedApp.appointment_id,
          purpose: finalClearancePurpose,
          remarks: clearanceRemarks.trim(),
          expires_at: clearanceExpiryDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'SIGNATURE_NOT_ENROLLED') {
          setClearanceConfirmation(false);
          setShowSignature(true);
          setFeedbackMsg({ text: data.error || 'Enroll your signature before issuing a clearance.', type: 'error' });
          return;
        }
        throw new Error(data.error || 'Failed to issue medical clearance.');
      }

      setClearanceConfirmation(false);
      const clearanceId = data.clearanceId;
      if (showClrHistoryModal) void openClearanceHistory(selectedApp.patient_id, patientReviewName);
      if (data.pdfAvailable) await openIssuedPdf('clearances', clearanceId);

      setFeedbackMsg({
        text: `Clearance #${clearanceId} (Expires: ${clearanceExpiryDate}) issued!`,
        type: 'success',
        pdfKind: 'clearances',
        pdfId: clearanceId,
      });
    } catch (err: any) {
      setClearanceError('Could not issue the clearance. ' + err.message);
    } finally {
      setIsIssuingClearance(false);
    }
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* DERIVED                                                     */
  /* ═══════════════════════════════════════════════════════════ */

  const isArchivedMode =
    viewMode === 'history' ||
    selectedApp?.status === 'completed' ||
    selectedApp?.status === 'cancelled';

      /* Bookings (not yet triaged) are VIEW-ONLY. Documents and encounters
     may only be created from the QUEUE. */
  const isBookingMode =
    viewMode === 'scheduled' || selectedApp?.status === 'scheduled';

  const canViewDentalChart = isDentist && !isBookingMode;
  const activeWorkspacePanel = workspacePanel === 'dental' && !canViewDentalChart ? 'encounter' : workspacePanel;
  useTabMotion(activeWorkspacePanel, ['documents', 'encounter', 'dental'],
    panel => panel === 'documents' ? 'doctor-document-panel' : `doctor-${panel}-panel`, workspacePanel === activeWorkspacePanel);
  useTabMotion(docType, ['rx', 'clearance'], tab => `doctor-document-${tab}`);

  const headerTitle: Record<DoctorViewMode, string> = {
    active: 'My consultation queue',
    scheduled: 'My upcoming bookings',
    history: 'My consultation history',
    archive: 'Patient EMR directory',
    analytics: 'Epidemiological analytics',
  };
  const headerSub: Record<DoctorViewMode, string> = {
    active: 'Triaged patients assigned to your department',
    scheduled: 'Bookings awaiting clinic nurse triage check-in',
    history: 'Completed encounters discharged by your department',
    archive: 'Search and inspect a chronological encounter timeline',
    analytics:
      'Campus illness trajectories, seasonal spike monitoring & health reports',
  };

  /* ═══════════════════════════════════════════════════════════ */
  /* RENDER                                                      */
  /* ═══════════════════════════════════════════════════════════ */

  return (
    <div className="doctor-console" data-clinic-workspace={viewMode !== 'archive' && viewMode !== 'analytics'}>
      {/* ── Page header ─────────────────────────────────────── */}
      {viewMode !== 'analytics' && (
        <header className="doctor-header">
          <div className="doctor-heading-icon" aria-hidden="true">
            <Icon name={isDentist ? 'dentistry' : 'medical_services'} size={22} />
          </div>
          <div className="vd-page-head">
            <h1 className="vd-page-head-title">{headerTitle[viewMode]}</h1>
            {viewMode !== 'active' && <p className="vd-page-head-sub">{headerSub[viewMode]}</p>}
          </div>
          <button
            type="button"
            className="doctor-signature-button" aria-label="My signature" title="My signature"
            onClick={() => setShowSignature(true)}
          >
            <Icon name="edit_note" size={18} />
            <span className="doctor-signature-label">My signature</span>
          </button>
        </header>
      )}

      {viewMode !== 'analytics' && (signatureStatus === 'missing' || signatureStatus === 'error') && (
        <div
          role="alert"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            flexWrap: 'wrap',
            marginBottom: 18,
            padding: '14px 18px',
            borderRadius: T.radius.md,
            background: T.warningSoft,
            color: T.ink,
            border: `1px solid ${T.warningBorder}`,
          }}
        >
          <div style={{ flex: '1 1 300px' }}>
            <strong>
              {signatureStatus === 'missing'
                ? 'Your handwritten signature is not saved.'
                : 'Your signature status could not be verified.'}
            </strong>
            <div style={{ marginTop: 4, fontSize: 12.5, lineHeight: 1.5 }}>
              {signatureStatus === 'missing'
                ? 'Prescriptions and clearances issued without it would reach patients without your handwritten signature. Save it before issuing documents.'
                : `${signatureStatusError || 'Check your connection.'} Document issuance requires a saved signature.`}
            </div>
          </div>
          <button type="button" style={btnPrimary} onClick={() => setShowSignature(true)}>
            <Icon name="edit_note" size={14} /> Save signature
          </button>
        </div>
      )}

      {/* ── ACTIVE SOS BANNER (Doctor & Dentist console) ─────────────
          Mounted for the whole console — DENTIST shares it (App.tsx routes
          both roles here). The banner checks live responder eligibility
          before fetching alerts. Authorized dentists receive the clinical
          payload under the same server-side access rules. */}
      <EmergencyAlertBanner />

      {/* ── Analytics tab ───────────────────────────────────── */}
      {viewMode === 'analytics' && <AnalyticsDashboard />}

      {/* ── Archive (patient EMR directory) ────────────────── */}
      {viewMode === 'archive' && (
        <PatientDirectory
          handleSearchPatientDirectory={handleSearchPatientDirectory}
          patientSearchQuery={patientSearchQuery}
          setPatientSearchQuery={setPatientSearchQuery}
          isSearchingPatients={isSearchingPatients}
          searchResults={searchResults}
          selectedDirectoryPatient={selectedDirectoryPatient}
          loadPatientTimeline={loadPatientTimeline}
          loadingTimeline={loadingTimeline}
          directoryTimeline={directoryTimeline}
          openPrescriptionHistory={openPrescriptionHistory}
          openClearanceHistory={openClearanceHistory}
          timelinePage={timelinePage}
          handleOpenAttachment={handleOpenAttachment}
          openingAttachmentId={openingAttachmentId}
        />
      )}

      {/* ── Active / Scheduled / History ───────────────────── */}
      {viewMode !== 'analytics' && viewMode !== 'archive' && (
        <div className="doctor-clinic-layout">
          <ConsultationRoster
            selectedApp={selectedApp}
            patientHeading={patientHeading}
            handleViewPatientHistory={handleViewPatientHistory}
            openPrescriptionHistory={openPrescriptionHistory}
            openClearanceHistory={openClearanceHistory}
            isBookingMode={isBookingMode}
            openImmunizationModal={openImmunizationModal}
            bpSystolic={bpSystolic}
            bpDiastolic={bpDiastolic}
            temperature={temperature}
            pulseRate={pulseRate}
            spo2={spo2}
            respRate={respRate}
            height={height}
            weight={weight}
            isArchivedMode={isArchivedMode}
            handleStartConsultation={handleStartConsultation}
            queueExpanded={queueExpanded}
            loadingAppointments={loadingAppointments}
            appointments={appointments}
            queueToggle={queueToggle}
            setQueueExpanded={setQueueExpanded}
            viewMode={viewMode}
            pendingPatientFocus={pendingPatientFocus}
            selectPatient={selectPatient}
          />
          <div className="doctor-patient-workspace">
          {!selectedApp && !loadingAppointments && (
            <div className="doctor-workspace-empty" data-workspace-view>
              <Icon name="person_search" size={26} />
              <h2>No patient selected</h2>
              <p>{appointments.length ? 'Choose a patient from the list to open their record.' : 'Patient records will open here when available.'}</p>
            </div>
          )}
          {/* Encounter and issuance feedback */}
          {feedbackMsg && (
            <div role={feedbackMsg.type === 'error' ? 'alert' : 'status'}
              style={{
                marginBottom: 16,
                padding: '12px 16px',
                borderRadius: T.radius.md,
                fontSize: 12.5,
                fontWeight: 600,
                background:
                  feedbackMsg.type === 'success' ? T.successSoft : T.dangerSoft,
                color: feedbackMsg.type === 'success' ? T.success : T.danger,
                border: `1px solid ${
                  feedbackMsg.type === 'success'
                    ? T.successBorder
                    : T.dangerBorder
                }`,
                overflowWrap: 'anywhere',
                lineHeight: 1.5,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <span style={{ flex: '1 1 260px' }}>{feedbackMsg.text}</span>

              {feedbackMsg.type === 'success' &&
                feedbackMsg.pdfKind &&
                feedbackMsg.pdfId && (
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadPdf(feedbackMsg.pdfKind!, feedbackMsg.pdfId!)
                    }
                    style={{
                      padding: '6px 14px',
                      borderRadius: T.radius.pill,
                      background: T.primary,
                      color: T.textOnPrimary,
                      border: 'none',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      fontFamily: T.font,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Icon name="download" size={14} />️ Download PDF
                  </button>
                )}
            </div>
          )}

          {selectedApp && !isBookingMode && (
            <>
              <div ref={workspaceStart} aria-hidden="true" />
              <div className="doctor-workspace-switch" role="tablist" aria-label="Patient workspace" onKeyDown={event => navigateTabs(event, true)}>
                {([
                  ['documents', 'description', 'Documents'],
                  ['encounter', 'medical_services', 'Encounter'],
                  ['dental', 'dentistry', 'Dental chart'],
                ] as const).filter(([panel]) => panel !== 'dental' || canViewDentalChart).map(([panel, icon, label]) => (
                  <button key={panel} type="button" role="tab" id={`doctor-tab-${panel}`}
                    aria-selected={activeWorkspacePanel === panel} tabIndex={activeWorkspacePanel === panel ? 0 : -1}
                    aria-controls={panel === 'documents' ? 'doctor-document-panel' : `doctor-${panel}-panel`}
                    onClick={(event) => {
                      if (activeWorkspacePanel === panel) return;
                      const switchTop = event.currentTarget.parentElement?.getBoundingClientRect().top;
                      const start = workspaceStart.current;
                      if (start && switchTop !== undefined) {
                        const offset = start.getBoundingClientRect().top - switchTop;
                        if (offset < -1) start.closest('.app-content')?.scrollBy({ top: offset });
                      }
                      setWorkspacePanel(panel);
                    }}>
                    <Icon name={icon} size={18} /> {label}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* ── INTERACTIVE ODONTOGRAM ───────────────────────── */}
          {selectedApp && !isBookingMode && canViewDentalChart && (
            <Odontogram activeWorkspacePanel={activeWorkspacePanel} dentalChartData={dentalChartData} isArchivedMode={isArchivedMode} setDentalChartData={setDentalChartData} selectedTooth={selectedTooth} setSelectedTooth={setSelectedTooth} handleToothConditionChange={handleToothConditionChange} />
          )}

          {/* Bookings stay read-only until check-in */}
          {selectedApp && (isBookingMode ? (
            <div data-workspace-view
              style={{
                padding: '18px 22px',
                background: T.warningSoft,
                border: `1px solid ${T.border}`,
                borderLeft: `5px solid ${T.warning}`,
                borderRadius: T.radius.lg,
                color: T.text,
                fontSize: 13.5,
                lineHeight: 1.6,
              }}
            >
              <strong><Icon name="lock" size={14} /> View-only booking.</strong> Prescriptions, clearances and
              encounter records can only be created from the{' '}
              <strong>Consultation queue</strong> after the nurse has triaged the
              patient.
            </div>
          ) : (
          <div className="doctor-workspace">
            <ConsultationDocumentPanel
              activeWorkspacePanel={activeWorkspacePanel}
              isArchivedMode={isArchivedMode}
              docType={docType}
              setDocType={setDocType}
              selectedApp={selectedApp}
              openIssuedPdf={openIssuedPdf}
              handleDownloadPdf={handleDownloadPdf}
              signatureStatus={signatureStatus}
              setShowSignature={setShowSignature}
              setFeedbackMsg={setFeedbackMsg}
              showRxHistoryModal={showRxHistoryModal}
              openPrescriptionHistory={openPrescriptionHistory}
              patientReviewName={patientReviewName}
              clearancePurpose={clearancePurpose}
              setClearancePurpose={setClearancePurpose}
              setClearancePurposeOther={setClearancePurposeOther}
              clearancePurposeOther={clearancePurposeOther}
              setClearanceExpiryDate={setClearanceExpiryDate}
              clearanceExpiryDate={clearanceExpiryDate}
              clearanceRemarks={clearanceRemarks}
              setClearanceRemarks={setClearanceRemarks}
              setClearanceError={setClearanceError}
              setClearanceConfirmation={setClearanceConfirmation}
              isIssuingClearance={isIssuingClearance}
            />

            <section id="doctor-encounter-panel" className="doctor-panel doctor-encounter-panel"
              role="tabpanel" aria-labelledby="doctor-tab-encounter" tabIndex={0} hidden={activeWorkspacePanel !== 'encounter'}>
              <h3 id="doctor-encounter-title" className="doctor-panel-title">
                <Icon name="medical_services" size={14} /> Clinical encounter
              </h3>

              {isArchivedMode && (
                <div
                  style={{
                    padding: '12px 16px',
                    background: T.sage100,
                    color: T.textSub,
                    borderRadius: T.radius.md,
                    marginBottom: 16,
                    fontSize: 12.5,
                    border: `1px solid ${T.border}`,
                  }}
                >
                  <Icon name="lock" size={14} /> <b>Archived record.</b> This encounter is completed and
                  permanently signed. Fields below reflect the recorded EMR entry.
                </div>
              )}

              {selectedApp?.status === 'scheduled' && (
                <div
                  style={{
                    padding: '12px 16px',
                    background: T.warningSoft,
                    color: T.warning,
                    borderRadius: T.radius.md,
                    marginBottom: 16,
                    fontSize: 12.5,
                    border: `1px solid ${T.warningBorder}`,
                  }}
                >
                  <Icon name="warning" size={14} /> <b>Patient not yet triaged.</b> The student must first present
                  their QR Health Pass at the intake desk for the clinic nurse to
                  record initial vitals.
                </div>
              )}

              <EncounterEditor
                appointmentId={selectedApp.appointment_id}
                isArchivedMode={isArchivedMode}
                chiefComplaint={chiefComplaint}
                setChiefComplaint={setChiefComplaint}
                diagnosis={diagnosis}
                setDiagnosis={setDiagnosis}
                treatmentPlan={treatmentPlan}
                setTreatmentPlan={setTreatmentPlan}
                clinicalNotes={clinicalNotes}
                setClinicalNotes={setClinicalNotes}
                encounterFileInput={encounterFileInput}
                attachedFile={attachedFile}
                setAttachedFile={setAttachedFile}
                isSubmittingEMR={isSubmittingEMR}
                onSubmit={handleFinishConsultation}
              />
            </section>
          </div>
          ))}
          {/* ── IN-CONSULTATION DIAGNOSTIC LABS & ATTACHMENT PREVIEW ── */}
          {selectedApp && (activeWorkspacePanel === 'encounter' || isBookingMode) && activePatientAttachments.length > 0 && (
            <details className="doctor-prior-attachments">
              <summary>
                <Icon name="folder_open" size={16} /> Prior diagnostic records ({activePatientAttachments.length})
              </summary>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {activePatientAttachments.map((att: any, idx: number) => (
                  <button
                    key={att.attachment_id || idx}
                    type="button"
                    className="doctor-attachment"
                    onClick={() =>
                      handleOpenAttachment(att.attachment_id, att.file_name, att.mime_type)
                    }
                    disabled={openingAttachmentId === att.attachment_id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 14px',
                      background: T.surface,
                      border: `1px solid ${T.infoBorder}`,
                      borderRadius: T.radius.pill,
                      fontSize: 12,
                      fontWeight: 700,
                      color: T.info,
                      cursor: 'pointer',
                      boxShadow: T.shadow.xs,
                      fontFamily: T.font,
                    }}
                  >
                    <Icon name="draft" size={14} /> {att.file_name}
                    <span
                      style={{
                        fontSize: 10.5,
                        color: T.textMuted,
                        fontWeight: 500,
                      }}
                    >
                      ({new Date(att.encounter_date).toLocaleDateString()})
                    </span>
                    <span style={{ fontSize: 11, color: T.info }}>
                      {openingAttachmentId === att.attachment_id ? '⏳' : '️'}
                    </span>
                  </button>
                ))}
              </div>
            </details>
          )}
          </div>
        </div>
      )}

      {encounterConfirmation && selectedApp && (
        <ClinicalReview title="Review encounter" patient={patientReviewName} fields={encounterFields}
          busy={isSubmittingEMR} error={encounterError}
          action="Confirm and finalize" onClose={() => setEncounterConfirmation(false)}
          onConfirm={() => void handleFinishConsultation(undefined, true)} />
      )}
      {clearanceConfirmation && selectedApp && (
        <ClinicalReview title="Review clearance" patient={patientReviewName} fields={clearanceFields}
          busy={isIssuingClearance} error={clearanceError}
          action="Sign and issue clearance" onClose={() => setClearanceConfirmation(false)}
          onConfirm={() => void handlePrintClearance()} />
      )}

            {/* ── Prescription history modal (issuer-only) ─────────── */}
      {showRxHistoryModal && (
        <PrescriptionHistory setShowRxHistoryModal={setShowRxHistoryModal} rxHistoryPatientName={rxHistoryPatientName} rxHistoryError={rxHistoryError} loadingRxHistory={loadingRxHistory} rxHistory={rxHistory} handleDownloadPdf={handleDownloadPdf} setRxHistoryError={setRxHistoryError} />
      )}

            {/* ── Clearance history modal (issuer-only) ────────────── */}
      {showClrHistoryModal && (
        <ClearanceHistory setShowClrHistoryModal={setShowClrHistoryModal} clrHistoryPatientName={clrHistoryPatientName} clrHistoryError={clrHistoryError} loadingClrHistory={loadingClrHistory} clrHistory={clrHistory} handleDownloadPdf={handleDownloadPdf} setClrHistoryError={setClrHistoryError} />
      )}

      {/* ── EMR History modal ───────────────────────────────── */}
      {showHistoryModal && selectedApp && (
        <PastEmrHistory setShowHistoryModal={setShowHistoryModal} selectedApp={selectedApp} loadingHistory={loadingHistory} patientHistory={patientHistory} historyPage={historyPage} handleOpenAttachment={handleOpenAttachment} openingAttachmentId={openingAttachmentId} />
      )}

      {/* ═══════════════════════════════════════════════════════════ */}
      {/* IMMUNIZATIONS MODAL                                         */}
      {/* ═══════════════════════════════════════════════════════════ */}
      {showImmunizationModal && selectedApp && (
        <ImmunizationDialog
          savingImmunizations={savingImmunizations}
          closeImmunizationModal={closeImmunizationModal}
          selectedApp={selectedApp}
          patientImmunizations={patientImmunizations}
          loadingImmunizations={loadingImmunizations}
          newImmunizations={newImmunizations}
          handleQuickAddImmunization={handleQuickAddImmunization}
          handleAddCustomImmunization={handleAddCustomImmunization}
          customImmunizationInput={customImmunizationInput}
          setCustomImmunizationInput={setCustomImmunizationInput}
          handleRemoveNewImmunization={handleRemoveNewImmunization}
          immunizationFeedback={immunizationFeedback}
          handleSaveImmunizations={handleSaveImmunizations}
        />
      )}

      {/* ═══════════════════════════════════════════════════════════ */}
      {/* IN-APP DIAGNOSTIC ATTACHMENT PREVIEW MODAL                  */}
      {/* ═══════════════════════════════════════════════════════════ */}
      {previewModal && (
        <AttachmentPreviewDialog
          previewModal={previewModal}
          handleClosePreviewModal={handleClosePreviewModal}
        />
      )}

      {/* ── My signature (enroll / renew) ───────────────────── */}
      {showSignature && (
        <Dialog label="My signature" onDismiss={() => setShowSignature(false)}>
          <div className="modal-card" style={{ width: '100%', maxWidth: 640 }}>
            <div className="dialog-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <h3 data-dialog-initial tabIndex={-1}>My signature</h3>
              <button
                type="button"
                style={btnGhost}
                onClick={() => setShowSignature(false)}
              >
                <Icon name="close" size={14} /> Close
              </button>
            </div>
            <SignatureEnrollment onSaved={() => {
              setSignatureStatus('enrolled');
              setSignatureStatusError(null);
            }} />
          </div>
        </Dialog>
      )}
    </div>
  );
}
