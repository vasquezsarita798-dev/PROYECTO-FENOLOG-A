import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgronomySections } from './components/AgronomySections';
import { BasalesTrackingView } from './components/BasalesTrackingView';
import { ChartsSection } from './components/ChartsSection';
import { ConsolidatedTableView } from './components/ConsolidatedTableView';
import { GrowthRateSummarySection } from './components/GrowthRateSummarySection';
import { HeaderSection } from './components/HeaderSection';
import { KpisSection } from './components/KpisSection';
import {
  ActionDialogModal,
  AdminAccessModal,
  EvaluatorProfileModal,
  FirebaseModal,
  MasterCatalogModal,
  NewColumnModal,
  NewMetricModal,
  type DialogRequest,
} from './components/Modals';
import { ShootsMatrixView } from './components/ShootsMatrixView';
import { TopActionBar } from './components/TopActionBar';
import { ValveView } from './components/ValveView';
import {
  createZeroBasalEntry,
  createZeroPlant,
  createZeroShoots,
  DEFAULT_CHECKLIST,
  DEFAULT_COLUMNS,
  DEFAULT_HEADER_METADATA,
  DEFAULT_KPIS,
  DEFAULT_MASTER_CATALOG,
  DEFAULT_NOTES,
  DEFAULT_VALVES_DATA,
  DEFAULT_WEEKLY_DATES,
  DEFAULT_WEEKLY_MODULE_DATA,
  SESSION_KEY_ADMIN_MODE,
  STORAGE_KEY_ACTIVE_USER,
  STORAGE_KEY_CATALOG,
  STORAGE_KEY_STATE,
  VARIETY_OPTIONS,
} from './data/defaults';
import {
  buildPresetEvaluatorProfiles,
  deleteEvaluationDocFromFirestore,
  extractAndSaveCustomFirebaseKey,
  fetchAdminPin,
  fetchAllEvaluatorsWorkspaces,
  fetchRegisteredEvaluators,
  getActiveFirebaseApiKey,
  getCachedAdminPin,
  getEvaluationDocId,
  hasConfiguredFirebaseKey,
  initFirestoreClient,
  loadHistoricalWeeksFromFirestore,
  registerEvaluatorProfile,
  reloadStateFromFirestore,
  saveAdminPin,
  saveStateToFirestore,
  subscribeToEvaluationDoc,
} from './services/firebase';
import type {
  AppState,
  BasalTrackingEntry,
  ChecklistItem,
  CloudWorkspaceSummary,
  CustomSection,
  EvaluatorProfile,
  FlushKey,
  GrowthRateBasis,
  KpiCard,
  MasterCatalogItem,
  NumericInput,
  PlantData,
  TableColumn,
  ValveData,
  ViewMode,
  WeeklyModuleData,
  WeeklyPlantHistory,
  WeeklyTurnoData,
} from './types/phenology';
import {
  addDaysToYmd,
  calculateMetricsAndWeeklyUpdate,
  cleanupOrphanedModuleInActiveWeek,
  extractPlantHistoryFromValves,
  filterValvesWithInputData,
  getAutoCatalogMatch,
  getBasalEntryPlants,
  getPreviousWeekKey,
  getShootsAvg,
  getSortedWeekKeys,
  hasBasalEntryInputData,
  hasShootMeasurements,
  hasValveInputData,
  LEGACY_NON_EXISTENT_MODULES,
  normalizeBasalesList,
  normalizeMasterCatalog,
  normalizeModuleNumber,
  normalizeTurnoNumber,
  normalizeValveNumber,
  normalizeValvesList,
  normalizeVarietyOption,
  normalizeWeekKey,
  normalizeWeeklyDates,
  normalizeWeeklyModuleData,
  normalizeWeeklyTurnoData,
  pruneModulesFromHistory,
  resolveValveTurno,
} from './utils/calculations';
import { exportToExcel } from './utils/excelExport';

interface PendingSyncQueue {
  valveIds: string[];
  basalIds: string[];
  fullValves: boolean;
  fullBasals: boolean;
}

function getStateStorageKey(userId?: string): string {
  if (!userId || userId === 'default') return STORAGE_KEY_STATE;
  return `${STORAGE_KEY_STATE}__${userId}`;
}

function getPendingSyncKey(userId?: string): string {
  if (!userId || userId === 'default') return `${STORAGE_KEY_STATE}__pending_sync`;
  return `${STORAGE_KEY_STATE}__pending_sync__${userId}`;
}

function loadPendingSyncQueue(userId?: string): PendingSyncQueue {
  try {
    const raw = localStorage.getItem(getPendingSyncKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PendingSyncQueue>;
      return {
        valveIds: Array.isArray(parsed.valveIds) ? parsed.valveIds.filter(Boolean) : [],
        basalIds: Array.isArray(parsed.basalIds) ? parsed.basalIds.filter(Boolean) : [],
        fullValves: Boolean(parsed.fullValves),
        fullBasals: Boolean(parsed.fullBasals),
      };
    }
  } catch {
    // ignore
  }
  return { valveIds: [], basalIds: [], fullValves: false, fullBasals: false };
}

function savePendingSyncQueue(userId: string | undefined, queue: PendingSyncQueue): void {
  try {
    const isEmpty =
      queue.valveIds.length === 0 &&
      queue.basalIds.length === 0 &&
      !queue.fullValves &&
      !queue.fullBasals;
    if (isEmpty) {
      localStorage.removeItem(getPendingSyncKey(userId));
    } else {
      localStorage.setItem(getPendingSyncKey(userId), JSON.stringify(queue));
    }
  } catch {
    // ignore
  }
}

function countPendingSyncItems(queue: PendingSyncQueue): number {
  const uniqueIds = new Set([...queue.valveIds, ...queue.basalIds]);
  if (uniqueIds.size > 0) return uniqueIds.size;
  return queue.fullValves || queue.fullBasals ? 1 : 0;
}

function loadInitialActiveUser(): EvaluatorProfile | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ACTIVE_USER);
    if (raw) {
      const parsed = JSON.parse(raw) as EvaluatorProfile;
      if (parsed && parsed.id && parsed.name) return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

function mergeWeeklyPlantHistory(
  base?: WeeklyPlantHistory,
  incoming?: WeeklyPlantHistory,
): WeeklyPlantHistory {
  const result: WeeklyPlantHistory = {};
  const addFrom = (src?: WeeklyPlantHistory) => {
    if (!src) return;
    Object.entries(src).forEach(([week, entries]) => {
      const nw = normalizeWeekKey(week);
      result[nw] = { ...(result[nw] || {}), ...(entries || {}) };
    });
  };
  addFrom(base);
  addFrom(incoming);
  return result;
}

function ensureRequiredColumns(columns: TableColumn[]): TableColumn[] {
  let next = [...columns];
  if (!next.some((c) => c.id === 'despunte')) {
    const despunteCol: TableColumn = {
      id: 'despunte',
      title: 'Despunte',
      type: 'number',
      calcAvg: true,
      deletable: true,
    };
    const inactIdx = next.findIndex((c) => c.id === 'inactivos');
    if (inactIdx === -1) next.push(despunteCol);
    else next = [...next.slice(0, inactIdx + 1), despunteCol, ...next.slice(inactIdx + 1)];
  }
  if (!next.some((c) => c.id === 'altura_planta')) {
    const alturaCol: TableColumn = {
      id: 'altura_planta',
      title: 'Altura Planta (cm)',
      type: 'number',
      calcAvg: true,
      deletable: true,
    };
    const obsIdx = next.findIndex((c) => c.id === 'observaciones');
    if (obsIdx === -1) next.push(alturaCol);
    else next = [...next.slice(0, obsIdx), alturaCol, ...next.slice(obsIdx)];
  }
  return next;
}

function loadInitialMasterCatalog(): MasterCatalogItem[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_CATALOG);
    if (saved) {
      return normalizeMasterCatalog(JSON.parse(saved) as MasterCatalogItem[]);
    }
  } catch (e) {
    console.warn('No se pudo cargar catálogo maestro:', e);
  }
  return JSON.parse(JSON.stringify(DEFAULT_MASTER_CATALOG));
}

function findPreferredOpenValveIndex(valves: ValveData[]): number {
  for (let i = valves.length - 1; i >= 0; i--) {
    if (!valves[i].submittedAt && !hasValveInputData(valves[i])) return i;
  }
  for (let i = valves.length - 1; i >= 0; i--) {
    if (!valves[i].submittedAt) return i;
  }
  return -1;
}

function findPreferredOpenBasalIndex(list: BasalTrackingEntry[]): number {
  for (let i = list.length - 1; i >= 0; i--) {
    if (!list[i].submittedAt && !hasBasalEntryInputData(list[i])) return i;
  }
  for (let i = list.length - 1; i >= 0; i--) {
    if (!list[i].submittedAt) return i;
  }
  return -1;
}

function createNextBlankValve(
  existingValves: ValveData[],
  catalog: MasterCatalogItem[],
  userTag: string,
  defaultFundo: string,
  defaultEvaluador: string,
  nowMs = Date.now(),
): ValveData {
  const refValve = existingValves[existingValves.length - 1];
  const maxNum = existingValves.reduce((max, v) => {
    const n = parseInt(normalizeValveNumber(v.nombre), 10);
    return !Number.isNaN(n) && n > max ? n : max;
  }, 0);
  const nextNum = maxNum + 1;
  const nextValveNum = nextNum < 10 ? `0${nextNum}` : `${nextNum}`;
  const nextMod = refValve?.modulo || '1';
  const catalogMatch = getAutoCatalogMatch(catalog, nextMod, nextValveNum);
  const nextTurno = catalogMatch?.turno
    ? normalizeTurnoNumber(catalogMatch.turno)
    : refValve?.turno !== undefined
      ? refValve.turno
      : refValve
        ? resolveValveTurno(refValve, catalog)
        : '1';
  const nextVariedad = normalizeVarietyOption(catalogMatch?.variedad || refValve?.variedad);

  return {
    id: `V-${userTag}-${nextValveNum}-${nowMs}-${Math.floor(Math.random() * 1000)}`,
    nombre: nextValveNum,
    modulo: nextMod,
    turno: nextTurno,
    fundo: refValve?.fundo || defaultFundo || 'San Antonio',
    variedad: nextVariedad,
    evaluador: defaultEvaluador || '',
    updatedAt: nowMs,
    plantas: [createZeroPlant(1), createZeroPlant(2), createZeroPlant(3)],
  };
}

function createNextBlankBasal(
  existingList: BasalTrackingEntry[],
  catalog: MasterCatalogItem[],
  userTag: string,
  defaultFundo: string,
  defaultEvaluador: string,
  nowMs = Date.now(),
): BasalTrackingEntry {
  const refEntry = existingList[existingList.length - 1];
  const maxNum = existingList.reduce((max, b) => {
    const n = parseInt(normalizeValveNumber(b.valvula), 10);
    return !Number.isNaN(n) && n > max ? n : max;
  }, 0);
  const nextNum = maxNum + 1;
  const nextValveNum = nextNum < 10 ? `0${nextNum}` : `${nextNum}`;
  const nextMod = refEntry?.modulo || '1';
  const catalogMatch = getAutoCatalogMatch(catalog, nextMod, nextValveNum);
  const nextTurno = catalogMatch?.turno
    ? normalizeTurnoNumber(catalogMatch.turno)
    : refEntry?.turno || '1';
  const nextVariedad = normalizeVarietyOption(catalogMatch?.variedad || refEntry?.variedad);

  const entry = createZeroBasalEntry(
    `B-${userTag}-${nextValveNum}-${nowMs}-${Math.floor(Math.random() * 1000)}`,
    refEntry?.fundo || defaultFundo || DEFAULT_HEADER_METADATA.fundo,
    defaultEvaluador || '',
    nextValveNum,
    nextMod,
    nextTurno,
    nextVariedad,
  );
  entry.updatedAt = nowMs;
  return entry;
}

function buildInitialAppState(
  catalog: MasterCatalogItem[],
  user?: EvaluatorProfile | null,
  template?: Partial<AppState>,
): AppState {
  const userId = user?.id || 'default';
  const storageKey = getStateStorageKey(userId);
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<AppState>;
      const rawValves =
        parsed.valves && parsed.valves.length > 0
          ? parsed.valves
          : JSON.parse(JSON.stringify(DEFAULT_VALVES_DATA));
      const legacySet = new Set(LEGACY_NON_EXISTENT_MODULES);
      const valves = normalizeValvesList(rawValves, catalog).map((v) =>
        legacySet.has(normalizeModuleNumber(v.modulo)) ? { ...v, modulo: '1' } : v,
      );
      const rawWeekly = normalizeWeeklyModuleData(
        parsed.weeklyModuleData || JSON.parse(JSON.stringify(DEFAULT_WEEKLY_MODULE_DATA)),
      );
      const rawWeeklyTurno = normalizeWeeklyTurnoData(parsed.weeklyTurnoData || {});
      const prunedInit = pruneModulesFromHistory(
        rawWeekly,
        rawWeeklyTurno,
        parsed.weeklyPlantHistory || {},
        LEGACY_NON_EXISTENT_MODULES,
      );
      const weekly = prunedInit.weeklyModuleData;
      const weeklyTurno = prunedInit.weeklyTurnoData;
      const weeklyDates = normalizeWeeklyDates(
        parsed.weeklyDates || { ...DEFAULT_WEEKLY_DATES },
      );
      const activeWeek = normalizeWeekKey(parsed.activeWeek || '47');
      const prevWeek = getPreviousWeekKey(weekly, activeWeek);
      const fechaEvaluacion =
        parsed.fechaEvaluacion ||
        weeklyDates[activeWeek] ||
        DEFAULT_HEADER_METADATA.fechaEvaluacion;
      const fechaAnterior =
        parsed.fechaAnterior ||
        (prevWeek ? weeklyDates[prevWeek] : '') ||
        DEFAULT_HEADER_METADATA.fechaAnterior;
      const growthRateBasis: GrowthRateBasis = parsed.growthRateBasis || 'global';
      const kpis =
        parsed.kpis && parsed.kpis.length > 0
          ? parsed.kpis
          : JSON.parse(JSON.stringify(DEFAULT_KPIS));

      const rawFundo = (parsed.fundo || '').trim();
      const fundoVal =
        !rawFundo || /^(fundo\s+)?don\s+luis(\s*-\s*pisco)?$/i.test(rawFundo)
          ? 'San Antonio'
          : rawFundo;
      const {
        updatedWeeklyData,
        updatedWeeklyTurnoData,
        updatedWeeklyPlantHistory,
        updatedKpis,
      } = calculateMetricsAndWeeklyUpdate(
        valves,
        weekly,
        activeWeek,
        kpis,
        fechaEvaluacion,
        fechaAnterior,
        growthRateBasis,
        weeklyTurno,
        catalog,
        prunedInit.weeklyPlantHistory,
        fundoVal,
      );

      const firstValve = valves[0];
      if (
        firstValve &&
        parsed.variedad &&
        parsed.variedad.trim() &&
        normalizeVarietyOption(parsed.variedad) !== VARIETY_OPTIONS[0] &&
        firstValve.variedad === VARIETY_OPTIONS[0] &&
        (!parsed.valvula || normalizeValveNumber(parsed.valvula) === firstValve.nombre)
      ) {
        firstValve.variedad = normalizeVarietyOption(parsed.variedad);
      }

      return {
        companyTitle: parsed.companyTitle || DEFAULT_HEADER_METADATA.companyTitle,
        reportTitle: parsed.reportTitle || DEFAULT_HEADER_METADATA.reportTitle,
        fundo: fundoVal,
        modulo: firstValve ? firstValve.modulo : normalizeModuleNumber(parsed.modulo),
        turno: firstValve
          ? firstValve.turno !== undefined
            ? firstValve.turno
            : resolveValveTurno(firstValve, catalog)
          : normalizeTurnoNumber(parsed.turno),
        valvula: firstValve ? firstValve.nombre : normalizeValveNumber(parsed.valvula),
        variedad: firstValve
          ? normalizeVarietyOption(firstValve.variedad)
          : normalizeVarietyOption(parsed.variedad),
        semana: normalizeWeekKey(parsed.semana || activeWeek),
        fechaEvaluacion,
        fechaAnterior,
        growthRateBasis,
        weeklyDates: { ...weeklyDates, [activeWeek]: fechaEvaluacion },
        evaluador: parsed.evaluador || DEFAULT_HEADER_METADATA.evaluador,
        notes: parsed.notes ?? DEFAULT_NOTES,
        valves,
        deletedValveIds: parsed.deletedValveIds || [],
        seguimientoBasales:
          parsed.seguimientoBasales && parsed.seguimientoBasales.length > 0
            ? normalizeBasalesList(parsed.seguimientoBasales, catalog)
            : [
                createZeroBasalEntry(
                  `B-${userId}-01`,
                  fundoVal,
                  parsed.evaluador || user?.name || DEFAULT_HEADER_METADATA.evaluador,
                ),
              ],
        deletedBasalesIds: parsed.deletedBasalesIds || [],
        weeklyModuleData: updatedWeeklyData,
        weeklyTurnoData: updatedWeeklyTurnoData,
        weeklyPlantHistory: updatedWeeklyPlantHistory,
        activeWeek,
        kpis: updatedKpis,
        columns:
          parsed.columns && parsed.columns.length > 0
            ? ensureRequiredColumns(parsed.columns)
            : JSON.parse(JSON.stringify(DEFAULT_COLUMNS)),
        titleTable: parsed.titleTable || DEFAULT_HEADER_METADATA.titleTable,
        titleCharts: parsed.titleCharts || DEFAULT_HEADER_METADATA.titleCharts,
        titleGrowthSummary:
          parsed.titleGrowthSummary || DEFAULT_HEADER_METADATA.titleGrowthSummary,
        titleKpis: parsed.titleKpis || DEFAULT_HEADER_METADATA.titleKpis,
        titleAgronomia: parsed.titleAgronomia || DEFAULT_HEADER_METADATA.titleAgronomia,
        checklist:
          parsed.checklist && parsed.checklist.length > 0
            ? parsed.checklist
            : JSON.parse(JSON.stringify(DEFAULT_CHECKLIST)),
        customSections: parsed.customSections || [],
      };
    }
  } catch (e) {
    console.error('Error al cargar localStorage fallback', e);
  }

  const isDedicatedUser = Boolean(user && user.id !== 'default');
  const valves: ValveData[] = isDedicatedUser
    ? [
        {
          id: `V-${user!.id}-01`,
          nombre: '1',
          modulo: '1',
          turno: '1',
          fundo: template?.fundo || DEFAULT_HEADER_METADATA.fundo,
          variedad: VARIETY_OPTIONS[0],
          evaluador: user!.name,
          updatedAt: 0,
          plantas: [createZeroPlant(1), createZeroPlant(2), createZeroPlant(3)],
        },
      ]
    : JSON.parse(JSON.stringify(DEFAULT_VALVES_DATA));

  const baseWeekly: WeeklyModuleData = template?.weeklyModuleData
    ? JSON.parse(JSON.stringify(template.weeklyModuleData))
    : JSON.parse(JSON.stringify(DEFAULT_WEEKLY_MODULE_DATA));
  const baseWeeklyTurno: WeeklyTurnoData = template?.weeklyTurnoData
    ? JSON.parse(JSON.stringify(template.weeklyTurnoData))
    : {};
  const basePlantHistory: WeeklyPlantHistory = template?.weeklyPlantHistory
    ? JSON.parse(JSON.stringify(template.weeklyPlantHistory))
    : {};
  const baseWeeklyDates = template?.weeklyDates
    ? { ...template.weeklyDates }
    : { ...DEFAULT_WEEKLY_DATES };
  const baseActiveWeek = normalizeWeekKey(template?.activeWeek || '47');
  const baseFechaEvaluacion = template?.fechaEvaluacion || DEFAULT_HEADER_METADATA.fechaEvaluacion;
  const baseFechaAnterior = template?.fechaAnterior || DEFAULT_HEADER_METADATA.fechaAnterior;
  const baseGrowthBasis: GrowthRateBasis =
    template?.growthRateBasis || DEFAULT_HEADER_METADATA.growthRateBasis;
  const baseFundo = template?.fundo || DEFAULT_HEADER_METADATA.fundo;
  const kpis: KpiCard[] = JSON.parse(JSON.stringify(DEFAULT_KPIS));

  const {
    updatedWeeklyData,
    updatedWeeklyTurnoData,
    updatedWeeklyPlantHistory,
    updatedKpis,
  } = calculateMetricsAndWeeklyUpdate(
    valves,
    baseWeekly,
    baseActiveWeek,
    kpis,
    baseFechaEvaluacion,
    baseFechaAnterior,
    baseGrowthBasis,
    baseWeeklyTurno,
    catalog,
    basePlantHistory,
    baseFundo,
  );

  return {
    ...DEFAULT_HEADER_METADATA,
    companyTitle: template?.companyTitle || DEFAULT_HEADER_METADATA.companyTitle,
    reportTitle: template?.reportTitle || DEFAULT_HEADER_METADATA.reportTitle,
    fundo: baseFundo,
    modulo: valves[0]?.modulo || '1',
    turno: valves[0]?.turno || '1',
    valvula: valves[0]?.nombre || '1',
    variedad: valves[0]?.variedad || DEFAULT_HEADER_METADATA.variedad,
    semana: baseActiveWeek,
    fechaEvaluacion: baseFechaEvaluacion,
    fechaAnterior: baseFechaAnterior,
    growthRateBasis: baseGrowthBasis,
    evaluador: user?.name || DEFAULT_HEADER_METADATA.evaluador,
    weeklyDates: baseWeeklyDates,
    notes: template?.notes ?? DEFAULT_NOTES,
    valves,
    seguimientoBasales: [
      createZeroBasalEntry(
        `B-${userId}-01`,
        baseFundo,
        user?.name || DEFAULT_HEADER_METADATA.evaluador,
      ),
    ],
    deletedBasalesIds: [],
    weeklyModuleData: updatedWeeklyData,
    weeklyTurnoData: updatedWeeklyTurnoData,
    weeklyPlantHistory: updatedWeeklyPlantHistory,
    activeWeek: baseActiveWeek,
    kpis: updatedKpis,
    columns: template?.columns
      ? ensureRequiredColumns(JSON.parse(JSON.stringify(template.columns)))
      : JSON.parse(JSON.stringify(DEFAULT_COLUMNS)),
    titleTable: template?.titleTable || DEFAULT_HEADER_METADATA.titleTable,
    titleCharts: template?.titleCharts || DEFAULT_HEADER_METADATA.titleCharts,
    titleGrowthSummary:
      template?.titleGrowthSummary || DEFAULT_HEADER_METADATA.titleGrowthSummary,
    titleKpis: template?.titleKpis || DEFAULT_HEADER_METADATA.titleKpis,
    titleAgronomia: template?.titleAgronomia || DEFAULT_HEADER_METADATA.titleAgronomia,
    checklist: template?.checklist
      ? JSON.parse(JSON.stringify(template.checklist))
      : JSON.parse(JSON.stringify(DEFAULT_CHECKLIST)),
    customSections: template?.customSections
      ? JSON.parse(JSON.stringify(template.customSections))
      : [],
  };
}

