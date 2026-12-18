import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import type {
  AppRoute,
  AssignmentTaskId,
  BusinessProfile,
  CorrectionLogEntry,
  DailyReport,
  DashboardFilters,
  ImportBatch,
  L0AssignmentState,
  Product,
  QualityReviewItem,
  ReportingCycle,
  ReviewStatus,
  SalesRecordRaw,
  SalesRecordValidated,
  SourceRegisterEntry,
  Store,
  UserDecision,
  WorkspaceState,
} from '../types/retail';
import {
  CORE_GOVERNANCE_ASSUMPTIONS,
  createDefaultAssignmentState,
  createEmptyWorkspaceState,
  createSampleWorkspaceState,
} from '../data/freshloafSample';
import { evaluateTaskReadiness, reconcileTaskStatuses } from '../utils/assignmentTasks';
import { enumerateDates } from '../utils/calculations';
import { formatDateDisplay, normalizeId, parseStrictNumber, validateDataset } from '../utils/validationEngine';
import {
  clearWorkspaceStorage,
  loadWorkspaceState,
  saveWorkspaceState,
} from '../utils/storage';

let ctxUidSeq = 0;
function nextCtxId(prefix: string): string {
  ctxUidSeq = (ctxUidSeq + 1) % 10000;
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${String(ctxUidSeq).padStart(2, '0')}`;
}

function buildRawWithCorrectedOverrides(
  rawSales: SalesRecordRaw[],
  validatedSales: SalesRecordValidated[]
): SalesRecordRaw[] {
  const correctedByRawId = new Map(
    validatedSales
      .filter((v) => v.user_decision === 'CORRECTED')
      .map((v) => [v.raw_record_id, v])
  );
  if (correctedByRawId.size === 0) return rawSales;
  return rawSales.map((raw) => {
    const corr = correctedByRawId.get(raw.raw_record_id);
    if (!corr) return raw;
    return {
      ...raw,
      sale_date: corr.sale_date,
      raw_sale_date: corr.sale_date,
      store_id: corr.store_id,
      product_id: corr.product_id,
      channel: corr.channel,
      quantity: corr.quantity,
      unit_price_inr: corr.unit_price_inr,
      gross_amount_inr: corr.gross_amount_inr,
      discount_inr: corr.discount_inr,
      net_amount_inr: corr.net_amount_inr,
      order_type: corr.order_type,
    };
  });
}

function deriveMastersFromRawSales(rawSales: SalesRecordRaw[]): {
  stores: Store[];
  products: Product[];
} {
  const storeMap = new Map<string, Store>();
  const productMap = new Map<string, Product>();
  const today = new Date().toISOString().slice(0, 10);

  for (const r of rawSales) {
    const sid = normalizeId(r.store_id);
    if (sid && !storeMap.has(sid)) {
      storeMap.set(sid, {
        store_id: sid,
        store_name: sid,
        location: 'Imported',
        customer_segment: 'General',
      });
    }
    const pid = normalizeId(r.product_id);
    if (pid && !productMap.has(pid)) {
      const parsedPrice = parseStrictNumber(r.unit_price_inr);
      const price = parsedPrice.ok && parsedPrice.value >= 0 ? parsedPrice.value : 0;
      productMap.set(pid, {
        product_id: pid,
        product_name: pid,
        unit: 'Unit',
        list_price_inr: price,
        price_history: [
          {
            effective_from: today,
            price_inr: price,
            note: 'Auto-derived from uploaded sales file',
          },
        ],
      });
    }
  }

  return {
    stores: Array.from(storeMap.values()),
    products: Array.from(productMap.values()),
  };
}

function filenameToBusinessName(filename: string): string {
  const stem = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!stem) return 'Custom Dataset';
  return stem
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ')
    .slice(0, 60);
}

export interface ServerHealthStatus {
  checked: boolean;
  ok: boolean;
  geminiConfigured: boolean;
  primaryModel?: string;
  fallbackModel?: string;
  firebaseConfigured: boolean;
  timestamp: string;
}

interface WorkspaceContextValue {
  state: WorkspaceState;
  loading: boolean;
  storageEngine: 'IndexedDB' | 'localStorage' | 'None';
  activeRoute: AppRoute;
  setActiveRoute: (route: AppRoute) => void;
  filters: DashboardFilters;
  setFilters: React.Dispatch<React.SetStateAction<DashboardFilters>>;
  health: ServerHealthStatus;
  refreshHealth: () => Promise<void>;
  toast: { type: 'success' | 'error' | 'info'; message: string } | null;
  showToast: (type: 'success' | 'error' | 'info', message: string) => void;
  clearToast: () => void;

  // Actions
  loadSampleDataset: () => Promise<void>;
  resetWorkspaceData: () => Promise<void>;
  updateBusinessProfile: (patch: Partial<BusinessProfile>) => void;
  addOrUpdateStore: (store: Store) => void;
  addOrUpdateProduct: (product: Product, priceNote?: string) => void;
  commitImportedRecords: (payload: {
    mode: 'REPLACE_WITH_USER' | 'APPEND_USER';
    batch: ImportBatch;
    newRawSales: SalesRecordRaw[];
    newStores?: Store[];
    newProducts?: Product[];
    newDailyReports?: DailyReport[];
    newSourceEntries?: SourceRegisterEntry[];
    columnMappingUsed: Record<string, string>;
  }) => void;
  decideReviewItem: (
    reviewId: string,
    status: ReviewStatus,
    note: string
  ) => void;
  correctValidatedRecord: (
    rawRecordId: string,
    updates: Partial<
      Pick<
        SalesRecordValidated,
        | 'sale_date'
        | 'store_id'
        | 'product_id'
        | 'channel'
        | 'quantity'
        | 'unit_price_inr'
        | 'gross_amount_inr'
        | 'discount_inr'
        | 'net_amount_inr'
        | 'order_type'
      >
    >,
    reason: string
  ) => void;
  revertCorrection: (correctionId: string) => void;
  updateDailyReport: (reportId: string, patch: Partial<DailyReport>, reason?: string) => void;
  addSourceRegisterEntry: (entry: SourceRegisterEntry) => void;
  createReportingCycle: (label: string, startDate: string, endDate: string) => void;
  toggleCycleChecklist: (cycleId: string, checklistId: string) => void;
  setL0TaskNote: (taskNum: number, note: string) => void;
  activeAssignmentTask: AssignmentTaskId | null;
  setActiveAssignmentTask: (taskId: AssignmentTaskId | null) => void;
  openAssignmentTask: (taskId: AssignmentTaskId) => void;
  completeAssignmentTask: (taskId: AssignmentTaskId) => boolean;
  reopenAssignmentTask: (taskId: AssignmentTaskId) => void;
  updateAssignmentState: (
    updater: (prev: L0AssignmentState) => L0AssignmentState
  ) => void;
  addDailyReportEntry: (report: DailyReport) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<WorkspaceState>(() => createEmptyWorkspaceState());
  const stateRef = useRef<WorkspaceState>(state);
  const [loading, setLoading] = useState(true);
  const [storageEngine, setStorageEngine] = useState<'IndexedDB' | 'localStorage' | 'None'>('None');
  const [activeRoute, setActiveRoute] = useState<AppRoute>('overview');
  const [activeAssignmentTask, setActiveAssignmentTask] = useState<AssignmentTaskId | null>(null);
  const [filters, setFilters] = useState<DashboardFilters>({
    startDate: '2026-11-30',
    endDate: '2026-12-13',
    storeId: 'ALL',
    productId: 'ALL',
    channel: 'ALL',
    orderType: 'ALL',
  });
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );
  const [health, setHealth] = useState<ServerHealthStatus>({
    checked: false,
    ok: false,
    geminiConfigured: false,
    firebaseConfigured: false,
    timestamp: '',
  });

  const showToast = useCallback(
    (type: 'success' | 'error' | 'info', message: string) => {
      setToast({ type, message });
    },
    []
  );
  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshHealth = useCallback(async () => {
    if (import.meta.env.VITE_STATIC_ONLY === 'true') {
      setHealth({
        checked: true,
        ok: false,
        geminiConfigured: false,
        firebaseConfigured: false,
        timestamp: new Date().toISOString(),
      });
      return;
    }
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch('/api/health', {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(tid);
      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error('Static or non-JSON health response');
      }
      const data = await res.json();
      setHealth({
        checked: true,
        ok: Boolean(data.ok),
        geminiConfigured: Boolean(data.geminiConfigured),
        primaryModel: typeof data.primaryModel === 'string' ? data.primaryModel : undefined,
        fallbackModel: typeof data.fallbackModel === 'string' ? data.fallbackModel : undefined,
        firebaseConfigured: Boolean(data.firebaseConfigured),
        timestamp: data.timestamp || new Date().toISOString(),
      });
    } catch {
      clearTimeout(tid);
      setHealth({
        checked: true,
        ok: false,
        geminiConfigured: false,
        firebaseConfigured: false,
        timestamp: new Date().toISOString(),
      });
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const loaded = await loadWorkspaceState();
      if (!mounted) return;
      if (loaded.state) {
        const baseEmpty = createEmptyWorkspaceState();
        const migrated: WorkspaceState = reconcileTaskStatuses({
          ...baseEmpty,
          ...loaded.state,
          businessProfile: {
            ...baseEmpty.businessProfile,
            ...(loaded.state.businessProfile ?? {}),
          },
          assignmentState: {
            ...createDefaultAssignmentState(),
            ...(loaded.state.assignmentState ?? {}),
          },
        });
        stateRef.current = migrated;
        setState(migrated);
        setStorageEngine(loaded.engine);
        setFilters((prev) => ({
          ...prev,
          startDate: migrated.businessProfile.reportingPeriodStart || prev.startDate,
          endDate: migrated.businessProfile.reportingPeriodEnd || prev.endDate,
        }));
      }
      setLoading(false);
    })();
    refreshHealth();
    return () => {
      mounted = false;
    };
  }, [refreshHealth]);

  const persistState = useCallback(async (next: WorkspaceState) => {
    const reconciled = reconcileTaskStatuses(next);
    stateRef.current = reconciled;
    setState(reconciled);
    try {
      const eng = await saveWorkspaceState(reconciled);
      setStorageEngine(eng);
    } catch {
      // Ignore storage error in restricted mode, state stays in memory
    }
  }, []);

  const loadSampleDataset = useCallback(async () => {
    const sample = createSampleWorkspaceState();
    await persistState(sample);
    setActiveAssignmentTask(null);
    setFilters({
      startDate: sample.businessProfile.reportingPeriodStart,
      endDate: sample.businessProfile.reportingPeriodEnd,
      storeId: 'ALL',
      productId: 'ALL',
      channel: 'ALL',
      orderType: 'ALL',
    });
    showToast('success', 'Loaded fictional FreshLoaf Bakery L0 sample dataset.');
  }, [persistState, showToast]);

  const resetWorkspaceData = useCallback(async () => {
    await clearWorkspaceStorage();
    const empty = createEmptyWorkspaceState();
    stateRef.current = empty;
    setState(empty);
    setStorageEngine('None');
    setActiveAssignmentTask(null);
    setActiveRoute('overview');
    setFilters({
      startDate: empty.businessProfile.reportingPeriodStart,
      endDate: empty.businessProfile.reportingPeriodEnd,
      storeId: 'ALL',
      productId: 'ALL',
      channel: 'ALL',
      orderType: 'ALL',
    });
    showToast('info', 'Workspace cleared. Choose sample data or upload your own files.');
  }, [showToast]);

  const updateBusinessProfile = useCallback(
    (patch: Partial<BusinessProfile>) => {
      const cur = stateRef.current;
      const nextProfile = { ...cur.businessProfile, ...patch };
      const nextState: WorkspaceState = {
        ...cur,
        businessProfile: nextProfile,
        assignmentState: {
          ...cur.assignmentState,
          task05Verification: null,
        },
      };
      persistState(nextState);
      if (patch.reportingPeriodStart || patch.reportingPeriodEnd) {
        setFilters((f) => ({
          ...f,
          startDate: nextProfile.reportingPeriodStart,
          endDate: nextProfile.reportingPeriodEnd,
        }));
      }
      showToast('success', 'Business profile and reporting rules saved.');
    },
    [persistState, showToast]
  );

  const addOrUpdateStore = useCallback(
    (store: Store) => {
      const cur = stateRef.current;
      const exists = cur.stores.some((s) => s.store_id === store.store_id);
      const nextStores = exists
        ? cur.stores.map((s) => (s.store_id === store.store_id ? store : s))
        : [...cur.stores, store];
      const { validatedSales, reviewItems } = validateDataset(
        buildRawWithCorrectedOverrides(cur.rawSales, cur.validatedSales),
        nextStores,
        cur.products,
        cur.dailyReports,
        cur.validatedSales,
        cur.reviewItems
      );
      persistState({
        ...cur,
        stores: nextStores,
        validatedSales,
        reviewItems,
        assignmentState: {
          ...cur.assignmentState,
          task05Verification: null,
        },
      });
      showToast('success', `Store "${store.store_name}" saved.`);
    },
    [persistState, showToast]
  );

  const addOrUpdateProduct = useCallback(
    (product: Product, priceNote?: string) => {
      const cur = stateRef.current;
      const existing = cur.products.find((p) => p.product_id === product.product_id);
      let nextProduct = product;
      if (existing && existing.list_price_inr !== product.list_price_inr) {
        nextProduct = {
          ...product,
          price_history: [
            ...existing.price_history,
            {
              effective_from: new Date().toISOString().slice(0, 10),
              price_inr: product.list_price_inr,
              note: priceNote || 'Updated master list price (historical records preserved)',
            },
          ],
        };
      }
      const nextProducts = existing
        ? cur.products.map((p) => (p.product_id === product.product_id ? nextProduct : p))
        : [...cur.products, nextProduct];

      const { validatedSales, reviewItems } = validateDataset(
        buildRawWithCorrectedOverrides(cur.rawSales, cur.validatedSales),
        cur.stores,
        nextProducts,
        cur.dailyReports,
        cur.validatedSales,
        cur.reviewItems
      );
      persistState({
        ...cur,
        products: nextProducts,
        validatedSales,
        reviewItems,
        assignmentState: {
          ...cur.assignmentState,
          task05Verification: null,
        },
      });
      showToast('success', `Product "${product.product_name}" saved without altering historical unit prices.`);
    },
    [persistState, showToast]
  );

  const commitImportedRecords = useCallback(
    (payload: {
      mode: 'REPLACE_WITH_USER' | 'APPEND_USER';
      batch: ImportBatch;
      newRawSales: SalesRecordRaw[];
      newStores?: Store[];
      newProducts?: Product[];
      newDailyReports?: DailyReport[];
      newSourceEntries?: SourceRegisterEntry[];
      columnMappingUsed: Record<string, string>;
    }) => {
      const cur = stateRef.current;
      const replace = payload.mode === 'REPLACE_WITH_USER' || cur.datasetOrigin !== 'USER_UPLOAD';

      let baseStores: Store[];
      let baseProducts: Product[];
      let autoDerivedMasters = false;

      if (replace) {
        const derived = deriveMastersFromRawSales(payload.newRawSales);
        const hasStoreSheet = Boolean(payload.newStores && payload.newStores.length > 0);
        const hasProductSheet = Boolean(payload.newProducts && payload.newProducts.length > 0);
        baseStores = hasStoreSheet ? payload.newStores! : derived.stores;
        baseProducts = hasProductSheet ? payload.newProducts! : derived.products;
        autoDerivedMasters = !hasStoreSheet || !hasProductSheet;
      } else {
        const storeById = new Map(cur.stores.map((s) => [s.store_id, s]));
        for (const s of payload.newStores ?? []) storeById.set(s.store_id, s);
        baseStores = Array.from(storeById.values());

        const prodById = new Map(cur.products.map((p) => [p.product_id, p]));
        for (const p of payload.newProducts ?? []) prodById.set(p.product_id, p);
        baseProducts = Array.from(prodById.values());
      }

      const nextRaw = replace
        ? [...payload.newRawSales]
        : [...cur.rawSales, ...payload.newRawSales];

      const nextReports = replace
        ? payload.newDailyReports ?? []
        : payload.newDailyReports?.length
          ? [...cur.dailyReports, ...payload.newDailyReports]
          : cur.dailyReports;

      const nextSources = replace
        ? payload.newSourceEntries ?? []
        : payload.newSourceEntries?.length
          ? [...cur.sourceRegister, ...payload.newSourceEntries]
          : cur.sourceRegister;

      const validationInput = replace
        ? nextRaw
        : buildRawWithCorrectedOverrides(nextRaw, cur.validatedSales);

      const { validatedSales, reviewItems } = validateDataset(
        validationInput,
        baseStores,
        baseProducts,
        nextReports,
        replace ? [] : cur.validatedSales,
        replace ? [] : cur.reviewItems
      );

      // Compute date bounds from imported sales
      const validDates = validatedSales
        .map((v) => v.sale_date)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      const todayIso = new Date().toISOString().slice(0, 10);
      const startDate =
        validDates.length > 0
          ? replace || !cur.businessProfile.reportingPeriodStart
            ? validDates[0]
            : validDates[0] < cur.businessProfile.reportingPeriodStart
              ? validDates[0]
              : cur.businessProfile.reportingPeriodStart
          : cur.businessProfile.reportingPeriodStart || todayIso;
      const endDate =
        validDates.length > 0
          ? replace || !cur.businessProfile.reportingPeriodEnd
            ? validDates[validDates.length - 1]
            : validDates[validDates.length - 1] > cur.businessProfile.reportingPeriodEnd
              ? validDates[validDates.length - 1]
              : cur.businessProfile.reportingPeriodEnd
          : cur.businessProfile.reportingPeriodEnd || startDate;

      const dayCount = enumerateDates(startDate, endDate).length;
      const nextCycle: ReportingCycle | null = replace
        ? {
            cycle_id: nextCtxId('CYCLE'),
            label: `Initial Cycle (${formatDateDisplay(startDate)} – ${formatDateDisplay(endDate)})`,
            start_date: startDate,
            end_date: endDate,
            status: 'ACTIVE',
            created_at: new Date().toISOString(),
            checklist: [
              { id: 'chk_1', label: 'Confirm store & product master codes before review', completed: true },
              { id: 'chk_2', label: 'Verify daily report submissions for all stores in scope', completed: false },
              { id: 'chk_3', label: 'Review exact duplicate candidates before locking weekly totals', completed: false },
              { id: 'chk_4', label: 'Separate COLLEGE_EVENT orders from routine retail demand', completed: true },
            ],
          }
        : null;

      const nextState: WorkspaceState = {
        ...cur,
        initialized: true,
        datasetOrigin: 'USER_UPLOAD',
        activeCycleId: nextCycle ? nextCycle.cycle_id : cur.activeCycleId,
        businessProfile: replace
          ? {
              businessId: nextCtxId('BIZ'),
              businessName: filenameToBusinessName(payload.batch.filename),
              city: 'Unspecified',
              currency: 'INR',
              currencySymbol: '₹',
              reportingPeriodStart: startDate,
              reportingPeriodEnd: endDate,
              expectedDailyReportsPerStore: 1,
              expectedTotalReports: baseStores.length * dayCount,
              submissionDeadlineTime: '10:00',
              isSampleData: false,
              assumptions: [...CORE_GOVERNANCE_ASSUMPTIONS],
            }
          : {
              ...cur.businessProfile,
              isSampleData: false,
              reportingPeriodStart: startDate,
              reportingPeriodEnd: endDate,
              expectedTotalReports: baseStores.length * dayCount,
            },
        stores: baseStores,
        products: baseProducts,
        rawSales: nextRaw,
        validatedSales,
        dailyReports: nextReports,
        sourceRegister: nextSources,
        importBatches: replace
          ? [payload.batch]
          : [...cur.importBatches, payload.batch],
        reviewItems,
        correctionLog: replace ? [] : cur.correctionLog,
        reportingCycles: nextCycle ? [nextCycle] : cur.reportingCycles,
        savedColumnMappings: replace
          ? { ...payload.columnMappingUsed }
          : {
              ...cur.savedColumnMappings,
              ...payload.columnMappingUsed,
            },
        l0TaskNotes: replace ? {} : cur.l0TaskNotes,
        assignmentState: replace
          ? createDefaultAssignmentState()
          : {
              ...cur.assignmentState,
              task05Verification: null,
            },
      };

      persistState(nextState);
      if (replace) {
        setActiveAssignmentTask(null);
        setFilters({
          startDate,
          endDate,
          storeId: 'ALL',
          productId: 'ALL',
          channel: 'ALL',
          orderType: 'ALL',
        });
      } else {
        setFilters((f) => ({
          ...f,
          startDate,
          endDate,
          storeId: f.storeId === 'ALL' || baseStores.some((s) => s.store_id === f.storeId) ? f.storeId : 'ALL',
          productId: f.productId === 'ALL' || baseProducts.some((p) => p.product_id === f.productId) ? f.productId : 'ALL',
        }));
      }
      showToast(
        'success',
        `Imported ${payload.newRawSales.length} sales row(s) from "${payload.batch.filename}"${autoDerivedMasters ? ' (auto-derived store/product master entries).' : '.'}`
      );
    },
    [persistState, showToast]
  );

  const decideReviewItem = useCallback(
    (reviewId: string, status: ReviewStatus, note: string) => {
      const cur = stateRef.current;
      const target = cur.reviewItems.find((r) => r.id === reviewId);
      if (!target) return;
      const now = new Date().toISOString();

      const nextReviews: QualityReviewItem[] = cur.reviewItems.map((r) =>
        r.id === reviewId ? { ...r, status, decision_note: note, updated_at: now } : r
      );

      let nextValidated = [...cur.validatedSales];
      const newLogs: CorrectionLogEntry[] = [];

      if (target.category === 'EXACT_DUPLICATE_CANDIDATE') {
        const rec = nextValidated.find((v) => v.raw_record_id === target.raw_record_id);
        if (rec) {
          let newDecision: UserDecision = rec.user_decision;
          let newStatus = rec.validation_status;
          let newIncluded = rec.included_in_totals;

          if (status === 'ACCEPTED') {
            newDecision = 'EXCLUDED_DUPLICATE';
            newStatus = 'EXCLUDED';
            newIncluded = false;
          } else if (status === 'REJECTED') {
            newDecision = 'KEPT_SEPARATE';
            newStatus = 'VALID';
            newIncluded = true;
          } else if (status === 'NEEDS_INVESTIGATION') {
            newDecision = 'NEEDS_INVESTIGATION';
            newStatus = 'UNRESOLVED';
            newIncluded = false;
          } else {
            newDecision = 'PENDING';
            newStatus = 'DUPLICATE_CANDIDATE';
            newIncluded = false;
          }

          newLogs.push({
            correction_id: nextCtxId('COR'),
            timestamp: now,
            actor: 'Workspace Analyst',
            record_id: rec.raw_record_id,
            record_type: 'SALES',
            action: `Duplicate review: ${status}`,
            field: 'included_in_totals',
            before_value: `${rec.validation_status} (included=${rec.included_in_totals})`,
            after_value: `${newStatus} (included=${newIncluded})`,
            reason: note || `Marked ${status} in Data Quality queue`,
            reversible: true,
            previous_decision: rec.user_decision,
            previous_included: rec.included_in_totals,
            previous_status: rec.validation_status,
          });

          nextValidated = nextValidated.map((v) =>
            v.raw_record_id === rec.raw_record_id
              ? {
                  ...v,
                  user_decision: newDecision,
                  validation_status: newStatus,
                  included_in_totals: newIncluded,
                  audit_timestamp: now,
                  decision_reason: note,
                }
              : v
          );
        }
      } else {
        newLogs.push({
          correction_id: nextCtxId('COR'),
          timestamp: now,
          actor: 'Workspace Analyst',
          record_id: target.raw_record_id,
          record_type: target.category.includes('REPORT') ? 'DAILY_REPORT' : 'SALES',
          action: `Quality review: ${status}`,
          field: 'review_status',
          before_value: target.status,
          after_value: status,
          reason: note || `Updated review status to ${status}`,
          reversible: false,
        });
      }

      persistState({
        ...cur,
        validatedSales: nextValidated,
        reviewItems: nextReviews,
        correctionLog: [...newLogs, ...cur.correctionLog],
        assignmentState: {
          ...cur.assignmentState,
          task05Verification: null,
        },
      });
      showToast('success', `Review decision "${status}" saved and logged.`);
    },
    [persistState, showToast]
  );

  const correctValidatedRecord = useCallback(
    (
      rawRecordId: string,
      updates: Partial<
        Pick<
          SalesRecordValidated,
          | 'sale_date'
          | 'store_id'
          | 'product_id'
          | 'channel'
          | 'quantity'
          | 'unit_price_inr'
          | 'gross_amount_inr'
          | 'discount_inr'
          | 'net_amount_inr'
          | 'order_type'
        >
      >,
      reason: string
    ) => {
      const cur = stateRef.current;
      const existing = cur.validatedSales.find((v) => v.raw_record_id === rawRecordId);
      if (!existing) return;
      const now = new Date().toISOString();

      const newLogs: CorrectionLogEntry[] = [];
      for (const [field, newVal] of Object.entries(updates)) {
        const oldVal = (existing as unknown as Record<string, unknown>)[field];
        if (oldVal !== newVal) {
          newLogs.push({
            correction_id: `${nextCtxId('COR')}-${field}`,
            timestamp: now,
            actor: 'Workspace Analyst',
            record_id: rawRecordId,
            record_type: 'SALES',
            action: 'Field correction (raw record untouched)',
            field,
            before_value: String(oldVal ?? ''),
            after_value: String(newVal ?? ''),
            reason: reason || 'Manual data-quality correction',
            reversible: true,
            previous_decision: existing.user_decision,
            previous_included: existing.included_in_totals,
            previous_status: existing.validation_status,
          });
        }
      }

      const preUpdated = cur.validatedSales.map((v) =>
        v.raw_record_id === rawRecordId
          ? {
              ...v,
              ...updates,
              user_decision: 'CORRECTED' as UserDecision,
              audit_timestamp: now,
              decision_reason: reason,
            }
          : v
      );

      // Re-run validation engine using raw values overridden by corrected validated rows
      const syntheticRawForValidation = buildRawWithCorrectedOverrides(cur.rawSales, preUpdated);

      const { validatedSales, reviewItems } = validateDataset(
        syntheticRawForValidation,
        cur.stores,
        cur.products,
        cur.dailyReports,
        preUpdated,
        cur.reviewItems
      );

      persistState({
        ...cur,
        // NOTE: state.rawSales stays 100% immutable!
        validatedSales,
        reviewItems,
        correctionLog: [...newLogs, ...cur.correctionLog],
        assignmentState: {
          ...cur.assignmentState,
          task05Verification: null,
        },
      });
      showToast('success', `Updated validated record ${existing.transaction_id} (raw record preserved).`);
    },
    [persistState, showToast]
  );

  const revertCorrection = useCallback(
    (correctionId: string) => {
      const cur = stateRef.current;
      const entry = cur.correctionLog.find((c) => c.correction_id === correctionId);
      if (!entry || !entry.reversible) return;
      const now = new Date().toISOString();
      const rawNum = (v: unknown) => {
        const parsed = parseStrictNumber(v);
        return parsed.ok ? parsed.value : 0;
      };

      const nextValidated = cur.validatedSales.map((v) => {
        if (v.raw_record_id !== entry.record_id) return v;
        if (entry.field === 'included_in_totals') {
          return {
            ...v,
            user_decision: entry.previous_decision ?? 'PENDING',
            included_in_totals: entry.previous_included ?? false,
            validation_status: entry.previous_status ?? 'DUPLICATE_CANDIDATE',
          };
        }
        const rawOrig = cur.rawSales.find((r) => r.raw_record_id === v.raw_record_id);
        if (!rawOrig) return v;
        return {
          ...v,
          user_decision: 'PENDING' as UserDecision,
          sale_date: rawOrig.sale_date,
          store_id: rawOrig.store_id,
          product_id: rawOrig.product_id,
          channel: rawOrig.channel,
          order_type: rawOrig.order_type,
          quantity: rawNum(rawOrig.quantity),
          unit_price_inr: rawNum(rawOrig.unit_price_inr),
          gross_amount_inr: rawNum(rawOrig.gross_amount_inr),
          discount_inr: rawNum(rawOrig.discount_inr),
          net_amount_inr: rawNum(rawOrig.net_amount_inr),
        };
      });

      const nextReviewSeed =
        entry.field === 'included_in_totals'
          ? cur.reviewItems.map((r) =>
              r.id === `rev_dup_${entry.record_id}`
                ? { ...r, status: 'PENDING' as ReviewStatus, decision_note: '', updated_at: now }
                : r
            )
          : cur.reviewItems;

      const { validatedSales, reviewItems } = validateDataset(
        buildRawWithCorrectedOverrides(cur.rawSales, nextValidated),
        cur.stores,
        cur.products,
        cur.dailyReports,
        nextValidated,
        nextReviewSeed
      );

      const undoEntry: CorrectionLogEntry = {
        correction_id: nextCtxId('COR-UNDO'),
        timestamp: now,
        actor: 'Workspace Analyst',
        record_id: entry.record_id,
        record_type: entry.record_type,
        action: `Reverted ${entry.correction_id}`,
        field: entry.field,
        before_value: entry.after_value,
        after_value: entry.before_value,
        reason: 'Reverted prior correction',
        reversible: false,
      };

      const updatedLog = cur.correctionLog.map((c) =>
        c.record_id === entry.record_id && c.reversible ? { ...c, reversible: false } : c
      );

      persistState({
        ...cur,
        validatedSales,
        reviewItems,
        correctionLog: [undoEntry, ...updatedLog],
        assignmentState: {
          ...cur.assignmentState,
          task05Verification: null,
        },
      });
      showToast('info', `Reverted correction on ${entry.record_id}.`);
    },
    [persistState, showToast]
  );

  const updateDailyReport = useCallback(
    (reportId: string, patch: Partial<DailyReport>, reason?: string) => {
      const cur = stateRef.current;
      const existing = cur.dailyReports.find((r) => r.report_id === reportId);
      if (!existing) return;
      const now = new Date().toISOString();
      const updated = { ...existing, ...patch };
      const nextReports = cur.dailyReports.map((r) =>
        r.report_id === reportId ? updated : r
      );
      const { validatedSales, reviewItems } = validateDataset(
        buildRawWithCorrectedOverrides(cur.rawSales, cur.validatedSales),
        cur.stores,
        cur.products,
        nextReports,
        cur.validatedSales,
        cur.reviewItems
      );
      const logEntry: CorrectionLogEntry = {
        correction_id: nextCtxId('COR-REP'),
        timestamp: now,
        actor: 'Workspace Analyst',
        record_id: reportId,
        record_type: 'DAILY_REPORT',
        action: 'Updated daily report log status',
        field: 'report_status / sales_status',
        before_value: `${existing.report_status} (${existing.sales_status})`,
        after_value: `${updated.report_status} (${updated.sales_status})`,
        reason: reason || 'Daily report log updated',
        reversible: false,
      };
      persistState({
        ...cur,
        dailyReports: nextReports,
        validatedSales,
        reviewItems,
        correctionLog: [logEntry, ...cur.correctionLog],
        assignmentState: {
          ...cur.assignmentState,
          task05Verification: null,
        },
      });
      showToast('success', `Updated daily report ${reportId}.`);
    },
    [persistState, showToast]
  );

  const addSourceRegisterEntry = useCallback(
    (entry: SourceRegisterEntry) => {
      const cur = stateRef.current;
      const nextSources = [...cur.sourceRegister, entry];
      persistState({ ...cur, sourceRegister: nextSources });
      showToast('success', `Added source "${entry.source_name}" to Source Register.`);
    },
    [persistState, showToast]
  );

  const createReportingCycle = useCallback(
    (label: string, startDate: string, endDate: string) => {
      const cur = stateRef.current;
      const newCycle: ReportingCycle = {
        cycle_id: nextCtxId('CYCLE'),
        label,
        start_date: startDate,
        end_date: endDate,
        status: 'PLANNED',
        created_at: new Date().toISOString(),
        checklist: [
          { id: 'c1', label: 'Export store POS CSV/XLSX files without overwriting previous cycle', completed: false },
          { id: 'c2', label: 'Verify daily check-in log against 10:00 AM next-day deadline', completed: false },
          { id: 'c3', label: 'Tag any institutional / event bulk orders as COLLEGE_EVENT', completed: false },
          { id: 'c4', label: 'Run duplicate & arithmetic review before locking weekly totals', completed: false },
        ],
      };
      persistState({
        ...cur,
        reportingCycles: [newCycle, ...cur.reportingCycles],
      });
      showToast('success', `Created new reporting cycle "${label}" without modifying existing period.`);
    },
    [persistState, showToast]
  );

  const toggleCycleChecklist = useCallback(
    (cycleId: string, checklistId: string) => {
      const cur = stateRef.current;
      const nextCycles = cur.reportingCycles.map((c) => {
        if (c.cycle_id !== cycleId) return c;
        return {
          ...c,
          checklist: c.checklist.map((item) =>
            item.id === checklistId ? { ...item, completed: !item.completed } : item
          ),
        };
      });
      persistState({ ...cur, reportingCycles: nextCycles });
    },
    [persistState]
  );

  const setL0TaskNote = useCallback(
    (taskNum: number, note: string) => {
      const cur = stateRef.current;
      persistState({
        ...cur,
        l0TaskNotes: { ...cur.l0TaskNotes, [taskNum]: note },
      });
    },
    [persistState]
  );

  const updateAssignmentState = useCallback(
    (updater: (prev: L0AssignmentState) => L0AssignmentState) => {
      const cur = stateRef.current;
      const nextAssignment = updater(cur.assignmentState);
      persistState({
        ...cur,
        assignmentState: nextAssignment,
      });
    },
    [persistState]
  );

  const openAssignmentTask = useCallback(
    (taskId: AssignmentTaskId) => {
      const cur = stateRef.current;
      setActiveRoute('l0_tasks');
      setActiveAssignmentTask(taskId);
      // Opening a task moves Not Started -> In Progress, never marks Completed automatically
      if (cur.assignmentState.taskStatuses[taskId] === 'Not Started') {
        persistState({
          ...cur,
          assignmentState: {
            ...cur.assignmentState,
            taskStatuses: {
              ...cur.assignmentState.taskStatuses,
              [taskId]: 'In Progress',
            },
          },
        });
      }
    },
    [persistState]
  );

  const completeAssignmentTask = useCallback(
    (taskId: AssignmentTaskId): boolean => {
      const cur = stateRef.current;
      const readiness = evaluateTaskReadiness(taskId, cur);
      if (!readiness.canComplete) {
        const firstMissing = readiness.checks.find((c) => !c.passed)?.label;
        showToast(
          'error',
          `Cannot mark ${taskId.replace('_', ' ').toUpperCase()} completed yet: ${firstMissing ?? 'required checks incomplete'}.`
        );
        return false;
      }
      persistState({
        ...cur,
        assignmentState: {
          ...cur.assignmentState,
          taskStatuses: {
            ...cur.assignmentState.taskStatuses,
            [taskId]: 'Completed',
          },
        },
      });
      showToast('success', `${taskId.replace('_', ' ').toUpperCase()} marked Completed.`);
      return true;
    },
    [persistState, showToast]
  );

  const reopenAssignmentTask = useCallback(
    (taskId: AssignmentTaskId) => {
      const cur = stateRef.current;
      persistState({
        ...cur,
        assignmentState: {
          ...cur.assignmentState,
          taskStatuses: {
            ...cur.assignmentState.taskStatuses,
            [taskId]: 'In Progress',
          },
        },
      });
      showToast('info', `${taskId.replace('_', ' ').toUpperCase()} reopened (In Progress).`);
    },
    [persistState, showToast]
  );

  const addDailyReportEntry = useCallback(
    (report: DailyReport) => {
      const cur = stateRef.current;
      const exists = cur.dailyReports.some(
        (r) => r.business_date === report.business_date && r.store_id === report.store_id
      );
      const nextReports = exists
        ? cur.dailyReports.map((r) =>
            r.business_date === report.business_date && r.store_id === report.store_id ? report : r
          )
        : [...cur.dailyReports, report];

      const { validatedSales, reviewItems } = validateDataset(
        buildRawWithCorrectedOverrides(cur.rawSales, cur.validatedSales),
        cur.stores,
        cur.products,
        nextReports,
        cur.validatedSales,
        cur.reviewItems
      );

      persistState({
        ...cur,
        dailyReports: nextReports,
        validatedSales,
        reviewItems,
        assignmentState: {
          ...cur.assignmentState,
          task05Verification: null,
        },
      });
      showToast('success', `Daily report ${report.report_id} saved.`);
    },
    [persistState, showToast]
  );

  return (
    <WorkspaceContext.Provider
      value={{
        state,
        loading,
        storageEngine,
        activeRoute,
        setActiveRoute,
        filters,
        setFilters,
        health,
        refreshHealth,
        toast,
        showToast,
        clearToast,
        loadSampleDataset,
        resetWorkspaceData,
        updateBusinessProfile,
        addOrUpdateStore,
        addOrUpdateProduct,
        commitImportedRecords,
        decideReviewItem,
        correctValidatedRecord,
        revertCorrection,
        updateDailyReport,
        addSourceRegisterEntry,
        createReportingCycle,
        toggleCycleChecklist,
        setL0TaskNote,
        activeAssignmentTask,
        setActiveAssignmentTask,
        openAssignmentTask,
        completeAssignmentTask,
        reopenAssignmentTask,
        updateAssignmentState,
        addDailyReportEntry,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
