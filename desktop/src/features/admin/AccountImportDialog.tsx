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
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, setPending] = useState<'preview' | 'commit' | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function clearPreview() {
    setPreview(null);
    setPreviewPage(0);
    setError('');
    setRetry(false);
  }

  function setDefault(field: string, value: string) {
    setDefaults(current => ({ ...current, [field]: value }));
    clearPreview();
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
    body.set('defaults', JSON.stringify(defaults));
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
  const previewStart = previewPage * previewPageSize;
  const pageRows = rows.slice(previewStart, previewStart + previewPageSize);
  const { adminCount, activeCount, invalidCount } = useMemo(() => {
    const totals = { adminCount: 0, activeCount: 0, invalidCount: 0 };
    for (const row of preview?.rows ?? []) {
      if (row.account?.role === 'ADMIN') totals.adminCount++;
      if (row.account?.active) totals.activeCount++;
      if (row.errors.length) totals.invalidCount++;
    }
    return totals;
  }, [preview]);
  const busy = pending !== null;

  return (
    <Dialog label="Import accounts" size="wide" busy={busy} onDismiss={onClose}>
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
                <button type="button" style={btnGhost} onClick={() => downloadFile(
                  'healthlink-account-template.csv', contract.columns.join(',') + '\r\n', 'text/csv;charset=utf-8',
                )}>Download CSV template</button>
              </div>
              <fieldset className="account-import-defaults" disabled={busy}>
                <legend>Batch defaults</legend>
                <p>Defaults fill applicable blank cells.</p>
                <div className="account-import-fields">
                  <label>Role
                    <select style={inputStyle} value={defaults.role_code ?? ''} onChange={e => setDefault('role_code', e.target.value)}>
                      <option value="">Use CSV</option>
                      {contract.roles.filter(role => isSuper || role !== 'ADMIN').map(role => (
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
                  {profileDefaults.map(([field, label]) => (
                    <label key={field}>{label}
                      <input style={inputStyle} value={defaults[field] ?? ''} onChange={e => setDefault(field, e.target.value)}
                        type={field === 'year_level' ? 'number' : 'text'} min={1} max={6} maxLength={100} />
                    </label>
                  ))}
                </div>
              </fieldset>
              {preview && (
                <section aria-label="Account import preview">
                  <p role="status">
                    <strong>{rows.length} rows</strong> · {activeCount} active · {adminCount} administrators · {invalidCount} with errors
                  </p>
                  {adminCount > 0 && <p>Imported administrators start without grants. Active administrators can sign in. Assign grants in Users &amp; roles.</p>}
                  <div className="account-import-preview" tabIndex={0} role="region" aria-label="Preview rows">
                    <table>
                      <thead><tr><th>CSV line</th><th>Account</th><th>Role and status</th><th>Profile</th><th>Validation</th></tr></thead>
                      <tbody>
                        {pageRows.map(({ line, account, errors }) => (
                          <tr key={line}>
                            <td>{line}</td>
                            <td>{account && <><strong>{account.firstName} {account.lastName}</strong><br />{account.email}</>}</td>
                            <td>{account?.role.replaceAll('_', ' ')}{account?.active !== undefined && (account.active ? ' · Active' : ' · Suspended')}</td>
                            <td>{Object.entries(account?.profile ?? {}).filter(([, value]) => value !== null)
                              .map(([key, value]) => <div key={key}>{key.replaceAll('_', ' ')} · {value}</div>)}</td>
                            <td style={{ color: errors.length ? T.danger : undefined }}>
                              {errors.length ? errors.map(message => <div key={message}>{message}</div>) : 'Ready'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {rows.length > previewPageSize && (
                    <nav className="account-import-pagination" aria-label="Preview pagination">
                      <button type="button" style={btnGhost} disabled={!previewPage}
                        onClick={() => setPreviewPage(page => page - 1)}>Previous rows</button>
                      <span>Rows {previewStart + 1}–{previewStart + pageRows.length} of {rows.length}</span>
                      <button type="button" style={btnGhost} disabled={previewStart + pageRows.length >= rows.length}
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
