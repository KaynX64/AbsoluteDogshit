import { useEffect, useMemo, useRef, useState } from 'react';
import Dialog from '../../shared/ui/Dialog';
import { API_BASE_URL } from '../../config/api';
import { btnGhost, btnPrimary, inputStyle, T } from '../../theme';
import contract from '../../../../server/src/admin/accounts/importContract.json';

const profileDefaults = [
  ['course', 'Course'], ['year_level', 'Year level'], ['department', 'Department'],
  ['position', 'Position'], ['specialty', 'Specialty'],
] as const;
const previewPageSize = 50;
const collapsedHealthProfiles = { openByDefault: false, exceptions: new Set<number>() };
type ImportRole = keyof typeof contract.profileFields;

const sampleProfiles: Record<ImportRole, Record<string, string>> = {
  STUDENT: { student_no: '2026-001', course: 'BS Information Technology', year_level: '1' },
  FACULTY: { faculty_no: 'FAC-001', department: 'College of Computing', position: 'Instructor' },
  NON_TEACHING: { employee_no: 'EMP-001', department: 'Student Services', position: 'Office Assistant' },
  NURSE: { license_no: '000101', department: 'Campus Clinic', specialty: 'School Nursing' },
  DOCTOR: { license_no: '000102', department: 'Campus Clinic', specialty: 'Family Medicine' },
  DENTIST: { license_no: '000103', department: 'Campus Clinic', specialty: 'General Dentistry' },
  EMERGENCY_RESPONDER: { department: 'Emergency Response', specialty: 'First Aid' },
  ADMIN: { admin_no: 'ADM-001', department: 'Clinic Administration', specialty: 'Account Management' },
};
const sampleHealthProfile = {
  blood_type: 'O+', height: '165', weight: '60', allergies: 'Sample allergy', chronic_conditions: '',
  sex: 'FEMALE', date_of_birth: '2004-06-15', emergency_contact_name: 'Sample Contact', emergency_contact_phone: '09000000000',
};
const healthProfileLabels: Record<string, string> = {
  blood_type: 'Blood type',
  height: 'Height (cm)',
  weight: 'Weight (kg)',
  allergies: 'Allergies',
  chronic_conditions: 'Chronic conditions',
  sex: 'Sex',
  date_of_birth: 'Date of birth',
  emergency_contact_name: 'Emergency contact name',
  emergency_contact_phone: 'Emergency contact phone',
};

