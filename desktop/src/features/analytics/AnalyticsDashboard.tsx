import { useTabMotion } from '../../shared/ui/selectionMotion';
import { navigateTabs } from '../../shared/ui/tabKeyboard';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { API_BASE_URL } from '../../config/api';
import Icon from '../../shared/ui/Icon';
import Dialog from '../../shared/ui/Dialog';
import { Overview } from './tabs/Overview';
import { Clinical } from './tabs/Clinical';
import { Campus } from './tabs/Campus';
import { Pharmacy } from './tabs/Pharmacy';
import PrintReport from './PrintReport';
import { authHeaders, restrictSnapshot, timestamp, type AnalyticsData, type AnalyticsScope } from './data';
import { tabs, visibleTabs, hasReportData, type TabId } from './tabs';
import './dashboard.css';

const reportDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', dateStyle: 'short' });
const reportCategories = [
  { id: 'operations', label: 'Clinic Operations', available: (data: AnalyticsData) => data.operations },
  { id: 'clinical', label: 'Clinical Activity', available: (data: AnalyticsData) => data.clinical?.topDiagnoses },
  { id: 'campus', label: 'Campus Health', available: (data: AnalyticsData) => data.clinical?.surveillance },
  { id: 'pharmacy', label: 'Pharmacy', available: (data: AnalyticsData) => data.pharmacy },
  { id: 'headcount', label: 'Campus Headcount', available: (data: AnalyticsData) => data.headcount },
];
type ReportPeriod = 'range' | 'default' | 'day' | 'month' | 'year';

