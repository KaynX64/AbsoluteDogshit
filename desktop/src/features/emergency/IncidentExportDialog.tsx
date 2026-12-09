import { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../../config/api';
import Dialog from '../../shared/ui/Dialog';
import { btnPrimary, btnSubtle, inputStyle } from '../../theme';
import './incident-export.css';

type PeriodMode = 'day' | 'month' | 'year' | 'range';
type ExportFormat = 'xlsx' | 'csv' | 'zip' | 'all';
export type IncidentExportMode = 'spreadsheet' | 'pdfs' | 'all';
type ExportDates = Record<'day' | 'month' | 'year' | 'start' | 'end', string>;
type Preview = { period: string } & ({ count: number } | { error: string });

const campusDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const minDate = '1000-01-01';
const maxDate = '9998-12-31';
const exportUrl = `${API_BASE_URL}/api/emergency/incident-reports/export`;
const exportOptions = {
  spreadsheet: { title: 'Export incident spreadsheets', fileStem: 'HealthLink-Incident-Records' },
  pdfs: { title: 'Download incident report PDFs', fileStem: 'HealthLink-Incident-PDFs' },
  all: { title: 'Export all incident records', fileStem: 'HealthLink-Incident-Export-All' },
};

const periodFields = {
  day: { label: 'Date', type: 'date', min: minDate, max: maxDate, pattern: /^\d{4}-\d{2}-\d{2}$/ },
  month: { label: 'Month', type: 'month', min: '1000-01', max: '9998-12', pattern: /^\d{4}-\d{2}$/ },
  year: { label: 'Year', type: 'number', min: '1000', max: '9998', pattern: /^\d{4}$/ },
};

function dateError(mode: PeriodMode, dates: ExportDates) {
  if (mode === 'range') {
    if (![dates.start, dates.end].every(date => periodFields.day.pattern.test(date) && date >= minDate && date <= maxDate)) {
      return 'Enter a valid start and end date.';
    }
    return dates.start > dates.end ? 'End date must be on or after the start date.' : '';
  }
  const { label, pattern, min, max } = periodFields[mode];
  const date = dates[mode];
  return pattern.test(date) && date >= min && date <= max ? '' : `Enter a valid ${label.toLowerCase()}.`;
}

async function requestExport(path: string, params: Record<string, string>, signal: AbortSignal) {
  const response = await fetch(`${exportUrl}${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${localStorage.getItem('valetudo_token')}` },
    signal,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || body.error || 'Could not contact the incident records export service. Try again.');
  }
  return response;
}

