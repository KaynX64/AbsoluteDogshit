import { useTabMotion } from '../../shared/ui/selectionMotion';
import { navigateTabs } from '../../shared/ui/tabKeyboard';
import Dialog from '../../shared/ui/Dialog';
import InventoryAlerts from './InventoryAlerts';
import InventoryLogs from './InventoryLogs';
import IngredientPicker from './IngredientPicker';
// desktop/src/features/inventory/InventoryManager.tsx
import React, { useCallback, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { subscribeToDesktopEvents, useDesktopSocket } from '../../platform/realtime/desktopRealtime';
import { T, btnPrimary, btnGhost, calloutDanger, calloutInfo, calloutSuccess, inputStyle } from '../../theme';
import { API_BASE_URL } from '../../config/api';
import Icon from '../../shared/ui/Icon';
import {
  duplicateMedicineMessage, findFormularyMatches, findIngredientMatches, normalizeIngredientName,
  selectIngredientMessage, type FormularyMedicineMatch,
} from '../../../../server/src/inventory/formularyIdentity.js';
import './InventoryManager.css';

interface MedicineMaster extends FormularyMedicineMatch {
  unit?: string;
  reorder_level?: number;
  available_stock?: number;
}

type InvTab = 'catalog' | 'stockin' | 'adjust' | 'alerts' | 'logs' | 'addmed';

interface ConfirmDialogState {
  title: string;
  message: string;
  warning?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isDestructive?: boolean;
  onCancel?: () => void;
  onConfirm: () => Promise<boolean>;
}

interface InventoryMutationResult {
  message?: string;
  error?: string;
  ingredientName?: string;
  possibleDuplicates?: FormularyMedicineMatch[];
  similarIngredients?: string[];
}

type InventoryNotice = { tone: 'info' | 'success' | 'error'; text: string };
export type InventoryRead = 'batches' | 'medicines' | 'ingredients' | 'reorder-suggestions' | 'expiring-soon' | 'logs';

const tabs = [
  { id: 'catalog', label: 'Catalog & dispense', icon: 'medication' },
  { id: 'stockin', label: 'Stock-in', icon: 'download' },
  { id: 'adjust', label: 'Adjust & dispose', icon: 'swap_horiz' },
  { id: 'alerts', label: 'Alerts & reorder', icon: 'warning' },
  { id: 'logs', label: 'Consumption logs', icon: 'history' },
  { id: 'addmed', label: 'Formulary master', icon: 'inventory_2' },
] as const;

const noticeStyles = { info: calloutInfo, success: calloutSuccess, error: calloutDanger };
const noticeIcons = { info: 'info', success: 'check_circle', error: 'error' } as const;
const tabResources: Record<InvTab, InventoryRead[]> = {
  catalog: ['batches'],
  stockin: ['medicines'],
  adjust: ['batches'],
  alerts: ['batches', 'reorder-suggestions', 'expiring-soon'],
  logs: ['logs'],
  addmed: ['medicines', 'ingredients'],
};

function getExpiryStatus(expiryDate: string) {
  const daysUntil = (new Date(expiryDate).getTime() - new Date().getTime()) / (1000 * 3600 * 24);
  if (daysUntil < 0) return { label: 'Expired', bg: T.dangerSoft, color: T.danger };
  if (daysUntil <= 90) return { label: 'Expiring soon', bg: T.warningSoft, color: T.warning };
  return { label: 'Good', bg: T.successSoft, color: T.success };
}

export default function InventoryManager({ initialTab = 'catalog' }: { initialTab?: InvTab } = {}) {
  const [activeTab, setActiveTab] = useState<InvTab>(initialTab);
  useTabMotion(activeTab, tabs.map(tab => tab.id), tab => `inventory-panel-${tab}`);
  const savedScroll = useRef(new Map<string, { top: number; left: number }>());
  useLayoutEffect(() => {
    document.getElementById(`inventory-panel-${activeTab}`)
      ?.querySelectorAll<HTMLElement>('.inventory-table[aria-label]').forEach(table => {
        const position = savedScroll.current.get(table.getAttribute('aria-label')!);
        if (position) table.scrollTo({ ...position, behavior: 'instant' });
      });
  }, [activeTab]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [ingredientDraft, setIngredientDraft] = useState<string | null>(null);
  const dialogOpen = confirmDialog !== null || ingredientDraft !== null;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [readStatus, setReadStatus] = useState<Partial<Record<InventoryRead, 'ready' | 'error'>>>({});
  const readRequests = useRef<Partial<Record<InventoryRead, AbortController>>>({});

  /* ── Catalog & Deduction ─────────────────────────────────── */
  const [batchId, setBatchId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('Prescription issuance');
  const [notice, setNotice] = useState<InventoryNotice | null>(null);
  const [batches, setBatches] = useState<any[]>([]);
  const [medicines, setMedicines] = useState<MedicineMaster[]>([]);

  const [barcodeQuery, setBarcodeQuery] = useState('');
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  const [logTypeFilter, setLogTypeFilter] = useState<'all' | 'dispense' | 'receive' | 'dispose'>('all');
  const [logSearchQuery, setLogSearchQuery] = useState('');

  /* ── Stock-in ────────────────────────────────────────────── */
  const [stockInMedId, setStockInMedId] = useState<number | ''>('');
  const [stockInBatchNo, setStockInBatchNo] = useState('');
  const [stockInMfgDate, setStockInMfgDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [stockInExpDate, setStockInExpDate] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 2);
    return d.toISOString().split('T')[0];
  });
  const [stockInSupplier, setStockInSupplier] = useState('Unilab Philippines');
  const [stockInQty, setStockInQty] = useState('100');

  /* ── Adjust / dispose ────────────────────────────────────── */
  const [adjustBatchId, setAdjustBatchId] = useState<number | ''>('');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustType, setAdjustType] = useState<'dispose' | 'adjust' | 'recall' | 'return'>('dispose');
  const [adjustReason, setAdjustReason] = useState('Expired batch quarantine');

  /* ── Alerts / reorder ────────────────────────────────────── */
  const [reorderSuggestions, setReorderSuggestions] = useState<any[]>([]);
  const [expiringLots, setExpiringLots] = useState<any[]>([]);

  /* ── Logs ────────────────────────────────────────────────── */
  const [inventoryLogs, setInventoryLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(initialTab === 'logs');

  /* ── New medicine ────────────────────────────────────────── */
  const [newMedName, setNewMedName] = useState('');
  const [newMedGeneric, setNewMedGeneric] = useState('');
  const [ingredients, setIngredients] = useState<string[]>([]);
  const [newMedForm, setNewMedForm] = useState('Tablet');
  const [newMedStrength, setNewMedStrength] = useState('500mg');
  const [newMedUnit, setNewMedUnit] = useState('pcs');
  const [newMedReorder, setNewMedReorder] = useState('30');
  const [medSearchFilter, setMedSearchFilter] = useState('');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const selectedBatch = batches.find((batch) => String(batch.batch_id) === batchId);
  const filteredMedicines = medicines.filter((medicine) =>
    medicine.name.toLowerCase().includes(medSearchFilter.toLowerCase()) ||
    medicine.generic_name.toLowerCase().includes(medSearchFilter.toLowerCase())
  );

  const lowStockLots = (batches || [])
    .filter((b) => {
      if (!b || !b.expiry_date) return false;
      const isUnexpired = getExpiryStatus(b.expiry_date).label !== 'Expired';
      const threshold = b.reorder_level ?? 20;
      return isUnexpired && b.quantity_on_hand <= threshold;
    })
    .sort((a, b) => a.quantity_on_hand - b.quantity_on_hand);
  const inventoryAlertCount = lowStockLots.length + expiringLots.length + reorderSuggestions.filter(
    (suggestion) => suggestion.stock_status === 'CRITICAL_BUFFER' || suggestion.stock_status === 'OUT_OF_STOCK'
  ).length;
  const hasInventoryAlerts = inventoryAlertCount > 0;

  /* ── Fetchers ────────────────────────────────────────────── */
  const readInventory = async <Data,>(resource: InventoryRead, onLoaded: (data: Data) => void) => {
    readRequests.current[resource]?.abort();
    const request = new AbortController();
    readRequests.current[resource] = request;
    if (resource === 'logs') setLoadingLogs(true);
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(`${API_BASE_URL}/api/inventory/${resource}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: request.signal,
      });
      if (!res.ok) throw new Error(`Inventory request failed (${res.status})`);
      const data: Data = await res.json();
      if (request.signal.aborted) return false;
      onLoaded(data);
      setReadStatus((status) => ({ ...status, [resource]: 'ready' }));
      return true;
    } catch {
      if (!request.signal.aborted) setReadStatus((status) => ({ ...status, [resource]: 'error' }));
      return false;
    } finally {
      if (!request.signal.aborted && resource === 'logs') setLoadingLogs(false);
    }
  };

  const fetchBatches = () => readInventory<any[]>('batches', setBatches);

  const fetchMedicines = () => readInventory<MedicineMaster[]>('medicines', (data) => {
    setMedicines(data);
    setStockInMedId((selected) =>
      data.some((medicine) => medicine.medicine_id === selected) ? selected : data[0]?.medicine_id ?? ''
    );
  });

  const fetchIngredients = () => readInventory<string[]>('ingredients', (data) => {
    setIngredients(data);
    setNewMedGeneric((current) => data.includes(current) ? current : '');
  });

  useEffect(() => {
    if (activeTab === 'addmed') fetchIngredients();
  }, [activeTab]);

  const fetchReorderAndAlerts = () => Promise.all([
    readInventory<any[]>('reorder-suggestions', setReorderSuggestions),
    readInventory<any[]>('expiring-soon', setExpiringLots),
  ]);

  const fetchLogs = () => readInventory<any[]>('logs', setInventoryLogs);

  const emptyText = (resource: InventoryRead, ready: string) => {
    if (readStatus[resource] === 'ready') return ready;
    return readStatus[resource] === 'error' ? 'Unable to load this inventory data.' : 'Loading inventory data…';
  };

  const socket = useDesktopSocket();
  useEffect(() => {
    fetchBatches();
    fetchMedicines();
    fetchReorderAndAlerts();
    if (initialTab === 'logs') fetchLogs();

    const unsubscribe = subscribeToDesktopEvents(socket, (on) => {
      on('inventory:updated', async () => {
        const results = await Promise.all([fetchBatches(), fetchMedicines(), fetchReorderAndAlerts(), fetchLogs()]);
        if (results.flat().every(Boolean)) {
          setNotice((current) => current ?? { tone: 'info', text: 'Inventory synchronized with the latest changes.' });
        }
      });

      on('reconnect', () => {
        fetchBatches();
        fetchMedicines();
        fetchReorderAndAlerts();
        fetchLogs();
      });
    });

    return () => {
      unsubscribe();
      Object.values(readRequests.current).forEach((request) => request.abort());
    };
  }, [socket]);

  // ── USB HID Hardware Barcode Scanner Listener ──────────────
  const processScannedCode = useCallback((code: string, isHardwareHID = false) => {
    const trimmed = code.trim();
    if (!trimmed) return;

    const match = batches.find((b) =>
      b.batch_no.toLowerCase() === trimmed.toLowerCase() ||
      b.batch_id.toString() === trimmed ||
      (b.name && b.name.toLowerCase() === trimmed.toLowerCase())
    );

    if (match) {
      const isExpired = getExpiryStatus(match.expiry_date).label === 'Expired';
      if (activeTab === 'catalog' && isExpired) {
        setNotice({
          tone: 'error',
          text: `Cannot select lot "${match.batch_no}" (${match.name}): expired on ${new Date(match.expiry_date).toISOString().split('T')[0]}. Use Adjust & Dispose to remove this lot.`,
        });
        setBarcodeQuery('');
        return;
      }
      if (!isExpired) setBatchId(match.batch_id.toString());
      setAdjustBatchId(match.batch_id);
      setNotice({
        tone: 'success',
        text: `${isHardwareHID ? 'USB HID Scanner' : 'Barcode search'}: Selected ${match.name} (Lot ${match.batch_no}) · ${match.quantity_on_hand} ${match.unit || 'pcs'} on hand`,
      });
      setBarcodeQuery('');
    } else {
      setNotice({ tone: 'error', text: `Barcode / Lot "${trimmed}" not found in active clinic inventory.` });
    }
  }, [activeTab, batches]);

  useEffect(() => {
    let buffer = '';
    let lastKeyTime = 0;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const isControl = target?.closest('input, textarea, select, button, a, [contenteditable], [role="dialog"]');
      if (dialogOpen || submittingRef.current || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey ||
          (isControl && target !== barcodeInputRef.current)) {
        buffer = '';
        return;
      }

      const now = Date.now();
      const timeDiff = now - lastKeyTime;
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (buffer.length >= 2 && timeDiff <= 150) {
          const scanned = buffer.trim();
          buffer = '';
          if (scanned) {
            e.preventDefault();
            processScannedCode(scanned, true);
          }
        } else {
          buffer = '';
        }
        return;
      }

      if (e.key.length === 1) {
        if (timeDiff > 60) {
          buffer = e.key;
        } else {
          buffer += e.key;
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [dialogOpen, processScannedCode]);

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    processScannedCode(barcodeQuery, false);
  };

  const filteredLogs = inventoryLogs.filter((l) => {
    const matchesType = logTypeFilter === 'all'
      ? true
      : logTypeFilter === 'dispose'
      ? ['dispose', 'adjust', 'recall', 'return'].includes(l.transaction_type)
      : l.transaction_type === logTypeFilter;
    const query = logSearchQuery.trim().toLowerCase();
    const matchesSearch = !query
      || (l.medicine_name && l.medicine_name.toLowerCase().includes(query))
      || (l.batch_no && l.batch_no.toLowerCase().includes(query))
      || (l.performed_by_name && l.performed_by_name.toLowerCase().includes(query))
      || (l.reason && l.reason.toLowerCase().includes(query));
    return matchesType && matchesSearch;
  });

  const submitInventoryChange = async (
    path: string,
    request: Pick<RequestInit, 'method' | 'body'>,
    messages: {
      pending: string;
      failed: string;
      onConflict?: (data: InventoryMutationResult) => boolean;
      onSuccess?: (data: InventoryMutationResult) => void;
    },
  ) => {
    if (submittingRef.current) return false;
    submittingRef.current = true;
    setIsSubmitting(true);
    setNotice({ tone: 'info', text: messages.pending });
    const token = localStorage.getItem('valetudo_token');
    try {
      const res = await fetch(`${API_BASE_URL}/api/inventory/${path}`, {
        ...request,
        headers: request.body
          ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
          : { Authorization: `Bearer ${token}` },
      });
      const data: InventoryMutationResult = await res.json().catch(() => ({}));
      if (res.status === 409 && messages.onConflict?.(data)) return false;
      if (res.ok) messages.onSuccess?.(data);
      setNotice(res.ok
        ? { tone: 'success', text: data.message || 'Inventory updated.' }
        : { tone: 'error', text: data.error || messages.failed });
      return res.ok;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setNotice({ tone: 'error', text: `Network error: ${detail}` });
      return false;
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDeductStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || !selectedBatch) return;
    if (getExpiryStatus(selectedBatch.expiry_date).label === 'Expired') {
      setNotice({
        tone: 'error',
        text: `Cannot dispense expired medication: lot "${selectedBatch.batch_no}" is expired. Use Adjust & Dispose to remove this lot.`,
      });
      return;
    }
    const saved = await submitInventoryChange('deduct', {
      method: 'POST',
      body: JSON.stringify({ batch_id: Number(batchId), quantity_deducted: Number(quantity), reason }),
    }, { pending: 'Recording dispensation…', failed: 'Failed to deduct stock.' });
    if (saved) {
      fetchBatches();
      fetchReorderAndAlerts();
      setBatchId('');
      setQuantity('1');
    }
  };

  const handleReceiveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stockInMedId === '') return;
    const saved = await submitInventoryChange('receive', {
      method: 'POST',
      body: JSON.stringify({
        medicine_id: Number(stockInMedId),
        batch_no: stockInBatchNo.trim(),
        manufacture_date: stockInMfgDate,
        expiry_date: stockInExpDate,
        supplier: stockInSupplier.trim(),
        quantity_received: Number(stockInQty),
      }),
    }, { pending: 'Logging shipment receipt…', failed: 'Failed to record shipment intake.' });
    if (saved) {
      setStockInBatchNo('');
      setStockInQty('100');
      fetchBatches();
      fetchReorderAndAlerts();
    }
  };

  const executeAdjustStock = async () => {
    const saved = await submitInventoryChange('adjust', {
      method: 'POST',
      body: JSON.stringify({
        batch_id: Number(adjustBatchId),
        quantity_removed: Number(adjustQty),
        transaction_type: adjustType,
        reason: adjustReason,
      }),
    }, { pending: 'Processing inventory adjustment…', failed: 'Failed to adjust inventory.' });
    if (saved) {
      fetchBatches();
      fetchReorderAndAlerts();
      setAdjustBatchId('');
      setAdjustQty('1');
    }
    return saved;
  };

  const handleAdjustStock = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!adjustBatchId) {
      setNotice({ tone: 'error', text: 'Please select a batch to adjust.' });
      return;
    }

    const targetBatch = batches.find((b) => b.batch_id === Number(adjustBatchId));
    const targetName = targetBatch ? `${targetBatch.name} (${targetBatch.batch_no})` : `Batch #${adjustBatchId}`;

    setConfirmDialog({
      title: 'Confirm Removal',
      message: `Are you sure you want to mark ${adjustQty} unit(s) as '${adjustType.toUpperCase()}' for:\n\n${targetName}\n\nReason: "${adjustReason}"\n\nThis will permanently deduct the quantity from available stock.`,
      confirmLabel: 'Confirm Removal',
      isDestructive: true,
      onConfirm: executeAdjustStock,
    });
  };

  const selectIngredient = (name: string) => {
    setIngredients((current) => current.includes(name) ? current : [...current, name].sort((a, b) => a.localeCompare(b)));
    setNewMedGeneric(name);
    fetchIngredients();
  };

  const showIngredientReview = (name: string, similarIngredients: string[], existingIngredient: string | null = null) => {
    setIngredientDraft(null);
    setNotice(null);
    const similarNames = similarIngredients.map(ingredient => `• ${ingredient}`).join('\n');
    const message = existingIngredient
      ? `“${existingIngredient}” is already in the ingredient list.`
      : `Add “${name}” to the clinic's ingredient list?${similarNames ? `\n\nReview similar ingredients\n${similarNames}` : ''}`;
    setConfirmDialog({
      title: existingIngredient ? 'Ingredient already listed' : 'Confirm new ingredient',
      message,
      cancelLabel: 'Edit name',
      confirmLabel: existingIngredient ? 'Use existing ingredient' : similarNames ? 'Confirm different ingredient' : 'Add ingredient',
      onCancel: () => setIngredientDraft(name),
      onConfirm: async () => {
        if (existingIngredient) {
          selectIngredient(existingIngredient);
          return true;
        }
        return submitInventoryChange('ingredients', {
          method: 'POST',
          body: JSON.stringify({ name, reviewed_ingredients: similarIngredients }),
        }, {
          pending: 'Adding ingredient…',
          failed: 'Failed to add the ingredient.',
          onConflict: ({ similarIngredients: currentMatches }) => {
            if (!Array.isArray(currentMatches) || currentMatches.length === 0) return false;
            showIngredientReview(name, currentMatches);
            return true;
          },
          onSuccess: ({ ingredientName }) => {
            if (ingredientName) selectIngredient(ingredientName);
          },
        });
      },
    });
  };

  const handleReviewIngredient = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = normalizeIngredientName(ingredientDraft ?? '');
    if (!name) return;
    const { existingIngredient, similarIngredients } = findIngredientMatches(name, ingredients);
    showIngredientReview(name, similarIngredients, existingIngredient);
  };

  const closeConfirmation = () => {
    setNotice(null);
    setConfirmDialog(null);
    confirmDialog?.onCancel?.();
  };

  const executeCreateMedicine = async (reviewedMedicineIds: number[] = []) => {
    const saved = await submitInventoryChange('medicines', {
      method: 'POST',
      body: JSON.stringify({
        name: newMedName.trim(),
        generic_name: newMedGeneric.trim(),
        form: newMedForm,
        strength: newMedStrength.trim(),
        unit: newMedUnit,
        reorder_level: Number(newMedReorder),
        reviewed_medicine_ids: reviewedMedicineIds,
      }),
    }, {
      pending: 'Registering new formulary medicine…',
      failed: 'Failed to add medicine.',
      onConflict: ({ possibleDuplicates }) => {
        if (!Array.isArray(possibleDuplicates) || possibleDuplicates.length === 0) return false;
        showMedicineConfirmation(possibleDuplicates);
        return true;
      },
    });
    if (saved) {
      setNewMedName('');
      setNewMedGeneric('');
      fetchMedicines();
    }
    return saved;
  };

  const showMedicineConfirmation = (matches: FormularyMedicineMatch[]) => {
    const hasSimilarBrands = matches.length > 0;
    const existingEntries = matches.map(match => `• ${match.name} · ${match.form} · ${match.strength}`).join('\n');
    setNotice(null);
    setConfirmDialog({
      title: 'Confirm Formulary Entry',
      message: `Add new medicine to formulary?\n\n• Name: ${newMedName.trim()}\n• Generic: ${newMedGeneric.trim()}\n• Form & Strength: ${newMedForm} · ${newMedStrength.trim()}\n• Buffer threshold: ${newMedReorder} ${newMedUnit}`,
      warning: hasSimilarBrands ? `This brand name is similar to an existing formulary entry. Confirm that it is a different brand before adding it.\n${existingEntries}` : undefined,
      cancelLabel: hasSimilarBrands ? 'Edit entry' : undefined,
      confirmLabel: hasSimilarBrands ? 'Confirm different brand' : 'Add to Formulary',
      onConfirm: () => executeCreateMedicine(matches.map(match => match.medicine_id)),
    });
  };

  const handleCreateMedicine = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!ingredients.includes(newMedGeneric)) {
      setNotice({ tone: 'error', text: selectIngredientMessage });
      return;
    }

    const { exactDuplicate, possibleDuplicates } = findFormularyMatches({
      name: newMedName, generic_name: newMedGeneric, form: newMedForm, strength: newMedStrength,
    }, medicines);
    if (exactDuplicate) {
      setNotice({ tone: 'error', text: duplicateMedicineMessage });
      return;
    }
    showMedicineConfirmation(possibleDuplicates);
  };

  const handleDeleteMedicine = (medicineId: number, medName: string) => {
    if (submittingRef.current) return;
    setConfirmDialog({
      title: 'Delete Formulary Entry',
      message: `Remove "${medName}" from the active formulary and the Stock-in dropdown?\n\nAny remaining stock, including expired stock, must be cleared before the entry can be removed.`,
      confirmLabel: 'Remove medicine',
      isDestructive: true,
      onConfirm: async () => {
        const saved = await submitInventoryChange(`medicines/${medicineId}`, { method: 'DELETE' }, {
          pending: `Removing "${medName}"…`,
          failed: 'Failed to delete medicine.',
        });
        if (saved) {
          fetchMedicines();
          fetchBatches();
        }
        return saved;
      },
    });
  };

  const fieldLabel: React.CSSProperties = {
    display: 'block', fontSize: 11.5, fontWeight: 700,
    color: T.textSub, marginBottom: 6,
  };
  const formularyInputStyle = { ...inputStyle, padding: '6px 12px' };
  const dialogActionStyle = { padding: '0 var(--sp-4)', minHeight: 36 };

  return (
    <section className="inventory-workspace" data-workspace-view aria-labelledby="inventory-title">
      <div className="vd-page-head inventory-heading">
        <div className="vd-page-head-eyebrow">Clinic operations</div>
        <h3 id="inventory-title" className="vd-page-head-title" tabIndex={-1}>
          <Icon name="medication" size={20} tone="primary" /> Medicine & first-aid inventory
        </h3>
        <p className="vd-page-head-sub">
          Track medicine lots, record stock movements, and review expiry alerts.
        </p>
      </div>

      <div className="inventory-nav" role="tablist" aria-label="Inventory sections" onKeyDown={event => navigateTabs(event, false)}>
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              className="inventory-nav-button"
              style={tab.id === 'alerts' ? { position: 'relative' } : undefined}
              role="tab"
              id={`inventory-tab-${tab.id}`}
              aria-controls={`inventory-panel-${tab.id}`}
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              aria-label={tab.id === 'alerts' && hasInventoryAlerts ? `${tab.label}, ${inventoryAlertCount} active ${inventoryAlertCount === 1 ? 'alert' : 'alerts'}` : undefined}
              title={tab.id === 'alerts' && hasInventoryAlerts ? `${inventoryAlertCount} expiry or reorder-buffer alert${inventoryAlertCount === 1 ? '' : 's'} ${inventoryAlertCount === 1 ? 'needs' : 'need'} attention` : undefined}
              onClick={() => {
                if (activeTab !== tab.id) {
                  document.getElementById(`inventory-panel-${activeTab}`)
                    ?.querySelectorAll<HTMLElement>('.inventory-table[aria-label]').forEach(table => {
                      savedScroll.current.set(table.getAttribute('aria-label')!, {
                        top: table.scrollTop, left: table.scrollLeft,
                      });
                    });
                }
                setActiveTab(tab.id);
                if (!submittingRef.current) setNotice(null);
                if (tab.id === 'logs') fetchLogs();
                if (tab.id === 'alerts') fetchReorderAndAlerts();
              }}
            >
              <Icon name={tab.icon} size={18} />
              <span>{tab.label}</span>
              {tab.id === 'alerts' && hasInventoryAlerts && (
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    top: 7,
                    right: 7,
                    minWidth: 18,
                    height: 18,
                    padding: '0 4px',
                    borderRadius: 9,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#FFFFFF',
                    fontSize: 11,
                    fontWeight: 800,
                    lineHeight: 1,
                    background: '#FF1744',
                    boxShadow: `0 0 0 2px ${T.surface}`,
                  }}
                >
                  {inventoryAlertCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {notice && !dialogOpen && (
        <div className="inventory-notice" role={notice.tone === 'error' ? 'alert' : 'status'} style={noticeStyles[notice.tone]()}>
          <Icon name={noticeIcons[notice.tone]} size={18} />
          <span>{notice.text}</span>
        </div>
      )}
      {tabResources[activeTab].some((resource) => readStatus[resource] === 'error') && (
        <div className="inventory-notice" role="alert" style={calloutDanger()}>
          <Icon name="error" size={18} />
          <span>Some inventory data could not be loaded. Displayed results may be out of date.</span>
        </div>
      )}

      {/* ── CATALOG & DISPENSE ──────────────────────────── */}
      <div className="inventory-tab-panel inventory-catalog-tab" id="inventory-panel-catalog" role="tabpanel"
        aria-labelledby="inventory-tab-catalog" tabIndex={0} hidden={activeTab !== 'catalog'}>
      {activeTab === 'catalog' && (
        <>
          <form className="inventory-lookup" onSubmit={handleBarcodeSubmit}>
            <div>
              <label htmlFor="inventory-barcode" style={fieldLabel}>Barcode or batch lookup</label>
              <input
                id="inventory-barcode"
                ref={barcodeInputRef}
                type="text"
                placeholder="Scan a code or enter a lot number, batch ID, or medicine name"
                value={barcodeQuery}
                onChange={(e) => setBarcodeQuery(e.target.value)}
                style={inputStyle}
                disabled={isSubmitting}
              />
            </div>
            <button type="submit" style={btnPrimary} disabled={isSubmitting}>
              <Icon name="search" size={16} />
              Find lot
            </button>
          </form>

          <div className="inventory-split inventory-catalog">
            <div className="inventory-catalog-lots">
              <div style={{
                display: 'flex', justifyContent: 'space-between',
                alignItems: 'center', marginBottom: 12,
              }}>
                <span style={{ fontSize: 13, fontWeight: 800, color: T.text }}>
                  First-expiry-first-out batches (FEFO)
                </span>
                <small style={{ color: T.textSub, fontSize: 11.5 }}>
                  Select a lot to dispense manually
                </small>
              </div>

              <div className="inventory-table inventory-catalog-table" tabIndex={0} role="region" aria-label="Dispensable batches">
                <table className="tbl" style={{ fontSize: 12.5 }}>
                  <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
                    <tr>
                      <th scope="col" style={{ width: 44 }}><span className="inventory-sr-only">Select lot</span></th>
                      <th>Medicine</th>
                      <th>Lot / batch</th>
                      <th style={{ textAlign: 'right' }}>Stock</th>
                      <th>Expires</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batches.filter((b) => getExpiryStatus(b.expiry_date).label !== 'Expired').length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ padding: '36px 16px', textAlign: 'center', color: T.textMuted }}>
                          {emptyText('batches', 'No unexpired lots available for dispensation.')}
                        </td>
                      </tr>
                    ) : (
                      batches
                        .filter((b) => getExpiryStatus(b.expiry_date).label !== 'Expired')
                        .map((b) => {
                          const status = getExpiryStatus(b.expiry_date);
                          const isSelected = batchId === b.batch_id.toString();
                          const selectBatch = () => {
                            if (submittingRef.current) return;
                            setBatchId(b.batch_id.toString());
                            setAdjustBatchId(b.batch_id);
                            setNotice({ tone: 'success', text: `Selected: ${b.name} (${b.batch_no})` });
                          };
                          return (
                            <tr
                              key={b.batch_id}
                              data-clickable
                              aria-disabled={isSubmitting || undefined}
                              onClick={selectBatch}
                              style={{
                                cursor: 'pointer',
                                background: isSelected ? T.primaryTint : 'transparent',
                              }}
                            >
                              <td style={{ padding: '12px 14px' }}>
                                <input
                                  className="inventory-batch-radio"
                                  type="radio"
                                  name="inventory-batch"
                                  aria-label={`Select ${b.name} ${b.strength}, lot ${b.batch_no}`}
                                  checked={isSelected}
                                  disabled={isSubmitting}
                                  onClick={(event) => event.stopPropagation()}
                                  onChange={selectBatch}
                                />
                              </td>
                              <td style={{ padding: '12px 14px' }}>
                                <div style={{ fontWeight: 700, color: T.text }}>{b.name}</div>
                                <div style={{ fontSize: 11, color: T.textMuted, marginTop: 2 }}>
                                  {b.generic_name} · {b.strength}
                                </div>
                              </td>
                              <td style={{
                                padding: '12px 14px', fontFamily: T.mono,
                                fontSize: 11.5, color: T.textSub,
                              }}>
                                {b.batch_no}
                              </td>
                              <td style={{
                                padding: '12px 14px', textAlign: 'right', fontWeight: 800,
                                color: b.quantity_on_hand < 20 ? T.danger : T.primary,
                              }}>
                                {b.quantity_on_hand}
                                <span style={{ fontSize: 10.5, color: T.textMuted, fontWeight: 600, marginLeft: 4 }}>
                                  {b.unit || 'pcs'}
                                </span>
                              </td>
                              <td style={{ padding: '12px 14px', fontSize: 11.5, color: T.textSub }}>
                                {new Date(b.expiry_date).toISOString().split('T')[0]}
                              </td>
                              <td style={{ padding: '12px 14px' }}>
                                <span style={{
                                  padding: '3px 10px', borderRadius: T.radius.pill,
                                  background: status.bg, color: status.color,
                                  fontSize: 10.5, fontWeight: 800, letterSpacing: 0.3,
                                }}>
                                  {status.label}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="inventory-panel">
              <h4 style={{
                margin: '0 0 14px 0', fontSize: 14, fontWeight: 800, color: T.primary,
                display: 'flex', alignItems: 'center', gap: 8,
              }}>
                <Icon name="remove" size={14} /> Dispense stock
              </h4>
              <form onSubmit={handleDeductStock}>
                <div style={{ marginBottom: 14 }}>
                  <div style={fieldLabel}>Selected batch</div>
                  <div className="inventory-selected-batch">
                    {selectedBatch ? (
                      <>
                        <strong>{selectedBatch.name} · {selectedBatch.strength}</strong>
                        <span>Lot {selectedBatch.batch_no} · {selectedBatch.quantity_on_hand} {selectedBatch.unit || 'pcs'} on hand</span>
                      </>
                    ) : 'Scan a lot or select a batch from the table.'}
                  </div>
                </div>
                <div style={{ marginBottom: 14 }}>
                  <label htmlFor="inventory-dispense-quantity" style={fieldLabel}>Quantity</label>
                  <input
                    id="inventory-dispense-quantity"
                    style={inputStyle}
                    type="number"
                    min="1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    disabled={isSubmitting}
                    required
                  />
                </div>
                <div style={{ marginBottom: 18 }}>
                  <label htmlFor="inventory-dispense-reason" style={fieldLabel}>Reason / remarks</label>
                  <input
                    id="inventory-dispense-reason"
                    style={inputStyle}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    disabled={isSubmitting}
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={!selectedBatch || isSubmitting}
                  style={{ ...btnPrimary, width: '100%' }}
                >
                  Confirm dispensation
                </button>
              </form>
            </div>
          </div>
        </>
      )}
      </div>

      {/* ── STOCK-IN ────────────────────────────────────── */}
      <div className="inventory-tab-panel" id="inventory-panel-stockin" role="tabpanel"
        aria-labelledby="inventory-tab-stockin" tabIndex={0} hidden={activeTab !== 'stockin'}>
      {activeTab === 'stockin' && (
        <div className="inventory-panel inventory-standalone">
          <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 800, color: T.primary }}>
            <Icon name="download" size={14} /> Log incoming medication shipment
          </h4>
          <p style={{ margin: '0 0 20px', fontSize: 12.5, color: T.textSub }}>
            Receiving an existing medicine and lot adds stock to that lot and keeps its recorded dates.
          </p>

          <form onSubmit={handleReceiveStock} className="inventory-field-grid">
            <div className="inventory-field-wide">
              <label htmlFor="inventory-medicine" style={fieldLabel}>Medicine master</label>
              <select id="inventory-medicine" disabled={isSubmitting} style={inputStyle} value={stockInMedId} onChange={(e) => setStockInMedId(Number(e.target.value))} required>
                {medicines.length === 0 && <option value="">{emptyText('medicines', 'No formulary medicines available')}</option>}
                {medicines.map((m) => (
                  <option key={m.medicine_id} value={m.medicine_id}>
                    {m.name} ({m.generic_name}) — {m.strength} [{m.form}]
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="inventory-stock-lot" style={fieldLabel}>Lot / batch number</label>
              <input
                id="inventory-stock-lot"
                disabled={isSubmitting}
                style={inputStyle}
                placeholder="e.g. BATCH-BIO-2026C"
                value={stockInBatchNo}
                onChange={(e) => setStockInBatchNo(e.target.value)}
                required
              />
            </div>

            <div>
              <label htmlFor="inventory-stock-quantity" style={fieldLabel}>Quantity received</label>
              <input
                id="inventory-stock-quantity"
                disabled={isSubmitting}
                style={inputStyle}
                type="number"
                min="1"
                value={stockInQty}
                onChange={(e) => setStockInQty(e.target.value)}
                required
              />
            </div>

            <div>
              <label htmlFor="inventory-manufacture-date" style={fieldLabel}>Manufacture date</label>
              <input
                id="inventory-manufacture-date"
                disabled={isSubmitting}
                style={inputStyle}
                type="date"
                value={stockInMfgDate}
                onChange={(e) => setStockInMfgDate(e.target.value)}
                required
              />
            </div>

            <div>
              <label htmlFor="inventory-expiry-date" style={fieldLabel}>Expiry date</label>
              <input
                id="inventory-expiry-date"
                disabled={isSubmitting}
                style={inputStyle}
                type="date"
                value={stockInExpDate}
                onChange={(e) => setStockInExpDate(e.target.value)}
                required
              />
            </div>

            <div className="inventory-field-wide">
              <label htmlFor="inventory-supplier" style={fieldLabel}>Supplier / distributor</label>
              <input
                id="inventory-supplier"
                disabled={isSubmitting}
                style={inputStyle}
                value={stockInSupplier}
                onChange={(e) => setStockInSupplier(e.target.value)}
                required
              />
            </div>

            <div className="inventory-field-wide inventory-form-actions">
              <button type="submit" style={btnPrimary} disabled={isSubmitting || stockInMedId === ''}>
                <Icon name="download" size={14} /> Record stock intake to central ledger
              </button>
            </div>
          </form>
        </div>
      )}
      </div>

      {/* ── ADJUST & DISPOSE ────────────────────────────── */}
      <div className="inventory-tab-panel" id="inventory-panel-adjust" role="tabpanel"
        aria-labelledby="inventory-tab-adjust" tabIndex={0} hidden={activeTab !== 'adjust'}>
      {activeTab === 'adjust' && (
        <div className="inventory-panel inventory-standalone">
          <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 800, color: T.danger }}>
            <Icon name="delete" size={14} /> Discard expired / damaged medicines
          </h4>
          <p style={{ margin: '0 0 20px', fontSize: 12.5, color: T.textSub }}>
            Removals are permanent and written to the activity log.
          </p>

          <form onSubmit={handleAdjustStock} className="inventory-form-stack">
            <div>
              <label htmlFor="inventory-adjust-lot" style={fieldLabel}>Batch lot</label>
              <select
                id="inventory-adjust-lot"
                disabled={isSubmitting}
                style={inputStyle}
                value={adjustBatchId}
                onChange={(e) => setAdjustBatchId(e.target.value ? Number(e.target.value) : '')}
                required
              >
                <option value="">Choose batch lot…</option>
                {batches
                  .filter((b) => b.quantity_on_hand > 0)
                  .map((b) => (
                    <option key={b.batch_id} value={b.batch_id}>
                      #{b.batch_id} · {b.name} ({b.batch_no}) · Stock: {b.quantity_on_hand} · Exp: {new Date(b.expiry_date).toISOString().split('T')[0]}
                    </option>
                  ))}
              </select>
            </div>

            <div className="inventory-field-grid">
              <div>
                <label htmlFor="inventory-adjust-quantity" style={fieldLabel}>Quantity to remove</label>
                <input
                  id="inventory-adjust-quantity"
                  disabled={isSubmitting}
                  style={inputStyle}
                  type="number"
                  min="1"
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="inventory-adjust-type" style={fieldLabel}>Adjustment type</label>
                <select id="inventory-adjust-type" disabled={isSubmitting} style={inputStyle} value={adjustType} onChange={(e) => setAdjustType(e.target.value as typeof adjustType)}>
                  <option value="dispose">Disposal (expired/spoiled)</option>
                  <option value="recall">Manufacturer recall</option>
                  <option value="return">Supplier return</option>
                  <option value="adjust">Audit discrepancy</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="inventory-adjust-reason" style={fieldLabel}>Official reason / protocol</label>
              <input
                id="inventory-adjust-reason"
                disabled={isSubmitting}
                style={inputStyle}
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="inventory-form-end"
              disabled={isSubmitting}
              style={{ ...btnPrimary, background: T.danger, color: T.textOnDanger }}
            >
              Confirm & remove from available stock
            </button>
          </form>
        </div>
      )}
      </div>

      {/* ── ALERTS & REORDER ────────────────────────────── */}
      <div className="inventory-tab-panel" id="inventory-panel-alerts" role="tabpanel"
        aria-labelledby="inventory-tab-alerts" tabIndex={0} hidden={activeTab !== 'alerts'}>
      {activeTab === 'alerts' && (
        <InventoryAlerts
          readStatus={readStatus}
          lowStockLots={lowStockLots}
          emptyText={emptyText}
          expiringLots={expiringLots}
          reorderSuggestions={reorderSuggestions}
        />
      )}
      </div>
      {/* ── LOGS ────────────────────────────────────────── */}
      <div className="inventory-tab-panel" id="inventory-panel-logs" role="tabpanel"
        aria-labelledby="inventory-tab-logs" tabIndex={0} hidden={activeTab !== 'logs'}>
      {activeTab === 'logs' && (
        <InventoryLogs
          filteredLogs={filteredLogs}
          inventoryLogs={inventoryLogs}
          fetchLogs={fetchLogs}
          loadingLogs={loadingLogs}
          logTypeFilter={logTypeFilter}
          setLogTypeFilter={setLogTypeFilter}
          logSearchQuery={logSearchQuery}
          setLogSearchQuery={setLogSearchQuery}
          emptyText={emptyText}
        />
      )}
      </div>
      {/* ── FORMULARY MASTER ────────────────────────────── */}
      <div className="inventory-tab-panel" id="inventory-panel-addmed" role="tabpanel"
        aria-labelledby="inventory-tab-addmed" tabIndex={0} hidden={activeTab !== 'addmed'}>
      {activeTab === 'addmed' && (
        <div className="inventory-split inventory-formulary inventory-formulary-view">
          <div className="inventory-panel">
            <h4 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 800, color: T.primary }}>
              <Icon name="add" size={14} /> Register new drug
            </h4>
            <p style={{ margin: '0 0 8px', fontSize: 12, color: T.textSub }}>
              Adds a new formulation definition to the master catalog.
            </p>

            <form onSubmit={handleCreateMedicine} className="inventory-form-stack">
              <div>
                <label htmlFor="inventory-brand" className="inventory-formulary-label">Brand / trade name</label>
                <input
                  id="inventory-brand"
                  disabled={isSubmitting}
                  style={formularyInputStyle}
                  placeholder="e.g. Alaxan FR"
                  value={newMedName}
                  onChange={(e) => setNewMedName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="inventory-generic" className="inventory-formulary-label">Generic active ingredient</label>
                <div className="inventory-ingredient-controls">
                  <IngredientPicker
                    id="inventory-generic"
                    ingredients={ingredients}
                    value={newMedGeneric}
                    onSelect={setNewMedGeneric}
                    disabled={isSubmitting || ingredients.length === 0}
                    placeholder={ingredients.length > 0
                      ? 'Search ingredients…'
                      : emptyText('ingredients', 'No ingredients in the clinic list')}
                    inputStyle={formularyInputStyle}
                  />
                  <button
                    type="button"
                    style={{ ...btnGhost, padding: '0 var(--sp-3)', borderRadius: T.radius.md }}
                    disabled={isSubmitting}
                    onClick={() => setIngredientDraft('')}
                  >
                    Add new ingredient
                  </button>
                </div>
              </div>
              <div className="inventory-field-grid">
                <div>
                  <label htmlFor="inventory-dosage-form" className="inventory-formulary-label">Dosage form</label>
                  <select id="inventory-dosage-form" disabled={isSubmitting} style={formularyInputStyle} value={newMedForm} onChange={(e) => setNewMedForm(e.target.value)}>
                    <option value="Tablet">Tablet</option>
                    <option value="Capsule">Capsule</option>
                    <option value="Syrup">Syrup</option>
                    <option value="Suspension">Suspension</option>
                    <option value="Inhaler">Inhaler</option>
                    <option value="Ointment">Ointment</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="inventory-strength" className="inventory-formulary-label">Strength</label>
                  <input
                    id="inventory-strength"
                    disabled={isSubmitting}
                    style={formularyInputStyle}
                    placeholder="e.g. 500mg"
                    value={newMedStrength}
                    onChange={(e) => setNewMedStrength(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="inventory-field-grid">
                <div>
                  <label htmlFor="inventory-unit" className="inventory-formulary-label">Unit</label>
                  <input
                    id="inventory-unit"
                    disabled={isSubmitting}
                    style={formularyInputStyle}
                    placeholder="pcs, bottle"
                    value={newMedUnit}
                    onChange={(e) => setNewMedUnit(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="inventory-buffer" className="inventory-formulary-label">Buffer threshold</label>
                  <input
                    id="inventory-buffer"
                    disabled={isSubmitting}
                    style={formularyInputStyle}
                    type="number"
                    min="1"
                    value={newMedReorder}
                    onChange={(e) => setNewMedReorder(e.target.value)}
                    required
                  />
                </div>
              </div>
              <button type="submit" style={btnPrimary} disabled={isSubmitting || ingredients.length === 0}>
                <Icon name="add" size={14} /> Add to master formulary
              </button>
            </form>
          </div>

          <div className="inventory-formulary-list-panel">
            <div className="inventory-table-toolbar">
              <div>
                <h4 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.text }}>
                  <Icon name="description" size={14} /> Registered formulary drugs ({medicines.length})
                </h4>
                <p style={{ margin: '2px 0 0', fontSize: 11.5, color: T.textSub }}>
                  Real-time stock computed across active unexpired batches.
                </p>
              </div>
              <input
                type="text"
                aria-label="Filter medicines by brand or generic name"
                placeholder="Filter medicines…"
                value={medSearchFilter}
                onChange={(e) => setMedSearchFilter(e.target.value)}
                style={{ ...inputStyle, width: 170, padding: '6px 12px', fontSize: 12 }}
              />
            </div>

            <div className="inventory-table inventory-formulary-scroll" tabIndex={0} role="region" aria-label="Registered formulary drugs">
              <table className="tbl inventory-formulary-table" style={{ fontSize: 12 }}>
                <colgroup>
                  <col className="inventory-formulary-name-col" />
                  <col className="inventory-formulary-strength-col" />
                  <col className="inventory-formulary-stock-col" />
                  <col className="inventory-formulary-action-col" />
                </colgroup>
                <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
                  <tr>
                    <th>Brand & generic name</th>
                    <th>Form & strength</th>
                    <th style={{ textAlign: 'right' }}>Available stock</th>
                    <th style={{ textAlign: 'center' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMedicines.length === 0 && (
                    <tr><td colSpan={4}>{emptyText('medicines', 'No formulary entries match the filter.')}</td></tr>
                  )}
                  {filteredMedicines.map((m) => (
                      <tr key={m.medicine_id}>
                        <td>
                          <div style={{ fontWeight: 700, color: T.text }}>{m.name}</div>
                          <div style={{ fontSize: 10.5, color: T.textMuted }}>{m.generic_name}</div>
                        </td>
                        <td style={{ color: T.textSub }}>
                          {m.strength} · {m.form}
                        </td>
                        <td style={{
                          textAlign: 'right',
                          fontWeight: 800,
                          color: (m.available_stock ?? 0) <= 0 ? T.danger : T.primary,
                        }}>
                          {m.available_stock ?? 0} {m.unit || 'pcs'}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleDeleteMedicine(m.medicine_id, m.name)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: T.radius.sm,
                              border: `1px solid ${T.dangerBorder}`,
                              background: T.dangerSoft,
                              color: T.danger,
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              fontFamily: T.font,
                              whiteSpace: 'nowrap',
                            }}
                            title="Delete this formulary definition"
                          >
                            <Icon name="delete" size={12} /> Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      </div>

      {ingredientDraft !== null && (
        <Dialog label="Add new ingredient" size="compact" fallbackFocusId="inventory-title" onDismiss={() => setIngredientDraft(null)}>
          <form className="modal-card inventory-dialog-card" onSubmit={handleReviewIngredient}>
            <h3 className="dialog-header">Add new ingredient</h3>
            <div>
              <label htmlFor="inventory-new-ingredient" className="inventory-formulary-label">Generic ingredient name</label>
              <input
                id="inventory-new-ingredient"
                style={formularyInputStyle}
                data-dialog-initial
                value={ingredientDraft}
                onChange={(event) => setIngredientDraft(event.target.value)}
                maxLength={150}
                required
              />
            </div>
            <div className="inventory-dialog-actions dialog-footer">
              <button type="button" style={{ ...btnGhost, ...dialogActionStyle }} onClick={() => setIngredientDraft(null)}>Cancel</button>
              <button type="submit" style={{ ...btnPrimary, ...dialogActionStyle }} disabled={!ingredientDraft.trim()}>Review ingredient</button>
            </div>
          </form>
        </Dialog>
      )}

      {/* ── CONFIRMATION MODAL ──────────────────────────── */}
      {confirmDialog && (
        <Dialog key={confirmDialog.warning ?? confirmDialog.message} label={confirmDialog.title} size="compact" busy={isSubmitting} fallbackFocusId="inventory-title" onDismiss={closeConfirmation}>
          <div className="modal-card inventory-dialog-card">
            <h3 className="dialog-header" id="inventory-dialog-title" style={confirmDialog.isDestructive ? { color: T.danger } : undefined}>
              {confirmDialog.title}
            </h3>
            <p id="inventory-dialog-message" className="inventory-dialog-message">
              {confirmDialog.message}
            </p>
            {confirmDialog.warning && (
              <p className="inventory-dialog-warning" role="alert" style={calloutDanger()}>
                {confirmDialog.warning}
              </p>
            )}
            <div className="inventory-dialog-actions dialog-footer">
              {notice?.tone === 'error' && <p className="dialog-error" role="alert">{notice.text}</p>}
              <button
                type="button"
                disabled={isSubmitting}
                onClick={closeConfirmation}
                data-dialog-initial style={{ ...btnGhost, ...dialogActionStyle }}
              >
                {confirmDialog.cancelLabel || 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={async () => {
                  if (await confirmDialog.onConfirm()) setConfirmDialog(null);
                }}
                style={{
                  ...btnPrimary,
                  ...dialogActionStyle,
                  background: confirmDialog.isDestructive ? T.danger : T.primary,
                  color: confirmDialog.isDestructive ? T.textOnDanger : T.textOnPrimary,
                }}
              >
                {isSubmitting ? 'Saving…' : confirmDialog.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