export default function AnalyticsDashboard() {
  const id = useId();
  const [tab, setTab] = useState<TabId>('overview');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportStatus, setExportStatus] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>('range');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [reportCategory, setReportCategory] = useState('all');
  const [printData, setPrintData] = useState<AnalyticsData | null>(null);
  const latestSnapshot = useRef<AnalyticsData | null>(null);
  const summaryRequest = useRef<AbortController | null>(null);
  const exportRequest = useRef<AbortController | null>(null);
  const jumpTarget = useRef<string | null>(null);
  const dashboard = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const focusedBeforeRefresh = useRef<Element | null>(null);
  const availableTabs = data ? visibleTabs(data) : tabs;
  const activeTab = availableTabs.some(item => item.id === tab) ? tab : 'overview';
  useTabMotion(activeTab, tabs.map(item => item.id), item => `${id}-panel-${item}`, tab === activeTab);
  const canReport = data?.scopes.includes('ANALYTICS_EXPORT') && hasReportData(data);
  const availableCategories = data ? reportCategories.filter(category => category.available(data)) : [];
  const canExportCategory = reportCategory === 'all' || availableCategories.some(category => category.id === reportCategory);
  const rangeOutOfOrder = reportPeriod === 'range' && Boolean(dateRange.start && dateRange.end && dateRange.start > dateRange.end);

  const clearAccess = useCallback(() => {
    const focused = document.activeElement;
    focusedBeforeRefresh.current = dashboard.current?.contains(focused) ? focused : null;
    summaryRequest.current?.abort();
    exportRequest.current?.abort();
    latestSnapshot.current = null;
    setData(null);
    setPrintData(null);
    setFetchedAt(null);
    setLoading(false);
    setExporting(false);
    setExportOpen(false);
    setExportStatus('');
    setTab('overview');
    setError('Your account cannot access analytics. Check your session or ask an administrator.');
  }, []);

  const refresh = useCallback(async () => {
    summaryRequest.current?.abort();
    const request = new AbortController();
    summaryRequest.current = request;
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/analytics/summary`, { headers: authHeaders(), signal: request.signal });
      if (request.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        clearAccess();
        return;
      }
      if (!response.ok) throw new Error('Analytics fetch failed');
      const result: AnalyticsData = await response.json();
      if (!Array.isArray(result.scopes)) throw new Error('Scoped analytics response required');
      if (!request.signal.aborted) {
        const focused = document.activeElement;
        focusedBeforeRefresh.current = dashboard.current?.contains(focused) ? focused : null;
        setPrintData(null);
        latestSnapshot.current = result;
        setData(result);
        setFetchedAt(new Date());
      }
    } catch {
      if (!request.signal.aborted) setError('Could not load analytics. Check your connection and retry.');
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [clearAccess]);

  useEffect(() => {
    void refresh();
    const finishPrint = () => setPrintData(null);
    window.addEventListener('afterprint', finishPrint);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('afterprint', finishPrint);
      summaryRequest.current?.abort();
      exportRequest.current?.abort();
    };
  }, [refresh]);

  useEffect(() => {
    const focused = focusedBeforeRefresh.current;
    if (focused && !focused.isConnected && document.activeElement === document.body) {
      (document.getElementById(`${id}-${activeTab}`) ?? title.current)?.focus();
    }
    focusedBeforeRefresh.current = null;
    if (data && activeTab !== tab) setTab('overview');
    if (!canReport) setExportOpen(false);
  }, [activeTab, canReport, data, id, tab]);

  useEffect(() => {
    if (jumpTarget.current) {
      document.getElementById(jumpTarget.current)?.focus();
      jumpTarget.current = null;
    }
  }, [tab]);

  function submitExport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canExportCategory || rangeOutOfOrder) return;
    const form = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    const format = form.get('format') === 'pdf' ? 'pdf' : 'excel';
    const filters = new URLSearchParams({ category: reportCategory });
    if (reportPeriod === 'range') {
      filters.set('period', `${dateRange.start}..${dateRange.end}`);
    } else if (reportPeriod !== 'default') {
      const period = String(form.get('period'));
      filters.set('period', reportPeriod === 'year' ? String(Number(period)) : period);
    }
    setExportOpen(false);
    void download(format, filters);
  }

  async function download(format: 'excel' | 'pdf' | 'print', filters?: URLSearchParams) {
    if (exportRequest.current || !data || !canReport) return;
    const request = new AbortController();
    exportRequest.current = request;
    setExporting(true);
    setExportStatus('Preparing report…');
    try {
      const path = format === 'print' ? 'report-access' : `export/${format}?${filters}`;
      const response = await fetch(`${API_BASE_URL}/api/analytics/${path}`, { headers: authHeaders(), signal: request.signal });
      if (request.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        if (response.status === 403 && format !== 'print') {
          const failure = await response.json().catch(() => null);
          if (request.signal.aborted) return;
          if (failure?.code === 'ANALYTICS_CATEGORY_DENIED') {
            setExportStatus('Your access to that report category has changed.');
            void refresh();
            return;
          }
        }
        clearAccess();
        void refresh();
        return;
      }
      if (!response.ok) throw new Error('Export failed');
      if (format === 'print') {
        const { scopes }: { scopes: AnalyticsScope[] } = await response.json();
        if (request.signal.aborted) return;
        const permitted = restrictSnapshot(data, scopes.filter(scope => latestSnapshot.current?.scopes.includes(scope)));
        if (!permitted.scopes.includes('ANALYTICS_EXPORT') || !hasReportData(permitted)) {
          setExportStatus('Refresh analytics before printing newly granted sections.');
          return;
        }
        flushSync(() => setPrintData(permitted));
        try {
          window.print();
        } catch (error) {
          setPrintData(null);
          throw error;
        }
        setExportStatus('');
        return;
      }
      const blob = await response.blob();
      if (request.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const period = filters?.get('period')?.replace('..', '-to-');
      const suffix = [filters?.get('category'), period].filter(Boolean).join('-');
      link.download = `HealthLink-Analytics-${suffix}.${format === 'excel' ? 'xlsx' : 'pdf'}`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportStatus('Report download started.');
    } catch {
      if (!request.signal.aborted) setExportStatus('Could not prepare the report. Try again.');
    } finally {
      exportRequest.current = null;
      if (!request.signal.aborted) setExporting(false);
    }
  }

  return <main ref={dashboard} className="an-dashboard" data-workspace-view>
    <header className="an-header">
      <div><h1 ref={title} tabIndex={-1}>Health analytics</h1><p>Clinic activity, campus health, and pharmacy stock</p></div>
      <div className="an-controls">
        <button type="button" aria-disabled={loading} onClick={() => { if (!loading) void refresh(); }}><Icon name="refresh" size={17} /> Refresh</button>
        {canReport && <button type="button" aria-haspopup="dialog" aria-disabled={exporting} onClick={() => {
          if (exporting) return;
          setReportCategory('all');
          setReportPeriod('range');
          setDateRange({ start: '', end: '' });
          setExportOpen(true);
        }}><Icon name="download" size={17} /> Export</button>}
        {canReport && <button type="button" disabled={exporting} onClick={() => void download('print')}><Icon name="print" size={17} /> Print dashboard</button>}
      </div>
    </header>
    {canReport && exportOpen && <Dialog label="Export health analytics" size="compact" className="an-export-dialog"
      onDismiss={() => setExportOpen(false)}>
      <form className="modal-card" onSubmit={submitExport}>
        <header className="dialog-header"><h2>Export health analytics</h2></header>
        <div className="dialog-body">
          <label>Category
            <select data-dialog-initial value={reportCategory} onChange={event => setReportCategory(event.target.value)}>
              <option value="all">All categories</option>
              {!canExportCategory && <option value={reportCategory} disabled>Category no longer available</option>}
              {availableCategories.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label>Report period
            <select value={reportPeriod} onChange={event => setReportPeriod(event.target.value as ReportPeriod)}>
              <option value="range">Custom date range</option>
              <option value="default">Default reporting periods</option>
              <option value="day">By day</option>
              <option value="month">By month</option>
              <option value="year">By year</option>
            </select>
          </label>
          {reportPeriod === 'range' && <>
            <div className="an-date-range">
              <label>Start date
                <input type="date" name="startDate" min="1000-01-01" max="9998-12-31" value={dateRange.start}
                  onChange={event => setDateRange(range => ({ ...range, start: event.target.value }))} required />
              </label>
              <label>End date
                <input type="date" name="endDate" min={dateRange.start || '1000-01-01'} max="9998-12-31" value={dateRange.end}
                  onChange={event => setDateRange(range => ({ ...range, end: event.target.value }))}
                  aria-invalid={rangeOutOfOrder || undefined} aria-describedby={`${id}-range-hint`} required />
              </label>
            </div>
            <p id={`${id}-range-hint`} className={rangeOutOfOrder ? 'dialog-error' : undefined} aria-live="polite">
              {rangeOutOfOrder ? 'End date must be on or after the start date.' : 'Both dates are included.'}
            </p>
          </>}
          {reportPeriod === 'day' && <label>Day
            <input type="date" name="period" min="1000-01-01" max="9998-12-31" defaultValue={reportDate.format()} required />
          </label>}
          {reportPeriod === 'month' && <label>Month
            <input type="month" name="period" min="1000-01" max="9998-12" defaultValue={reportDate.format().slice(0, 7)} required />
          </label>}
          {reportPeriod === 'year' && <label>Year
            <input type="number" name="period" min="1000" max="9998" defaultValue={reportDate.format().slice(0, 4)} required />
          </label>}
          {reportPeriod !== 'default' && ['all', 'campus', 'headcount', 'pharmacy'].includes(reportCategory) &&
            <p>Headcount, health-risk profiles, and stock figures use current data when included.</p>}
        </div>
        <footer className="dialog-footer">
          <button type="button" onClick={() => setExportOpen(false)}>Cancel</button>
          <button type="submit" name="format" value="excel" disabled={!canExportCategory || rangeOutOfOrder}>Download Excel</button>
          <button type="submit" name="format" value="pdf" disabled={!canExportCategory || rangeOutOfOrder}>Download PDF</button>
        </footer>
      </form>
    </Dialog>}
    <div className="an-freshness" role="status">
      {fetchedAt && <>Fetched <time dateTime={fetchedAt.toISOString()}>{timestamp(fetchedAt)}</time></>}
      {loading && (fetchedAt ? ' · Refreshing…' : 'Loading analytics…')}
      {exportStatus && <span>{exportStatus}</span>}
    </div>
    {error && <div className="an-error" role="alert"><span>{error}{data && ' Showing the last successful results.'}</span>
      <button type="button" onClick={() => void refresh()}>Retry</button></div>}
    {!data && loading && <div className="an-kpis an-skeleton" aria-hidden="true">{tabs.map(item => <div key={item.id} />)}</div>}
    {data && <>
      <div role="tablist" aria-label="Analytics sections" className="an-tabs" onKeyDown={event => navigateTabs(event, true)}>
        {availableTabs.map((item) => <button key={item.id} type="button" role="tab" id={`${id}-${item.id}`}
          aria-selected={activeTab === item.id} aria-controls={`${id}-panel-${item.id}`} tabIndex={activeTab === item.id ? 0 : -1}
          onClick={() => setTab(item.id)}>{item.label}</button>)}
      </div>
      {availableTabs.map(item => <div key={item.id} role="tabpanel" id={`${id}-panel-${item.id}`}
        aria-labelledby={`${id}-${item.id}`} tabIndex={0} hidden={activeTab !== item.id}>
        {item.id === 'overview' && <Overview data={data} jump={next => {
          jumpTarget.current = next === 'campus' ? 'an-respiratory' : 'an-reorder';
          setTab(next);
        }} />}
        {item.id === 'clinical' && <Clinical data={data} onAccessDenied={() => { clearAccess(); void refresh(); }} />}
        {item.id === 'campus' && <Campus data={data} />}
        {item.id === 'pharmacy' && <Pharmacy data={data} />}
      </div>)}
      {printData && fetchedAt && <PrintReport data={printData} fetchedAt={fetchedAt} />}
    </>}
  </main>;
}
