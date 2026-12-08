import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RefreshCw, Upload, X } from 'lucide-react';
import type {
  ActivityEvent,
  AIDecisionBriefResult,
  Commitment,
  ComputedCommitment,
  CsvImportExecutionResult,
  ImportAuditEntry,
  LastImportErrorState,
  NavigationPage,
  PromiseIntegrityConfig,
  ScoringConfig,
  Supplier,
  WorkspaceDataSource,
  WorkspaceMode,
  WorkspaceState,
} from './types/domain';
import {
  computeCommitmentMetrics,
  computeDashboardMetrics,
  computeSupplierMetrics,
} from './engine/intelligence';
import { computePortfolioPromiseIntegrity } from './engine/promiseIntegrity';
import { computeCommitmentRiskRadar } from './engine/commitmentRiskRadar';
import { computePortfolioProcurementDecisions } from './engine/procurementDecision';
import { sanitizeFileName } from './engine/csvPipeline';
import { computeCommitmentDateRange, detectOlistProvenance } from './engine/dataSourceState';
import {
  fetchInitialOlistWorkspace,
  PRELOADED_OLIST_FILE_NAME,
  resolveInitialPublicWorkspaceSession,
} from './engine/initialPublicDataset';
import {
  commitRealWorkspaceSession,
  createEmptyWorkspace,
  hasExistingSavedWorkspace,
  isLikelyDemoWorkspace,
  loadWorkspaceSession,
  returnToRealSession,
  saveRealWorkspaceSnapshot,
  saveWorkspaceState,
  saveWorkspaceStatePair,
  switchToDemoSession,
  validateWorkspaceImport,
} from './utils/storage';
import { diffCalendarDays, formatSignedDays, getTodayISO } from './utils/date';
import { downloadJsonFile } from './utils/csv';
import {
  requestDecisionBrief,
  requestPortfolioInsight,
  requestSupplierInsight,
} from './services/aiService';
import { AppShell } from './components/layout/AppShell';
import { DataSourceBar } from './components/pipeline/DataSourceBar';
import { DashboardPage } from './components/pages/DashboardPage';
import { SuppliersPage } from './components/pages/SuppliersPage';
import { SupplierDetailPage } from './components/pages/SupplierDetailPage';
import { CommitmentsPage } from './components/pages/CommitmentsPage';
import { DataPipelinePage } from './components/pages/DataPipelinePage';
import { RiskAnalysisPage } from './components/pages/RiskAnalysisPage';
import { ReportsPage } from './components/pages/ReportsPage';
import { SettingsPage } from './components/pages/SettingsPage';
import {
  SupplierFormModal,
  type SupplierFormInput,
} from './components/modals/SupplierFormModal';
import {
  CommitmentFormModal,
  type CommitmentFormInput,
} from './components/modals/CommitmentFormModal';
import {
  RecordDeliveryModal,
  type RecordDeliveryInput,
} from './components/modals/RecordDeliveryModal';
import { ReviseDateModal } from './components/modals/ReviseDateModal';
import { CommitmentDetailModal } from './components/modals/CommitmentDetailModal';
import { ConfirmDialog } from './components/ui/ConfirmDialog';

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'error';
}

interface PendingConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  action: () => void;
}

function nextDataSourceAfterManualEdit(
  prev: WorkspaceState,
  mode: WorkspaceMode
): WorkspaceDataSource {
  if (mode === 'demo') return 'mixed';
  if (!prev.dataSource || prev.dataSource === 'empty' || prev.dataSource === 'demo') {
    return 'real_manual';
  }
  return prev.dataSource;
}