export default function IncidentExportDialog({ exportMode, onDismiss, onDownloaded }: {
  exportMode: IncidentExportMode;
  onDismiss: () => void;
  onDownloaded: () => void;
}) {
  const [dates, setDates] = useState(() => {
    const today = campusDate.format();
    return { day: today, month: today.slice(0, 7), year: today.slice(0, 4), start: today, end: today };
  });
  const [mode, setMode] = useState<PeriodMode>('month');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const downloadRequest = useRef<AbortController | null>(null);
  const { title, fileStem } = exportOptions[exportMode];
  const includesPdfs = exportMode !== 'spreadsheet';

  const field = mode === 'range' ? null : periodFields[mode];
  const value = mode === 'range' ? '' : dates[mode];
  const error = dateError(mode, dates);
  const period = error ? '' : field ? value : `${dates.start}..${dates.end}`;
  const currentPreview = preview?.period === period ? preview : null;
  const matchCount = currentPreview && 'count' in currentPreview ? currentPreview.count : null;
  const previewError = currentPreview && 'error' in currentPreview ? currentPreview.error : '';

  useEffect(() => {
    if (!period) return;
    const request = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await requestExport('/preview', { period }, request.signal);
        const { count } = await response.json() as { count: number };
        if (!request.signal.aborted) setPreview({ period, count });
      } catch (error) {
        if (!request.signal.aborted) {
          setPreview({ period, error: error instanceof Error ? error.message : 'Could not count incident records.' });
        }
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [period, attempt]);

  useEffect(() => () => downloadRequest.current?.abort(), []);

  function clearFeedback() {
    setPreview(null);
    setDownloadError('');
  }

  function updateDate(key: keyof typeof dates, date: string) {
    if (dates[key] === date) return;
    clearFeedback();
    setDates(current => ({ ...current, [key]: date }));
  }

  async function download(format: ExportFormat) {
    if (!period || !matchCount || downloadRequest.current) return;
    const request = new AbortController();
    downloadRequest.current = request;
    setDownloading(true);
    setDownloadError('');
    try {
      const response = await requestExport('', { period, format }, request.signal);
      const blob = await response.blob();
      if (request.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const filename = response.headers.get('Content-Disposition')?.match(/filename="([A-Za-z0-9.-]+)"/)?.[1];
      const extension = includesPdfs ? 'zip' : format;
      link.download = filename ?? `${fileStem}-${period.replace('..', '-to-')}-${Date.now()}.${extension}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      onDownloaded();
    } catch (error) {
      if (!request.signal.aborted) setDownloadError(error instanceof Error ? error.message : 'Download failed. Try again.');
    } finally {
      downloadRequest.current = null;
      if (!request.signal.aborted) setDownloading(false);
    }
  }

  return (
    <Dialog label={title} size="compact" onDismiss={onDismiss} busy={downloading && !includesPdfs}>
      <div className="modal-card incident-export">
        <header className="dialog-header"><h2>{title}</h2></header>
        <div className="dialog-body">
          <p>Reports are filtered by resolution date in Asia/Manila.</p>
          {exportMode === 'pdfs' && <p>The ZIP contains one official PDF for each matching report.</p>}
          {exportMode === 'all' && <p>The ZIP contains the Excel workbook, CSV, and official PDFs for the same reports.</p>}
          <label>
            Period
            <select data-dialog-initial value={mode} disabled={downloading} style={inputStyle} onChange={event => {
              clearFeedback();
              setMode(event.target.value as PeriodMode);
            }}>
              <option value="day">Single date</option>
              <option value="month">Month</option>
              <option value="year">Year</option>
              <option value="range">Custom date range</option>
            </select>
          </label>
          {mode === 'range' ? (
            <>
              <div className="incident-export__range">
                <label>
                  Start date
                  <input type="date" min={minDate} max={maxDate} value={dates.start} disabled={downloading}
                    onChange={event => updateDate('start', event.target.value)} style={inputStyle} />
                </label>
                <label>
                  End date
                  <input type="date" min={minDate} max={maxDate} value={dates.end} disabled={downloading}
                    onChange={event => updateDate('end', event.target.value)} style={inputStyle} />
                </label>
              </div>
              <p>Both dates are included.</p>
            </>
          ) : (
            <label>
              {field.label}
              <input key={mode} type={field.type} min={field.min} max={field.max} value={value} disabled={downloading}
                onChange={event => updateDate(mode, event.target.value)} style={inputStyle} />
            </label>
          )}
          {error || previewError ? (
            <div>
              <div className="dialog-error" role="alert">{error || previewError}</div>
              {previewError && <button type="button" style={btnSubtle} onClick={() => {
                clearFeedback();
                setAttempt(previous => previous + 1);
              }}>Retry count</button>}
            </div>
          ) : (
            <p role="status">
              {downloading ? (includesPdfs ? 'Preparing ZIP…' : 'Preparing download…')
                : matchCount === null ? 'Counting matching reports…'
                : matchCount === 0 ? 'No incident records match this period.'
                : `${matchCount.toLocaleString()} matching ${matchCount === 1 ? 'report' : 'reports'}`}
            </p>
          )}
          {downloadError && <div className="dialog-error" role="alert">{downloadError}</div>}
        </div>
        <footer className="dialog-footer">
          <button type="button" style={btnSubtle} onClick={onDismiss} disabled={downloading && !includesPdfs}>Cancel</button>
          {includesPdfs ? (
            <button type="button" style={btnPrimary} onClick={() => void download(exportMode === 'all' ? 'all' : 'zip')} disabled={!matchCount || downloading}>
              {exportMode === 'all' ? 'Download All as ZIP' : 'Download ZIP'}
            </button>
          ) : (
            <>
              <button type="button" style={btnSubtle} onClick={() => void download('csv')} disabled={!matchCount || downloading}>Download CSV</button>
              <button type="button" style={btnPrimary} onClick={() => void download('xlsx')} disabled={!matchCount || downloading}>Download Excel</button>
            </>
          )}
        </footer>
      </div>
    </Dialog>
  );
}