function csvCell(value: string) {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

interface PreviewRow {
  line: number;
  errors: string[];
  account: {
    firstName: string;
    lastName: string;
    email: string;
    role: string;
    active?: boolean;
    profile?: Record<string, string | number | null>;
    healthProfile?: Record<string, string | number | null>;
    hasHealthProfile?: boolean;
  } | null;
}

interface Preview {
  rows: PreviewRow[];
  batchId?: string;
  previewToken?: string;
}

interface ImportResult {
  count: number;
  replayed: boolean;
  credentials?: { email: string; password: string }[];
}

function downloadFile(name: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AccountImportDialog({ onClose, onImported, isSuper }: {
  onClose: () => void;
  onImported: () => void;
  isSuper: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [defaults, setDefaults] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewPage, setPreviewPage] = useState(0);
  const [showErrorsOnly, setShowErrorsOnly] = useState(false);
  const [healthProfiles, setHealthProfiles] = useState(collapsedHealthProfiles);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, setPending] = useState<'preview' | 'commit' | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const selectedRole = (defaults.role_code ?? '') as ImportRole | '';
  const availableRoles = (contract.roles as ImportRole[]).filter(role => isSuper || role !== 'ADMIN');
  const roleFields = selectedRole ? contract.profileFields[selectedRole] : undefined;
  const visibleProfileDefaults = profileDefaults.filter(([field]) => !roleFields || roleFields.includes(field));
  const templateIncludesHealth = !selectedRole || contract.patientRoles.includes(selectedRole);

  function clearPreview() {
    setPreview(null);
    setPreviewPage(0);
    setShowErrorsOnly(false);
    setHealthProfiles(collapsedHealthProfiles);
    setError('');
    setRetry(false);
  }

  function setDefault(field: string, value: string) {
    setDefaults(current => ({ ...current, [field]: value }));
    clearPreview();
  }

  function downloadTemplate() {
    const accountColumns = roleFields
      ? contract.columns.filter(column => contract.commonColumns.includes(column) || roleFields.includes(column))
      : contract.columns;
    const columns = templateIncludesHealth ? [...accountColumns, ...contract.healthProfileColumns] : accountColumns;
    const suffix = roleFields ? `-${selectedRole.toLowerCase().replaceAll('_', '-')}` : '';
    const roles = selectedRole && roleFields ? [selectedRole] : availableRoles;
    const examples = roles.map(role => {
      const sample: Record<string, string> = {
        first_name: 'Sample', last_name: 'Account',
        email: `sample.${role.toLowerCase().replaceAll('_', '-')}@example.invalid`,
        role_code: role, is_active: 'suspended', ...sampleProfiles[role],
        ...(contract.patientRoles.includes(role) ? sampleHealthProfile : {}),
      };
      return columns.map(column => csvCell(sample[column] ?? '')).join(',');
    });
    const csv = [columns.join(','), ...examples].join('\r\n') + '\r\n';
    downloadFile(`healthlink-account-template${suffix}.csv`, csv, 'text/csv;charset=utf-8');
  }

  async function submit(step: 'preview' | 'commit') {
    if (!file || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(step);
    setError('');
    if (step === 'preview') clearPreview();
    const body = new FormData();
    body.set('csv', file);
    const profileValues = Object.fromEntries(visibleProfileDefaults.map(([field]) => [field, defaults[field] ?? '']));
    body.set('defaults', JSON.stringify({ role_code: selectedRole, is_active: defaults.is_active ?? '', ...profileValues }));
    if (step === 'commit' && preview?.batchId && preview.previewToken) {
      body.set('batchId', preview.batchId);
      body.set('previewToken', preview.previewToken);
    }
    try {
      const token = localStorage.getItem('valetudo_token');
      const response = await fetch(`${API_BASE_URL}/api/admin/db/account-import/${step}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body, cache: 'no-store', signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) {
        if (Array.isArray(data.rows)) {
          setPreview({ rows: data.rows });
          setPreviewPage(0);
          setHealthProfiles(collapsedHealthProfiles);
        }
        if (step === 'commit') {
          setRetry(response.status >= 500);
          if (response.status < 500 && !data.rows) setPreview(null);
        }
        setError(data.error || 'The account import could not continue.');
        return;
      }
      if (step === 'preview') {
        setPreview(data);
      } else {
        setResult(data);
        setFile(null);
        setPreview(null);
        onImported();
      }
    } catch {
      if (!controller.signal.aborted) {
        setRetry(step === 'commit');
        setError(step === 'commit'
          ? 'The connection was interrupted. Retry the confirmation to check whether the batch was created.'
          : 'Could not reach the server to preview this CSV.');
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(null);
    }
  }

  const rows = preview?.rows ?? [];
  const { adminCount, activeCount, invalidRows, healthProfileCount } = useMemo(() => {
    const totals = { adminCount: 0, activeCount: 0, invalidRows: [] as PreviewRow[], healthProfileCount: 0 };
    for (const row of preview?.rows ?? []) {
      if (row.account?.role === 'ADMIN') totals.adminCount++;
      if (row.account?.active) totals.activeCount++;
      if (row.account?.healthProfile) totals.healthProfileCount++;
      if (row.errors.length) totals.invalidRows.push(row);
    }
    return totals;
  }, [preview]);
  const filteredRows = showErrorsOnly ? invalidRows : rows;
  const previewStart = previewPage * previewPageSize;
  const pageRows = filteredRows.slice(previewStart, previewStart + previewPageSize);
  const allHealthProfilesOpen = healthProfiles.openByDefault
    ? healthProfiles.exceptions.size === 0
    : healthProfiles.exceptions.size === healthProfileCount;
  const healthProfilesAction = allHealthProfilesOpen ? 'Collapse all' : 'Expand all';

  function toggleHealthProfile(line: number) {
    setHealthProfiles(current => {
      const exceptions = new Set(current.exceptions);
      if (!exceptions.delete(line)) exceptions.add(line);
      return { ...current, exceptions };
    });
  }

  const busy = pending !== null;
  const profileInputs = visibleProfileDefaults.map(([field, label]) => (
    <label key={field}>{label}
      <input name={field} style={inputStyle} value={defaults[field] ?? ''} onChange={e => setDefault(field, e.target.value)}
        type={field === 'year_level' ? 'number' : 'text'} min={1} max={6} maxLength={100} />
    </label>
  ));
  const configuredProfileCount = visibleProfileDefaults.filter(([field]) => defaults[field]?.trim()).length;

  return (
    <Dialog label="Import accounts" size="wide" className="account-import-dialog" busy={busy} onDismiss={onClose}>
      <div className="modal-card account-import">
        <div className="dialog-header">
          <h2 tabIndex={-1} data-dialog-initial>Import accounts</h2>
        </div>
        <div className="dialog-body account-import-body">
          {result ? (
            <div role="status">
              <p><strong>{result.count} {result.count === 1 ? 'account' : 'accounts'} created.</strong></p>
              <p>{result.replayed
                ? 'This batch was already completed. If the original password list was lost, reset those passwords in Users & roles.'
                : 'Download the initial passwords and distribute them securely. Closing this dialog clears the list.'}</p>
              {result.credentials && (
                <button type="button" style={btnPrimary} onClick={() => downloadFile(
                  'healthlink-initial-passwords.txt',
                  ['Email\tInitial password', ...result.credentials.map(entry => `${entry.email}\t${entry.password}`)].join('\r\n'),
                  'text/plain;charset=utf-8',
                )}>Download initial passwords</button>
              )}
            </div>
          ) : (
            <>
              <div className="account-import-file">
                <label>
                  <strong>CSV file</strong>
                  <input type="file" accept=".csv,text/csv" disabled={busy} onChange={event => {
                    clearPreview();
                    setFile(event.target.files?.[0] ?? null);
                  }} />
                </label>
                <button type="button" style={btnGhost} onClick={downloadTemplate}>Download CSV template</button>
              </div>
              <p>Replace the template’s sample rows before importing.
                {templateIncludesHealth && ' For patient rows, enter height in cm and weight in kg.'}
              </p>
              <fieldset className="account-import-defaults" disabled={busy}>
                <legend>Batch defaults</legend>
                <p>Defaults fill applicable blank cells.</p>
                <div className="account-import-fields">
                  <label>Role
                    <select name="role_code" style={inputStyle} value={selectedRole} onChange={e => setDefault('role_code', e.target.value)}>
                      <option value="">Use CSV</option>
                      {availableRoles.map(role => (
                        <option key={role} value={role}>{role.replaceAll('_', ' ')}</option>
                      ))}
                    </select>
                  </label>
                  <label>Status
                    <select style={inputStyle} value={defaults.is_active ?? ''} onChange={e => setDefault('is_active', e.target.value)}>
                      <option value="">Use CSV or Active</option>
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </label>
                  {selectedRole && profileInputs}
                </div>
                {!selectedRole && (
                  <details className="account-import-mixed-defaults">
                    <summary>Profile defaults for mixed roles{configuredProfileCount > 0 && ` (${configuredProfileCount} set)`}</summary>
                    <div className="account-import-fields">{profileInputs}</div>
                  </details>
                )}
              </fieldset>
              {preview && (
                <section aria-label="Account import preview">
                  <div className="account-import-preview-toolbar">
                    <p role="status">
                      <strong>{rows.length} rows</strong> · {activeCount} active · {adminCount} administrators · {invalidRows.length} with errors
                    </p>
                    <div className="account-import-preview-actions">
                      <label>
                        <input type="checkbox" checked={showErrorsOnly} onChange={event => {
                          setShowErrorsOnly(event.target.checked);
                          setPreviewPage(0);
                        }} />
                        Show errors only
                      </label>
                      {healthProfileCount > 0 && (
                        <button type="button" style={btnGhost} aria-label={`${healthProfilesAction} health profiles`}
                          onClick={() => setHealthProfiles({ openByDefault: !allHealthProfilesOpen, exceptions: new Set() })}>
                          {healthProfilesAction}
                        </button>
                      )}
                    </div>
                  </div>
                  {adminCount > 0 && <p>Imported administrators start without grants. Active administrators can sign in. Assign grants in Users &amp; roles.</p>}
                  <div key={`${showErrorsOnly}-${previewPage}`}
                    className="account-import-preview" tabIndex={0} role="region" aria-label="Preview rows">
                    <table>
                      <thead><tr><th>CSV line</th><th>Account</th><th>Role and status</th><th>Profile</th><th>Validation</th></tr></thead>
                      <tbody>
                        {showErrorsOnly && filteredRows.length === 0 && (
                          <tr><td colSpan={5}><span role="status">No rows with errors.</span></td></tr>
                        )}
                        {pageRows.map(({ line, account, errors }) => (
                          <tr key={line}>
                            <td>{line}</td>
                            <td>{account && <><strong>{account.firstName} {account.lastName}</strong><br />{account.email}</>}</td>
                            <td>{account?.role.replaceAll('_', ' ')}{account?.active !== undefined && (account.active ? ' · Active' : ' · Suspended')}</td>
                            <td>
                              {Object.entries(account?.profile ?? {}).filter(([, value]) => value !== null)
                                .map(([key, value]) => <div key={key}>{key.replaceAll('_', ' ')} · {value}</div>)}
                              {account?.healthProfile ? (
                                <details className="account-import-health-preview"
                                  open={healthProfiles.openByDefault !== healthProfiles.exceptions.has(line)}>
                                  <summary onClick={event => {
                                    event.preventDefault();
                                    toggleHealthProfile(line);
                                  }}>Health profile</summary>
                                  <dl>
                                    {contract.healthProfileColumns.map(field => {
                                      const value = account.healthProfile?.[field];
                                      return value == null ? null : (
                                        <div key={field}>
                                          <dt>{healthProfileLabels[field]}</dt>
                                          <dd>{value}</dd>
                                        </div>
                                      );
                                    })}
                                  </dl>
                                </details>
                              ) : account?.hasHealthProfile && <div>Health profile included</div>}
                            </td>
                            <td style={{ color: errors.length ? T.danger : undefined }}>
                              {errors.length ? errors.map(message => <div key={message}>{message}</div>) : 'Ready'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {filteredRows.length > previewPageSize && (
                    <nav className="account-import-pagination" aria-label="Preview pagination">
                      <button type="button" style={btnGhost} disabled={!previewPage}
                        onClick={() => setPreviewPage(page => page - 1)}>Previous rows</button>
                      <span>Rows {previewStart + 1}–{previewStart + pageRows.length} of {filteredRows.length}</span>
                      <button type="button" style={btnGhost} disabled={previewStart + pageRows.length >= filteredRows.length}
                        onClick={() => setPreviewPage(page => page + 1)}>Next rows</button>
                    </nav>
                  )}
                </section>
              )}
              {error && <p role="alert" className="dialog-error">{error}</p>}
            </>
          )}
        </div>
        <div className="dialog-footer">
          <button type="button" style={btnGhost} disabled={busy} onClick={onClose}>{result ? 'Done' : 'Cancel'}</button>
          {!result && (
            <>
              <button type="button" style={preview?.previewToken ? btnGhost : btnPrimary} disabled={!file || busy}
                onClick={() => void submit('preview')}>{pending === 'preview' ? 'Checking CSV…' : 'Preview import'}</button>
              {preview?.previewToken && (
                <button type="button" style={btnPrimary} disabled={busy} onClick={() => void submit('commit')}>
                  {pending === 'commit' ? 'Creating accounts…' : retry ? 'Retry confirmation' : `Create ${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}`}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