export default function App() {
  const [masterCatalog, setMasterCatalog] = useState<MasterCatalogItem[]>(() =>
    loadInitialMasterCatalog(),
  );
  const [activeUser, setActiveUser] = useState<EvaluatorProfile | null>(() =>
    loadInitialActiveUser(),
  );
  const [registeredUsers, setRegisteredUsers] = useState<EvaluatorProfile[]>(() =>
    buildPresetEvaluatorProfiles(),
  );
  const [isLoadingUsers, setIsLoadingUsers] = useState<boolean>(true);
  const [modalUserOpen, setModalUserOpen] = useState<boolean>(() => !loadInitialActiveUser());
  const [appState, setAppState] = useState<AppState>(() =>
    buildInitialAppState(masterCatalog, loadInitialActiveUser()),
  );

  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(SESSION_KEY_ADMIN_MODE) === 'true';
    } catch {
      return false;
    }
  });
  const [currentValveIndex, setCurrentValveIndex] = useState<number>(() => {
    if (isAdmin) return 0;
    const openIdx = findPreferredOpenValveIndex(appState.valves);
    return openIdx !== -1 ? openIdx : 0;
  });
  const [selectedModuleFilter, setSelectedModuleFilter] = useState<string>('ALL');
  const [currentBasalIndex, setCurrentBasalIndex] = useState<number>(() => {
    if (isAdmin) return 0;
    const openIdx = findPreferredOpenBasalIndex(appState.seguimientoBasales || []);
    return openIdx !== -1 ? openIdx : 0;
  });
  const [selectedBasalModuleFilter, setSelectedBasalModuleFilter] = useState<string>('ALL');
  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [modalAdminOpen, setModalAdminOpen] = useState<boolean>(false);
  const [currentView, setCurrentView] = useState<ViewMode>('valve');
  const [showAgronomiaSection, setShowAgronomiaSection] = useState<boolean>(true);

  const [firestoreOnline, setFirestoreOnline] = useState<boolean>(false);
  const [firestoreStatusText, setFirestoreStatusText] = useState<string>(
    'Conectando a Cloud Firestore...',
  );

  const [modalMetricOpen, setModalMetricOpen] = useState(false);
  const [modalColumnOpen, setModalColumnOpen] = useState(false);
  const [modalFirebaseOpen, setModalFirebaseOpen] = useState(false);
  const [modalCatalogOpen, setModalCatalogOpen] = useState(false);
  const [workspaceSummaries, setWorkspaceSummaries] = useState<CloudWorkspaceSummary[]>([]);
  const [isLoadingSummaries, setIsLoadingSummaries] = useState(false);
  const [dialogRequest, setDialogRequest] = useState<DialogRequest | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isSubmittingValve, setIsSubmittingValve] = useState<boolean>(false);
  const [lastSubmissionNotice, setLastSubmissionNotice] = useState<string | null>(null);
  const [isSubmittingBasal, setIsSubmittingBasal] = useState<boolean>(false);
  const [lastBasalSubmissionNotice, setLastBasalSubmissionNotice] = useState<string | null>(null);

  const initialActiveUserId = activeUser?.id || 'default';
  const initialPendingQueue = useMemo(
    () => loadPendingSyncQueue(initialActiveUserId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() =>
    countPendingSyncItems(initialPendingQueue),
  );
  const [isRetryingPendingSync, setIsRetryingPendingSync] = useState<boolean>(false);

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLocalSaveRef = useRef<boolean>(false);
  const lastLocalEditAtRef = useRef<number>(0);
  const dirtyValveIdsRef = useRef<Set<string>>(new Set(initialPendingQueue.valveIds));
  const fullValveSyncPendingRef = useRef<boolean>(initialPendingQueue.fullValves);
  const dirtyBasalIdsRef = useRef<Set<string>>(new Set(initialPendingQueue.basalIds));
  const fullBasalSyncPendingRef = useRef<boolean>(initialPendingQueue.fullBasals);
  const prunedLegacyRemoteRef = useRef<boolean>(false);
  const healedBasalesRemoteRef = useRef<boolean>(false);
  const healedValvesRemoteRef = useRef<boolean>(false);
  const isFlushingCloudRef = useRef<boolean>(false);
  const activeUserRef = useRef<EvaluatorProfile | null>(activeUser);
  activeUserRef.current = activeUser;
  const latestStateRef = useRef<AppState>(appState);
  latestStateRef.current = appState;
  const masterCatalogRef = useRef<MasterCatalogItem[]>(masterCatalog);
  masterCatalogRef.current = masterCatalog;
  const currentValveIndexRef = useRef<number>(currentValveIndex);
  currentValveIndexRef.current = currentValveIndex;
  const currentBasalIndexRef = useRef<number>(currentBasalIndex);
  currentBasalIndexRef.current = currentBasalIndex;
  const isAdminRef = useRef<boolean>(isAdmin);
  isAdminRef.current = isAdmin;
  const autoPositionedUserRef = useRef<string | null>(null);

  const syncPendingQueueToStorage = useCallback((userId: string) => {
    const queue: PendingSyncQueue = {
      valveIds: Array.from(dirtyValveIdsRef.current),
      basalIds: Array.from(dirtyBasalIdsRef.current),
      fullValves: fullValveSyncPendingRef.current,
      fullBasals: fullBasalSyncPendingRef.current,
    };
    savePendingSyncQueue(userId, queue);
    setPendingSyncCount(countPendingSyncItems(queue));
  }, []);

  const notify = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  }, []);

  const mergeRemoteAndLocalValves = useCallback(
    (
      prevValves: ValveData[],
      remote: Partial<AppState>,
      prevDeletedIds: string[] = [],
      protectedIds: Set<string> = new Set(),
    ): { valves: ValveData[]; deletedValveIds: string[] } => {
      const mergedDeleted = Array.from(
        new Set([...prevDeletedIds, ...(remote.deletedValveIds || [])]),
      );
      const deletedSet = new Set(mergedDeleted);

      const remoteMap = new Map<string, ValveData>();
      (remote.valves || []).forEach((v) => {
        if (v && v.id && !deletedSet.has(v.id)) {
          remoteMap.set(v.id, v);
        }
      });
      Object.entries(remote.valvesById || {}).forEach(([id, v]) => {
        if (!v || deletedSet.has(id)) return;
        const existing = remoteMap.get(id);
        if (!existing || (v.updatedAt || 0) >= (existing.updatedAt || 0)) {
          remoteMap.set(id, v);
        }
      });

      const mergedMap = new Map<string, ValveData>();
      prevValves.forEach((lv) => {
        if (!deletedSet.has(lv.id)) {
          mergedMap.set(lv.id, lv);
        }
      });

      remoteMap.forEach((rv, id) => {
        const lv = mergedMap.get(id);
        if (!lv) {
          mergedMap.set(id, rv);
          return;
        }
        const localTime = lv.updatedAt || 0;
        const remoteTime = rv.updatedAt || 0;
        if (protectedIds.has(id) && localTime >= remoteTime) {
          return;
        }
        if (remoteTime > localTime || (lv.updatedAt === undefined && rv.updatedAt !== undefined)) {
          mergedMap.set(id, rv);
        } else if (remoteTime === 0 && localTime === 0 && !protectedIds.has(id)) {
          mergedMap.set(id, rv);
        }
      });

      return {
        valves: normalizeValvesList(Array.from(mergedMap.values()), masterCatalogRef.current),
        deletedValveIds: mergedDeleted,
      };
    },
    [],
  );

  const mergeRemoteAndLocalBasales = useCallback(
    (
      prevBasales: BasalTrackingEntry[],
      remote: Partial<AppState>,
      prevDeletedIds: string[] = [],
      protectedIds: Set<string> = new Set(),
    ): { seguimientoBasales: BasalTrackingEntry[]; deletedBasalesIds: string[] } => {
      const mergedDeleted = Array.from(
        new Set([...prevDeletedIds, ...(remote.deletedBasalesIds || [])]),
      );
      const deletedSet = new Set(mergedDeleted);

      const remoteBasalesMap = new Map<string, BasalTrackingEntry>();
      (remote.seguimientoBasales || []).forEach((rb) => {
        if (rb && rb.id && !deletedSet.has(rb.id)) {
          remoteBasalesMap.set(rb.id, rb);
        }
      });
      Object.entries(remote.basalesById || {}).forEach(([id, rb]) => {
        if (!rb || deletedSet.has(id)) return;
        const existing = remoteBasalesMap.get(id);
        if (!existing || (rb.updatedAt || 0) >= (existing.updatedAt || 0)) {
          remoteBasalesMap.set(id, rb);
        }
      });

      const mergedMap = new Map<string, BasalTrackingEntry>();
      (prevBasales || []).forEach((b) => {
        if (b && b.id && !deletedSet.has(b.id)) {
          mergedMap.set(b.id, b);
        }
      });

      remoteBasalesMap.forEach((rb, id) => {
        const lb = mergedMap.get(id);
        if (!lb) {
          mergedMap.set(id, rb);
          return;
        }
        const localTime = lb.updatedAt || 0;
        const remoteTime = rb.updatedAt || 0;
        if (protectedIds.has(id) && localTime >= remoteTime) {
          return;
        }
        if (remoteTime > localTime || (lb.updatedAt === undefined && rb.updatedAt !== undefined)) {
          mergedMap.set(id, rb);
        } else if (remoteTime === 0 && localTime === 0 && !protectedIds.has(id)) {
          mergedMap.set(id, rb);
        }
      });

      return {
        seguimientoBasales: normalizeBasalesList(
          Array.from(mergedMap.values()),
          masterCatalogRef.current,
        ),
        deletedBasalesIds: mergedDeleted,
      };
    },
    [],
  );

  const persistState = useCallback(
    (nextState: AppState) => {
      const userId = activeUserRef.current?.id || 'default';
      lastLocalEditAtRef.current = Date.now();
      pendingLocalSaveRef.current = true;
      syncPendingQueueToStorage(userId);

      try {
        localStorage.setItem(getStateStorageKey(userId), JSON.stringify(nextState));
      } catch {
        // Ignore storage quota errors
      }

      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(async () => {
        saveTimeoutRef.current = null;
        if (isFlushingCloudRef.current) return;
        isFlushingCloudRef.current = true;
        try {
          const attemptEditTs = lastLocalEditAtRef.current;
          const useFullValves = fullValveSyncPendingRef.current;
          const dirtyValves = useFullValves ? undefined : Array.from(dirtyValveIdsRef.current);

          const useFullBasals = fullBasalSyncPendingRef.current;
          const dirtyBasals = useFullBasals ? undefined : Array.from(dirtyBasalIdsRef.current);

          const res = await saveStateToFirestore(nextState, dirtyValves, userId, dirtyBasals);
          pendingLocalSaveRef.current = false;

          if ((activeUserRef.current?.id || 'default') !== userId) return;

          if (res.ok && !res.queued) {
            if (lastLocalEditAtRef.current === attemptEditTs) {
              fullValveSyncPendingRef.current = false;
              dirtyValveIdsRef.current.clear();
              fullBasalSyncPendingRef.current = false;
              dirtyBasalIdsRef.current.clear();
              syncPendingQueueToStorage(userId);
            }
            setFirestoreOnline(true);
            setFirestoreStatusText(res.statusText);
          } else if (res.statusText !== 'Modo Local') {
            syncPendingQueueToStorage(userId);
            setFirestoreOnline(false);
            setFirestoreStatusText(res.statusText);
          }
        } finally {
          isFlushingCloudRef.current = false;
        }
      }, 500);
    },
    [syncPendingQueueToStorage],
  );

  const persistStateImmediately = useCallback(
    async (
      nextState: AppState,
      forceFull: boolean | { fullValves?: boolean; fullBasals?: boolean } = false,
    ) => {
      const userId = activeUserRef.current?.id || 'default';
      lastLocalEditAtRef.current = Date.now();
      pendingLocalSaveRef.current = true;
      syncPendingQueueToStorage(userId);

      try {
        localStorage.setItem(getStateStorageKey(userId), JSON.stringify(nextState));
      } catch {
        // Ignore storage quota errors
      }

      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }

      const forceValves = typeof forceFull === 'boolean' ? forceFull : Boolean(forceFull.fullValves);
      const forceBasals = typeof forceFull === 'boolean' ? forceFull : Boolean(forceFull.fullBasals);

      const attemptEditTs = lastLocalEditAtRef.current;
      const useFullValves = forceValves || fullValveSyncPendingRef.current;
      const dirtyValves = useFullValves ? undefined : Array.from(dirtyValveIdsRef.current);

      const useFullBasals = forceBasals || fullBasalSyncPendingRef.current;
      const dirtyBasals = useFullBasals ? undefined : Array.from(dirtyBasalIdsRef.current);

      let stateToSave = nextState;
      if ((useFullValves || useFullBasals) && hasConfiguredFirebaseKey()) {
        try {
          const remoteRes = await Promise.race([
            reloadStateFromFirestore(userId),
            new Promise<{ exists: false }>((resolve) =>
              setTimeout(() => resolve({ exists: false }), 4000),
            ),
          ]);
          if (remoteRes.exists && 'data' in remoteRes && remoteRes.data) {
            stateToSave = buildMergedState(nextState, remoteRes.data, true);
          }
        } catch {
          // Proceed with local state if remote pre-check fails
        }
      }

      isFlushingCloudRef.current = true;
      let res: Awaited<ReturnType<typeof saveStateToFirestore>>;
      try {
        res = await saveStateToFirestore(stateToSave, dirtyValves, userId, dirtyBasals);
      } finally {
        isFlushingCloudRef.current = false;
      }
      pendingLocalSaveRef.current = false;

      if ((activeUserRef.current?.id || 'default') !== userId) {
        return res;
      }

      if (res.ok && !res.queued) {
        if (lastLocalEditAtRef.current === attemptEditTs) {
          fullValveSyncPendingRef.current = false;
          dirtyValveIdsRef.current.clear();
          fullBasalSyncPendingRef.current = false;
          dirtyBasalIdsRef.current.clear();
          syncPendingQueueToStorage(userId);
        }
        setFirestoreOnline(true);
        setFirestoreStatusText(res.statusText);
      } else if (res.statusText !== 'Modo Local') {
        syncPendingQueueToStorage(userId);
        setFirestoreOnline(false);
        setFirestoreStatusText(res.statusText);
      }
      return res;
    },
    // buildMergedState is declared right below and stable in runtime via refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [syncPendingQueueToStorage],
  );

  const buildMergedState = useCallback(
    (prev: AppState, remote: Partial<AppState>, force = false): AppState => {
      const recentlyEdited =
        !force &&
        (pendingLocalSaveRef.current || Date.now() - lastLocalEditAtRef.current < 2500);
      const protectedIds = new Set<string>(dirtyValveIdsRef.current);
      if (recentlyEdited) {
        const currValve = prev.valves[currentValveIndexRef.current];
        if (currValve) protectedIds.add(currValve.id);
      }

      const { valves, deletedValveIds } = mergeRemoteAndLocalValves(
        prev.valves,
        remote,
        prev.deletedValveIds || [],
        protectedIds,
      );

      const legacyModSet = new Set(LEGACY_NON_EXISTENT_MODULES);
      const cleanedValves = valves.map((v) =>
        legacyModSet.has(normalizeModuleNumber(v.modulo)) ? { ...v, modulo: '1' } : v,
      );

      const rawWeekly = remote.weeklyModuleData
        ? normalizeWeeklyModuleData(remote.weeklyModuleData)
        : prev.weeklyModuleData;
      const rawWeeklyTurno = remote.weeklyTurnoData
        ? { ...(prev.weeklyTurnoData || {}), ...normalizeWeeklyTurnoData(remote.weeklyTurnoData) }
        : prev.weeklyTurnoData || {};
      const weeklyDates = recentlyEdited
        ? prev.weeklyDates
        : remote.weeklyDates
          ? { ...prev.weeklyDates, ...normalizeWeeklyDates(remote.weeklyDates) }
          : prev.weeklyDates;
      const activeWeek = recentlyEdited
        ? prev.activeWeek
        : remote.activeWeek
          ? normalizeWeekKey(remote.activeWeek)
          : prev.activeWeek;
      const fechaEvaluacion = recentlyEdited
        ? prev.fechaEvaluacion
        : remote.fechaEvaluacion || weeklyDates[activeWeek] || prev.fechaEvaluacion;
      const fechaAnterior = recentlyEdited
        ? prev.fechaAnterior
        : remote.fechaAnterior || prev.fechaAnterior;
      const growthRateBasis = recentlyEdited
        ? prev.growthRateBasis
        : remote.growthRateBasis || prev.growthRateBasis;
      const kpis = remote.kpis && remote.kpis.length > 0 ? remote.kpis : prev.kpis;

      const rawMergedFundo = (remote.fundo || prev.fundo || '').trim();
      const mergedFundo =
        !rawMergedFundo || /^(fundo\s+)?don\s+luis(\s*-\s*pisco)?$/i.test(rawMergedFundo)
          ? 'San Antonio'
          : rawMergedFundo;
      const mergedPlantHistory = mergeWeeklyPlantHistory(
        prev.weeklyPlantHistory,
        remote.weeklyPlantHistory,
      );

      const prunedMerged = pruneModulesFromHistory(
        rawWeekly,
        rawWeeklyTurno,
        mergedPlantHistory,
        LEGACY_NON_EXISTENT_MODULES,
      );

      const {
        updatedWeeklyData,
        updatedWeeklyTurnoData,
        updatedWeeklyPlantHistory,
        updatedKpis,
      } = calculateMetricsAndWeeklyUpdate(
        cleanedValves,
        prunedMerged.weeklyModuleData,
        activeWeek,
        kpis,
        fechaEvaluacion,
        fechaAnterior,
        growthRateBasis,
        prunedMerged.weeklyTurnoData,
        masterCatalogRef.current,
        prunedMerged.weeklyPlantHistory,
        mergedFundo,
      );

      const safeIdx =
        currentValveIndexRef.current >= 0 && currentValveIndexRef.current < cleanedValves.length
          ? currentValveIndexRef.current
          : 0;
      const activeValve = cleanedValves[safeIdx] || cleanedValves[0];
      if (
        activeValve &&
        remote.variedad &&
        remote.variedad.trim() &&
        normalizeVarietyOption(remote.variedad) !== VARIETY_OPTIONS[0] &&
        activeValve.variedad === VARIETY_OPTIONS[0] &&
        (!remote.valvula || normalizeValveNumber(remote.valvula) === activeValve.nombre)
      ) {
        activeValve.variedad = normalizeVarietyOption(remote.variedad);
      }

      const protectedBasalIds = new Set<string>(dirtyBasalIdsRef.current);
      if (recentlyEdited) {
        const currBasal = (prev.seguimientoBasales || [])[currentBasalIndexRef.current];
        if (currBasal) protectedBasalIds.add(currBasal.id);
      }
      const { seguimientoBasales: mergedBasales, deletedBasalesIds } = mergeRemoteAndLocalBasales(
        prev.seguimientoBasales || [],
        remote,
        prev.deletedBasalesIds || [],
        protectedBasalIds,
      );

      return {
        ...prev,
        companyTitle: remote.companyTitle || prev.companyTitle,
        reportTitle: remote.reportTitle || prev.reportTitle,
        fundo: mergedFundo,
        modulo: activeValve ? activeValve.modulo : normalizeModuleNumber(remote.modulo || prev.modulo),
        turno: activeValve
          ? activeValve.turno !== undefined
            ? activeValve.turno
            : resolveValveTurno(activeValve, masterCatalogRef.current)
          : normalizeTurnoNumber(remote.turno ?? prev.turno),
        valvula: activeValve ? activeValve.nombre : normalizeValveNumber(remote.valvula || prev.valvula),
        variedad: activeValve
          ? normalizeVarietyOption(activeValve.variedad)
          : normalizeVarietyOption(remote.variedad || prev.variedad),
        semana: remote.semana ? normalizeWeekKey(remote.semana) : prev.semana,
        fechaEvaluacion,
        fechaAnterior,
        growthRateBasis,
        weeklyDates,
        evaluador: remote.evaluador || prev.evaluador,
        notes: remote.notes !== undefined ? remote.notes : prev.notes,
        valves: cleanedValves,
        deletedValveIds,
        seguimientoBasales: mergedBasales,
        deletedBasalesIds,
        weeklyModuleData: updatedWeeklyData,
        weeklyTurnoData: updatedWeeklyTurnoData,
        weeklyPlantHistory: updatedWeeklyPlantHistory,
        activeWeek,
        kpis: updatedKpis,
        columns:
          remote.columns && remote.columns.length > 0
            ? ensureRequiredColumns(remote.columns)
            : ensureRequiredColumns(prev.columns),
        titleTable: remote.titleTable || prev.titleTable,
        titleCharts: remote.titleCharts || prev.titleCharts,
        titleGrowthSummary: remote.titleGrowthSummary || prev.titleGrowthSummary,
        titleKpis: remote.titleKpis || prev.titleKpis,
        titleAgronomia: remote.titleAgronomia || prev.titleAgronomia,
        checklist:
          remote.checklist && remote.checklist.length > 0 ? remote.checklist : prev.checklist,
        customSections: remote.customSections || prev.customSections,
      };
    },
    [mergeRemoteAndLocalValves, mergeRemoteAndLocalBasales],
  );

  const applyRemoteState = useCallback(
    (remote: Partial<AppState>, force = false) => {
      if (!remote) return;
      const userId = activeUserRef.current?.id || 'default';
      const remoteCheck = pruneModulesFromHistory(
        normalizeWeeklyModuleData(remote.weeklyModuleData || {}),
        normalizeWeeklyTurnoData(remote.weeklyTurnoData || {}),
        remote.weeklyPlantHistory || {},
        LEGACY_NON_EXISTENT_MODULES,
      );
      const legacyModSet = new Set(LEGACY_NON_EXISTENT_MODULES);
      const remoteHasLegacyValves =
        (remote.valves || []).some((v) => v && legacyModSet.has(normalizeModuleNumber(v.modulo))) ||
        Object.values(remote.valvesById || {}).some(
          (v) => v && legacyModSet.has(normalizeModuleNumber(v.modulo)),
        );
      const remoteBasalesArrIds = new Set(
        (remote.seguimientoBasales || []).map((b) => b?.id).filter(Boolean),
      );
      const remoteDeletedBasales = new Set(remote.deletedBasalesIds || []);
      const needsBasalesArrayHeal = Object.values(remote.basalesById || {}).some(
        (b) => b && b.id && !remoteDeletedBasales.has(b.id) && !remoteBasalesArrIds.has(b.id) && hasBasalEntryInputData(b),
      );
      const remoteValvesArrIds = new Set(
        (remote.valves || []).map((v) => v?.id).filter(Boolean),
      );
      const remoteDeletedValves = new Set(remote.deletedValveIds || []);
      const needsValvesArrayHeal = Object.values(remote.valvesById || {}).some(
        (v) => v && v.id && !remoteDeletedValves.has(v.id) && !remoteValvesArrIds.has(v.id) && hasValveInputData(v),
      );
      const prevSelectedValveId = latestStateRef.current.valves[currentValveIndexRef.current]?.id;
      const prevSelectedBasalId = (latestStateRef.current.seguimientoBasales || [])[
        currentBasalIndexRef.current
      ]?.id;

      setAppState((prev) => {
        let merged = buildMergedState(prev, remote, force);
        const shouldAutoPositionForEvaluator =
          !isAdminRef.current &&
          force &&
          autoPositionedUserRef.current !== userId;

        let targetValveIdx = prevSelectedValveId
          ? merged.valves.findIndex((v) => v.id === prevSelectedValveId)
          : -1;
        let targetBasalIdx = prevSelectedBasalId
          ? (merged.seguimientoBasales || []).findIndex((b) => b.id === prevSelectedBasalId)
          : -1;

        if (shouldAutoPositionForEvaluator) {
          autoPositionedUserRef.current = userId;
          const nowMs = Date.now();
          let openValveIdx = findPreferredOpenValveIndex(merged.valves);
          if (openValveIdx === -1) {
            const blankValve = createNextBlankValve(
              merged.valves,
              masterCatalogRef.current,
              userId,
              merged.fundo,
              merged.evaluador || activeUserRef.current?.name || '',
              nowMs,
            );
            merged = {
              ...merged,
              valves: [...merged.valves, blankValve],
            };
            openValveIdx = merged.valves.length - 1;
          }
          targetValveIdx = openValveIdx;
          const openValve = merged.valves[openValveIdx];
          if (openValve) {
            merged = {
              ...merged,
              modulo: openValve.modulo,
              turno:
                openValve.turno !== undefined
                  ? openValve.turno
                  : resolveValveTurno(openValve, masterCatalogRef.current),
              valvula: openValve.nombre,
              variedad: normalizeVarietyOption(openValve.variedad),
            };
          }

          const currentBasales = merged.seguimientoBasales || [];
          let openBasalIdx = findPreferredOpenBasalIndex(currentBasales);
          if (openBasalIdx === -1) {
            const blankBasal = createNextBlankBasal(
              currentBasales,
              masterCatalogRef.current,
              userId,
              merged.fundo,
              merged.evaluador || activeUserRef.current?.name || '',
              nowMs,
            );
            const nextBasales = [...currentBasales, blankBasal];
            merged = {
              ...merged,
              seguimientoBasales: nextBasales,
            };
            openBasalIdx = nextBasales.length - 1;
          }
          targetBasalIdx = openBasalIdx;
        }

        if (targetValveIdx !== -1 && targetValveIdx !== currentValveIndexRef.current) {
          currentValveIndexRef.current = targetValveIdx;
          const nextVIdx = targetValveIdx;
          queueMicrotask(() => setCurrentValveIndex(nextVIdx));
        }
        if (targetBasalIdx !== -1 && targetBasalIdx !== currentBasalIndexRef.current) {
          currentBasalIndexRef.current = targetBasalIdx;
          const nextBIdx = targetBasalIdx;
          queueMicrotask(() => setCurrentBasalIndex(nextBIdx));
        }

        try {
          localStorage.setItem(getStateStorageKey(userId), JSON.stringify(merged));
        } catch {
          // ignore
        }
        if ((remoteCheck.changed || remoteHasLegacyValves) && !prunedLegacyRemoteRef.current) {
          prunedLegacyRemoteRef.current = true;
          setTimeout(() => {
            void saveStateToFirestore(merged, undefined, userId, undefined);
          }, 300);
        } else if (
          (needsValvesArrayHeal && !healedValvesRemoteRef.current) ||
          (needsBasalesArrayHeal && !healedBasalesRemoteRef.current)
        ) {
          const healValves = needsValvesArrayHeal && !healedValvesRemoteRef.current;
          const healBasales = needsBasalesArrayHeal && !healedBasalesRemoteRef.current;
          if (healValves) healedValvesRemoteRef.current = true;
          if (healBasales) healedBasalesRemoteRef.current = true;
          setTimeout(() => {
            void saveStateToFirestore(
              merged,
              healValves ? undefined : [],
              userId,
              healBasales ? undefined : [],
            );
          }, 400);
        }
        return merged;
      });
    },
    [buildMergedState],
  );

  const refreshCloudSummaries = useCallback(async () => {
    setIsLoadingSummaries(true);
    try {
      const workspaces = await fetchAllEvaluatorsWorkspaces();
      const summaries: CloudWorkspaceSummary[] = workspaces.map(({ user, state }) => {
        const rawMap = new Map<string, ValveData>();
        (state.valves || []).forEach((v) => {
          if (v && v.id) rawMap.set(v.id, v);
        });
        Object.entries(state.valvesById || {}).forEach(([id, v]) => {
          if (!v) return;
          const prevV = rawMap.get(id);
          if (!prevV || (v.updatedAt || 0) >= (prevV.updatedAt || 0)) {
            rawMap.set(id, v);
          }
        });
        const normalized = normalizeValvesList(Array.from(rawMap.values()), masterCatalogRef.current);
        const withData = filterValvesWithInputData(normalized);
        const plantsCount = withData.reduce((acc, item) => acc + item.plants.length, 0);
        const basalDeleted = new Set(state.deletedBasalesIds || []);
        const rawBasalMap = new Map<string, BasalTrackingEntry>();
        (state.seguimientoBasales || []).forEach((b) => {
          if (b && b.id && !basalDeleted.has(b.id)) rawBasalMap.set(b.id, b);
        });
        Object.entries(state.basalesById || {}).forEach(([id, b]) => {
          if (!b || basalDeleted.has(id)) return;
          const prevB = rawBasalMap.get(id);
          if (!prevB || (b.updatedAt || 0) >= (prevB.updatedAt || 0)) {
            rawBasalMap.set(id, b);
          }
        });
        const basalesCount = normalizeBasalesList(
          Array.from(rawBasalMap.values()),
          masterCatalogRef.current,
        ).filter(hasBasalEntryInputData).length;
        const lastSub = withData
          .map((item) => item.valve.submittedAt || '')
          .filter(Boolean)
          .sort()
          .pop();
        return {
          userId: user.id,
          docId: getEvaluationDocId(user.id),
          userName: user.name,
          valvesWithDataCount: withData.length,
          plantsWithDataCount: plantsCount,
          basalesWithDataCount: basalesCount,
          lastSubmittedAt: lastSub,
        };
      });
      summaries.sort((a, b) => a.userName.localeCompare(b.userName));
      setWorkspaceSummaries(summaries);
    } finally {
      setIsLoadingSummaries(false);
    }
  }, []);

  // Startup: initialize Firestore, load evaluator list, workspace summaries, and historical weeks once
  useEffect(() => {
    const init = initFirestoreClient();
    setFirestoreOnline(init.online);
    setFirestoreStatusText(init.statusText);

    setIsLoadingUsers(true);
    void fetchRegisteredEvaluators().then((list) => {
      setRegisteredUsers(list);
      setIsLoadingUsers(false);
    });
    if (init.db) {
      if (isAdmin) {
        void refreshCloudSummaries();
      }
      void loadHistoricalWeeksFromFirestore(
        masterCatalogRef.current,
        latestStateRef.current.fundo,
      ).then((hist) => {
        if (Object.keys(hist).length > 0) {
          setAppState((prev) => {
            const mergedHistory = mergeWeeklyPlantHistory(hist, prev.weeklyPlantHistory);
            const {
              updatedWeeklyData,
              updatedWeeklyTurnoData,
              updatedWeeklyPlantHistory,
              updatedKpis,
            } = calculateMetricsAndWeeklyUpdate(
              prev.valves,
              prev.weeklyModuleData,
              prev.activeWeek,
              prev.kpis,
              prev.fechaEvaluacion,
              prev.fechaAnterior,
              prev.growthRateBasis,
              prev.weeklyTurnoData || {},
              masterCatalogRef.current,
              mergedHistory,
              prev.fundo,
            );
            return {
              ...prev,
              weeklyModuleData: updatedWeeklyData,
              weeklyTurnoData: updatedWeeklyTurnoData,
              weeklyPlantHistory: updatedWeeklyPlantHistory,
              kpis: updatedKpis,
            };
          });
        }
      });
    }
  }, [refreshCloudSummaries]);

  const hasPendingCloudWrites = useCallback(
    () =>
      Boolean(
        saveTimeoutRef.current ||
          dirtyValveIdsRef.current.size > 0 ||
          dirtyBasalIdsRef.current.size > 0 ||
          fullValveSyncPendingRef.current ||
          fullBasalSyncPendingRef.current,
      ),
    [],
  );

  const retryPendingCloudSync = useCallback(async () => {
    if (!activeUserRef.current || isFlushingCloudRef.current) return;
    if (
      dirtyValveIdsRef.current.size === 0 &&
      dirtyBasalIdsRef.current.size === 0 &&
      !fullValveSyncPendingRef.current &&
      !fullBasalSyncPendingRef.current
    ) {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    setIsRetryingPendingSync(true);
    try {
      await persistStateImmediately(latestStateRef.current, false);
    } finally {
      setIsRetryingPendingSync(false);
    }
  }, [persistStateImmediately]);

  // Subscribe to active user's document, immediately pull latest server/REST copy, flush pending edits, and auto-retry on reconnect
  useEffect(() => {
    const init = initFirestoreClient();
    const userId = activeUser?.id;
    let cancelled = false;

    if (userId && init.db) {
      setFirestoreStatusText('Cargando datos de la nube...');
      void reloadStateFromFirestore(userId).then((res) => {
        if (cancelled || activeUserRef.current?.id !== userId) return;
        if (res.exists && res.data) {
          applyRemoteState(res.data, true);
          if (
            dirtyValveIdsRef.current.size > 0 ||
            dirtyBasalIdsRef.current.size > 0 ||
            fullValveSyncPendingRef.current ||
            fullBasalSyncPendingRef.current
          ) {
            void retryPendingCloudSync();
          } else {
            setFirestoreOnline(true);
            setFirestoreStatusText('Sincronizado');
          }
        } else if (res.error) {
          setFirestoreOnline(false);
          setFirestoreStatusText('Error al cargar nube');
          notify(`No se pudo cargar datos de ${activeUser?.name || userId}: ${res.error}`);
        }
      });
    }

    const unsubscribe = userId
      ? subscribeToEvaluationDoc(
          (data) => {
            if (!cancelled) applyRemoteState(data);
          },
          () => {
            if (!cancelled) {
              void saveStateToFirestore(latestStateRef.current, undefined, userId, undefined);
            }
          },
          (online, text) => {
            if (!cancelled) {
              const hasLocalUnsynced =
                dirtyValveIdsRef.current.size > 0 ||
                dirtyBasalIdsRef.current.size > 0 ||
                fullValveSyncPendingRef.current ||
                fullBasalSyncPendingRef.current;
              setFirestoreOnline(online && !hasLocalUnsynced);
              setFirestoreStatusText(
                hasLocalUnsynced && online ? 'Subiendo cambios pendientes...' : text,
              );
            }
          },
          userId,
        )
      : null;

    const flushOnLeave = () => {
      if (activeUserRef.current && hasPendingCloudWrites()) {
        void persistStateImmediately(latestStateRef.current);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushOnLeave();
      } else if (document.visibilityState === 'visible') {
        void retryPendingCloudSync();
      }
    };
    const handleOnline = () => {
      void retryPendingCloudSync();
    };
    const retryInterval = setInterval(() => {
      void retryPendingCloudSync();
    }, 20000);

    window.addEventListener('pagehide', flushOnLeave);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      clearInterval(retryInterval);
      window.removeEventListener('pagehide', flushOnLeave);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (unsubscribe) unsubscribe();
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, [
    activeUser?.id,
    activeUser?.name,
    applyRemoteState,
    hasPendingCloudWrites,
    notify,
    persistStateImmediately,
    retryPendingCloudSync,
  ]);

  const updateStateAndPersist = useCallback(
    (updater: (prev: AppState) => AppState, recalculate = false) => {
      setAppState((prev) => {
        let next = updater(prev);
        if (recalculate) {
          const {
            updatedWeeklyData,
            updatedWeeklyTurnoData,
            updatedWeeklyPlantHistory,
            updatedKpis,
          } = calculateMetricsAndWeeklyUpdate(
            next.valves,
            next.weeklyModuleData,
            next.activeWeek,
            next.kpis,
            next.fechaEvaluacion,
            next.fechaAnterior,
            next.growthRateBasis,
            next.weeklyTurnoData || {},
            masterCatalogRef.current,
            next.weeklyPlantHistory || {},
            next.fundo,
          );
          next = {
            ...next,
            weeklyModuleData: updatedWeeklyData,
            weeklyTurnoData: updatedWeeklyTurnoData,
            weeklyPlantHistory: updatedWeeklyPlantHistory,
            kpis: updatedKpis,
          };
        }
        persistState(next);
        return next;
      });
    },
    [persistState],
  );

  const sortedWeeks = useMemo(
    () => getSortedWeekKeys(appState.weeklyModuleData),
    [appState.weeklyModuleData],
  );

  const lookupAutoCatalog = useCallback(
    (modulo: string, valvula: string) => getAutoCatalogMatch(masterCatalog, modulo, valvula),
    [masterCatalog],
  );

  const handleToggleEditMode = () => {
    setIsEditMode((prev) => {
      const next = !prev;
      if (!next) {
        persistState(latestStateRef.current);
      }
      return next;
    });
  };

  const handleAddNewValve = () => {
    const nextNum = appState.valves.length + 1;
    const formattedNum = nextNum < 10 ? `0${nextNum}` : `${nextNum}`;
    const activeValve = appState.valves[currentValveIndex];
    setDialogRequest({
      mode: 'prompt-valve',
      title: 'Agregar Nueva Válvula',
      defaultValue: formattedNum,
      defaultModule: activeValve?.modulo || '1',
      defaultVariety: normalizeVarietyOption(activeValve?.variedad),
      defaultTurno: activeValve?.turno || '1',
      onConfirm: ({ primary, secondary, tertiary, quaternary }) => {
        const valveName = primary.trim();
        if (!valveName) return;
        const modName = (secondary || '').replace(/\D+/g, '').trim() || '1';
        const match = getAutoCatalogMatch(masterCatalog, modName, valveName);
        const variedad = normalizeVarietyOption(tertiary || match?.variedad);
        const turno =
          (quaternary || '').replace(/\D+/g, '').trim() ||
          (match?.turno ? normalizeTurnoNumber(match.turno) : '1');

        const userTag = activeUserRef.current?.id || 'def';
        const newValve: ValveData = {
          id: `V-${userTag}-${formattedNum}-${Date.now()}`,
          nombre: valveName,
          modulo: modName,
          turno,
          fundo: latestStateRef.current.fundo || 'San Antonio',
          variedad,
          evaluador: latestStateRef.current.evaluador,
          updatedAt: Date.now(),
          plantas: [createZeroPlant(1), createZeroPlant(2), createZeroPlant(3)],
        };
        dirtyValveIdsRef.current.add(newValve.id);

        const nextIdx = latestStateRef.current.valves.length;
        updateStateAndPersist(
          (prev) => ({
            ...prev,
            modulo: modName,
            turno,
            valvula: valveName,
            variedad,
            valves: [...prev.valves, newValve],
          }),
          true,
        );
        currentValveIndexRef.current = nextIdx;
        setCurrentValveIndex(nextIdx);
        if (match?.variedad && variedad === match.variedad) {
          notify(
            `Variedad y turno asignados por Catálogo Maestro: ${match.variedad} (Turno ${turno})`,
          );
        }
      },
    });
  };

  const handleSelectValve = (idx: number) => {
    setCurrentValveIndex(idx);
    const v = appState.valves[idx];
    if (v) {
      setAppState((prev) => ({
        ...prev,
        modulo: v.modulo,
        turno: v.turno !== undefined ? v.turno : resolveValveTurno(v, masterCatalog),
        valvula: v.nombre,
        variedad: v.variedad,
      }));
    }
  };

  const handleUpdateValveMeta = (
    vIdx: number,
    field: 'modulo' | 'turno' | 'nombre' | 'variedad',
    value: string,
  ) => {
    const targetValve = latestStateRef.current.valves[vIdx];
    if (targetValve) dirtyValveIdsRef.current.add(targetValve.id);
    const now = Date.now();
    updateStateAndPersist((prev) => {
      const oldMod = prev.valves[vIdx]?.modulo;
      const valves = prev.valves.map((v, idx) =>
        idx === vIdx ? { ...v, [field]: value, updatedAt: now } : v,
      );
      let nextWeeklyModuleData = prev.weeklyModuleData;
      let nextWeeklyTurnoData = prev.weeklyTurnoData || {};
      if (field === 'modulo' && oldMod && oldMod !== value) {
        const cleaned = cleanupOrphanedModuleInActiveWeek(
          nextWeeklyModuleData,
          nextWeeklyTurnoData,
          prev.activeWeek,
          oldMod,
          valves,
        );
        nextWeeklyModuleData = cleaned.weeklyModuleData;
        nextWeeklyTurnoData = cleaned.weeklyTurnoData;
      }
      if (vIdx !== currentValveIndex) {
        return {
          ...prev,
          valves,
          weeklyModuleData: nextWeeklyModuleData,
          weeklyTurnoData: nextWeeklyTurnoData,
        };
      }
      const headerPatch: Partial<AppState> = {};
      if (field === 'modulo') headerPatch.modulo = value;
      else if (field === 'turno') headerPatch.turno = value;
      else if (field === 'nombre') headerPatch.valvula = value;
      else if (field === 'variedad') headerPatch.variedad = value;
      return {
        ...prev,
        ...headerPatch,
        valves,
        weeklyModuleData: nextWeeklyModuleData,
        weeklyTurnoData: nextWeeklyTurnoData,
      };
    }, true);
  };

  const handleUpdateHeaderField = (
    field:
      | 'companyTitle'
      | 'reportTitle'
      | 'fundo'
      | 'modulo'
      | 'turno'
      | 'valvula'
      | 'variedad'
      | 'semana'
      | 'evaluador',
    value: string,
  ) => {
    const syncsValve =
      field === 'modulo' ||
      field === 'turno' ||
      field === 'valvula' ||
      field === 'variedad' ||
      field === 'evaluador' ||
      field === 'fundo';
    if (syncsValve) {
      const targetValve = latestStateRef.current.valves[currentValveIndex];
      if (targetValve) dirtyValveIdsRef.current.add(targetValve.id);
    }
    const now = Date.now();

    updateStateAndPersist((prev) => {
      if (!syncsValve) {
        return { ...prev, [field]: value };
      }
      const oldMod = prev.valves[currentValveIndex]?.modulo;
      const valveField: 'modulo' | 'turno' | 'nombre' | 'variedad' | 'evaluador' | 'fundo' =
        field === 'valvula' ? 'nombre' : field;
      const valves = prev.valves.map((v, idx) =>
        idx === currentValveIndex ? { ...v, [valveField]: value, updatedAt: now } : v,
      );
      let nextWeeklyModuleData = prev.weeklyModuleData;
      let nextWeeklyTurnoData = prev.weeklyTurnoData || {};
      if (field === 'modulo' && oldMod && oldMod !== value) {
        const cleaned = cleanupOrphanedModuleInActiveWeek(
          nextWeeklyModuleData,
          nextWeeklyTurnoData,
          prev.activeWeek,
          oldMod,
          valves,
        );
        nextWeeklyModuleData = cleaned.weeklyModuleData;
        nextWeeklyTurnoData = cleaned.weeklyTurnoData;
      }
      return {
        ...prev,
        [field]: value,
        valves,
        weeklyModuleData: nextWeeklyModuleData,
        weeklyTurnoData: nextWeeklyTurnoData,
      };
    }, field === 'modulo' || field === 'turno' || field === 'valvula' || field === 'variedad');
  };

  const handleDeleteValve = (idx: number) => {
    if (appState.valves.length <= 1) {
      notify('Debe mantenerse al menos una válvula registrada.');
      return;
    }
    const target = appState.valves[idx];
    if (!target) return;
    setDialogRequest({
      mode: 'confirm',
      title: 'Eliminar Válvula',
      message: `¿Estás seguro de eliminar Válvula ${target.nombre}?`,
      onConfirm: () => {
        fullValveSyncPendingRef.current = true;
        dirtyValveIdsRef.current.delete(target.id);
        const nextIdx =
          currentValveIndex >= appState.valves.length - 1
            ? Math.max(0, appState.valves.length - 2)
            : currentValveIndex;
        updateStateAndPersist((prev) => {
          const nextValves = prev.valves.filter((_, i) => i !== idx);
          const nextActive = nextValves[nextIdx] || nextValves[0];
          const deletedValveIds = Array.from(
            new Set([...(prev.deletedValveIds || []), target.id]),
          );
          return {
            ...prev,
            modulo: nextActive ? nextActive.modulo : prev.modulo,
            turno: nextActive ? resolveValveTurno(nextActive, masterCatalog) : prev.turno,
            valvula: nextActive ? nextActive.nombre : prev.valvula,
            variedad: nextActive ? nextActive.variedad : prev.variedad,
            valves: nextValves,
            deletedValveIds,
          };
        }, true);
        setCurrentValveIndex(nextIdx);
      },
    });
  };

  const handleRemoveHistoryModule = (moduloToRemove: string) => {
    const normMod = normalizeModuleNumber(moduloToRemove);
    setDialogRequest({
      mode: 'confirm',
      title: `Eliminar Módulo ${normMod} del Historial`,
      message: `¿Deseas eliminar el Módulo ${normMod} de los gráficos e historial semanal? (Si alguna válvula activa aún tiene este módulo, se cambiará a Módulo 1).`,
      onConfirm: async () => {
        const prev = latestStateRef.current;
        const pruned = pruneModulesFromHistory(
          prev.weeklyModuleData,
          prev.weeklyTurnoData || {},
          prev.weeklyPlantHistory || {},
          [normMod],
        );
        const nextValves = prev.valves.map((v) =>
          normalizeModuleNumber(v.modulo) === normMod ? { ...v, modulo: '1', updatedAt: Date.now() } : v,
        );
        const {
          updatedWeeklyData,
          updatedWeeklyTurnoData,
          updatedWeeklyPlantHistory,
          updatedKpis,
        } = calculateMetricsAndWeeklyUpdate(
          nextValves,
          pruned.weeklyModuleData,
          prev.activeWeek,
          prev.kpis,
          prev.fechaEvaluacion,
          prev.fechaAnterior,
          prev.growthRateBasis,
          pruned.weeklyTurnoData,
          masterCatalogRef.current,
          pruned.weeklyPlantHistory,
          prev.fundo,
        );
        const nextState: AppState = {
          ...prev,
          modulo: normalizeModuleNumber(prev.modulo) === normMod ? '1' : prev.modulo,
          valves: nextValves,
          weeklyModuleData: updatedWeeklyData,
          weeklyTurnoData: updatedWeeklyTurnoData,
          weeklyPlantHistory: updatedWeeklyPlantHistory,
          kpis: updatedKpis,
        };
        setAppState(nextState);
        await persistStateImmediately(nextState, { fullValves: true });
        notify(`Módulo ${normMod} eliminado del historial y gráficos.`);
      },
    });
  };

  const handleAddPlantToCurrentValve = () => {
    const targetValve = latestStateRef.current.valves[currentValveIndex];
    if (targetValve) dirtyValveIdsRef.current.add(targetValve.id);
    const now = Date.now();
    updateStateAndPersist((prev) => {
      const valves = prev.valves.map((v, idx) => {
        if (idx !== currentValveIndex) return v;
        const nextPNum = v.plantas.length + 1;
        return { ...v, updatedAt: now, plantas: [...v.plantas, createZeroPlant(nextPNum)] };
      });
      return { ...prev, valves };
    }, true);
  };

  const handleResetCurrentValveToZero = () => {
    const target = appState.valves[currentValveIndex];
    if (!target) return;
    setDialogRequest({
      mode: 'confirm',
      title: 'Vaciar Ficha de Válvula',
      message: `¿Deseas dejar vacíos todos los espacios de parámetros, brotes y longitudes de la Válvula ${target.nombre}?`,
      onConfirm: () => {
        dirtyValveIdsRef.current.add(target.id);
        const now = Date.now();
        updateStateAndPersist((prev) => {
          const valves = prev.valves.map((v, idx) => {
            if (idx !== currentValveIndex) return v;
            const zeroPlants = v.plantas.map((p, pIdx) => ({
              ...createZeroPlant(pIdx + 1),
              id: p.id,
              nombre: p.nombre,
            }));
            const { submittedAt: _removed, ...rest } = v;
            void _removed;
            return { ...rest, updatedAt: now, plantas: zeroPlants };
          });
          return { ...prev, valves };
        }, true);
        notify(`Válvula ${target.nombre} reiniciada con todos los espacios vacíos.`);
      },
    });
  };

  const handleSubmitAndNextValve = async () => {
    if (isSubmittingValve) return;
    const prev = latestStateRef.current;
    const safeIdx =
      currentValveIndex >= 0 && currentValveIndex < prev.valves.length ? currentValveIndex : 0;
    const currValve = prev.valves[safeIdx];
    if (!currValve) return;

    setIsSubmittingValve(true);
    try {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const userTag = activeUserRef.current?.id || 'def';
      const updatedExistingValves = prev.valves.map((v, idx) =>
        idx === safeIdx
          ? {
              ...v,
              evaluador: prev.evaluador || activeUserRef.current?.name || v.evaluador,
              fundo: prev.fundo || v.fundo,
              fechaEvaluacion: prev.fechaEvaluacion,
              fechaAnterior: prev.fechaAnterior,
              submittedAt: nowIso,
              updatedAt: nowMs,
            }
          : v,
      );

      const maxNum = updatedExistingValves.reduce((max, v) => {
        const n = parseInt(normalizeValveNumber(v.nombre), 10);
        return !Number.isNaN(n) && n > max ? n : max;
      }, 0);
      const currNum = parseInt(normalizeValveNumber(currValve.nombre), 10);
      const nextNum = Math.max(maxNum, Number.isNaN(currNum) ? 0 : currNum) + 1;
      const nextValveNum = nextNum < 10 ? `0${nextNum}` : `${nextNum}`;

      const nextMod = currValve.modulo || '1';
      const catalogMatch = getAutoCatalogMatch(masterCatalogRef.current, nextMod, nextValveNum);
      const nextTurno = catalogMatch?.turno
        ? normalizeTurnoNumber(catalogMatch.turno)
        : currValve.turno !== undefined
          ? currValve.turno
          : resolveValveTurno(currValve, masterCatalogRef.current);
      const nextVariedad = normalizeVarietyOption(catalogMatch?.variedad || currValve.variedad);

      const newValve: ValveData = {
        id: `V-${userTag}-${nextValveNum}-${nowMs}-${Math.floor(Math.random() * 1000)}`,
        nombre: nextValveNum,
        modulo: nextMod,
        turno: nextTurno,
        fundo: currValve.fundo || prev.fundo || 'San Antonio',
        variedad: nextVariedad,
        evaluador: prev.evaluador || activeUserRef.current?.name || '',
        updatedAt: nowMs,
        plantas: [createZeroPlant(1), createZeroPlant(2), createZeroPlant(3)],
      };

      dirtyValveIdsRef.current.add(currValve.id);

      const nextValves = [...updatedExistingValves, newValve];
      const nextIdx = nextValves.length - 1;

      const {
        updatedWeeklyData,
        updatedWeeklyTurnoData,
        updatedWeeklyPlantHistory,
        updatedKpis,
      } = calculateMetricsAndWeeklyUpdate(
        nextValves,
        prev.weeklyModuleData,
        prev.activeWeek,
        prev.kpis,
        prev.fechaEvaluacion,
        prev.fechaAnterior,
        prev.growthRateBasis,
        prev.weeklyTurnoData || {},
        masterCatalogRef.current,
        prev.weeklyPlantHistory || {},
        prev.fundo,
      );

      const nextState: AppState = {
        ...prev,
        modulo: nextMod,
        turno: nextTurno,
        valvula: nextValveNum,
        variedad: nextVariedad,
        valves: nextValves,
        weeklyModuleData: updatedWeeklyData,
        weeklyTurnoData: updatedWeeklyTurnoData,
        weeklyPlantHistory: updatedWeeklyPlantHistory,
        kpis: updatedKpis,
      };

      autoPositionedUserRef.current = userTag;
      latestStateRef.current = nextState;
      currentValveIndexRef.current = nextIdx;
      setAppState(nextState);
      setCurrentValveIndex(nextIdx);
      if (selectedModuleFilter !== 'ALL' && selectedModuleFilter !== nextMod) {
        setSelectedModuleFilter('ALL');
      }
      const res = await persistStateImmediately(nextState, false);

      if (res.ok && !res.queued) {
        const msg = `✓ Datos enviados a la nube: Válvula ${currValve.nombre} guardada. Ahora estás llenando la nueva Válvula ${nextValveNum} (espacios vacíos).`;
        setLastSubmissionNotice(msg);
        notify(msg);
      } else {
        const msg = `⏳ Guardado solo en tu celular (Válvula ${currValve.nombre}). ${res.statusText}. No borres el navegador; se subirá automático al mejorar la señal.`;
        setLastSubmissionNotice(msg);
        notify(msg);
      }

      document
        .getElementById('viewValveSection')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } finally {
      setIsSubmittingValve(false);
    }
  };

  const handleSelectBasalEntry = (idx: number) => {
    setCurrentBasalIndex(idx);
  };

  const handleFilterBasalesByModule = (mod: string) => {
    setSelectedBasalModuleFilter(mod);
    if (mod === 'ALL') return;
    const list = appState.seguimientoBasales || [];
    const idx = list.findIndex((b) => b.modulo === mod);
    if (idx !== -1) setCurrentBasalIndex(idx);
  };

  const handleAddNewBasalEntry = () => {
    const list = appState.seguimientoBasales || [];
    const safeIdx = currentBasalIndex >= 0 && currentBasalIndex < list.length ? currentBasalIndex : 0;
    const active = list[safeIdx];
    const nextNum = list.length + 1;
    const formattedNum = nextNum < 10 ? `0${nextNum}` : `${nextNum}`;
    setDialogRequest({
      mode: 'prompt-valve',
      title: 'Nuevo Seguimiento Basales',
      defaultValue: formattedNum,
      defaultModule: active?.modulo || '1',
      defaultVariety: normalizeVarietyOption(active?.variedad),
      defaultTurno: active?.turno || '1',
      onConfirm: ({ primary, secondary, tertiary, quaternary }) => {
        const valName = primary.trim();
        if (!valName) return;
        const modName = (secondary || '').replace(/\D+/g, '').trim() || '1';
        const match = getAutoCatalogMatch(masterCatalogRef.current, modName, valName);
        const variedad = normalizeVarietyOption(tertiary || match?.variedad);
        const turno =
          (quaternary || '').replace(/\D+/g, '').trim() ||
          (match?.turno ? normalizeTurnoNumber(match.turno) : '1');

        const userTag = activeUserRef.current?.id || 'def';
        const newEntry = createZeroBasalEntry(
          `B-${userTag}-${formattedNum}-${Date.now()}`,
          latestStateRef.current.fundo || DEFAULT_HEADER_METADATA.fundo,
          latestStateRef.current.evaluador || activeUserRef.current?.name || '',
          valName,
          modName,
          turno,
          variedad,
        );
        newEntry.updatedAt = Date.now();
        dirtyBasalIdsRef.current.add(newEntry.id);
        const nextIdx = list.length;
        updateStateAndPersist((prev) => ({
          ...prev,
          seguimientoBasales: [...(prev.seguimientoBasales || []), newEntry],
        }));
        setCurrentBasalIndex(nextIdx);
      },
    });
  };

  const handleDeleteBasalEntry = (idx: number) => {
    const list = appState.seguimientoBasales || [];
    if (list.length <= 1) {
      notify('Debe mantenerse al menos un registro de Seguimiento Basales.');
      return;
    }
    const target = list[idx];
    if (!target) return;
    setDialogRequest({
      mode: 'confirm',
      title: 'Eliminar Seguimiento Basales',
      message: `¿Estás seguro de eliminar el Seguimiento Basales de la Válvula ${target.valvula}?`,
      onConfirm: () => {
        fullBasalSyncPendingRef.current = true;
        dirtyBasalIdsRef.current.delete(target.id);
        const nextIdx =
          currentBasalIndex >= list.length - 1
            ? Math.max(0, list.length - 2)
            : currentBasalIndex;
        updateStateAndPersist((prev) => ({
          ...prev,
          seguimientoBasales: (prev.seguimientoBasales || []).filter((_, i) => i !== idx),
          deletedBasalesIds: Array.from(
            new Set([...(prev.deletedBasalesIds || []), target.id]),
          ),
        }));
        setCurrentBasalIndex(nextIdx);
      },
    });
  };

  const handleUpdateBasalMeta = (
    idx: number,
    field: 'modulo' | 'turno' | 'valvula' | 'variedad',
    value: string,
  ) => {
    const target = (latestStateRef.current.seguimientoBasales || [])[idx];
    if (target) dirtyBasalIdsRef.current.add(target.id);
    const now = Date.now();
    updateStateAndPersist((prev) => {
      const list = prev.seguimientoBasales || [];
      const updated = list.map((b, i) => {
        if (i !== idx) return b;
        const nextEntry: BasalTrackingEntry = { ...b, [field]: value, updatedAt: now };
        if (field === 'modulo' || field === 'valvula') {
          const match = getAutoCatalogMatch(
            masterCatalogRef.current,
            nextEntry.modulo,
            nextEntry.valvula,
          );
          if (match) {
            nextEntry.variedad = match.variedad;
            nextEntry.turno = normalizeTurnoNumber(match.turno);
          }
        }
        return nextEntry;
      });
      return { ...prev, seguimientoBasales: updated };
    });
  };

  const handleAddPlantToBasalEntry = (idx: number) => {
    const target = (latestStateRef.current.seguimientoBasales || [])[idx];
    if (target) dirtyBasalIdsRef.current.add(target.id);
    const now = Date.now();
    updateStateAndPersist((prev) => {
      const list = prev.seguimientoBasales || [];
      const updated = list.map((b, i) => {
        if (i !== idx) return b;
        const plants = getBasalEntryPlants(b);
        const nextNum = plants.length + 1;
        return {
          ...b,
          updatedAt: now,
          plantas: [...plants, createZeroPlant(nextNum)],
        };
      });
      return { ...prev, seguimientoBasales: updated };
    });
  };

  const handleDeletePlantFromBasalEntry = (idx: number, pIdx: number) => {
    const list = appState.seguimientoBasales || [];
    const target = list[idx];
    if (!target) return;
    const plants = getBasalEntryPlants(target);
    if (plants.length <= 1) {
      notify('Debe haber al menos 1 planta en el Seguimiento Basales.');
      return;
    }
    setDialogRequest({
      mode: 'confirm',
      title: 'Eliminar Planta de Seguimiento Basales',
      message: `¿Eliminar ${plants[pIdx]?.nombre || `Planta ${pIdx + 1}`} de la Válvula ${target.valvula}?`,
      onConfirm: () => {
        dirtyBasalIdsRef.current.add(target.id);
        const now = Date.now();
        updateStateAndPersist((prev) => {
          const currList = prev.seguimientoBasales || [];
          const updated = currList.map((b, i) => {
            if (i !== idx) return b;
            const currPlants = getBasalEntryPlants(b);
            return {
              ...b,
              updatedAt: now,
              plantas: currPlants.filter((_, pi) => pi !== pIdx),
            };
          });
          return { ...prev, seguimientoBasales: updated };
        });
      },
    });
  };

  const handleUpdateBasalPlantField = <K extends keyof PlantData>(
    idx: number,
    pIdx: number,
    field: K,
    value: PlantData[K],
  ) => {
    const target = (latestStateRef.current.seguimientoBasales || [])[idx];
    if (target) dirtyBasalIdsRef.current.add(target.id);
    const now = Date.now();
    updateStateAndPersist((prev) => {
      const list = prev.seguimientoBasales || [];
      const updated = list.map((b, i) => {
        if (i !== idx) return b;
        const plants = getBasalEntryPlants(b);
        const nextPlants = plants.map((p, pi) => (pi === pIdx ? { ...p, [field]: value } : p));
        return {
          ...b,
          evaluador: prev.evaluador || b.evaluador,
          fundo: prev.fundo || b.fundo,
          updatedAt: now,
          plantas: nextPlants,
        };
      });
      return { ...prev, seguimientoBasales: updated };
    });
  };

  const handleUpdateBasalShootValue = (
    idx: number,
    pIdx: number,
    flushKey: FlushKey,
    bIdx: number,
    prop: 'longitud' | 'diametro',
    value: NumericInput,
  ) => {
    const target = (latestStateRef.current.seguimientoBasales || [])[idx];
    if (target) dirtyBasalIdsRef.current.add(target.id);
    const now = Date.now();
    updateStateAndPersist((prev) => {
      const list = prev.seguimientoBasales || [];
      const updated = list.map((entry, i) => {
        if (i !== idx) return entry;
        const plants = getBasalEntryPlants(entry);
        const nextPlants = plants.map((p, pi) => {
          if (pi !== pIdx) return p;
          const baseFlush = p[flushKey] && p[flushKey]!.length === 5 ? p[flushKey]! : createZeroShoots();
          const updatedFlush = baseFlush.map((s, bi) => (bi === bIdx ? { ...s, [prop]: value } : s));
          return { ...p, [flushKey]: updatedFlush };
        });
        return {
          ...entry,
          evaluador: prev.evaluador || entry.evaluador,
          fundo: prev.fundo || entry.fundo,
          updatedAt: now,
          plantas: nextPlants,
        };
      });
      return { ...prev, seguimientoBasales: updated };
    });
  };

  const handleResetCurrentBasalToZero = () => {
    const list = appState.seguimientoBasales || [];
    const safeIdx = currentBasalIndex >= 0 && currentBasalIndex < list.length ? currentBasalIndex : 0;
    const target = list[safeIdx];
    if (!target) return;
    setDialogRequest({
      mode: 'confirm',
      title: 'Vaciar Ficha de Seguimiento Basales',
      message: `¿Deseas dejar vacíos los 3 flujos y campos de Seguimiento Basales de la Válvula ${target.valvula}?`,
      onConfirm: () => {
        dirtyBasalIdsRef.current.add(target.id);
        const now = Date.now();
        updateStateAndPersist((prev) => ({
          ...prev,
          seguimientoBasales: (prev.seguimientoBasales || []).map((b, i) => {
            if (i !== safeIdx) return b;
            const fresh = createZeroBasalEntry(
              b.id,
              b.fundo,
              b.evaluador,
              b.valvula,
              b.modulo,
              b.turno,
              b.variedad,
            );
            return {
              ...fresh,
              updatedAt: now,
            };
          }),
        }));
        notify(`Seguimiento Basales de Válvula ${target.valvula} reiniciado.`);
      },
    });
  };

  const handleClearBasalesForNewDay = () => {
    setDialogRequest({
      mode: 'confirm',
      title: 'Nueva Jornada de Seguimiento Basales',
      message:
        'Se limpiará la lista actual de Seguimiento Basales a 1 ficha vacía para registrar la nueva jornada. ¿Continuar?',
      onConfirm: async () => {
        const prev = latestStateRef.current;
        const nowMs = Date.now();
        const userTag = activeUserRef.current?.id || 'def';
        const fresh = createZeroBasalEntry(
          `B-${userTag}-01-${nowMs}`,
          prev.fundo || DEFAULT_HEADER_METADATA.fundo,
          prev.evaluador || activeUserRef.current?.name || '',
          '01',
          '1',
          '1',
          VARIETY_OPTIONS[0],
        );
        const deletedBasalesIds = Array.from(
          new Set([
            ...(prev.deletedBasalesIds || []),
            ...(prev.seguimientoBasales || []).map((b) => b.id),
          ]),
        );
        dirtyBasalIdsRef.current.clear();
        fullBasalSyncPendingRef.current = true;
        const nextState: AppState = {
          ...prev,
          seguimientoBasales: [fresh],
          deletedBasalesIds,
        };
        setAppState(nextState);
        setCurrentBasalIndex(0);
        setSelectedBasalModuleFilter('ALL');
        setLastBasalSubmissionNotice(null);
        await persistStateImmediately(nextState, { fullBasals: true });
        notify('Seguimiento Basales limpiado para iniciar una nueva jornada.');
      },
    });
  };

  const handleSubmitAndNextBasal = async () => {
    if (isSubmittingBasal) return;
    const prev = latestStateRef.current;
    const list = prev.seguimientoBasales || [];
    const safeIdx = currentBasalIndex >= 0 && currentBasalIndex < list.length ? currentBasalIndex : 0;
    const currEntry = list[safeIdx];
    if (!currEntry) return;

    setIsSubmittingBasal(true);
    try {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const userTag = activeUserRef.current?.id || 'def';
      const updatedExisting = list.map((b, i) =>
        i === safeIdx
          ? {
              ...b,
              evaluador: prev.evaluador || activeUserRef.current?.name || b.evaluador,
              fundo: prev.fundo || b.fundo,
              fechaEvaluacion: prev.fechaEvaluacion,
              fechaAnterior: prev.fechaAnterior,
              submittedAt: nowIso,
              updatedAt: nowMs,
            }
          : b,
      );

      const maxNum = updatedExisting.reduce((max, b) => {
        const n = parseInt(normalizeValveNumber(b.valvula), 10);
        return !Number.isNaN(n) && n > max ? n : max;
      }, 0);
      const currNum = parseInt(normalizeValveNumber(currEntry.valvula), 10);
      const nextNum = Math.max(maxNum, Number.isNaN(currNum) ? 0 : currNum) + 1;
      const nextValveNum = nextNum < 10 ? `0${nextNum}` : `${nextNum}`;
      const nextMod = currEntry.modulo || '1';
      const catalogMatch = getAutoCatalogMatch(masterCatalogRef.current, nextMod, nextValveNum);
      const nextTurno = catalogMatch?.turno
        ? normalizeTurnoNumber(catalogMatch.turno)
        : currEntry.turno || '1';
      const nextVariedad = normalizeVarietyOption(catalogMatch?.variedad || currEntry.variedad);

      const nextEntry = createZeroBasalEntry(
        `B-${userTag}-${nextValveNum}-${nowMs}-${Math.floor(Math.random() * 1000)}`,
        currEntry.fundo || prev.fundo || DEFAULT_HEADER_METADATA.fundo,
        prev.evaluador || activeUserRef.current?.name || '',
        nextValveNum,
        nextMod,
        nextTurno,
        nextVariedad,
      );
      nextEntry.updatedAt = nowMs;

      dirtyBasalIdsRef.current.add(currEntry.id);

      const nextList = [...updatedExisting, nextEntry];
      const nextIdx = nextList.length - 1;
      const nextState: AppState = {
        ...prev,
        seguimientoBasales: nextList,
      };

      autoPositionedUserRef.current = userTag;
      latestStateRef.current = nextState;
      currentBasalIndexRef.current = nextIdx;
      setAppState(nextState);
      setCurrentBasalIndex(nextIdx);
      if (selectedBasalModuleFilter !== 'ALL' && selectedBasalModuleFilter !== nextMod) {
        setSelectedBasalModuleFilter('ALL');
      }
      const res = await persistStateImmediately(nextState, false);

      if (res.ok && !res.queued) {
        const msg = `✓ Seguimiento Basales enviado a la nube: Válvula ${currEntry.valvula} guardada. Nueva ficha Válvula ${nextValveNum} lista.`;
        setLastBasalSubmissionNotice(msg);
        notify(msg);
      } else {
        const msg = `⏳ Guardado solo en tu celular (Basales Válvula ${currEntry.valvula}). ${res.statusText}. Se subirá automático al mejorar la señal.`;
        setLastBasalSubmissionNotice(msg);
        notify(msg);
      }
    } finally {
      setIsSubmittingBasal(false);
    }
  };

  const handleDeletePlantFromCurrentValve = (pIdx: number) => {
    const v = appState.valves[currentValveIndex];
    if (!v) return;
    if (v.plantas.length <= 1) {
      notify('Debe haber al menos 1 planta en la válvula.');
      return;
    }
    setDialogRequest({
      mode: 'confirm',
      title: 'Eliminar Planta',
      message: `¿Eliminar la ${v.plantas[pIdx].nombre}?`,
      onConfirm: () => {
        dirtyValveIdsRef.current.add(v.id);
        const now = Date.now();
        updateStateAndPersist((prev) => {
          const valves = prev.valves.map((valve, idx) => {
            if (idx !== currentValveIndex) return valve;
            return { ...valve, updatedAt: now, plantas: valve.plantas.filter((_, i) => i !== pIdx) };
          });
          return { ...prev, valves };
        }, true);
      },
    });
  };

  const handleUpdatePlantField = <K extends keyof PlantData>(
    pIdx: number,
    field: K,
    value: PlantData[K],
  ) => {
    const targetValve = latestStateRef.current.valves[currentValveIndex];
    if (targetValve) dirtyValveIdsRef.current.add(targetValve.id);
    const now = Date.now();
    updateStateAndPersist((prev) => {
      const valves = prev.valves.map((v, vIdx) => {
        if (vIdx !== currentValveIndex) return v;
        const plantas = v.plantas.map((p, i) => (i === pIdx ? { ...p, [field]: value } : p));
        return {
          ...v,
          evaluador: prev.evaluador || v.evaluador,
          fundo: prev.fundo || v.fundo,
          updatedAt: now,
          plantas,
        };
      });
      return { ...prev, valves };
    }, true);
  };

  const handleUpdateShootValue = (
    vIdx: number,
    pIdx: number,
    flushKey: FlushKey,
    bIdx: number,
    prop: 'longitud' | 'diametro',
    value: NumericInput,
  ) => {
    const targetValve = latestStateRef.current.valves[vIdx];
    if (targetValve) dirtyValveIdsRef.current.add(targetValve.id);
    const now = Date.now();
    updateStateAndPersist((prev) => {
      const valves = prev.valves.map((v, vi) => {
        if (vi !== vIdx) return v;
        const plantas = v.plantas.map((p, pi) => {
          if (pi !== pIdx) return p;
          const baseFlush = p[flushKey] || createZeroShoots();
          const updatedFlush = baseFlush.map((shoot, si) =>
            si === bIdx ? { ...shoot, [prop]: value } : shoot,
          );
          return { ...p, [flushKey]: updatedFlush };
        });
        return {
          ...v,
          evaluador: prev.evaluador || v.evaluador,
          fundo: prev.fundo || v.fundo,
          updatedAt: now,
          plantas,
        };
      });
      return { ...prev, valves };
    }, true);
  };

  const handleUpdateFlatCell = (vIdx: number, pIdx: number, colId: string, value: string) => {
    const targetValve = latestStateRef.current.valves[vIdx];
    if (targetValve) dirtyValveIdsRef.current.add(targetValve.id);
    const now = Date.now();
    updateStateAndPersist((prev) => {
      const cleanDigits = value.replace(/\D+/g, '');
      const oldMod = prev.valves[vIdx]?.modulo;
      const valves = prev.valves.map((v, vi) => {
        if (vi !== vIdx) return v;
        const baseStamp = {
          evaluador: prev.evaluador || v.evaluador,
          fundo: prev.fundo || v.fundo,
          updatedAt: now,
        };
        if (colId === 'modulo') return { ...v, ...baseStamp, modulo: cleanDigits || '1' };
        if (colId === 'turno') return { ...v, ...baseStamp, turno: cleanDigits };
        if (colId === 'variedad') return { ...v, ...baseStamp, variedad: value };
        if (colId === 'valvula') return { ...v, ...baseStamp, nombre: value.trim() };

        const trimmed = value.trim();
        const isEmpty = trimmed === '';
        const parsedInt: NumericInput = isEmpty
          ? ''
          : Number.isNaN(parseInt(trimmed, 10))
            ? ''
            : parseInt(trimmed, 10);
        const parsedFloat: NumericInput = isEmpty
          ? ''
          : Number.isNaN(parseFloat(trimmed))
            ? ''
            : parseFloat(trimmed);

        const plantas = v.plantas.map((p, pi) => {
          if (pi !== pIdx) return p;
          if (
            colId === 'induccion' ||
            colId === 'inactivos' ||
            colId === 'despunte' ||
            colId === 'vigorosos' ||
            colId === 'no_vigorosos' ||
            colId === 'basales' ||
            colId === 'retonos'
          ) {
            return { ...p, [colId]: parsedInt };
          }
          if (colId === 'cant_f1') return { ...p, cant_flujo1: parsedInt };
          if (colId === 'cant_f2') return { ...p, cant_flujo2: parsedInt };
          if (colId === 'cant_f3') return { ...p, cant_flujo3: parsedInt };
          if (colId === 'altura_planta') return { ...p, altura_planta: parsedFloat };
          if (colId === 'prev_long_prom') {
            return {
              ...p,
              prev_long_f1: parsedFloat,
              prev_long_f2: parsedFloat,
              prev_long_f3: parsedFloat,
            };
          }
          if (colId === 'planta') return { ...p, nombre: value };
          if (colId === 'observaciones') return { ...p, observaciones: value };
          return {
            ...p,
            customFields: {
              ...(p.customFields || {}),
              [colId]: value,
            },
          };
        });
        return { ...v, ...baseStamp, plantas };
      });

      let nextWeeklyModuleData = prev.weeklyModuleData;
      let nextWeeklyTurnoData = prev.weeklyTurnoData || {};
      if (colId === 'modulo' && oldMod && oldMod !== (cleanDigits || '1')) {
        const cleaned = cleanupOrphanedModuleInActiveWeek(
          nextWeeklyModuleData,
          nextWeeklyTurnoData,
          prev.activeWeek,
          oldMod,
          valves,
        );
        nextWeeklyModuleData = cleaned.weeklyModuleData;
        nextWeeklyTurnoData = cleaned.weeklyTurnoData;
      }

      if (
        vIdx === currentValveIndex &&
        (colId === 'modulo' || colId === 'turno' || colId === 'variedad' || colId === 'valvula')
      ) {
        const headerVal =
          colId === 'variedad'
            ? value
            : colId === 'valvula'
              ? value.trim()
              : colId === 'modulo'
                ? cleanDigits || '1'
                : cleanDigits;
        return {
          ...prev,
          [colId]: headerVal,
          valves,
          weeklyModuleData: nextWeeklyModuleData,
          weeklyTurnoData: nextWeeklyTurnoData,
        };
      }

      return {
        ...prev,
        valves,
        weeklyModuleData: nextWeeklyModuleData,
        weeklyTurnoData: nextWeeklyTurnoData,
      };
    }, true);
  };

  const handleFilterValvesByModule = (modVal: string) => {
    setSelectedModuleFilter(modVal);
    if (modVal === 'ALL') {
      if (appState.valves.length > 0) handleSelectValve(0);
      return;
    }
    const idx = appState.valves.findIndex((v) => v.modulo === modVal);
    if (idx !== -1) handleSelectValve(idx);
  };

  const handleClearAllValvesForNewDay = () => {
    setDialogRequest({
      mode: 'confirm',
      title: 'Iniciar Nueva Jornada Limpia',
      message:
        'Se guardará el historial de longitudes anteriores para cálculos futuros y se limpiará la lista actual a 1 válvula vacía, de modo que el Excel solo registre lo nuevo que ingreses hoy. ¿Continuar?',
      onConfirm: async () => {
        const prev = latestStateRef.current;
        const normActive = normalizeWeekKey(prev.activeWeek);
        const archivedEntries = extractPlantHistoryFromValves(
          prev.valves,
          masterCatalogRef.current,
          prev.fundo,
          prev.fechaEvaluacion,
        );
        const updatedHistory = mergeWeeklyPlantHistory(prev.weeklyPlantHistory, {
          [normActive]: archivedEntries,
        });

        const nowMs = Date.now();
        const userTag = activeUserRef.current?.id || 'def';
        const freshValve: ValveData = {
          id: `V-${userTag}-01-${nowMs}`,
          nombre: '01',
          modulo: '1',
          turno: '1',
          fundo: prev.fundo || DEFAULT_HEADER_METADATA.fundo,
          variedad: VARIETY_OPTIONS[0],
          evaluador: prev.evaluador,
          updatedAt: nowMs,
          plantas: [createZeroPlant(1), createZeroPlant(2), createZeroPlant(3)],
        };

        const deletedValveIds = Array.from(
          new Set([...(prev.deletedValveIds || []), ...prev.valves.map((v) => v.id)]),
        );
        dirtyValveIdsRef.current.clear();
        fullValveSyncPendingRef.current = true;

        const nextState: AppState = {
          ...prev,
          modulo: '1',
          turno: '1',
          valvula: '01',
          variedad: VARIETY_OPTIONS[0],
          valves: [freshValve],
          deletedValveIds,
          weeklyPlantHistory: updatedHistory,
        };

        setAppState(nextState);
        setCurrentValveIndex(0);
        setSelectedModuleFilter('ALL');
        setLastSubmissionNotice(null);
        await persistStateImmediately(nextState, { fullValves: true });
        notify('Lista limpiada para nueva jornada. El Excel ahora solo registrará lo que ingreses.');
      },
    });
  };

  const handleChangeActiveWeek = (weekName: string) => {
    const normWeek = normalizeWeekKey(weekName);
    updateStateAndPersist((prev) => {
      const nextEvalDate = prev.weeklyDates[normWeek] || prev.fechaEvaluacion;
      const prevWeek = getPreviousWeekKey(prev.weeklyModuleData, normWeek);
      const nextPrevDate =
        prevWeek && prev.weeklyDates[prevWeek] ? prev.weeklyDates[prevWeek] : prev.fechaAnterior;
      return {
        ...prev,
        activeWeek: normWeek,
        semana: normWeek,
        fechaEvaluacion: nextEvalDate,
        fechaAnterior: nextPrevDate,
      };
    }, true);
  };

  const handleAddNewWeek = () => {
    const numericActive = parseInt(normalizeWeekKey(appState.activeWeek), 10);
    const nextWeekNum = !Number.isNaN(numericActive)
      ? String(numericActive + 1)
      : String(sortedWeeks.length + 44);
    const suggestedDate = addDaysToYmd(appState.fechaEvaluacion, 7);

    setDialogRequest({
      mode: 'prompt-week',
      title: 'Registrar Nueva Semana',
      defaultValue: nextWeekNum,
      defaultModule: suggestedDate,
      onConfirm: ({ primary, secondary }) => {
        const wName = normalizeWeekKey(primary);
        if (!wName) return;
        const evalDate = (secondary || '').trim() || suggestedDate;

        updateStateAndPersist((prev) => {
          const prevWeekKey = normalizeWeekKey(prev.activeWeek);
          const outgoingEntries = extractPlantHistoryFromValves(
            prev.valves,
            masterCatalogRef.current,
            prev.fundo,
            prev.fechaEvaluacion,
          );
          const mergedHistory = mergeWeeklyPlantHistory(prev.weeklyPlantHistory, {
            [prevWeekKey]: outgoingEntries,
          });

          const snapshottedValves = prev.valves.map((v) => ({
            ...v,
            plantas: v.plantas.map((p) => {
              const flujo2 = p.flujo2 || createZeroShoots();
              return {
                ...p,
                prev_long_f1: hasShootMeasurements(p.flujo1, 'longitud')
                  ? getShootsAvg(p.flujo1, 'longitud')
                  : p.prev_long_f1,
                prev_long_f2: hasShootMeasurements(flujo2, 'longitud')
                  ? getShootsAvg(flujo2, 'longitud')
                  : p.prev_long_f2,
                prev_long_f3: hasShootMeasurements(p.flujo3, 'longitud')
                  ? getShootsAvg(p.flujo3, 'longitud')
                  : p.prev_long_f3,
              };
            }),
          }));

          return {
            ...prev,
            valves: snapshottedValves,
            weeklyPlantHistory: mergedHistory,
            activeWeek: wName,
            semana: wName,
            fechaAnterior: prev.fechaEvaluacion,
            fechaEvaluacion: evalDate,
            weeklyDates: {
              ...prev.weeklyDates,
              [wName]: evalDate,
            },
            weeklyModuleData: {
              ...prev.weeklyModuleData,
              [wName]: prev.weeklyModuleData[wName] || {},
            },
          };
        }, true);
      },
    });
  };

  const handleUpdateFechaEvaluacion = (dateStr: string) => {
    if (!dateStr) return;
    updateStateAndPersist(
      (prev) => ({
        ...prev,
        fechaEvaluacion: dateStr,
        weeklyDates: {
          ...prev.weeklyDates,
          [prev.activeWeek]: dateStr,
        },
      }),
      true,
    );
  };

  const handleUpdateFechaAnterior = (dateStr: string) => {
    if (!dateStr) return;
    updateStateAndPersist(
      (prev) => ({
        ...prev,
        fechaAnterior: dateStr,
      }),
      true,
    );
  };

  const handleUpdateDaysBetween = (days: number) => {
    if (!Number.isFinite(days) || days <= 0) return;
    updateStateAndPersist((prev) => {
      const baseEval = prev.fechaEvaluacion || new Date().toISOString().slice(0, 10);
      const nextAnterior = addDaysToYmd(baseEval, -days);
      return {
        ...prev,
        fechaEvaluacion: baseEval,
        fechaAnterior: nextAnterior,
        weeklyDates: {
          ...prev.weeklyDates,
          [prev.activeWeek]: baseEval,
        },
      };
    }, true);
  };

  const handleUpdateGrowthRateBasis = (basis: GrowthRateBasis) => {
    updateStateAndPersist(
      (prev) => ({
        ...prev,
        growthRateBasis: basis,
      }),
      true,
    );
  };

  const handleCreateCustomMetric = (title: string, value: string, unit: string, desc: string) => {
    const newKpi: KpiCard = {
      id: 'kpi-' + Date.now(),
      title,
      value,
      unit,
      desc,
      icon: 'fa-chart-line',
      color: 'icon-blue',
    };
    updateStateAndPersist((prev) => ({
      ...prev,
      kpis: [...prev.kpis, newKpi],
    }));
  };

  const handleRemoveKpi = (id: string) => {
    setDialogRequest({
      mode: 'confirm',
      title: 'Quitar Tarjeta de Métrica',
      message: '¿Deseas quitar esta tarjeta de métrica?',
      onConfirm: () => {
        updateStateAndPersist((prev) => ({
          ...prev,
          kpis: prev.kpis.filter((k) => k.id !== id),
        }));
      },
    });
  };

  const handleCreateCustomColumn = (title: string, type: 'text' | 'number') => {
    const newCol: TableColumn = {
      id: 'col_' + Date.now(),
      title,
      type,
      deletable: true,
      calcAvg: type === 'number',
    };
    updateStateAndPersist((prev) => ({
      ...prev,
      columns: [...prev.columns, newCol],
    }));
  };

  const handleDeleteColumn = (colId: string) => {
    const col = appState.columns.find((c) => c.id === colId);
    if (!col) return;
    setDialogRequest({
      mode: 'confirm',
      title: 'Eliminar Columna',
      message: `¿Eliminar la columna "${col.title}"?`,
      onConfirm: () => {
        updateStateAndPersist((prev) => ({
          ...prev,
          columns: prev.columns.filter((c) => c.id !== colId),
        }));
      },
    });
  };

  const handleAddCustomSection = () => {
    setDialogRequest({
      mode: 'prompt-section',
      title: 'Nueva Sección Personalizada',
      defaultValue: '',
      onConfirm: ({ primary }) => {
        const secTitle = primary.trim();
        if (!secTitle) return;
        const newSection: CustomSection = {
          id: 'section-custom-' + Date.now(),
          title: secTitle,
          notes: '',
        };
        updateStateAndPersist((prev) => ({
          ...prev,
          customSections: [...(prev.customSections || []), newSection],
        }));
      },
    });
  };

  const handleSaveMasterCatalog = (updated: MasterCatalogItem[]) => {
    setMasterCatalog(updated);
    try {
      localStorage.setItem(STORAGE_KEY_CATALOG, JSON.stringify(updated));
      notify(
        '¡Catálogo Maestro guardado con éxito! Las válvulas usarán estas variedades en automático.',
      );
    } catch (e) {
      console.error('Error al guardar catálogo maestro:', e);
    }
  };

  const handleSwitchUser = async (user: EvaluatorProfile) => {
    if (
      activeUserRef.current &&
      (saveTimeoutRef.current ||
        dirtyValveIdsRef.current.size > 0 ||
        dirtyBasalIdsRef.current.size > 0 ||
        fullValveSyncPendingRef.current ||
        fullBasalSyncPendingRef.current)
    ) {
      await persistStateImmediately(latestStateRef.current, false);
    }

    try {
      localStorage.setItem(STORAGE_KEY_ACTIVE_USER, JSON.stringify(user));
    } catch {
      // ignore
    }

    const nextPending = loadPendingSyncQueue(user.id);
    dirtyValveIdsRef.current = new Set(nextPending.valveIds);
    fullValveSyncPendingRef.current = nextPending.fullValves;
    dirtyBasalIdsRef.current = new Set(nextPending.basalIds);
    fullBasalSyncPendingRef.current = nextPending.fullBasals;
    setPendingSyncCount(countPendingSyncItems(nextPending));
    prunedLegacyRemoteRef.current = false;
    healedBasalesRemoteRef.current = false;
    healedValvesRemoteRef.current = false;
    pendingLocalSaveRef.current = false;
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }

    const nextState = buildInitialAppState(masterCatalogRef.current, user, latestStateRef.current);
    let initialValveIdx = 0;
    let initialBasalIdx = 0;
    if (!isAdminRef.current) {
      const openValveIdx = findPreferredOpenValveIndex(nextState.valves);
      if (openValveIdx !== -1) initialValveIdx = openValveIdx;
      const openBasalIdx = findPreferredOpenBasalIndex(nextState.seguimientoBasales || []);
      if (openBasalIdx !== -1) initialBasalIdx = openBasalIdx;
    }
    const initV = nextState.valves[initialValveIdx];
    const syncedNextState = initV
      ? {
          ...nextState,
          modulo: initV.modulo,
          turno:
            initV.turno !== undefined
              ? initV.turno
              : resolveValveTurno(initV, masterCatalogRef.current),
          valvula: initV.nombre,
          variedad: normalizeVarietyOption(initV.variedad),
        }
      : nextState;

    autoPositionedUserRef.current = null;
    latestStateRef.current = syncedNextState;
    currentValveIndexRef.current = initialValveIdx;
    currentBasalIndexRef.current = initialBasalIdx;
    setActiveUser(user);
    setAppState(syncedNextState);
    setCurrentValveIndex(initialValveIdx);
    setSelectedModuleFilter('ALL');
    setCurrentBasalIndex(initialBasalIdx);
    setSelectedBasalModuleFilter('ALL');
    setLastSubmissionNotice(null);
    setLastBasalSubmissionNotice(null);
    setModalUserOpen(false);
    notify(`Cargando espacio de: ${user.name}...`);
  };

  const handleCreateAndSelectUser = async (name: string) => {
    if (!isAdmin) return;
    const profile = await registerEvaluatorProfile(name);
    setRegisteredUsers((prev) => {
      const map = new Map<string, EvaluatorProfile>();
      prev.forEach((u) => map.set(u.id, u));
      map.set(profile.id, profile);
      return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    });
    await handleSwitchUser(profile);
  };

  const handleOpenUserModal = () => {
    if (!isAdmin && activeUserRef.current) return;
    setModalUserOpen(true);
    setIsLoadingUsers(true);
    void fetchRegisteredEvaluators().then((list) => {
      setRegisteredUsers(list);
      setIsLoadingUsers(false);
    });
    if (isAdmin) {
      void refreshCloudSummaries();
    }
  };

  const handleOpenFirebaseModal = () => {
    if (!isAdmin) return;
    setModalFirebaseOpen(true);
    void refreshCloudSummaries();
  };

  const handleUnlockAdmin = async (pinInput: string): Promise<boolean> => {
    const cleanInput = pinInput.trim();
    const serverPin = await fetchAdminPin();
    const effectivePin = serverPin || getCachedAdminPin();
    if (cleanInput !== effectivePin) {
      return false;
    }
    try {
      sessionStorage.setItem(SESSION_KEY_ADMIN_MODE, 'true');
    } catch {
      // ignore
    }
    setIsAdmin(true);
    setModalAdminOpen(false);
    notify('Modo Administradora activado. Acceso total a reportería y descargas.');
    void refreshCloudSummaries();
    return true;
  };

  const handleLockAdmin = () => {
    try {
      sessionStorage.removeItem(SESSION_KEY_ADMIN_MODE);
    } catch {
      // ignore
    }
    setIsAdmin(false);
    setIsEditMode(false);
    setModalAdminOpen(false);
    setModalMetricOpen(false);
    setModalColumnOpen(false);
    setModalFirebaseOpen(false);
    setModalCatalogOpen(false);
    setCurrentView((prev) => (prev === 'basales' ? 'basales' : 'valve'));
    if (activeUserRef.current) {
      setModalUserOpen(false);
    }
    notify('Modo Evaluadora activado (solo ingreso de datos).');
  };

  const handleChangeAdminPin = async (newPin: string) => {
    const res = await saveAdminPin(newPin);
    if (res.ok) {
      notify('PIN de administradora actualizado.');
    }
    return res;
  };

  const handleForceSyncToFirestore = async () => {
    if (!hasConfiguredFirebaseKey()) {
      notify('Falta la API Key de Firebase para conectar con do-proyecto-fenologia.');
      return;
    }
    const userId = activeUserRef.current?.id || 'default';
    setFirestoreOnline(false);
    setFirestoreStatusText('Sincronizando (fusionando con nube)...');

    let mergedForSync = latestStateRef.current;
    try {
      const remoteRes = await reloadStateFromFirestore(userId);
      if (remoteRes.exists && remoteRes.data) {
        mergedForSync = buildMergedState(latestStateRef.current, remoteRes.data, true);
        setAppState(mergedForSync);
        try {
          localStorage.setItem(getStateStorageKey(userId), JSON.stringify(mergedForSync));
        } catch {
          // ignore
        }
      }
    } catch {
      // Fall back to local state if remote fetch fails
    }

    const res = await saveStateToFirestore(mergedForSync, undefined, userId, undefined);
    if (res.ok && !res.queued) {
      fullValveSyncPendingRef.current = false;
      dirtyValveIdsRef.current.clear();
      fullBasalSyncPendingRef.current = false;
      dirtyBasalIdsRef.current.clear();
      syncPendingQueueToStorage(userId);
      setFirestoreOnline(true);
      setFirestoreStatusText(res.statusText);
      notify('¡Datos fusionados y sincronizados exitosamente con Cloud Firestore!');
    } else {
      syncPendingQueueToStorage(userId);
      setFirestoreOnline(false);
      setFirestoreStatusText(res.statusText);
      notify('Error al sincronizar con Firestore: ' + (res.errorMessage || res.statusText));
    }
  };

  const handleForceReloadFromFirestore = async () => {
    const userId = activeUserRef.current?.id || 'default';
    const res = await reloadStateFromFirestore(userId);
    if (res.error) {
      notify('Error al obtener datos de Firestore: ' + res.error);
    } else if (res.exists && res.data) {
      applyRemoteState(res.data, true);
      notify('¡Datos actualizados exitosamente desde Cloud Firestore!');
    } else {
      notify('No se encontró ningún registro en Firestore para este usuario.');
    }
  };

  const handleSaveFirebaseSettings = (rawApiKey: string) => {
    const res = extractAndSaveCustomFirebaseKey(rawApiKey);
    if (res.saved) {
      notify('¡API Key configurada correctamente! Se reiniciará la conexión a Cloud Firestore.');
    } else {
      notify('Configuración personalizada eliminada. Usando configuración por defecto.');
    }
    setModalFirebaseOpen(false);
    window.location.reload();
  };

  const handleResetDefaults = () => {
    const userId = activeUserRef.current?.id || 'default';
    setDialogRequest({
      mode: 'confirm',
      title: 'Restablecer Valores Iniciales',
      message:
        '¿Deseas restablecer todos los títulos, módulos y parámetros de este usuario a los valores iniciales?',
      onConfirm: async () => {
        localStorage.removeItem(getStateStorageKey(userId));
        await deleteEvaluationDocFromFirestore(userId);
        window.location.reload();
      },
    });
  };

  const handleExportExcel = async () => {
    try {
      const userId = activeUserRef.current?.id || 'default';
      let stateForExport = latestStateRef.current;

      if (
        saveTimeoutRef.current ||
        dirtyValveIdsRef.current.size > 0 ||
        dirtyBasalIdsRef.current.size > 0 ||
        fullValveSyncPendingRef.current ||
        fullBasalSyncPendingRef.current
      ) {
        await persistStateImmediately(stateForExport, false);
      }

      if (hasConfiguredFirebaseKey()) {
        try {
          const remoteRes = await Promise.race([
            reloadStateFromFirestore(userId),
            new Promise<{ exists: false }>((resolve) =>
              setTimeout(() => resolve({ exists: false }), 8000),
            ),
          ]);
          if (remoteRes.exists && 'data' in remoteRes && remoteRes.data) {
            stateForExport = buildMergedState(stateForExport, remoteRes.data, true);
            setAppState(stateForExport);
            try {
              localStorage.setItem(getStateStorageKey(userId), JSON.stringify(stateForExport));
            } catch {
              // ignore
            }
          }
        } catch {
          // Export with current local state if cloud lookup times out
        }
      }

      const exportedRows = exportToExcel(
        stateForExport.valves,
        stateForExport.columns,
        stateForExport.weeklyModuleData,
        stateForExport.weeklyTurnoData || {},
        stateForExport.weeklyDates,
        masterCatalog,
        stateForExport.activeWeek,
        stateForExport.fechaEvaluacion,
        stateForExport.fechaAnterior,
        stateForExport.growthRateBasis,
        stateForExport.evaluador,
        stateForExport.fundo,
        stateForExport.weeklyPlantHistory || {},
        activeUserRef.current && activeUserRef.current.id !== 'default'
          ? activeUserRef.current.name
          : '',
        stateForExport.seguimientoBasales || [],
      );
      if (exportedRows === 0) {
        notify('Aún no hay válvulas, plantas o seguimientos basales con datos para exportar.');
      } else {
        notify(`Archivo Excel (.xlsx) descargado con ${exportedRows} fila(s) ingresadas.`);
      }
    } catch (err) {
      console.error('Error al exportar a Excel:', err);
      notify('Ocurrió un inconveniente al generar el archivo Excel.');
    }
  };

  const handleExportConsolidatedExcel = async () => {
    try {
      const currentLive = latestStateRef.current;
      const currentUserId = activeUserRef.current?.id || 'default';
      if (
        saveTimeoutRef.current ||
        dirtyValveIdsRef.current.size > 0 ||
        dirtyBasalIdsRef.current.size > 0 ||
        fullValveSyncPendingRef.current ||
        fullBasalSyncPendingRef.current
      ) {
        await persistStateImmediately(currentLive, false);
      }

      notify('Reuniendo datos de todas las evaluadoras desde la nube...');
      const remoteWorkspaces = await fetchAllEvaluatorsWorkspaces();
      const workspaceMap = new Map<string, { user: EvaluatorProfile; state: Partial<AppState> }>();
      remoteWorkspaces.forEach((ws) => workspaceMap.set(ws.user.id, ws));
      if (activeUserRef.current) {
        const existingRemote = workspaceMap.get(currentUserId);
        workspaceMap.set(currentUserId, {
          user: activeUserRef.current,
          state: existingRemote
            ? buildMergedState(currentLive, existingRemote.state, true)
            : currentLive,
        });
      }

      const allValvesMap = new Map<string, ValveData>();
      const allBasalesMap = new Map<string, BasalTrackingEntry>();
      let mergedWeekly: WeeklyModuleData = {};
      let mergedWeeklyTurno: WeeklyTurnoData = {};
      let mergedWeeklyDates: Record<string, string> = { ...currentLive.weeklyDates };
      let mergedPlantHistory: WeeklyPlantHistory = { ...(currentLive.weeklyPlantHistory || {}) };

      workspaceMap.forEach(({ user, state }) => {
        const wsFundo = state.fundo || currentLive.fundo;
        const wsEvaluador =
          state.evaluador || (user.id !== 'default' ? user.name : currentLive.evaluador);
        const wsFechaEval = state.fechaEvaluacion || currentLive.fechaEvaluacion;
        const wsFechaAnt = state.fechaAnterior || currentLive.fechaAnterior;

        const rawMap = new Map<string, ValveData>();
        (state.valves || []).forEach((v) => {
          if (v && v.id) rawMap.set(v.id, v);
        });
        Object.entries(state.valvesById || {}).forEach(([id, v]) => {
          if (!v) return;
          const prevV = rawMap.get(id);
          if (!prevV || (v.updatedAt || 0) >= (prevV.updatedAt || 0)) {
            rawMap.set(id, v);
          }
        });
        const wsValves = normalizeValvesList(Array.from(rawMap.values()), masterCatalog);
        const entered = filterValvesWithInputData(wsValves);
        entered.forEach(({ valve }) => {
          const stampedValve: ValveData = {
            ...valve,
            evaluador: valve.evaluador || wsEvaluador,
            fundo: valve.fundo || wsFundo,
            fechaEvaluacion: valve.fechaEvaluacion || wsFechaEval,
            fechaAnterior: valve.fechaAnterior || wsFechaAnt,
          };
          const uniqueKey = `${user.id}::${valve.id}`;
          allValvesMap.set(uniqueKey, stampedValve);
        });

        const basalDeleted = new Set(state.deletedBasalesIds || []);
        const rawBasalMap = new Map<string, BasalTrackingEntry>();
        (state.seguimientoBasales || []).forEach((b) => {
          if (b && b.id && !basalDeleted.has(b.id)) rawBasalMap.set(b.id, b);
        });
        Object.entries(state.basalesById || {}).forEach(([id, b]) => {
          if (!b || basalDeleted.has(id)) return;
          const prevB = rawBasalMap.get(id);
          if (!prevB || (b.updatedAt || 0) >= (prevB.updatedAt || 0)) {
            rawBasalMap.set(id, b);
          }
        });
        const wsBasales = normalizeBasalesList(Array.from(rawBasalMap.values()), masterCatalog);
        wsBasales.filter(hasBasalEntryInputData).forEach((b) => {
          const stampedBasal: BasalTrackingEntry = {
            ...b,
            evaluador: b.evaluador || wsEvaluador,
            fundo: b.fundo || wsFundo,
            fechaEvaluacion: b.fechaEvaluacion || wsFechaEval,
            fechaAnterior: b.fechaAnterior || wsFechaAnt,
          };
          allBasalesMap.set(`${user.id}::${b.id}`, stampedBasal);
        });

        if (state.weeklyDates) {
          mergedWeeklyDates = { ...mergedWeeklyDates, ...normalizeWeeklyDates(state.weeklyDates) };
        }
        if (state.weeklyPlantHistory) {
          mergedPlantHistory = mergeWeeklyPlantHistory(mergedPlantHistory, state.weeklyPlantHistory);
        }
        if (state.weeklyModuleData) {
          const normMod = normalizeWeeklyModuleData(state.weeklyModuleData);
          Object.entries(normMod).forEach(([wk, mods]) => {
            mergedWeekly[wk] = { ...(mergedWeekly[wk] || {}), ...mods };
          });
        }
        if (state.weeklyTurnoData) {
          const normT = normalizeWeeklyTurnoData(state.weeklyTurnoData);
          Object.entries(normT).forEach(([wk, tMap]) => {
            mergedWeeklyTurno[wk] = { ...(mergedWeeklyTurno[wk] || {}), ...tMap };
          });
        }
      });

      const combinedValves = Array.from(allValvesMap.values());
      const combinedBasales = Array.from(allBasalesMap.values());
      const pruned = pruneModulesFromHistory(
        mergedWeekly,
        mergedWeeklyTurno,
        mergedPlantHistory,
        LEGACY_NON_EXISTENT_MODULES,
      );
      mergedWeekly = pruned.weeklyModuleData;
      mergedWeeklyTurno = pruned.weeklyTurnoData;
      mergedPlantHistory = pruned.weeklyPlantHistory;

      const {
        updatedWeeklyData,
        updatedWeeklyTurnoData,
        updatedWeeklyPlantHistory,
      } = calculateMetricsAndWeeklyUpdate(
        combinedValves,
        mergedWeekly,
        currentLive.activeWeek,
        currentLive.kpis,
        currentLive.fechaEvaluacion,
        currentLive.fechaAnterior,
        currentLive.growthRateBasis,
        mergedWeeklyTurno,
        masterCatalog,
        mergedPlantHistory,
        currentLive.fundo,
      );

      const exportedRows = exportToExcel(
        combinedValves,
        currentLive.columns,
        updatedWeeklyData,
        updatedWeeklyTurnoData,
        mergedWeeklyDates,
        masterCatalog,
        currentLive.activeWeek,
        currentLive.fechaEvaluacion,
        currentLive.fechaAnterior,
        currentLive.growthRateBasis,
        '',
        currentLive.fundo,
        updatedWeeklyPlantHistory,
        'CONSOLIDADO_TODAS',
        combinedBasales,
      );
      if (exportedRows === 0) {
        notify('Ninguna evaluadora ha subido válvulas o seguimientos basales con datos todavía.');
      } else {
        notify(`Excel Consolidado descargado con ${exportedRows} fila(s) de todas las evaluadoras.`);
      }
    } catch (err) {
      console.error('Error al exportar Excel consolidado:', err);
      notify('Ocurrió un inconveniente al generar el Excel consolidado.');
    }
  };

  const effectiveEditMode = isAdmin && isEditMode;
  const effectiveView: ViewMode =
    !isAdmin && currentView !== 'valve' && currentView !== 'basales' ? 'valve' : currentView;

  return (
    <div id="appBody" className={effectiveEditMode ? 'edit-mode-active' : ''}>
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 2000,
            background: '#0f172a',
            color: '#ffffff',
            padding: '12px 18px',
            borderRadius: '10px',
            fontSize: '0.88rem',
            fontWeight: 600,
            boxShadow: '0 10px 25px rgba(15, 23, 42, 0.25)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            maxWidth: '420px',
          }}
        >
          <i className="fa-solid fa-circle-check" style={{ color: '#10b981' }} />
          <span>{toastMessage}</span>
        </div>
      )}

      <TopActionBar
        isAdmin={isAdmin}
        isEditMode={effectiveEditMode}
        activeUserName={activeUser?.name || 'Elegir Usuario'}
        onOpenUserSelector={handleOpenUserModal}
        onOpenAdminModal={() => setModalAdminOpen(true)}
        onToggleEditMode={handleToggleEditMode}
        onAddNewValve={handleAddNewValve}
        onOpenNewMetric={() => setModalMetricOpen(true)}
        onOpenNewColumn={() => setModalColumnOpen(true)}
        onExportExcel={handleExportExcel}
        onExportConsolidatedExcel={handleExportConsolidatedExcel}
        onPrint={() => window.print()}
        onOpenMasterCatalog={() => setModalCatalogOpen(true)}
        onOpenFirebaseConfig={handleOpenFirebaseModal}
        onClearAllValvesForNewDay={handleClearAllValvesForNewDay}
        onResetDefaults={handleResetDefaults}
      />

      {pendingSyncCount > 0 && (
        <div
          style={{
            background: '#fffbeb',
            borderBottom: '1px solid #f59e0b',
            color: '#92400e',
            padding: '8px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexWrap: 'wrap',
            gap: '10px',
            fontSize: '0.86rem',
            fontWeight: 700,
          }}
        >
          <span>
            <i className="fa-solid fa-cloud-arrow-up" /> Hay {pendingSyncCount}{' '}
            {pendingSyncCount === 1 ? 'ficha pendiente' : 'fichas pendientes'} de subir a la nube
            (guardadas en tu celular). No borres los datos del navegador.
          </span>
          <button
            className="btn btn-sm"
            style={{
              background: '#d97706',
              color: '#ffffff',
              border: 'none',
              padding: '4px 12px',
              borderRadius: '6px',
              fontWeight: 700,
              cursor: isRetryingPendingSync ? 'wait' : 'pointer',
            }}
            disabled={isRetryingPendingSync}
            onClick={() => void retryPendingCloudSync()}
          >
            {isRetryingPendingSync ? 'Subiendo...' : 'Subir ahora'}
          </button>
        </div>
      )}

      <div className="container">
        {isAdmin && (
          <div className="edit-mode-banner">
            <div>
              <i className="fa-solid fa-wand-magic-sparkles" />{' '}
              <strong>Modo Edición Activado:</strong> Haz clic en cualquier título, texto, módulo,
              métrica o encabezado para editarlo. Usa los botones rojos para quitar tarjetas, columnas
              o secciones.
            </div>
            <button className="btn btn-sm btn-secondary" onClick={handleToggleEditMode}>
              Finalizar Edición
            </button>
          </div>
        )}

        <HeaderSection
          isAdmin={isAdmin}
          isEditMode={effectiveEditMode}
          companyTitle={appState.companyTitle}
          reportTitle={appState.reportTitle}
          fundo={appState.fundo}
          modulo={
            appState.valves[currentValveIndex]?.modulo ??
            appState.valves[0]?.modulo ??
            appState.modulo
          }
          turno={
            appState.valves[currentValveIndex]?.turno ??
            appState.valves[0]?.turno ??
            appState.turno ??
            DEFAULT_HEADER_METADATA.turno
          }
          valvula={
            appState.valves[currentValveIndex]?.nombre ??
            appState.valves[0]?.nombre ??
            appState.valvula
          }
          variedad={
            appState.valves[currentValveIndex]?.variedad ??
            appState.valves[0]?.variedad ??
            appState.variedad
          }
          semana={appState.semana}
          fechaEvaluacion={appState.fechaEvaluacion}
          fechaAnterior={appState.fechaAnterior}
          growthRateBasis={appState.growthRateBasis}
          evaluador={appState.evaluador}
          activeWeek={appState.activeWeek}
          weeks={sortedWeeks}
          firestoreOnline={firestoreOnline}
          firestoreStatusText={firestoreStatusText}
          onUpdateField={handleUpdateHeaderField}
          onUpdateFechaEvaluacion={handleUpdateFechaEvaluacion}
          onUpdateFechaAnterior={handleUpdateFechaAnterior}
          onUpdateDaysBetween={handleUpdateDaysBetween}
          onUpdateGrowthRateBasis={handleUpdateGrowthRateBasis}
          onChangeActiveWeek={handleChangeActiveWeek}
          onAddNewWeek={handleAddNewWeek}
          onOpenFirebaseConfig={handleOpenFirebaseModal}
        />

        <div className="view-selector-bar">
          <button
            className={`view-btn ${effectiveView === 'valve' ? 'active' : ''}`}
            id="btnViewValve"
            onClick={() => setCurrentView('valve')}
          >
            <i className="fa-solid fa-faucet-drip" /> 1. Vista por Válvula (3 Plantas &amp; 3
            Flujos)
          </button>
          {isAdmin && (
            <>
              <button
                className={`view-btn ${effectiveView === 'table' ? 'active' : ''}`}
                id="btnViewTable"
                onClick={() => setCurrentView('table')}
              >
                <i className="fa-solid fa-table" /> 2. Tabla Consolidada General (Módulos &amp;
                Válvulas)
              </button>
              <button
                className={`view-btn ${effectiveView === 'shoots' ? 'active' : ''}`}
                id="btnViewShoots"
                onClick={() => setCurrentView('shoots')}
              >
                <i className="fa-solid fa-list-ol" /> 3. Matriz Brote a Brote (15 Brotes / Planta)
              </button>
            </>
          )}
          <button
            className={`view-btn ${effectiveView === 'basales' ? 'active' : ''}`}
            id="btnViewBasales"
            onClick={() => setCurrentView('basales')}
          >
            <i className="fa-solid fa-seedling" /> {isAdmin ? '4.' : '2.'} Seguimiento Basales (3
            Flujos · Brotes 1–5)
          </button>
        </div>

        {effectiveView === 'valve' && (
          <ValveView
            valvesData={appState.valves}
            masterCatalog={masterCatalog}
            currentValveIndex={currentValveIndex}
            selectedModuleFilter={selectedModuleFilter}
            isEditMode={effectiveEditMode}
            isAdmin={isAdmin}
            weeklyPlantHistory={appState.weeklyPlantHistory || {}}
            defaultFundo={appState.fundo}
            activeWeek={appState.activeWeek}
            fechaEvaluacion={appState.fechaEvaluacion}
            fechaAnterior={appState.fechaAnterior}
            growthRateBasis={appState.growthRateBasis}
            onFilterByModule={handleFilterValvesByModule}
            onSelectValve={handleSelectValve}
            onAddNewValve={handleAddNewValve}
            onClearAllValvesForNewDay={handleClearAllValvesForNewDay}
            onDeleteValve={handleDeleteValve}
            onUpdateValveMeta={handleUpdateValveMeta}
            onAddPlantToValve={handleAddPlantToCurrentValve}
            onDeletePlantFromValve={handleDeletePlantFromCurrentValve}
            onUpdatePlantField={handleUpdatePlantField}
            onUpdateShootValue={(pIdx, flushKey, bIdx, prop, val) =>
              handleUpdateShootValue(currentValveIndex, pIdx, flushKey, bIdx, prop, val)
            }
            onSubmitAndNextValve={handleSubmitAndNextValve}
            onResetCurrentValveToZero={handleResetCurrentValveToZero}
            isSubmittingValve={isSubmittingValve}
            lastSubmissionNotice={lastSubmissionNotice}
            onDismissSubmissionNotice={() => setLastSubmissionNotice(null)}
          />
        )}

        {isAdmin && effectiveView === 'table' && (
          <ConsolidatedTableView
            valvesData={appState.valves}
            currentColumns={appState.columns}
            weeklyModuleData={appState.weeklyModuleData}
            weeklyPlantHistory={appState.weeklyPlantHistory || {}}
            masterCatalog={masterCatalog}
            defaultFundo={appState.fundo}
            activeWeek={appState.activeWeek}
            fechaEvaluacion={appState.fechaEvaluacion}
            fechaAnterior={appState.fechaAnterior}
            growthRateBasis={appState.growthRateBasis}
            titleTable={appState.titleTable || DEFAULT_HEADER_METADATA.titleTable}
            isEditMode={effectiveEditMode}
            onUpdateTitleTable={(title) =>
              updateStateAndPersist((prev) => ({ ...prev, titleTable: title }))
            }
            onAddNewValve={handleAddNewValve}
            onOpenNewColumn={() => setModalColumnOpen(true)}
            onDeleteColumn={handleDeleteColumn}
            onUpdateColumnTitle={(colId, newTitle) =>
              updateStateAndPersist((prev) => ({
                ...prev,
                columns: prev.columns.map((c) =>
                  c.id === colId ? { ...c, title: newTitle } : c,
                ),
              }))
            }
            onUpdateFlatCell={handleUpdateFlatCell}
            onOpenPlantDetail={(vIdx) => {
              handleSelectValve(vIdx);
              setCurrentView('valve');
            }}
          />
        )}

        {isAdmin && effectiveView === 'shoots' && (
          <ShootsMatrixView
            valvesData={appState.valves}
            onUpdateShootDirect={handleUpdateShootValue}
          />
        )}

        {effectiveView === 'basales' && (
          <BasalesTrackingView
            basalesData={appState.seguimientoBasales || []}
            masterCatalog={masterCatalog}
            currentIndex={currentBasalIndex}
            selectedModuleFilter={selectedBasalModuleFilter}
            isAdmin={isAdmin}
            fechaEvaluacion={appState.fechaEvaluacion}
            fechaAnterior={appState.fechaAnterior}
            growthRateBasis={appState.growthRateBasis}
            onFilterByModule={handleFilterBasalesByModule}
            onSelectEntry={handleSelectBasalEntry}
            onAddNewEntry={handleAddNewBasalEntry}
            onClearAllForNewDay={handleClearBasalesForNewDay}
            onDeleteEntry={handleDeleteBasalEntry}
            onUpdateEntryMeta={handleUpdateBasalMeta}
            onAddPlantToEntry={handleAddPlantToBasalEntry}
            onDeletePlantFromEntry={handleDeletePlantFromBasalEntry}
            onUpdatePlantField={handleUpdateBasalPlantField}
            onUpdateShootValue={handleUpdateBasalShootValue}
            onSubmitAndNext={() => void handleSubmitAndNextBasal()}
            onResetCurrentToZero={handleResetCurrentBasalToZero}
            isSubmitting={isSubmittingBasal}
            lastSubmissionNotice={lastBasalSubmissionNotice}
            onDismissSubmissionNotice={() => setLastBasalSubmissionNotice(null)}
          />
        )}

        {isAdmin && (
          <>
        <ChartsSection
          valvesData={appState.valves}
          weeklyModuleData={appState.weeklyModuleData}
          titleCharts={appState.titleCharts || DEFAULT_HEADER_METADATA.titleCharts}
          isEditMode={effectiveEditMode}
          onUpdateTitleCharts={(title) =>
            updateStateAndPersist((prev) => ({ ...prev, titleCharts: title }))
          }
          onRemoveHistoryModule={handleRemoveHistoryModule}
        />

        <GrowthRateSummarySection
          valvesData={appState.valves}
          masterCatalog={masterCatalog}
          weeklyModuleData={appState.weeklyModuleData}
          weeklyTurnoData={appState.weeklyTurnoData || {}}
          weeklyDates={appState.weeklyDates}
          activeWeek={appState.activeWeek}
          initialBasis={appState.growthRateBasis}
          titleGrowthSummary={
            appState.titleGrowthSummary || DEFAULT_HEADER_METADATA.titleGrowthSummary
          }
          isEditMode={isEditMode}
          onUpdateTitle={(title) =>
            updateStateAndPersist((prev) => ({ ...prev, titleGrowthSummary: title }))
          }
        />

        <KpisSection
          kpis={appState.kpis}
          valvesData={appState.valves}
          masterCatalog={masterCatalog}
          weeklyModuleData={appState.weeklyModuleData}
          weeklyTurnoData={appState.weeklyTurnoData || {}}
          weeklyPlantHistory={appState.weeklyPlantHistory || {}}
          defaultFundo={appState.fundo}
          weeklyDates={appState.weeklyDates}
          activeWeek={appState.activeWeek}
          fechaEvaluacion={appState.fechaEvaluacion}
          fechaAnterior={appState.fechaAnterior}
          growthRateBasis={appState.growthRateBasis}
          titleKpis={appState.titleKpis || DEFAULT_HEADER_METADATA.titleKpis}
          isEditMode={isEditMode}
          onUpdateTitleKpis={(title) =>
            updateStateAndPersist((prev) => ({ ...prev, titleKpis: title }))
          }
          onOpenNewMetric={() => setModalMetricOpen(true)}
          onUpdateKpiField={(idx, field, val) =>
            updateStateAndPersist((prev) => ({
              ...prev,
              kpis: prev.kpis.map((k, i) => (i === idx ? { ...k, [field]: val } : k)),
            }))
          }
          onRemoveKpi={handleRemoveKpi}
        />

        <AgronomySections
          isEditMode={isEditMode}
          showAgronomiaSection={showAgronomiaSection}
          titleAgronomia={appState.titleAgronomia || DEFAULT_HEADER_METADATA.titleAgronomia}
          notes={appState.notes}
          checklist={appState.checklist || DEFAULT_CHECKLIST}
          customSections={appState.customSections || []}
          onUpdateTitleAgronomia={(title) =>
            updateStateAndPersist((prev) => ({ ...prev, titleAgronomia: title }))
          }
          onUpdateNotes={(notes) => updateStateAndPersist((prev) => ({ ...prev, notes }))}
          onToggleChecklistItem={(id) =>
            updateStateAndPersist((prev) => ({
              ...prev,
              checklist: (prev.checklist || DEFAULT_CHECKLIST).map((item) =>
                item.id === id ? { ...item, checked: !item.checked } : item,
              ),
            }))
          }
          onUpdateChecklistText={(id, text) =>
            updateStateAndPersist((prev) => ({
              ...prev,
              checklist: (prev.checklist || DEFAULT_CHECKLIST).map((item) =>
                item.id === id ? { ...item, text } : item,
              ),
            }))
          }
          onAddChecklistItem={() => {
            const newItem: ChecklistItem = {
              id: 'chk-' + Date.now(),
              checked: false,
              text: 'Nueva tarea agronómica o de manejo...',
            };
            updateStateAndPersist((prev) => ({
              ...prev,
              checklist: [...(prev.checklist || DEFAULT_CHECKLIST), newItem],
            }));
          }}
          onRemoveChecklistItem={(id) =>
            updateStateAndPersist((prev) => ({
              ...prev,
              checklist: (prev.checklist || DEFAULT_CHECKLIST).filter((item) => item.id !== id),
            }))
          }
          onHideAgronomiaSection={() => {
            setDialogRequest({
              mode: 'confirm',
              title: 'Eliminar Sección',
              message: '¿Estás seguro de eliminar esta sección?',
              onConfirm: () => setShowAgronomiaSection(false),
            });
          }}
          onAddCustomSection={handleAddCustomSection}
          onUpdateCustomSectionTitle={(id, title) =>
            updateStateAndPersist((prev) => ({
              ...prev,
              customSections: (prev.customSections || []).map((s) =>
                s.id === id ? { ...s, title } : s,
              ),
            }))
          }
          onUpdateCustomSectionNotes={(id, notes) =>
            updateStateAndPersist((prev) => ({
              ...prev,
              customSections: (prev.customSections || []).map((s) =>
                s.id === id ? { ...s, notes } : s,
              ),
            }))
          }
          onRemoveCustomSection={(id) => {
            setDialogRequest({
              mode: 'confirm',
              title: 'Eliminar Sección',
              message: '¿Estás seguro de eliminar esta sección?',
              onConfirm: () => {
                updateStateAndPersist((prev) => ({
                  ...prev,
                  customSections: (prev.customSections || []).filter((s) => s.id !== id),
                }));
              },
            });
          }}
        />
          </>
        )}
      </div>

      {isAdmin && (
        <>
          <NewMetricModal
            open={modalMetricOpen}
            onClose={() => setModalMetricOpen(false)}
            onCreate={handleCreateCustomMetric}
          />

          <NewColumnModal
            open={modalColumnOpen}
            onClose={() => setModalColumnOpen(false)}
            onCreate={handleCreateCustomColumn}
          />

          <FirebaseModal
            open={modalFirebaseOpen}
            firestoreOnline={firestoreOnline}
            firestoreStatusText={firestoreStatusText}
            initialApiKey={getActiveFirebaseApiKey()}
            activeDocId={getEvaluationDocId(activeUser?.id || 'default')}
            workspaceSummaries={workspaceSummaries}
            isLoadingSummaries={isLoadingSummaries}
            onRefreshSummaries={() => void refreshCloudSummaries()}
            onExportConsolidatedExcel={() => void handleExportConsolidatedExcel()}
            onClose={() => setModalFirebaseOpen(false)}
            onForceSync={handleForceSyncToFirestore}
            onForceReload={handleForceReloadFromFirestore}
            onSaveSettings={handleSaveFirebaseSettings}
          />

          <MasterCatalogModal
            open={modalCatalogOpen}
            catalog={masterCatalog}
            onClose={() => setModalCatalogOpen(false)}
            onSaveCatalog={handleSaveMasterCatalog}
            onNotify={notify}
          />
        </>
      )}

      <ActionDialogModal
        dialog={dialogRequest}
        onClose={() => setDialogRequest(null)}
        lookupAutoCatalog={lookupAutoCatalog}
      />

      <EvaluatorProfileModal
        open={modalUserOpen}
        mandatory={!activeUser}
        activeUser={activeUser}
        isAdmin={isAdmin}
        users={registeredUsers}
        isLoadingUsers={isLoadingUsers}
        workspaceSummaries={workspaceSummaries}
        isLoadingSummaries={isLoadingSummaries}
        onRefreshSummaries={() => void refreshCloudSummaries()}
        onClose={() => setModalUserOpen(false)}
        onSelectUser={(user) => void handleSwitchUser(user)}
        onCreateUser={(name) => void handleCreateAndSelectUser(name)}
        onExportConsolidatedExcel={() => void handleExportConsolidatedExcel()}
        onOpenAdminModal={() => setModalAdminOpen(true)}
      />

      <AdminAccessModal
        open={modalAdminOpen}
        isAdmin={isAdmin}
        onClose={() => setModalAdminOpen(false)}
        onUnlock={handleUnlockAdmin}
        onLock={handleLockAdmin}
        onChangePin={handleChangeAdminPin}
      />

      <footer>
        <p>
          <strong>Reiter Peruvian Berry S.A.C.</strong> &copy; 2026 - Control y Registro de
          Fenología de Arándanos
        </p>
        <p style={{ marginTop: '4px' }}>
          {isAdmin
            ? 'Modo Administradora: acceso total a reportería, descargas y configuración.'
            : 'Modo Evaluadora: solo ingreso y envío de registros de campo.'}
        </p>
      </footer>
    </div>
  );
}