export default function App() {
  const [initialBoot] = useState(() => {
    if (hasExistingSavedWorkspace()) {
      return {
        needsPreload: false,
        session: loadWorkspaceSession(),
      };
    }
    return {
      needsPreload: true,
      session: {
        mode: 'real' as WorkspaceMode,
        workspace: createEmptyWorkspace(),
        savedRealWorkspace: null as WorkspaceState | null,
      },
    };
  });
  const [isInitializingPublicDataset, setIsInitializingPublicDataset] = useState<boolean>(
    initialBoot.needsPreload
  );
  const [initialLoadFailed, setInitialLoadFailed] = useState<boolean>(false);
  const [preloadAttempt, setPreloadAttempt] = useState<number>(0);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(initialBoot.session.mode);
  const [workspace, setWorkspace] = useState<WorkspaceState>(initialBoot.session.workspace);
  const [savedRealWorkspace, setSavedRealWorkspace] = useState<WorkspaceState | null>(
    initialBoot.session.savedRealWorkspace
  );
  const skipPersistenceUntilUserActionRef = useRef<boolean>(initialBoot.needsPreload);
  const lastPersistedWorkspaceRef = useRef<WorkspaceState | null>(
    initialBoot.needsPreload ? null : initialBoot.session.workspace
  );
  const lastPersistedModeRef = useRef<WorkspaceMode | null>(
    initialBoot.needsPreload ? null : initialBoot.session.mode
  );
  const [lastImportError, setLastImportError] = useState<LastImportErrorState | null>(null);
  const [activePage, setActivePage] = useState<NavigationPage>('dashboard');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null);

  // Modals
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);

  const [commitmentModalOpen, setCommitmentModalOpen] = useState(false);
  const [editingCommitment, setEditingCommitment] = useState<Commitment | null>(null);
  const [defaultCommitmentSupplierId, setDefaultCommitmentSupplierId] = useState<
    string | undefined
  >(undefined);

  const [recordDeliveryTargetId, setRecordDeliveryTargetId] = useState<string | null>(null);
  const [reviseDateTargetId, setReviseDateTargetId] = useState<string | null>(null);
  const [inspectCommitmentId, setInspectCommitmentId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);

  // AI insight async state keyed by targetId ("portfolio" or supplierId)
  const [aiLoadingKey, setAiLoadingKey] = useState<string | null>(null);
  const [aiErrors, setAiErrors] = useState<Record<string, string | null>>({});

  // Optional ephemeral Gemini plain-language briefs for Feature 3 decisions (kept out of WorkspaceState to preserve JSON backup schema)
  const [decisionBriefs, setDecisionBriefs] = useState<Record<string, AIDecisionBriefResult>>({});
  const [decisionBriefLoadingId, setDecisionBriefLoadingId] = useState<string | null>(null);
  const [decisionBriefErrors, setDecisionBriefErrors] = useState<Record<string, string | null>>({});

  // Toast feedback
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    const id = createId('toast');
    setToast({ id, text, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Preload prepared Olist public dataset ONLY for first-time visitors with no saved localStorage state
  useEffect(() => {
    if (!isInitializingPublicDataset) return;
    const controller = new AbortController();
    let cancelled = false;

    void resolveInitialPublicWorkspaceSession(() => fetchInitialOlistWorkspace(controller.signal))
      .then(({ session }) => {
        if (cancelled) return;
        skipPersistenceUntilUserActionRef.current = false;
        lastPersistedWorkspaceRef.current = session.workspace;
        lastPersistedModeRef.current = session.mode;
        setWorkspaceMode(session.mode);
        setWorkspace(session.workspace);
        setSavedRealWorkspace(session.savedRealWorkspace);
        setInitialLoadFailed(false);
        setLastImportError(null);
        setIsInitializingPublicDataset(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const detail = err instanceof Error ? err.message : 'Unexpected network error.';
        setInitialLoadFailed(true);
        setLastImportError({
          sourceType: 'csv',
          fileName: PRELOADED_OLIST_FILE_NAME,
          headline: 'Unable to load the prepared Olist public dataset',
          correctiveAction: `${detail} Retry loading, upload a procurement CSV manually, or open the isolated Demo Workspace.`,
          occurredAt: new Date().toISOString(),
        });
        setIsInitializingPublicDataset(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isInitializingPublicDataset, preloadAttempt]);

  const handleRetryInitialPublicLoad = useCallback(() => {
    setLastImportError(null);
    setInitialLoadFailed(false);
    setIsInitializingPublicDataset(true);
    setPreloadAttempt((n) => n + 1);
  }, []);

  // Persist active workspace and strictly mirror real workspace snapshot with a single serialization
  useEffect(() => {
    if (isInitializingPublicDataset) return;
    if (skipPersistenceUntilUserActionRef.current) {
      // Initial preload failed: avoid writing an empty placeholder into localStorage until
      // the visitor intentionally imports data, creates a record, or switches workspace mode.
      const userChangedWorkspace =
        workspace !== initialBoot.session.workspace || workspaceMode !== initialBoot.session.mode;
      if (!userChangedWorkspace) return;
      skipPersistenceUntilUserActionRef.current = false;
      setInitialLoadFailed(false);
    }
    if (
      lastPersistedWorkspaceRef.current === workspace &&
      lastPersistedModeRef.current === workspaceMode
    ) {
      return;
    }
    const ok =
      workspaceMode === 'real'
        ? saveWorkspaceStatePair(workspace)
        : saveWorkspaceState(workspace);
    lastPersistedWorkspaceRef.current = workspace;
    lastPersistedModeRef.current = workspaceMode;
    if (workspaceMode === 'real') {
      setSavedRealWorkspace((prev) => (prev === workspace ? prev : workspace));
    }
    if (!ok) {
      showToast('Unable to save changes to browser storage (quota full or disabled).', 'error');
    }
  }, [
    workspace,
    workspaceMode,
    isInitializingPublicDataset,
    initialBoot.session.workspace,
    initialBoot.session.mode,
    showToast,
  ]);

  const realBaseWorkspace = useMemo(
    () =>
      workspaceMode === 'real'
        ? workspace
        : savedRealWorkspace ?? createEmptyWorkspace(),
    [workspaceMode, workspace, savedRealWorkspace]
  );

  const todayISO = getTodayISO();

  // Live deterministic calculations (never hardcoded or out of sync)
  const supplierMap = useMemo(
    () => new Map(workspace.suppliers.map((s) => [s.id, s])),
    [workspace.suppliers]
  );

  const computedCommitments = useMemo(
    () =>
      workspace.commitments.map((c) =>
        computeCommitmentMetrics(
          c,
          supplierMap.get(c.supplierId),
          workspace.scoringConfig,
          todayISO
        )
      ),
    [workspace.commitments, supplierMap, workspace.scoringConfig, todayISO]
  );

  const computedCommitmentMap = useMemo(
    () => new Map(computedCommitments.map((c) => [c.commitment.id, c])),
    [computedCommitments]
  );

  const supplierMetrics = useMemo(() => {
    const bySupplierId = new Map<string, ComputedCommitment[]>();
    for (const cc of computedCommitments) {
      const list = bySupplierId.get(cc.commitment.supplierId);
      if (list) {
        list.push(cc);
      } else {
        bySupplierId.set(cc.commitment.supplierId, [cc]);
      }
    }
    return workspace.suppliers.map((s) =>
      computeSupplierMetrics(s, bySupplierId.get(s.id) ?? [], workspace.scoringConfig)
    );
  }, [workspace.suppliers, computedCommitments, workspace.scoringConfig]);

  const dashboardMetrics = useMemo(
    () => computeDashboardMetrics(supplierMetrics, computedCommitments),
    [supplierMetrics, computedCommitments]
  );

  const promiseIntegrity = useMemo(
    () =>
      computePortfolioPromiseIntegrity(
        workspace.suppliers,
        workspace.commitments,
        workspace.promiseIntegrityConfig,
        todayISO
      ),
    [workspace.suppliers, workspace.commitments, workspace.promiseIntegrityConfig, todayISO]
  );

  const radarSummary = useMemo(
    () =>
      computeCommitmentRiskRadar(
        computedCommitments,
        supplierMetrics,
        workspace.scoringConfig,
        todayISO,
        promiseIntegrity
      ),
    [computedCommitments, supplierMetrics, workspace.scoringConfig, todayISO, promiseIntegrity]
  );

  const decisionSummary = useMemo(
    () =>
      computePortfolioProcurementDecisions(
        supplierMetrics,
        promiseIntegrity,
        radarSummary,
        workspace.scoringConfig,
        workspace.promiseIntegrityConfig
      ),
    [
      supplierMetrics,
      promiseIntegrity,
      radarSummary,
      workspace.scoringConfig,
      workspace.promiseIntegrityConfig,
    ]
  );

  const selectedSupplierMetrics = useMemo(
    () =>
      selectedSupplierId
        ? supplierMetrics.find((m) => m.supplier.id === selectedSupplierId) ?? null
        : null,
    [selectedSupplierId, supplierMetrics]
  );

  const selectedSupplierIntegrity = useMemo(
    () =>
      selectedSupplierId
        ? promiseIntegrity.bySupplier.find((s) => s.supplierId === selectedSupplierId) ?? null
        : null,
    [selectedSupplierId, promiseIntegrity.bySupplier]
  );

  const selectedSupplierRadar = useMemo(() => {
    if (!selectedSupplierId) return radarSummary;
    const scoped = radarSummary.assessments.filter(
      (a) => a.supplierId === selectedSupplierId
    );
    return {
      totalOpen: scoped.length,
      criticalCount: scoped.filter((a) => a.riskLevel === 'Critical').length,
      elevatedCount: scoped.filter((a) => a.riskLevel === 'Elevated').length,
      watchCount: scoped.filter((a) => a.riskLevel === 'Watch').length,
      lowCount: scoped.filter((a) => a.riskLevel === 'Low').length,
      insufficientDataCount: scoped.filter((a) => a.riskLevel === 'Insufficient Data')
        .length,
      overdueCount: scoped.filter((a) => a.isOverdue).length,
      dueWithin7DaysCount: scoped.filter(
        (a) => !a.isOverdue && a.daysUntilDue >= 0 && a.daysUntilDue <= 7
      ).length,
      dueWithin14DaysCount: scoped.filter(
        (a) => !a.isOverdue && a.daysUntilDue >= 0 && a.daysUntilDue <= 14
      ).length,
      assessments: scoped,
    };
  }, [selectedSupplierId, radarSummary]);

  const prependActivity = (
    activities: ActivityEvent[],
    entry: Omit<ActivityEvent, 'id' | 'timestamp'>
  ): ActivityEvent[] => [
    {
      ...entry,
      id: createId('act'),
      timestamp: new Date().toISOString(),
    },
    ...activities.slice(0, 99),
  ];

  // Navigation helpers
  const handleNavigate = (page: NavigationPage) => {
    setActivePage(page);
    if (page !== 'suppliers') {
      setSelectedSupplierId(null);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenSupplier = (supplierId: string) => {
    setSelectedSupplierId(supplierId);
    setActivePage('suppliers');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  // Supplier CRUD
  const openNewSupplierModal = () => {
    setEditingSupplier(null);
    setSupplierModalOpen(true);
  };

  const openEditSupplierModal = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setSupplierModalOpen(true);
  };

  const handleSaveSupplier = (input: SupplierFormInput) => {
    const now = new Date().toISOString();
    if (editingSupplier) {
      setWorkspace((prev) => ({
        ...prev,
        dataSource: nextDataSourceAfterManualEdit(prev, workspaceMode),
        suppliers: prev.suppliers.map((s) =>
          s.id === editingSupplier.id ? { ...s, ...input, updatedAt: now } : s
        ),
        activities: prependActivity(prev.activities, {
          type: 'supplier_updated',
          title: `Updated supplier ${input.name}`,
          detail: `${input.code} · ${input.category}`,
          supplierId: editingSupplier.id,
        }),
      }));
      showToast(`Saved changes to ${input.name}.`);
    } else {
      const id = createId('sup');
      const nextSupplier: Supplier = {
        id,
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      setWorkspace((prev) => ({
        ...prev,
        dataSource: nextDataSourceAfterManualEdit(prev, workspaceMode),
        suppliers: [...prev.suppliers, nextSupplier],
        activities: prependActivity(prev.activities, {
          type: 'supplier_created',
          title: `Added supplier ${input.name}`,
          detail: `${input.code} · ${input.category} · Target lead ${input.targetLeadTimeDays}d`,
          supplierId: id,
        }),
      }));
      showToast(`Created supplier profile for ${input.name}.`);
    }
    setSupplierModalOpen(false);
    setEditingSupplier(null);
  };

  const requestDeleteSupplier = (supplier: Supplier, commitmentCount: number) => {
    setConfirmState({
      title: `Delete ${supplier.name}?`,
      message:
        commitmentCount > 0
          ? `This will permanently remove ${supplier.name} and ${commitmentCount} linked purchase ${
              commitmentCount === 1 ? 'commitment' : 'commitments'
            }. Portfolio metrics will recalculate immediately.`
          : `This will permanently remove ${supplier.name} from your workspace.`,
      confirmLabel: 'Delete supplier',
      destructive: true,
      action: () => {
        setWorkspace((prev) => {
          const nextAiCache = { ...prev.aiCache };
          delete nextAiCache[supplier.id];
          const nextSuppliers = prev.suppliers.filter((s) => s.id !== supplier.id);
          const nextCommitments = prev.commitments.filter((c) => c.supplierId !== supplier.id);
          return {
            ...prev,
            dataSource:
              workspaceMode === 'real' && nextSuppliers.length === 0 && nextCommitments.length === 0
                ? 'empty'
                : nextDataSourceAfterManualEdit(prev, workspaceMode),
            suppliers: nextSuppliers,
            commitments: nextCommitments,
            aiCache: nextAiCache,
            activities: prependActivity(prev.activities, {
              type: 'supplier_deleted',
              title: `Deleted supplier ${supplier.name}`,
              detail:
                commitmentCount > 0
                  ? `Removed along with ${commitmentCount} linked commitments`
                  : `${supplier.code} removed`,
            }),
          };
        });
        if (selectedSupplierId === supplier.id) {
          setSelectedSupplierId(null);
        }
        setConfirmState(null);
        showToast(`Deleted ${supplier.name}.`);
      },
    });
  };

  // Commitment CRUD
  const openNewCommitmentModal = (supplierId?: string) => {
    if (workspace.suppliers.length === 0) {
      showToast('Create a supplier profile first before logging a purchase commitment.', 'error');
      openNewSupplierModal();
      return;
    }
    setEditingCommitment(null);
    setDefaultCommitmentSupplierId(supplierId);
    setCommitmentModalOpen(true);
  };

  const openEditCommitmentModal = (target: ComputedCommitment) => {
    setEditingCommitment(target.commitment);
    setDefaultCommitmentSupplierId(target.commitment.supplierId);
    setCommitmentModalOpen(true);
  };

  const handleSaveCommitment = (input: CommitmentFormInput) => {
    const now = new Date().toISOString();
    const supplier = supplierMap.get(input.supplierId);
    const supName = supplier?.name ?? 'Supplier';

    if (editingCommitment) {
      const nextRevisions = [...editingCommitment.revisions];
      const nextRevisedDate =
        input.revisedDate ||
        (editingCommitment.revisions.length > 0 ? editingCommitment.revisedDate : undefined);

      if (input.revisedDate && input.revisedDate !== editingCommitment.revisedDate) {
        nextRevisions.push({
          id: createId('rev'),
          previousDate:
            editingCommitment.revisedDate ??
            editingCommitment.originalPromisedDate ??
            editingCommitment.promisedDate,
          newDate: input.revisedDate,
          reason: input.revisionReason || 'Updated via commitment editor.',
          recordedAt: now,
          ...(input.revisionRecordedBy ? { recordedBy: input.revisionRecordedBy } : {}),
        });
      }

      const nextReceipts = [...editingCommitment.receipts];
      if (
        input.actualDeliveryDate &&
        input.deliveredQuantity > 0 &&
        nextReceipts.length === 0
      ) {
        nextReceipts.push({
          id: createId('rcpt'),
          receivedDate: input.actualDeliveryDate,
          quantity: input.deliveredQuantity,
          evidenceRef: input.evidenceRef,
          notes: input.closedShort ? 'Recorded and closed short.' : 'Delivery recorded.',
          recordedAt: now,
        });
      }

      setWorkspace((prev) => ({
        ...prev,
        dataSource: nextDataSourceAfterManualEdit(prev, workspaceMode),
        commitments: prev.commitments.map((c) => {
          if (c.id !== editingCommitment.id) return c;
          const lockedOriginal = c.originalPromisedDate ?? c.promisedDate;
          const lockedCreatedAt = c.originalPromiseCreatedAt ?? c.createdAt;
          return {
            ...c,
            supplierId: input.supplierId,
            poNumber: input.poNumber,
            itemDescription: input.itemDescription,
            orderedQuantity: input.orderedQuantity,
            deliveredQuantity: input.deliveredQuantity,
            unit: input.unit,
            orderValueUsd: input.orderValueUsd,
            orderDate: input.orderDate,
            // Enforce immutability: original promised date can never be silently overwritten
            promisedDate: c.promisedDate,
            originalPromisedDate: lockedOriginal,
            originalPromiseCreatedAt: lockedCreatedAt,
            revisedDate: nextRevisedDate,
            actualDeliveryDate: input.actualDeliveryDate,
            hadPartialDelivery: input.hadPartialDelivery,
            closedShort: input.closedShort,
            evidenceRef: input.evidenceRef,
            notes: input.notes,
            revisions: nextRevisions,
            receipts: nextReceipts,
            updatedAt: now,
          };
        }),
        activities: prependActivity(prev.activities, {
          type: 'commitment_updated',
          title: `Updated ${input.poNumber}`,
          detail: `${supName} · ${input.deliveredQuantity.toLocaleString()}/${input.orderedQuantity.toLocaleString()} ${input.unit}`,
          supplierId: input.supplierId,
          commitmentId: editingCommitment.id,
        }),
      }));
      showToast(`Updated ${input.poNumber}. Supplier metrics recalculated.`);
    } else {
      const id = createId('cmt');
      const revisions =
        input.revisedDate
          ? [
              {
                id: createId('rev'),
                previousDate: input.promisedDate,
                newDate: input.revisedDate,
                reason: input.revisionReason || 'Initial revised date logged at creation.',
                recordedAt: now,
                ...(input.revisionRecordedBy ? { recordedBy: input.revisionRecordedBy } : {}),
              },
            ]
          : [];
      const receipts =
        input.actualDeliveryDate && input.deliveredQuantity > 0
          ? [
              {
                id: createId('rcpt'),
                receivedDate: input.actualDeliveryDate,
                quantity: input.deliveredQuantity,
                evidenceRef: input.evidenceRef,
                notes: input.closedShort
                  ? 'Historical delivery logged and closed short.'
                  : 'Delivery logged at commitment creation.',
                recordedAt: now,
              },
            ]
          : [];

      const created: Commitment = {
        id,
        supplierId: input.supplierId,
        poNumber: input.poNumber,
        itemDescription: input.itemDescription,
        orderedQuantity: input.orderedQuantity,
        deliveredQuantity: input.deliveredQuantity,
        unit: input.unit,
        orderValueUsd: input.orderValueUsd,
        orderDate: input.orderDate,
        promisedDate: input.promisedDate,
        originalPromisedDate: input.promisedDate,
        originalPromiseCreatedAt: now,
        revisedDate: input.revisedDate,
        actualDeliveryDate: input.actualDeliveryDate,
        hadPartialDelivery: input.hadPartialDelivery,
        closedShort: input.closedShort,
        notes: input.notes,
        evidenceRef: input.evidenceRef,
        revisions,
        receipts,
        createdAt: now,
        updatedAt: now,
      };

      setWorkspace((prev) => ({
        ...prev,
        dataSource: nextDataSourceAfterManualEdit(prev, workspaceMode),
        commitments: [created, ...prev.commitments],
        activities: prependActivity(prev.activities, {
          type: 'commitment_created',
          title: `Created ${input.poNumber}`,
          detail: `${supName} · ${input.orderedQuantity.toLocaleString()} ${input.unit} ${input.itemDescription}`,
          supplierId: input.supplierId,
          commitmentId: id,
        }),
      }));
      showToast(`Created commitment ${input.poNumber}.`);
    }

    setCommitmentModalOpen(false);
    setEditingCommitment(null);
  };

  const handleRecordDelivery = (commitmentId: string, input: RecordDeliveryInput) => {
    const existing = workspace.commitments.find((c) => c.id === commitmentId);
    if (!existing) return;
    const now = new Date().toISOString();
    const supplier = supplierMap.get(existing.supplierId);
    const supName = supplier?.name ?? 'Supplier';

    const newDelivered = existing.deliveredQuantity + input.receivedQuantity;
    const isNowComplete = newDelivered >= existing.orderedQuantity || input.closeShort;
    const isPartialShipment =
      existing.hadPartialDelivery ||
      input.closeShort ||
      newDelivered < existing.orderedQuantity ||
      existing.receipts.length > 0;

    const receipt = {
      id: createId('rcpt'),
      receivedDate: input.receivedDate,
      quantity: input.receivedQuantity,
      evidenceRef: input.evidenceRef,
      notes: input.notes,
      recordedAt: now,
    };

    const delayVsOriginal = diffCalendarDays(existing.promisedDate, input.receivedDate);
    const delayLabel =
      delayVsOriginal === 0
        ? 'On time'
        : delayVsOriginal > 0
          ? `${formatSignedDays(delayVsOriginal)} late`
          : `${formatSignedDays(delayVsOriginal)} early`;

    setWorkspace((prev) => ({
      ...prev,
      dataSource: nextDataSourceAfterManualEdit(prev, workspaceMode),
      commitments: prev.commitments.map((c) =>
        c.id === commitmentId
          ? {
              ...c,
              deliveredQuantity: newDelivered,
              actualDeliveryDate: isNowComplete ? input.receivedDate : c.actualDeliveryDate,
              hadPartialDelivery: isPartialShipment,
              closedShort: input.closeShort ? true : c.closedShort,
              evidenceRef: input.evidenceRef || c.evidenceRef,
              notes: input.notes
                ? c.notes
                  ? `${c.notes} | Receipt (${input.receivedDate}): ${input.notes}`
                  : input.notes
                : c.notes,
              receipts: [...c.receipts, receipt],
              updatedAt: now,
            }
          : c
      ),
      activities: prependActivity(prev.activities, {
        type: 'delivery_recorded',
        title: isNowComplete
          ? input.closeShort
            ? `Closed ${existing.poNumber} short (${delayLabel})`
            : `Recorded delivery for ${existing.poNumber} (${delayLabel})`
          : `Partial receipt logged for ${existing.poNumber}`,
        detail: `${supName} · ${newDelivered.toLocaleString()}/${existing.orderedQuantity.toLocaleString()} ${existing.unit} received`,
        supplierId: existing.supplierId,
        commitmentId,
      }),
    }));

    setRecordDeliveryTargetId(null);
    showToast(
      isNowComplete
        ? `Recorded delivery for ${existing.poNumber} (${delayLabel}). ${supName}'s metrics updated.`
        : `Logged partial receipt for ${existing.poNumber}. Remaining balance stays open.`
    );
  };

  const handleReviseDate = (
    commitmentId: string,
    newDate: string,
    reason: string,
    recordedBy?: string
  ) => {
    const existing = workspace.commitments.find((c) => c.id === commitmentId);
    if (!existing) return;
    const now = new Date().toISOString();
    const supplier = supplierMap.get(existing.supplierId);
    const lockedOriginal = existing.originalPromisedDate ?? existing.promisedDate;
    const previousDate = existing.revisedDate ?? lockedOriginal;
    const slip = diffCalendarDays(previousDate, newDate);

    setWorkspace((prev) => ({
      ...prev,
      dataSource: nextDataSourceAfterManualEdit(prev, workspaceMode),
      commitments: prev.commitments.map((c) =>
        c.id === commitmentId
          ? {
              ...c,
              originalPromisedDate: c.originalPromisedDate ?? c.promisedDate,
              originalPromiseCreatedAt: c.originalPromiseCreatedAt ?? c.createdAt,
              revisedDate: newDate,
              revisions: [
                ...c.revisions,
                {
                  id: createId('rev'),
                  previousDate,
                  newDate,
                  reason,
                  recordedAt: now,
                  ...(recordedBy ? { recordedBy } : {}),
                },
              ],
              updatedAt: now,
            }
          : c
      ),
      activities: prependActivity(prev.activities, {
        type: 'date_revised',
        title: `Revised due date on ${existing.poNumber} (${formatSignedDays(slip)})`,
        detail: `${supplier?.name ?? 'Supplier'} · ${reason}${recordedBy ? ` · by ${recordedBy}` : ''}`,
        supplierId: existing.supplierId,
        commitmentId,
      }),
    }));

    setReviseDateTargetId(null);
    showToast(`Logged date revision for ${existing.poNumber} (${formatSignedDays(slip)}).`);
  };

  const requestDeleteCommitment = (target: ComputedCommitment) => {
    setConfirmState({
      title: `Delete ${target.commitment.poNumber}?`,
      message: `This permanently deletes ${target.commitment.poNumber} (${target.supplierName}) and immediately recalculates supplier reliability scores.`,
      confirmLabel: 'Delete commitment',
      destructive: true,
      action: () => {
        setWorkspace((prev) => ({
          ...prev,
          commitments: prev.commitments.filter((c) => c.id !== target.commitment.id),
          activities: prependActivity(prev.activities, {
            type: 'commitment_deleted',
            title: `Deleted ${target.commitment.poNumber}`,
            detail: `${target.supplierName} · ${target.commitment.itemDescription}`,
            supplierId: target.commitment.supplierId,
          }),
        }));
        setConfirmState(null);
        showToast(`Deleted ${target.commitment.poNumber}.`);
      },
    });
  };

  // Settings & Data Management
  const handleSaveScoringConfig = (next: ScoringConfig) => {
    setWorkspace((prev) => ({
      ...prev,
      scoringConfig: next,
      activities: prependActivity(prev.activities, {
        type: 'settings_updated',
        title: 'Updated reliability scoring model',
        detail: `Weights ${next.onTimeWeight}/${next.delaySeverityWeight}/${next.partialDeliveryWeight} · Min orders ${next.minSampleSize} · Baseline: ${next.varianceBaseline}`,
      }),
    }));
    showToast('Scoring model saved. All supplier scores updated.');
  };

  const handleSavePromiseIntegrityConfig = (next: PromiseIntegrityConfig) => {
    setWorkspace((prev) => ({
      ...prev,
      promiseIntegrityConfig: next,
      activities: prependActivity(prev.activities, {
        type: 'settings_updated',
        title: 'Updated Promise Integrity scoring model',
        detail: `Weights ${next.originalAdherenceWeight}/${next.revisionFrequencyWeight}/${next.extensionSeverityWeight}/${next.revisedConsistencyWeight} · Cap ${next.maxAvgExtensionCapDays}d/PO · Min orders ${next.minSampleSize}`,
      }),
    }));
    showToast('Promise Integrity model saved. Integrity scores recalculated.');
  };

  const clearEphemeralViewState = () => {
    setSelectedSupplierId(null);
    setAiErrors({});
    setDecisionBriefs({});
    setDecisionBriefErrors({});
  };

  const handleSwitchToDemo = () => {
    const bundle = switchToDemoSession(workspaceMode, workspace);
    setWorkspaceMode(bundle.mode);
    setWorkspace(bundle.workspace);
    setSavedRealWorkspace(bundle.savedRealWorkspace);
    setLastImportError(null);
    clearEphemeralViewState();
    showToast('Switched to illustrative Demo Workspace. Your real workspace is preserved.');
  };

  const handleReturnToRealWorkspace = () => {
    const bundle = returnToRealSession();
    setWorkspaceMode(bundle.mode);
    setWorkspace(bundle.workspace);
    setSavedRealWorkspace(bundle.savedRealWorkspace);
    setLastImportError(null);
    clearEphemeralViewState();
    if (bundle.workspace.suppliers.length === 0 && bundle.workspace.commitments.length === 0) {
      showToast('Returned to My Workspace (empty). Import a CSV or add a supplier to begin.');
    } else {
      showToast(
        `Returned to My Workspace (${bundle.workspace.suppliers.length} suppliers, ${bundle.workspace.commitments.length} commitments).`
      );
    }
  };

  const handleCsvImportComplete = (result: CsvImportExecutionResult) => {
    const bundle = commitRealWorkspaceSession(result.nextWorkspace);
    setWorkspaceMode(bundle.mode);
    setWorkspace(bundle.workspace);
    setSavedRealWorkspace(bundle.savedRealWorkspace);
    setLastImportError(null);
    clearEphemeralViewState();
    showToast(result.headline);
  };

  const handleCsvImportError = (errorState: LastImportErrorState) => {
    setLastImportError(errorState);
    showToast(errorState.headline, 'error');
  };

  const handleExportBackup = () => {
    downloadJsonFile(`commitcheck-backup-${todayISO}.json`, workspace);
    showToast('Workspace backup exported as JSON.');
  };

  const handleImportBackup = (fileText: string, rawFileName?: string) => {
    const safeName = sanitizeFileName(rawFileName || 'commitcheck-backup.json');
    if (fileText.length > 5_000_000) {
      const headline = `Backup file "${safeName}" exceeds the 5 MB size limit.`;
      setLastImportError({
        occurredAt: new Date().toISOString(),
        sourceType: 'json_backup',
        fileName: safeName,
        headline,
        correctiveAction: 'Select a valid CommitCheck JSON backup smaller than 5 MB and retry.',
        technicalDetails: `Character length ${fileText.length} exceeds 5,000,000 byte safety limit.`,
      });
      showToast(headline, 'error');
      return;
    }
    try {
      const parsed: unknown = JSON.parse(fileText);
      const result = validateWorkspaceImport(parsed);
      if (!result.ok) {
        setLastImportError({
          occurredAt: new Date().toISOString(),
          sourceType: 'json_backup',
          fileName: safeName,
          headline: `Could not restore "${safeName}".`,
          correctiveAction: `${result.error} Export a fresh backup or select a valid CommitCheck JSON file.`,
          technicalDetails: result.error,
        });
        showToast(result.error, 'error');
        return;
      }

      const now = new Date().toISOString();
      const restoredAsDemo = isLikelyDemoWorkspace(result.state);
      const restoredRange = computeCommitmentDateRange(result.state.commitments);
      const auditEntry: ImportAuditEntry = {
        id: createId('imp'),
        importedAt: now,
        sourceType: 'json_backup',
        fileName: safeName,
        mode: 'json_restore',
        totalRows: result.state.commitments.length,
        importedSuppliersCount: result.state.suppliers.length,
        matchedSuppliersCount: 0,
        supplierCount: result.state.suppliers.length,
        importedCommitmentsCount: result.state.commitments.length,
        updatedCommitmentsCount: 0,
        duplicateCount: 0,
        needsCorrectionCount: 0,
        rejectedCount: 0,
        warningCount: 0,
        ...(restoredRange
          ? { dateRangeStart: restoredRange.start, dateRangeEnd: restoredRange.end }
          : {}),
        status: 'success',
        summaryMessage: `Restored ${result.state.suppliers.length} suppliers and ${result.state.commitments.length} commitments from JSON backup.`,
        warnings: [],
      };

      const nextHistory = [auditEntry, ...(result.state.importHistory ?? [])].slice(0, 25);

      if (restoredAsDemo) {
        const nextDemo: WorkspaceState = {
          ...result.state,
          dataSource: 'demo',
          importHistory: nextHistory,
        };
        if (workspaceMode === 'real') {
          saveRealWorkspaceSnapshot(workspace);
          setSavedRealWorkspace(workspace);
        }
        setWorkspaceMode('demo');
        setWorkspace(nextDemo);
      } else {
        const nextReal: WorkspaceState = {
          ...result.state,
          dataSource:
            result.state.suppliers.length === 0 && result.state.commitments.length === 0
              ? 'empty'
              : result.state.dataSource === 'real_csv'
                ? 'real_csv'
                : 'real_backup',
          importHistory: nextHistory,
        };
        const bundle = commitRealWorkspaceSession(nextReal);
        setWorkspaceMode(bundle.mode);
        setWorkspace(bundle.workspace);
        setSavedRealWorkspace(bundle.savedRealWorkspace);
      }

      setLastImportError(null);
      clearEphemeralViewState();
      showToast(
        `Imported ${result.state.suppliers.length} suppliers and ${result.state.commitments.length} commitments.`
      );
    } catch (err) {
      const headline = `Invalid JSON syntax in "${safeName}".`;
      setLastImportError({
        occurredAt: new Date().toISOString(),
        sourceType: 'json_backup',
        fileName: safeName,
        headline,
        correctiveAction: 'Select an unmodified CommitCheck .json backup file and retry.',
        technicalDetails: err instanceof Error ? err.message : 'JSON.parse failed.',
      });
      showToast('Invalid JSON file. Please select a valid CommitCheck backup.', 'error');
    }
  };

  const handleResetDemoData = () => {
    setConfirmState({
      title: 'Load fresh Demo Workspace?',
      message:
        'This switches your view to the built-in 7-supplier industrial demo dataset (default 60/25/15 scoring weights). Your saved My Workspace records stay safely preserved and isolated.',
      confirmLabel: 'Load Demo Workspace',
      action: () => {
        handleSwitchToDemo();
        setConfirmState(null);
      },
    });
  };

  const handleClearAllData = () => {
    setConfirmState({
      title: 'Clear all records in My Workspace?',
      message:
        'This deletes all suppliers, purchase commitments, and import history from My Workspace in browser storage. Export a JSON backup first if you want to keep your records.',
      confirmLabel: 'Clear My Workspace',
      destructive: true,
      action: () => {
        const bundle = commitRealWorkspaceSession(createEmptyWorkspace());
        setWorkspaceMode(bundle.mode);
        setWorkspace(bundle.workspace);
        setSavedRealWorkspace(bundle.savedRealWorkspace);
        setLastImportError(null);
        clearEphemeralViewState();
        setConfirmState(null);
        showToast('Cleared all records in My Workspace.');
      },
    });
  };

  // Gemini AI Insight calls (server-side proxy only)
  const handleGenerateSupplierInsight = async (supplierId: string) => {
    const sm = supplierMetrics.find((m) => m.supplier.id === supplierId);
    if (!sm) return;
    setAiLoadingKey(supplierId);
    setAiErrors((prev) => ({ ...prev, [supplierId]: null }));
    try {
      const insight = await requestSupplierInsight(sm, workspace.scoringConfig);
      setWorkspace((prev) => ({
        ...prev,
        aiCache: {
          ...prev.aiCache,
          [supplierId]: insight,
        },
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI insight.';
      setAiErrors((prev) => ({ ...prev, [supplierId]: msg }));
    } finally {
      setAiLoadingKey((curr) => (curr === supplierId ? null : curr));
    }
  };

  const handleGeneratePortfolioInsight = async () => {
    setAiLoadingKey('portfolio');
    setAiErrors((prev) => ({ ...prev, portfolio: null }));
    try {
      const insight = await requestPortfolioInsight(
        dashboardMetrics,
        supplierMetrics,
        workspace.scoringConfig
      );
      setWorkspace((prev) => ({
        ...prev,
        aiCache: {
          ...prev.aiCache,
          portfolio: insight,
        },
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate portfolio briefing.';
      setAiErrors((prev) => ({ ...prev, portfolio: msg }));
    } finally {
      setAiLoadingKey((curr) => (curr === 'portfolio' ? null : curr));
    }
  };

  const handleGenerateDecisionBrief = async (supplierId: string) => {
    const decision = decisionSummary.bySupplierId[supplierId];
    if (!decision) return;
    setDecisionBriefLoadingId(supplierId);
    setDecisionBriefErrors((prev) => ({ ...prev, [supplierId]: null }));
    try {
      const brief = await requestDecisionBrief(decision);
      setDecisionBriefs((prev) => ({ ...prev, [supplierId]: brief }));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to generate plain-language brief.';
      setDecisionBriefErrors((prev) => ({ ...prev, [supplierId]: msg }));
    } finally {
      setDecisionBriefLoadingId((curr) => (curr === supplierId ? null : curr));
    }
  };

  // Breadcrumbs & contextual top bar primary actions
  const breadcrumbs = useMemo(() => {
    const base = [
      {
        label: 'CommitCheck',
        onClick: activePage !== 'dashboard' ? () => handleNavigate('dashboard') : undefined,
      },
    ];
    if (activePage === 'dashboard') {
      return [...base, { label: 'Dashboard' }];
    }
    if (activePage === 'suppliers') {
      if (selectedSupplierMetrics) {
        return [
          ...base,
          { label: 'Suppliers', onClick: () => setSelectedSupplierId(null) },
          { label: selectedSupplierMetrics.supplier.name },
        ];
      }
      return [...base, { label: 'Suppliers' }];
    }
    if (activePage === 'commitments') return [...base, { label: 'Commitments' }];
    if (activePage === 'pipeline') return [...base, { label: 'Data Pipeline' }];
    if (activePage === 'risk') return [...base, { label: 'Risk Analysis' }];
    if (activePage === 'reports') return [...base, { label: 'Reports' }];
    return [...base, { label: 'Settings' }];
  }, [activePage, selectedSupplierMetrics]);

  const headerActions = useMemo(() => {
    if (activePage === 'suppliers' && !selectedSupplierMetrics) {
      return (
        <button
          type="button"
          onClick={openNewSupplierModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          Add supplier
        </button>
      );
    }
    if (activePage === 'suppliers' && selectedSupplierMetrics) {
      return null; // Detail view has contextual actions directly in page header
    }
    if (activePage === 'commitments') {
      return (
        <>
          <button
            type="button"
            onClick={() => handleNavigate('pipeline')}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={() => openNewCommitmentModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New commitment
          </button>
        </>
      );
    }
    if (activePage === 'dashboard') {
      return (
        <>
          <button
            type="button"
            onClick={() => handleNavigate('pipeline')}
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={openNewSupplierModal}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            Add supplier
          </button>
          <button
            type="button"
            onClick={() => openNewCommitmentModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New commitment
          </button>
        </>
      );
    }
    return null;
  }, [activePage, selectedSupplierMetrics, workspace.suppliers.length]);

  const recordDeliveryTarget = recordDeliveryTargetId
    ? computedCommitmentMap.get(recordDeliveryTargetId) ?? null
    : null;
  const reviseDateTarget = reviseDateTargetId
    ? computedCommitmentMap.get(reviseDateTargetId) ?? null
    : null;
  const inspectTarget = inspectCommitmentId
    ? computedCommitmentMap.get(inspectCommitmentId) ?? null
    : null;

  return (
    <>
      <AppShell
        activePage={activePage}
        onNavigate={handleNavigate}
        breadcrumbs={breadcrumbs}
        headerActions={headerActions}
        topBanner={
          isInitializingPublicDataset ? undefined : (
            <DataSourceBar
              mode={workspaceMode}
              workspace={workspace}
              savedRealWorkspace={savedRealWorkspace}
              dashboard={dashboardMetrics}
              lastImportError={lastImportError}
              isOnPipelinePage={activePage === 'pipeline'}
              onOpenPipeline={() => handleNavigate('pipeline')}
              onLoadDemo={handleSwitchToDemo}
              onReturnToReal={handleReturnToRealWorkspace}
              onDismissError={() => setLastImportError(null)}
            />
          )
        }
        counts={{
          suppliers: dashboardMetrics.totalSuppliers,
          overdueCommitments: dashboardMetrics.overdueCommitments,
          highRiskSuppliers: dashboardMetrics.highRiskSuppliersCount,
        }}
      >
        {isInitializingPublicDataset ? (
          <div
            role="status"
            aria-live="polite"
            className="bg-white border border-slate-200 rounded-md px-6 py-16 text-center"
          >
            <div className="w-7 h-7 border-2 border-slate-300 border-t-[#0B1728] rounded-full animate-spin mx-auto" />
            <p className="mt-4 text-[11px] font-mono font-semibold uppercase tracking-[0.12em] text-slate-500">
              Promise → Evidence → Risk → Decision
            </p>
            <h1 className="mt-1.5 text-lg font-bold text-slate-900">
              Loading prepared Olist supplier dataset…
            </h1>
            <p className="mt-1 text-sm text-slate-500 max-w-lg mx-auto">
              Validating 2,000 dispatch records across 40 suppliers through the deterministic CSV
              pipeline and computing Risk Radar, Promise Integrity, and Procurement Decision signals.
            </p>
          </div>
        ) : (
          <>
            {initialLoadFailed && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 bg-white border border-red-200 rounded-md px-4 py-3 text-xs text-slate-700">
                <span>
                  The default public Olist CSV could not be loaded automatically. No synthetic data
                  was substituted.
                </span>
                <button
                  type="button"
                  onClick={handleRetryInitialPublicLoad}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1728] hover:bg-slate-800 rounded transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry Olist dataset load
                </button>
              </div>
            )}

            {activePage === 'dashboard' && (
              <DashboardPage
                dashboard={dashboardMetrics}
                radarSummary={radarSummary}
                promiseIntegrity={promiseIntegrity}
                promiseIntegrityConfig={workspace.promiseIntegrityConfig}
                decisionSummary={decisionSummary}
                supplierMetrics={supplierMetrics}
                activities={workspace.activities}
                scoringConfig={workspace.scoringConfig}
                onNavigate={handleNavigate}
                onOpenSupplier={handleOpenSupplier}
                onOpenNewSupplier={openNewSupplierModal}
                onOpenNewCommitment={() => openNewCommitmentModal()}
                onRecordDelivery={(row) => setRecordDeliveryTargetId(row.commitment.id)}
                onViewCommitment={(row) => setInspectCommitmentId(row.commitment.id)}
                workspaceMode={workspaceMode}
                dataSource={workspace.dataSource}
                lastImportEntry={
                  workspaceMode === 'real'
                    ? workspace.importHistory?.[0] ?? null
                    : savedRealWorkspace?.importHistory?.[0] ?? null
                }
                showOlistAttribution={
                  workspaceMode === 'real' &&
                  detectOlistProvenance({
                    importHistory: workspace.importHistory,
                    commitments: workspace.commitments,
                  })
                }
                onLoadDemo={handleSwitchToDemo}
              />
            )}

        {activePage === 'pipeline' && (
          <DataPipelinePage
            mode={workspaceMode}
            workspace={workspace}
            savedRealWorkspace={savedRealWorkspace}
            realBaseWorkspace={realBaseWorkspace}
            onImportComplete={handleCsvImportComplete}
            onImportError={handleCsvImportError}
            onClearImportError={() => setLastImportError(null)}
            onLoadDemo={handleSwitchToDemo}
            onReturnToReal={handleReturnToRealWorkspace}
            onStartEmptyReal={handleClearAllData}
            onOpenNewSupplier={openNewSupplierModal}
            onOpenNewCommitment={() => openNewCommitmentModal()}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onViewDashboard={() => handleNavigate('dashboard')}
          />
        )}

        {activePage === 'suppliers' && !selectedSupplierMetrics && (
          <SuppliersPage
            supplierMetrics={supplierMetrics}
            decisionSummary={decisionSummary}
            scoringConfig={workspace.scoringConfig}
            promiseIntegrityConfig={workspace.promiseIntegrityConfig}
            onOpenSupplier={handleOpenSupplier}
            onAddSupplier={openNewSupplierModal}
            onEditSupplier={openEditSupplierModal}
            onDeleteSupplier={requestDeleteSupplier}
          />
        )}

        {activePage === 'suppliers' &&
          selectedSupplierMetrics &&
          selectedSupplierIntegrity &&
          decisionSummary.bySupplierId[selectedSupplierMetrics.supplier.id] && (
            <SupplierDetailPage
              metrics={selectedSupplierMetrics}
              promiseIntegrity={selectedSupplierIntegrity}
              promiseIntegrityConfig={workspace.promiseIntegrityConfig}
              decision={decisionSummary.bySupplierId[selectedSupplierMetrics.supplier.id]}
              decisionBrief={decisionBriefs[selectedSupplierMetrics.supplier.id]}
              decisionBriefLoading={
                decisionBriefLoadingId === selectedSupplierMetrics.supplier.id
              }
              decisionBriefError={
                decisionBriefErrors[selectedSupplierMetrics.supplier.id] ?? null
              }
              onGenerateDecisionBrief={() =>
                handleGenerateDecisionBrief(selectedSupplierMetrics.supplier.id)
              }
              radarSummary={selectedSupplierRadar}
              scoringConfig={workspace.scoringConfig}
              insight={workspace.aiCache[selectedSupplierMetrics.supplier.id]}
              insightLoading={aiLoadingKey === selectedSupplierMetrics.supplier.id}
              insightError={aiErrors[selectedSupplierMetrics.supplier.id] ?? null}
              onGenerateInsight={() =>
                handleGenerateSupplierInsight(selectedSupplierMetrics.supplier.id)
              }
              onBack={() => setSelectedSupplierId(null)}
              onEditSupplier={openEditSupplierModal}
              onDeleteSupplier={requestDeleteSupplier}
              onAddCommitment={(supId) => openNewCommitmentModal(supId)}
              onRecordDelivery={(row) => setRecordDeliveryTargetId(row.commitment.id)}
              onReviseDate={(row) => setReviseDateTargetId(row.commitment.id)}
              onEditCommitment={openEditCommitmentModal}
              onViewCommitment={(row) => setInspectCommitmentId(row.commitment.id)}
              onDeleteCommitment={requestDeleteCommitment}
            />
          )}

        {activePage === 'commitments' && (
          <CommitmentsPage
            commitments={computedCommitments}
            suppliers={workspace.suppliers}
            scoringConfig={workspace.scoringConfig}
            onAddCommitment={() => openNewCommitmentModal()}
            onAddSupplier={openNewSupplierModal}
            onOpenSupplier={handleOpenSupplier}
            onRecordDelivery={(row) => setRecordDeliveryTargetId(row.commitment.id)}
            onReviseDate={(row) => setReviseDateTargetId(row.commitment.id)}
            onEditCommitment={openEditCommitmentModal}
            onViewCommitment={(row) => setInspectCommitmentId(row.commitment.id)}
            onDeleteCommitment={requestDeleteCommitment}
          />
        )}

        {activePage === 'risk' && (
          <RiskAnalysisPage
            dashboard={dashboardMetrics}
            radarSummary={radarSummary}
            promiseIntegrity={promiseIntegrity}
            promiseIntegrityConfig={workspace.promiseIntegrityConfig}
            decisionSummary={decisionSummary}
            supplierMetrics={supplierMetrics}
            scoringConfig={workspace.scoringConfig}
            portfolioInsight={workspace.aiCache.portfolio}
            insightLoading={aiLoadingKey === 'portfolio'}
            insightError={aiErrors.portfolio ?? null}
            onGeneratePortfolioInsight={handleGeneratePortfolioInsight}
            onOpenSupplier={handleOpenSupplier}
            onAddSupplier={openNewSupplierModal}
            onRecordDelivery={(row) => setRecordDeliveryTargetId(row.commitment.id)}
            onReviseDate={(row) => setReviseDateTargetId(row.commitment.id)}
            onViewCommitment={(row) => setInspectCommitmentId(row.commitment.id)}
            onInspectCommitmentId={(commitmentId) => setInspectCommitmentId(commitmentId)}
          />
        )}

        {activePage === 'reports' && (
          <ReportsPage
            suppliers={workspace.suppliers}
            commitments={workspace.commitments}
            scoringConfig={workspace.scoringConfig}
            promiseIntegrityConfig={workspace.promiseIntegrityConfig}
            workspaceMode={workspaceMode}
            dataSource={workspace.dataSource}
            importHistory={workspace.importHistory}
            onOpenSupplier={handleOpenSupplier}
            onExportSuccess={(msg) => showToast(msg)}
          />
        )}

        {activePage === 'settings' && (
          <SettingsPage
            scoringConfig={workspace.scoringConfig}
            promiseIntegrityConfig={workspace.promiseIntegrityConfig}
            suppliers={workspace.suppliers}
            commitments={workspace.commitments}
            currentSupplierMetrics={supplierMetrics}
            currentPromiseIntegrity={promiseIntegrity}
            onSaveConfig={handleSaveScoringConfig}
            onSavePromiseIntegrityConfig={handleSavePromiseIntegrityConfig}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onResetDemoData={handleResetDemoData}
            onClearAllData={handleClearAllData}
          />
        )}
          </>
        )}
      </AppShell>

      {/* Modals */}
      <SupplierFormModal
        open={supplierModalOpen}
        editingSupplier={editingSupplier}
        existingSuppliers={workspace.suppliers}
        onClose={() => {
          setSupplierModalOpen(false);
          setEditingSupplier(null);
        }}
        onSave={handleSaveSupplier}
      />

      <CommitmentFormModal
        open={commitmentModalOpen}
        editingCommitment={editingCommitment}
        defaultSupplierId={defaultCommitmentSupplierId}
        suppliers={workspace.suppliers}
        existingCommitments={workspace.commitments}
        onClose={() => {
          setCommitmentModalOpen(false);
          setEditingCommitment(null);
        }}
        onSave={handleSaveCommitment}
      />

      <RecordDeliveryModal
        open={Boolean(recordDeliveryTarget)}
        target={recordDeliveryTarget}
        scoringConfig={workspace.scoringConfig}
        onClose={() => setRecordDeliveryTargetId(null)}
        onSubmit={handleRecordDelivery}
      />

      <ReviseDateModal
        open={Boolean(reviseDateTarget)}
        target={reviseDateTarget}
        onClose={() => setReviseDateTargetId(null)}
        onSubmit={handleReviseDate}
      />

      <CommitmentDetailModal
        open={Boolean(inspectTarget)}
        target={inspectTarget}
        promiseIntegrity={
          inspectTarget ? promiseIntegrity.byCommitmentId[inspectTarget.commitment.id] : null
        }
        onClose={() => setInspectCommitmentId(null)}
        onOpenSupplier={handleOpenSupplier}
        onRecordDelivery={(row) => setRecordDeliveryTargetId(row.commitment.id)}
        onReviseDate={(row) => setReviseDateTargetId(row.commitment.id)}
        onEdit={openEditCommitmentModal}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        message={confirmState?.message ?? ''}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        onConfirm={() => confirmState?.action()}
        onCancel={() => setConfirmState(null)}
      />

      {/* Non-blocking accessible toast */}
      {toast && (
        <div
          role={toast.tone === 'error' ? 'alert' : 'status'}
          aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
          className="fixed bottom-5 right-5 z-50 max-w-sm no-print"
        >
          <div
            className={`flex items-center justify-between gap-3 px-4 py-3 rounded shadow-lg border text-xs font-medium ${
              toast.tone === 'error'
                ? 'bg-red-900 text-white border-red-800'
                : 'bg-[#0B1728] text-white border-[#1E3556]'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="text-slate-300 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
