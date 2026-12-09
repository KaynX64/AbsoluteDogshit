import { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../../config/api';
import { useConfirmAction } from '../../shared/ui/ConfirmAction';
import Dialog from '../../shared/ui/Dialog';
import { btnGhost } from '../../theme';

interface ImportBatch {
  importerId: string;
  batchId: string;
  fileName: string | null;
  count: number;
  createdAt: string;
  undoneAt: string | null;
}

const historyUrl = `${API_BASE_URL}/api/admin/db/account-import/batches`;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

async function requestHistory(path: string, method: 'GET' | 'POST', signal: AbortSignal) {
  const token = localStorage.getItem('valetudo_token');
  const response = await fetch(historyUrl + path, {
    method, signal, cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not complete the import history request.');
  return data;
}

export default function AccountImportHistoryDialog({ onClose, onUndone }: {
  onClose: () => void;
  onUndone: () => void;
}) {
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [history, setHistory] = useState<{ batches: ImportBatch[]; hasMore: boolean } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [undoing, setUndoing] = useState(false);
  const undoRequest = useRef<AbortController | null>(null);
  const { confirmAction, confirmation } = useConfirmAction();

  useEffect(() => () => undoRequest.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    setHistory(null);
    setError('');
    void requestHistory(`?page=${page}`, 'GET', controller.signal)
      .then(data => { if (!controller.signal.aborted) setHistory(data); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [page, reload]);

  async function undo(batch: ImportBatch) {
    const description = `${batch.fileName || `CSV import ${batch.batchId.slice(0, 8)}`} (${dateFormat.format(new Date(batch.createdAt))})`;
    if (!await confirmAction('Undo import',
      `Archive the ${batch.count} accounts from ${description}? Archived accounts lose access and retain their records. Email addresses and institutional IDs stay reserved.`)) return;
    const controller = new AbortController();
    undoRequest.current = controller;
    setUndoing(true);
    setNotice('');
    setError('');
    try {
      await requestHistory(`/${batch.importerId}/${batch.batchId}/undo`, 'POST', controller.signal);
      if (controller.signal.aborted) return;
      setNotice('Import undone. The batch accounts are archived.');
      setReload(current => current + 1);
      onUndone();
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not undo this import.');
    } finally {
      if (!controller.signal.aborted) setUndoing(false);
    }
  }

  return <>
    <Dialog label="Import history" size="wide" busy={undoing} onDismiss={onClose}>
      <div className="modal-card">
        <header className="dialog-header"><h2 tabIndex={-1} data-dialog-initial>Import history</h2></header>
        <div className="dialog-body">
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {!history && !error && <p role="status">Loading import history…</p>}
          {history && history.batches.length === 0 && <p>No CSV imports on this page.</p>}
          {!!history?.batches.length && (
            <div className="account-import-preview" tabIndex={0} role="region" aria-label="Completed CSV imports">
              <table>
                <thead><tr><th>File</th><th>Imported</th><th>Importer ID</th><th>Accounts</th><th>Undo</th></tr></thead>
                <tbody>{history.batches.map(batch => <tr key={`${batch.importerId}/${batch.batchId}`}>
                  <td>{batch.fileName || `CSV import ${batch.batchId.slice(0, 8)}`}</td>
                  <td>{dateFormat.format(new Date(batch.createdAt))}</td>
                  <td>{batch.importerId}</td>
                  <td>{batch.count}</td>
                  <td>{batch.undoneAt ? 'Undone' : (
                    <button type="button" style={btnGhost} disabled={undoing} onClick={() => void undo(batch)}>Undo import</button>
                  )}</td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
          {(page > 1 || history?.hasMore) && <nav className="account-import-pagination" aria-label="Import history pages">
            <button type="button" style={btnGhost} disabled={page <= 1 || undoing}
              onClick={() => setPage(current => current - 1)}>Previous</button>
            <span>Page {page}</span>
            <button type="button" style={btnGhost} disabled={!history?.hasMore || undoing}
              onClick={() => setPage(current => current + 1)}>Next</button>
          </nav>}
        </div>
        <footer className="dialog-footer">
          {!history && error && <button type="button" style={btnGhost} onClick={() => setReload(current => current + 1)}>Retry</button>}
          <button type="button" style={btnGhost} disabled={undoing} onClick={onClose}>Close</button>
        </footer>
      </div>
    </Dialog>
    {confirmation}
  </>;
}
