import { createZeroShoots, MODULE_OPTIONS, VARIETY_OPTIONS } from '../data/defaults';
import type {
  BasalTrackingEntry,
  FlattenedPlantRow,
  GrowthRateBasis,
  KpiCard,
  MasterCatalogItem,
  NumericInput,
  PlantData,
  PlantLengthHistoryEntry,
  ShootMeasurement,
  ValveData,
  WeeklyModuleData,
  WeeklyModuleStats,
  WeeklyPlantHistory,
  WeeklyTurnoData,
  WeeklyTurnoStats,
} from '../types/phenology';

export function normalizeWeekKey(week: string): string {
  const cleaned = (week || '').replace(/^\s*semana\s+/i, '').trim();
  return cleaned || '47';
}

export function normalizeModuleNumber(raw?: string): string {
  const str = (raw || '').trim();
  const base = str.replace(/\([^)]*\)/g, '').trim();
  const digits = base.replace(/\D+/g, '');
  if (digits) return digits;
  const cleaned = base.replace(/^\s*(m[oó]dulo|mod\.?|m\.?)\s*#?-?/i, '').trim();
  return cleaned || '1';
}

export function normalizeTurnoNumber(raw?: string): string {
  const str = (raw || '').trim();
  if (!str) return '1';
  const digits = str.replace(/\D+/g, '');
  if (digits) return digits;
  const letterMatch = str.replace(/^\s*turno\s+/i, '').trim().toUpperCase();
  if (/^[A-Z]$/.test(letterMatch)) {
    return String(letterMatch.charCodeAt(0) - 64);
  }
  return '1';
}

export function normalizeValveNumber(valvula?: string): string {
  const raw = (valvula || '').trim();
  const cleaned = raw.replace(/^\s*(v[aá]lvula|valv\.?|v\.?)\s*#?-?/i, '').trim();
  return cleaned || '01';
}

export function splitHeaderModuleAndTurno(
  rawModulo?: string,
  rawTurno?: string,
): { modulo: string; turno: string } {
  const modStr = (rawModulo || '').trim();
  const turnoStr = (rawTurno || '').trim();
  if (!turnoStr && modStr) {
    const match = modStr.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (match) {
      return {
        modulo: normalizeModuleNumber(match[1]),
        turno: normalizeTurnoNumber(match[2]),
      };
    }
  }
  return {
    modulo: normalizeModuleNumber(modStr),
    turno: normalizeTurnoNumber(turnoStr),
  };
}

export function normalizeVarietyOption(raw?: string): string {
  const trimmed = (raw || '').trim().toLowerCase();
  const matched = VARIETY_OPTIONS.find((opt) => opt.toLowerCase() === trimmed);
  return matched || VARIETY_OPTIONS[0];
}

export function normalizeModuleOption(raw?: string): string {
  const num = normalizeModuleNumber(raw);
  return (MODULE_OPTIONS as readonly string[]).includes(num) ? num : '1';
}

export function normalizeMasterCatalog(catalog: MasterCatalogItem[]): MasterCatalogItem[] {
  return (catalog || []).map((item) => ({
    modulo: normalizeModuleNumber(item.modulo),
    turno: normalizeTurnoNumber(item.turno),
    valvula: normalizeValveNumber(item.valvula),
    variedad: normalizeVarietyOption(item.variedad),
  }));
}

export function normalizeValvesList(
  valves: ValveData[],
  catalog: MasterCatalogItem[] = [],
): ValveData[] {
  return (valves || []).map((v) => {
    const mod = normalizeModuleNumber(v.modulo);
    const val = normalizeValveNumber(v.nombre);
    const catMatch = getAutoCatalogMatch(catalog, mod, val);
    const turnoRaw = v.turno || catMatch?.turno;
    return {
      ...v,
      nombre: val,
      modulo: mod,
      turno: normalizeTurnoNumber(turnoRaw),
      variedad: normalizeVarietyOption(v.variedad),
    };
  });
}

export function normalizeWeeklyModuleData(data: WeeklyModuleData): WeeklyModuleData {
  const result: WeeklyModuleData = {};
  Object.keys(data || {}).forEach((k) => {
    const nk = normalizeWeekKey(k);
    const weekObj = data[k] || {};
    const normalizedMods: Record<string, WeeklyModuleStats> = { ...(result[nk] || {}) };
    Object.keys(weekObj).forEach((mKey) => {
      const nm = normalizeModuleNumber(mKey);
      normalizedMods[nm] = weekObj[mKey];
    });
    result[nk] = normalizedMods;
  });
  return result;
}

export function normalizeWeeklyTurnoData(data: WeeklyTurnoData): WeeklyTurnoData {
  const result: WeeklyTurnoData = {};
  Object.keys(data || {}).forEach((k) => {
    const nk = normalizeWeekKey(k);
    const weekMap = data[k] || {};
    const normalizedMap: Record<string, WeeklyTurnoStats> = { ...(result[nk] || {}) };
    Object.entries(weekMap).forEach(([, stats]) => {
      const nm = normalizeModuleNumber(stats.modulo);
      const nt = normalizeTurnoNumber(stats.turno);
      const nKey = `${nm}||${nt}`;
      normalizedMap[nKey] = {
        ...stats,
        modulo: nm,
        turno: nt,
      };
    });
    result[nk] = normalizedMap;
  });
  return result;
}

export const LEGACY_NON_EXISTENT_MODULES = ['10', '11', '101'];

export function pruneModulesFromHistory(
  weeklyModuleData: WeeklyModuleData,
  weeklyTurnoData: WeeklyTurnoData,
  weeklyPlantHistory: WeeklyPlantHistory = {},
  modulesToRemove: string[] = LEGACY_NON_EXISTENT_MODULES,
): {
  weeklyModuleData: WeeklyModuleData;
  weeklyTurnoData: WeeklyTurnoData;
  weeklyPlantHistory: WeeklyPlantHistory;
  changed: boolean;
} {
  const removeSet = new Set(modulesToRemove.map((m) => normalizeModuleNumber(m)));
  let changed = false;

  const cleanModuleData: WeeklyModuleData = {};
  Object.entries(weeklyModuleData || {}).forEach(([weekKey, weekObj]) => {
    const cleanWeek: Record<string, WeeklyModuleStats> = {};
    Object.entries(weekObj || {}).forEach(([mKey, stats]) => {
      if (removeSet.has(normalizeModuleNumber(mKey))) {
        changed = true;
      } else {
        cleanWeek[mKey] = stats;
      }
    });
    cleanModuleData[weekKey] = cleanWeek;
  });

  const cleanTurnoData: WeeklyTurnoData = {};
  Object.entries(weeklyTurnoData || {}).forEach(([weekKey, weekMap]) => {
    const cleanWeek: Record<string, WeeklyTurnoStats> = {};
    Object.entries(weekMap || {}).forEach(([mtKey, stats]) => {
      const modFromStats = stats?.modulo
        ? normalizeModuleNumber(stats.modulo)
        : normalizeModuleNumber(mtKey.split('||')[0]);
      if (removeSet.has(modFromStats)) {
        changed = true;
      } else {
        cleanWeek[mtKey] = stats;
      }
    });
    cleanTurnoData[weekKey] = cleanWeek;
  });

  const cleanPlantHistory: WeeklyPlantHistory = {};
  Object.entries(weeklyPlantHistory || {}).forEach(([weekKey, weekMap]) => {
    const cleanWeek: Record<string, PlantLengthHistoryEntry> = {};
    Object.entries(weekMap || {}).forEach(([pKey, entry]) => {
      if (entry && removeSet.has(normalizeModuleNumber(entry.modulo))) {
        changed = true;
      } else {
        cleanWeek[pKey] = entry;
      }
    });
    if (Object.keys(cleanWeek).length > 0) {
      cleanPlantHistory[weekKey] = cleanWeek;
    }
  });

  return {
    weeklyModuleData: cleanModuleData,
    weeklyTurnoData: cleanTurnoData,
    weeklyPlantHistory: cleanPlantHistory,
    changed,
  };
}

export function cleanupOrphanedModuleInActiveWeek(
  weeklyModuleData: WeeklyModuleData,
  weeklyTurnoData: WeeklyTurnoData,
  activeWeek: string,
  oldMod: string,
  remainingValves: ValveData[],
): {
  weeklyModuleData: WeeklyModuleData;
  weeklyTurnoData: WeeklyTurnoData;
} {
  const normOld = normalizeModuleNumber(oldMod);
  const normWeek = normalizeWeekKey(activeWeek);
  const stillExists = remainingValves.some((v) => normalizeModuleNumber(v.modulo) === normOld);
  if (stillExists) {
    return { weeklyModuleData, weeklyTurnoData };
  }

  const nextModData: WeeklyModuleData = { ...weeklyModuleData };
  if (nextModData[normWeek]) {
    const filteredWeek: Record<string, WeeklyModuleStats> = {};
    Object.entries(nextModData[normWeek]).forEach(([k, val]) => {
      if (normalizeModuleNumber(k) !== normOld) {
        filteredWeek[k] = val;
      }
    });
    nextModData[normWeek] = filteredWeek;
  }

  const nextTurnoData: WeeklyTurnoData = { ...weeklyTurnoData };
  if (nextTurnoData[normWeek]) {
    const filteredTurno: Record<string, WeeklyTurnoStats> = {};
    Object.entries(nextTurnoData[normWeek]).forEach(([k, val]) => {
      const m = val?.modulo ? normalizeModuleNumber(val.modulo) : normalizeModuleNumber(k.split('||')[0]);
      if (m !== normOld) {
        filteredTurno[k] = val;
      }
    });
    nextTurnoData[normWeek] = filteredTurno;
  }

  return { weeklyModuleData: nextModData, weeklyTurnoData: nextTurnoData };
}

export function normalizeWeeklyDates(dates: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  Object.keys(dates || {}).forEach((k) => {
    const nk = normalizeWeekKey(k);
    if (dates[k]) result[nk] = dates[k];
  });
  return result;
}

export function getSortedWeekKeys(weeklyModuleData: WeeklyModuleData): string[] {
  return Object.keys(weeklyModuleData).sort((a, b) => {
    const na = parseFloat(a);
    const nb = parseFloat(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b);
  });
}

export function getPreviousWeekKey(
  weeklyModuleData: WeeklyModuleData,
  activeWeek: string,
): string | null {
  const keys = getSortedWeekKeys(weeklyModuleData);
  const normActive = normalizeWeekKey(activeWeek);
  const idx = keys.indexOf(normActive);
  if (idx > 0) return keys[idx - 1];
  return null;
}

export function getDaysBetweenDates(fechaAnterior?: string, fechaEvaluacion?: string): number {
  if (!fechaAnterior || !fechaEvaluacion) return 0;
  const parseYmd = (raw: string) => {
    const clean = raw.trim().slice(0, 10);
    let parts: number[];
    if (clean.includes('-')) {
      parts = clean.split('-').map(Number);
      if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
      return Date.UTC(parts[0], parts[1] - 1, parts[2]);
    }
    if (clean.includes('/')) {
      parts = clean.split('/').map(Number);
      if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
      // DD/MM/YYYY vs YYYY/MM/DD
      if (parts[0] > 31) return Date.UTC(parts[0], parts[1] - 1, parts[2]);
      return Date.UTC(parts[2], parts[1] - 1, parts[0]);
    }
    return null;
  };
  const tPrev = parseYmd(fechaAnterior);
  const tCurr = parseYmd(fechaEvaluacion);
  if (tPrev === null || tCurr === null) return 0;
  const diff = Math.round((tCurr - tPrev) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 0;
}

export function addDaysToYmd(ymd: string, days: number): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return new Date().toISOString().slice(0, 10);
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return dt.toISOString().slice(0, 10);
}

export function formatDisplayDate(ymd?: string): string {
  if (!ymd) return '-';
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  const d = parseInt(parts[2], 10);
  const m = parseInt(parts[1], 10);
  if (Number.isNaN(d) || Number.isNaN(m)) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return `${d}/${m}/${parts[0]}`;
}

export function getAutoCatalogMatch(
  masterCatalog: MasterCatalogItem[],
  modulo: string,
  valvula: string,
): MasterCatalogItem | null {
  if (!valvula) return null;
  const cleanV = normalizeValveKeyForLookup(valvula);
  const cleanM = normalizeModuleNumber(modulo);

  let match = masterCatalog.find((item) => {
    const itemV = normalizeValveKeyForLookup(item.valvula);
    const itemM = normalizeModuleNumber(item.modulo);
    return itemV === cleanV && itemM === cleanM;
  });

  if (!match) {
    match = masterCatalog.find((item) => {
      const itemV = normalizeValveKeyForLookup(item.valvula);
      return itemV === cleanV;
    });
  }

  return match || null;
}

export function resolveValveTurno(
  valve: ValveData,
  masterCatalog: MasterCatalogItem[] = [],
): string {
  if (valve.turno && valve.turno.trim()) return normalizeTurnoNumber(valve.turno);
  const match = getAutoCatalogMatch(masterCatalog, valve.modulo, valve.nombre);
  if (match?.turno && match.turno.trim()) return normalizeTurnoNumber(match.turno);
  const parenMatch = (valve.modulo || '').match(/\(([^)]+)\)/);
  if (parenMatch) return normalizeTurnoNumber(parenMatch[1]);
  return '1';
}

export function normalizeFundoKey(raw?: string): string {
  return (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeValveKeyForLookup(raw?: string): string {
  const norm = normalizeValveNumber(raw).trim().toLowerCase().replace(/\s+/g, '');
  const match = norm.match(/^0*(\d+)([a-z].*)?$/i);
  if (match) {
    return `${match[1]}${(match[2] || '').toLowerCase()}`;
  }
  return norm;
}

export function normalizePlantKey(raw?: string): string {
  const cleaned = (raw || '').trim();
  const match =
    cleaned.match(/^(?:planta|pta\.?|p-?)\s*0*(\d+)$/i) || cleaned.match(/^0*(\d+)$/);
  if (match) return match[1];
  return cleaned.toLowerCase().replace(/\s+/g, ' ');
}

export function buildPlantHistoryKey(
  fundo: string,
  modulo: string,
  turno: string,
  valvula: string,
  planta: string,
): string {
  return [
    normalizeFundoKey(fundo),
    normalizeModuleNumber(modulo),
    normalizeTurnoNumber(turno),
    normalizeValveKeyForLookup(valvula),
    normalizePlantKey(planta),
  ].join('||');
}

function hasValidNumber(val: NumericInput | undefined | null): boolean {
  if (val === undefined || val === null || val === '') return false;
  return !Number.isNaN(Number(val));
}

export function hasShootMeasurements(
  shootsArr: ShootMeasurement[] | undefined,
  prop?: 'longitud' | 'diametro',
): boolean {
  if (!shootsArr || shootsArr.length === 0) return false;
  return shootsArr.some((s) => {
    if (prop) return hasValidNumber(s[prop]);
    return hasValidNumber(s.longitud) || hasValidNumber(s.diametro);
  });
}

export function hasPlantInputData(plant: PlantData): boolean {
  if (
    hasValidNumber(plant.cant_flujo1) ||
    hasValidNumber(plant.cant_flujo2) ||
    hasValidNumber(plant.cant_flujo3) ||
    hasValidNumber(plant.induccion) ||
    hasValidNumber(plant.inactivos) ||
    hasValidNumber(plant.vigorosos) ||
    hasValidNumber(plant.no_vigorosos) ||
    hasValidNumber(plant.basales) ||
    hasValidNumber(plant.retonos) ||
    hasValidNumber(plant.despunte) ||
    hasValidNumber(plant.altura_planta) ||
    hasValidNumber(plant.prev_long_f1) ||
    hasValidNumber(plant.prev_long_f2) ||
    hasValidNumber(plant.prev_long_f3)
  ) {
    return true;
  }
  if ((plant.observaciones || '').trim() !== '') return true;
  if (
    hasShootMeasurements(plant.flujo1) ||
    hasShootMeasurements(plant.flujo2) ||
    hasShootMeasurements(plant.flujo3)
  ) {
    return true;
  }
  if (plant.customFields) {
    return Object.values(plant.customFields).some((v) => String(v ?? '').trim() !== '');
  }
  return false;
}

const LEGACY_DEMO_OBSERVATIONS = new Set([
  'Brote apical con excelente vigor',
  'Buen equilibrio foliar',
  'Módulo 2 con crecimiento inicial',
]);

export function isUntouchedDemoValve(valve: ValveData): boolean {
  if (valve.submittedAt || valve.updatedAt) return false;
  if (!['V-01', 'V-02', 'V-03'].includes(valve.id)) return false;
  const firstObs = valve.plantas?.[0]?.observaciones || '';
  return LEGACY_DEMO_OBSERVATIONS.has(firstObs);
}

export function hasValveInputData(valve: ValveData): boolean {
  if (isUntouchedDemoValve(valve)) return false;
  return (valve.plantas || []).some((plant) => hasPlantInputData(plant));
}

function normalizeFiveShoots(arr?: ShootMeasurement[]): ShootMeasurement[] {
  if (arr && arr.length === 5) return arr;
  return [1, 2, 3, 4, 5].map((num, idx) => ({
    num,
    longitud: arr?.[idx]?.longitud ?? '',
    diametro: arr?.[idx]?.diametro ?? '',
  }));
}

function normalizeBasalPlant(plant: Partial<PlantData>, idx: number): PlantData {
  return {
    id: plant.id || `P-${idx + 1}`,
    nombre: plant.nombre || `Planta ${idx + 1}`,
    cant_flujo1: plant.cant_flujo1 ?? '',
    cant_flujo2: plant.cant_flujo2 ?? '',
    cant_flujo3: plant.cant_flujo3 ?? '',
    prev_long_f1: plant.prev_long_f1,
    prev_long_f2: plant.prev_long_f2,
    prev_long_f3: plant.prev_long_f3,
    induccion: plant.induccion ?? '',
    inactivos: plant.inactivos ?? '',
    vigorosos: plant.vigorosos ?? '',
    no_vigorosos: plant.no_vigorosos ?? '',
    basales: plant.basales ?? '',
    retonos: plant.retonos ?? '',
    despunte: plant.despunte ?? '',
    altura_planta: plant.altura_planta ?? '',
    dias: plant.dias ?? 7,
    observaciones: plant.observaciones ?? '',
    flujo1: normalizeFiveShoots(plant.flujo1),
    flujo2: normalizeFiveShoots(plant.flujo2),
    flujo3: normalizeFiveShoots(plant.flujo3),
  };
}

export function getBasalEntryPlants(entry: BasalTrackingEntry): PlantData[] {
  if (!entry) return [1, 2, 3].map((n) => normalizeBasalPlant({}, n - 1));
  if (entry.plantas && entry.plantas.length > 0) {
    return entry.plantas.map((p, idx) => normalizeBasalPlant(p, idx));
  }
  const rawFlujo1 =
    hasShootMeasurements(entry.flujo1) || !hasShootMeasurements(entry.brotes)
      ? entry.flujo1
      : entry.brotes;
  const legacyPlant1 = normalizeBasalPlant(
    {
      id: 'P-1',
      nombre: 'Planta 1',
      cant_flujo1: entry.cant_flujo1,
      cant_flujo2: entry.cant_flujo2,
      cant_flujo3: entry.cant_flujo3,
      prev_long_f1: entry.prev_long_f1,
      prev_long_f2: entry.prev_long_f2,
      prev_long_f3: entry.prev_long_f3,
      induccion: entry.induccion,
      inactivos: entry.inactivos,
      vigorosos: entry.vigorosos,
      no_vigorosos: entry.no_vigorosos,
      basales: entry.basales,
      retonos: entry.retonos,
      despunte: entry.despunte,
      altura_planta: entry.altura_planta,
      dias: entry.dias,
      observaciones: entry.observaciones,
      flujo1: rawFlujo1,
      flujo2: entry.flujo2,
      flujo3: entry.flujo3,
    },
    0,
  );
  return [legacyPlant1, normalizeBasalPlant({}, 1), normalizeBasalPlant({}, 2)];
}

export function hasBasalEntryInputData(entry: BasalTrackingEntry): boolean {
  if (!entry) return false;
  return getBasalEntryPlants(entry).some((p) => hasPlantInputData(p));
}

export function filterBasalEntryPlantsWithData(entry: BasalTrackingEntry): PlantData[] {
  if (!entry) return [];
  return getBasalEntryPlants(entry).filter((p) => hasPlantInputData(p));
}

export function normalizeBasalesList(
  list: BasalTrackingEntry[],
  catalog: MasterCatalogItem[] = [],
): BasalTrackingEntry[] {
  return (list || []).map((entry) => {
    const mod = normalizeModuleNumber(entry.modulo);
    const val = normalizeValveNumber(entry.valvula);
    const catMatch = getAutoCatalogMatch(catalog, mod, val);
    const turnoRaw = entry.turno || catMatch?.turno;
    const plantas = getBasalEntryPlants(entry);
    return {
      id: entry.id,
      modulo: mod,
      valvula: val,
      turno: normalizeTurnoNumber(turnoRaw),
      fundo: entry.fundo,
      variedad: normalizeVarietyOption(entry.variedad),
      evaluador: entry.evaluador,
      fechaEvaluacion: entry.fechaEvaluacion,
      fechaAnterior: entry.fechaAnterior,
      submittedAt: entry.submittedAt,
      updatedAt: entry.updatedAt,
      observaciones: entry.observaciones ?? '',
      plantas,
    };
  });
}

export function filterValvesWithInputData(
  valves: ValveData[],
): { valve: ValveData; vIdx: number; plants: { plant: PlantData; pIdx: number }[] }[] {
  const result: {
    valve: ValveData;
    vIdx: number;
    plants: { plant: PlantData; pIdx: number }[];
  }[] = [];

  (valves || []).forEach((valve, vIdx) => {
    if (isUntouchedDemoValve(valve)) return;
    const activePlants: { plant: PlantData; pIdx: number }[] = [];
    (valve.plantas || []).forEach((plant, pIdx) => {
      if (hasPlantInputData(plant)) {
        activePlants.push({ plant, pIdx });
      }
    });
    if (activePlants.length > 0) {
      result.push({ valve, vIdx, plants: activePlants });
    }
  });

  return result;
}

export function getShootsAvg(
  shootsArr: ShootMeasurement[] | undefined,
  prop: 'longitud' | 'diametro',
): number {
  if (!shootsArr || shootsArr.length === 0) return 0;
  let sum = 0;
  let count = 0;
  shootsArr.forEach((s) => {
    const raw = s[prop];
    if (raw === '' || raw === undefined || raw === null) return;
    const num = Number(raw);
    if (!Number.isNaN(num)) {
      sum += num;
      count++;
    }
  });
  if (count === 0) return 0;
  return +(sum / count).toFixed(1);
}

export function averageActiveFlushes(values: number[], activeFlags: boolean[]): number {
  let sum = 0;
  let count = 0;
  values.forEach((val, idx) => {
    if (activeFlags[idx]) {
      sum += val;
      count++;
    }
  });
  if (count === 0) return 0;
  return +(sum / count).toFixed(1);
}

export function toNumericValue(val: NumericInput | undefined, fallback = 0): number {
  if (val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isNaN(n) ? fallback : n;
}

export function extractPlantHistoryFromValves(
  valves: ValveData[],
  masterCatalog: MasterCatalogItem[] = [],
  defaultFundo = '',
  fecha?: string,
): Record<string, PlantLengthHistoryEntry> {
  const entries: Record<string, PlantLengthHistoryEntry> = {};
  (valves || []).forEach((valve) => {
    if (isUntouchedDemoValve(valve)) return;
    const fundo = valve.fundo || defaultFundo || '';
    const modulo = normalizeModuleNumber(valve.modulo);
    const turno = resolveValveTurno(valve, masterCatalog);
    const valvula = normalizeValveNumber(valve.nombre);

    (valve.plantas || []).forEach((plant) => {
      const f2 = plant.flujo2 || createZeroShoots();
      const hasF1 = hasShootMeasurements(plant.flujo1, 'longitud');
      const hasF2 = hasShootMeasurements(f2, 'longitud');
      const hasF3 = hasShootMeasurements(plant.flujo3, 'longitud');
      if (!hasF1 && !hasF2 && !hasF3) return;

      const f1Long = getShootsAvg(plant.flujo1, 'longitud');
      const f2Long = getShootsAvg(f2, 'longitud');
      const f3Long = getShootsAvg(plant.flujo3, 'longitud');
      const longProm = averageActiveFlushes([f1Long, f2Long, f3Long], [hasF1, hasF2, hasF3]);

      const key = buildPlantHistoryKey(fundo, modulo, turno, valvula, plant.nombre);
      entries[key] = {
        fundo,
        modulo,
        turno,
        valvula,
        variedad: valve.variedad,
        planta: plant.nombre,
        f1_long: f1Long,
        f2_long: f2Long,
        f3_long: f3Long,
        long_prom: longProm,
        has_f1: hasF1,
        has_f2: hasF2,
        has_f3: hasF3,
        fecha,
        updatedAt: valve.updatedAt || Date.now(),
      };
    });
  });
  return entries;
}

export interface ResolvePrevLengthContext {
  fundo?: string;
  modulo: string;
  turno?: string;
  valvula?: string;
  weeklyPlantHistory?: WeeklyPlantHistory;
  activeWeek: string;
}

export function resolvePlantPreviousLengths(
  plant: PlantData,
  context: ResolvePrevLengthContext,
): {
  prevF1: number;
  prevF2: number;
  prevF3: number;
  prevProm: number;
  hasPrevF1: boolean;
  hasPrevF2: boolean;
  hasPrevF3: boolean;
  hasPrevData: boolean;
} {
  const manualF1 = hasValidNumber(plant.prev_long_f1);
  const manualF2 = hasValidNumber(plant.prev_long_f2);
  const manualF3 = hasValidNumber(plant.prev_long_f3);

  let histMatch: PlantLengthHistoryEntry | undefined;
  const historyMap = context.weeklyPlantHistory;
  if (historyMap) {
    const normActive = normalizeWeekKey(context.activeWeek);
    const activeNum = parseFloat(normActive);
    const allWeekKeys = Object.keys(historyMap).sort((a, b) => {
      const na = parseFloat(a);
      const nb = parseFloat(b);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return a.localeCompare(b);
    });

    const priorWeeks = allWeekKeys
      .filter((w) => {
        const nw = normalizeWeekKey(w);
        if (nw === normActive) return false;
        const wn = parseFloat(nw);
        if (!Number.isNaN(wn) && !Number.isNaN(activeNum)) {
          return wn < activeNum;
        }
        return nw.localeCompare(normActive) < 0;
      })
      .reverse();

    const lookupKey = buildPlantHistoryKey(
      context.fundo || '',
      context.modulo,
      context.turno || '1',
      context.valvula || '',
      plant.nombre,
    );

    for (const w of priorWeeks) {
      const found = historyMap[w]?.[lookupKey];
      if (found) {
        histMatch = found;
        break;
      }
    }
  }

  const histHasF1 = Boolean(histMatch && (histMatch.has_f1 ?? histMatch.f1_long > 0));
  const histHasF2 = Boolean(histMatch && (histMatch.has_f2 ?? histMatch.f2_long > 0));
  const histHasF3 = Boolean(histMatch && (histMatch.has_f3 ?? histMatch.f3_long > 0));

  const hasPrevF1 = manualF1 || histHasF1;
  const hasPrevF2 = manualF2 || histHasF2;
  const hasPrevF3 = manualF3 || histHasF3;
  const hasPrevData = hasPrevF1 || hasPrevF2 || hasPrevF3;

  if (!hasPrevData) {
    return {
      prevF1: 0,
      prevF2: 0,
      prevF3: 0,
      prevProm: 0,
      hasPrevF1: false,
      hasPrevF2: false,
      hasPrevF3: false,
      hasPrevData: false,
    };
  }

  const prevF1 = manualF1
    ? toNumericValue(plant.prev_long_f1, 0)
    : histHasF1 && histMatch
      ? histMatch.f1_long
      : 0;

  const prevF2 = manualF2
    ? toNumericValue(plant.prev_long_f2, 0)
    : histHasF2 && histMatch
      ? histMatch.f2_long
      : 0;

  const prevF3 = manualF3
    ? toNumericValue(plant.prev_long_f3, 0)
    : histHasF3 && histMatch
      ? histMatch.f3_long
      : 0;

  const prevProm = averageActiveFlushes([prevF1, prevF2, prevF3], [hasPrevF1, hasPrevF2, hasPrevF3]);
  return { prevF1, prevF2, prevF3, prevProm, hasPrevF1, hasPrevF2, hasPrevF3, hasPrevData };
}

export interface CalcOptions {
  weeklyModuleData?: WeeklyModuleData;
  weeklyPlantHistory?: WeeklyPlantHistory;
  activeWeek?: string;
  fechaEvaluacion?: string;
  fechaAnterior?: string;
  growthRateBasis?: GrowthRateBasis;
  masterCatalog?: MasterCatalogItem[];
  defaultFundo?: string;
  onlyWithInput?: boolean;
}

export function getFlattenedPlantRows(
  valvesData: ValveData[],
  options: CalcOptions = {},
): FlattenedPlantRow[] {
  const {
    weeklyPlantHistory = {},
    activeWeek = '47',
    fechaEvaluacion = '',
    fechaAnterior = '',
    growthRateBasis = 'global',
    masterCatalog = [],
    defaultFundo = '',
    onlyWithInput = false,
  } = options;

  const diasEval = getDaysBetweenDates(fechaAnterior, fechaEvaluacion);
  const rows: FlattenedPlantRow[] = [];

  valvesData.forEach((valve, vIdx) => {
    if (onlyWithInput && isUntouchedDemoValve(valve)) return;

    const fundo = valve.fundo || defaultFundo || 'San Antonio';
    const modulo = normalizeModuleNumber(valve.modulo);
    const turno = resolveValveTurno(valve, masterCatalog);
    const valvulaNum = normalizeValveNumber(valve.nombre);

    valve.plantas.forEach((plant, pIdx) => {
      if (onlyWithInput && !hasPlantInputData(plant)) return;

      const flujo2 = plant.flujo2 || createZeroShoots();
      const hasF1Long = hasShootMeasurements(plant.flujo1, 'longitud');
      const hasF2Long = hasShootMeasurements(flujo2, 'longitud');
      const hasF3Long = hasShootMeasurements(plant.flujo3, 'longitud');
      const hasF1Diam = hasShootMeasurements(plant.flujo1, 'diametro');
      const hasF2Diam = hasShootMeasurements(flujo2, 'diametro');
      const hasF3Diam = hasShootMeasurements(plant.flujo3, 'diametro');

      const f1Long = getShootsAvg(plant.flujo1, 'longitud');
      const f1Diam = getShootsAvg(plant.flujo1, 'diametro');
      const f2Long = getShootsAvg(flujo2, 'longitud');
      const f2Diam = getShootsAvg(flujo2, 'diametro');
      const f3Long = getShootsAvg(plant.flujo3, 'longitud');
      const f3Diam = getShootsAvg(plant.flujo3, 'diametro');

      const longProm = averageActiveFlushes(
        [f1Long, f2Long, f3Long],
        [hasF1Long, hasF2Long, hasF3Long],
      );
      const diamProm = averageActiveFlushes(
        [f1Diam, f2Diam, f3Diam],
        [hasF1Diam, hasF2Diam, hasF3Diam],
      );

      const { prevF1, prevF2, prevF3, prevProm, hasPrevF1, hasPrevF2, hasPrevF3, hasPrevData } =
        resolvePlantPreviousLengths(plant, {
          fundo,
          modulo,
          turno,
          valvula: valvulaNum,
          weeklyPlantHistory,
          activeWeek,
        });

      const effectiveDays = diasEval > 0 ? diasEval : plant.dias || 0;
      const tasaF1 =
        effectiveDays > 0 && hasPrevF1 && hasF1Long
          ? +((f1Long - prevF1) / effectiveDays).toFixed(2)
          : 0;
      const tasaF2 =
        effectiveDays > 0 && hasPrevF2 && hasF2Long
          ? +((f2Long - prevF2) / effectiveDays).toFixed(2)
          : 0;
      const tasaF3 =
        effectiveDays > 0 && hasPrevF3 && hasF3Long
          ? +((f3Long - prevF3) / effectiveDays).toFixed(2)
          : 0;
      const tasaGlobal =
        effectiveDays > 0 && hasPrevData && (hasF1Long || hasF2Long || hasF3Long)
          ? +((longProm - prevProm) / effectiveDays).toFixed(2)
          : 0;

      let tasa = tasaGlobal;
      if (growthRateBasis === 'flujo1') tasa = tasaF1;
      else if (growthRateBasis === 'flujo2') tasa = tasaF2;
      else if (growthRateBasis === 'flujo3') tasa = tasaF3;

      const cantF1 = toNumericValue(plant.cant_flujo1, 0);
      const cantF2 = toNumericValue(plant.cant_flujo2, 0);
      const cantF3 = toNumericValue(plant.cant_flujo3, 0);
      const totalBrotes = cantF1 + cantF2 + cantF3;

      rows.push({
        ...(plant.customFields || {}),
        vIdx,
        pIdx,
        fundo,
        modulo,
        turno,
        valvula: valvulaNum,
        variedad: valve.variedad ?? VARIETY_OPTIONS[0],
        planta: plant.nombre,
        cant_f1: cantF1,
        long_f1: f1Long,
        diam_f1: f1Diam,
        prev_long_f1: prevF1,
        tasa_f1: tasaF1,
        cant_f2: cantF2,
        long_f2: f2Long,
        diam_f2: f2Diam,
        prev_long_f2: prevF2,
        tasa_f2: tasaF2,
        cant_f3: cantF3,
        long_f3: f3Long,
        diam_f3: f3Diam,
        prev_long_f3: prevF3,
        tasa_f3: tasaF3,
        long_prom: longProm,
        prev_long_prom: prevProm,
        has_prev_long: hasPrevData ? 1 : 0,
        diam_prom: diamProm,
        dias_eval: effectiveDays,
        tasa,
        induccion: toNumericValue(plant.induccion, 0),
        inactivos: toNumericValue(plant.inactivos, 0),
        vigorosos: toNumericValue(plant.vigorosos, 0),
        no_vigorosos: toNumericValue(plant.no_vigorosos, 0),
        basales: toNumericValue(plant.basales, 0),
        retonos: toNumericValue(plant.retonos, 0),
        despunte: toNumericValue(plant.despunte, 0),
        altura_planta: toNumericValue(plant.altura_planta, 0),
        total_brotes: totalBrotes,
        observaciones: plant.observaciones || '',
      });
    });
  });

  return rows;
}

export function calculateMetricsAndWeeklyUpdate(
  valvesData: ValveData[],
  weeklyModuleData: WeeklyModuleData,
  activeWeek: string,
  kpis: KpiCard[],
  fechaEvaluacion = '',
  fechaAnterior = '',
  growthRateBasis: GrowthRateBasis = 'global',
  weeklyTurnoData: WeeklyTurnoData = {},
  masterCatalog: MasterCatalogItem[] = [],
  weeklyPlantHistory: WeeklyPlantHistory = {},
  defaultFundo = '',
): {
  updatedWeeklyData: WeeklyModuleData;
  updatedWeeklyTurnoData: WeeklyTurnoData;
  updatedWeeklyPlantHistory: WeeklyPlantHistory;
  updatedKpis: KpiCard[];
} {
  const normWeek = normalizeWeekKey(activeWeek);
  const currentWeekPlantEntries = extractPlantHistoryFromValves(
    valvesData,
    masterCatalog,
    defaultFundo,
    fechaEvaluacion,
  );
  const updatedWeeklyPlantHistory: WeeklyPlantHistory = {
    ...weeklyPlantHistory,
    [normWeek]: {
      ...(weeklyPlantHistory[normWeek] || {}),
      ...currentWeekPlantEntries,
    },
  };

  const flatRows = getFlattenedPlantRows(valvesData, {
    weeklyModuleData,
    weeklyPlantHistory: updatedWeeklyPlantHistory,
    activeWeek: normWeek,
    fechaEvaluacion,
    fechaAnterior,
    growthRateBasis,
    masterCatalog,
    defaultFundo,
    onlyWithInput: true,
  });

  if (flatRows.length === 0) {
    const emptyKpis = kpis.map((kpi) => {
      if (!kpi.boundKey) return kpi;
      if (kpi.boundKey === 'vigorRatio' || kpi.boundKey === 'basalesRatio') {
        return { ...kpi, value: '- / -' };
      }
      return { ...kpi, value: '-' };
    });
    return {
      updatedWeeklyData: weeklyModuleData,
      updatedWeeklyTurnoData: weeklyTurnoData,
      updatedWeeklyPlantHistory,
      updatedKpis: emptyKpis,
    };
  }

  let sumLong = 0;
  let sumDiam = 0;
  let sumTasa = 0;
  let sumBrotes = 0;
  let sumInduccion = 0;
  let sumInactivos = 0;
  let sumVigor = 0;
  let sumNoVigor = 0;
  let sumBasales = 0;
  let sumRetonos = 0;

  const modSums: Record<
    string,
    {
      count: number;
      longSum: number;
      diamSum: number;
      brotesSum: number;
      f1LongSum: number;
      f2LongSum: number;
      f3LongSum: number;
      indSum: number;
      inactSum: number;
      vigSum: number;
      noVigSum: number;
      basSum: number;
      retSum: number;
      despSum: number;
      alturaSum: number;
      tasaGlobalSum: number;
      tasaF1Sum: number;
      tasaF2Sum: number;
      tasaF3Sum: number;
    }
  > = {};

  const turnoSums: Record<
    string,
    {
      modulo: string;
      turno: string;
      count: number;
      longSum: number;
      diamSum: number;
      brotesSum: number;
      f1LongSum: number;
      f2LongSum: number;
      f3LongSum: number;
      indSum: number;
      inactSum: number;
      vigSum: number;
      noVigSum: number;
      basSum: number;
      retSum: number;
      despSum: number;
      alturaSum: number;
      tasaGlobalSum: number;
      tasaF1Sum: number;
      tasaF2Sum: number;
      tasaF3Sum: number;
    }
  > = {};

  const diasEval = getDaysBetweenDates(fechaAnterior, fechaEvaluacion);

  flatRows.forEach((r) => {
    sumLong += r.long_prom;
    sumDiam += r.diam_prom;
    sumTasa += r.tasa;
    sumBrotes += r.total_brotes;
    sumInduccion += r.induccion;
    sumInactivos += r.inactivos;
    sumVigor += r.vigorosos;
    sumNoVigor += r.no_vigorosos;
    sumBasales += r.basales;
    sumRetonos += r.retonos;

    const m = r.modulo || '1';
    const t = String(r.turno || '1');
    const effDays = diasEval > 0 ? diasEval : r.dias_eval || 7;
    const tasaGlobalPlant =
      effDays > 0 && r.has_prev_long ? +((r.long_prom - r.prev_long_prom) / effDays).toFixed(2) : 0;

    if (!modSums[m]) {
      modSums[m] = {
        count: 0,
        longSum: 0,
        diamSum: 0,
        brotesSum: 0,
        f1LongSum: 0,
        f2LongSum: 0,
        f3LongSum: 0,
        indSum: 0,
        inactSum: 0,
        vigSum: 0,
        noVigSum: 0,
        basSum: 0,
        retSum: 0,
        despSum: 0,
        alturaSum: 0,
        tasaGlobalSum: 0,
        tasaF1Sum: 0,
        tasaF2Sum: 0,
        tasaF3Sum: 0,
      };
    }

    modSums[m].count++;
    modSums[m].longSum += r.long_prom;
    modSums[m].diamSum += r.diam_prom;
    modSums[m].brotesSum += r.total_brotes;
    modSums[m].f1LongSum += r.long_f1;
    modSums[m].f2LongSum += r.long_f2;
    modSums[m].f3LongSum += r.long_f3;
    modSums[m].indSum += r.induccion;
    modSums[m].inactSum += r.inactivos;
    modSums[m].vigSum += r.vigorosos;
    modSums[m].noVigSum += r.no_vigorosos;
    modSums[m].basSum += r.basales;
    modSums[m].retSum += r.retonos;
    modSums[m].despSum += r.despunte;
    modSums[m].alturaSum += r.altura_planta;
    modSums[m].tasaGlobalSum += tasaGlobalPlant;
    modSums[m].tasaF1Sum += r.tasa_f1;
    modSums[m].tasaF2Sum += r.tasa_f2;
    modSums[m].tasaF3Sum += r.tasa_f3;

    const mtKey = `${m}||${t}`;
    if (!turnoSums[mtKey]) {
      turnoSums[mtKey] = {
        modulo: m,
        turno: t,
        count: 0,
        longSum: 0,
        diamSum: 0,
        brotesSum: 0,
        f1LongSum: 0,
        f2LongSum: 0,
        f3LongSum: 0,
        indSum: 0,
        inactSum: 0,
        vigSum: 0,
        noVigSum: 0,
        basSum: 0,
        retSum: 0,
        despSum: 0,
        alturaSum: 0,
        tasaGlobalSum: 0,
        tasaF1Sum: 0,
        tasaF2Sum: 0,
        tasaF3Sum: 0,
      };
    }

    turnoSums[mtKey].count++;
    turnoSums[mtKey].longSum += r.long_prom;
    turnoSums[mtKey].diamSum += r.diam_prom;
    turnoSums[mtKey].brotesSum += r.total_brotes;
    turnoSums[mtKey].f1LongSum += r.long_f1;
    turnoSums[mtKey].f2LongSum += r.long_f2;
    turnoSums[mtKey].f3LongSum += r.long_f3;
    turnoSums[mtKey].indSum += r.induccion;
    turnoSums[mtKey].inactSum += r.inactivos;
    turnoSums[mtKey].vigSum += r.vigorosos;
    turnoSums[mtKey].noVigSum += r.no_vigorosos;
    turnoSums[mtKey].basSum += r.basales;
    turnoSums[mtKey].retSum += r.retonos;
    turnoSums[mtKey].despSum += r.despunte;
    turnoSums[mtKey].alturaSum += r.altura_planta;
    turnoSums[mtKey].tasaGlobalSum += tasaGlobalPlant;
    turnoSums[mtKey].tasaF1Sum += r.tasa_f1;
    turnoSums[mtKey].tasaF2Sum += r.tasa_f2;
    turnoSums[mtKey].tasaF3Sum += r.tasa_f3;
  });

  const count = flatRows.length;
  const calculatedValues: Record<string, string> = {
    avgLongGlobal: (sumLong / count).toFixed(1),
    avgDiamGlobal: (sumDiam / count).toFixed(1),
    avgTasaGlobal: (sumTasa / count).toFixed(2),
    avgBrotesGlobal: (sumBrotes / count).toFixed(1),
    avgInduccion: (sumInduccion / count).toFixed(1),
    avgInactivos: (sumInactivos / count).toFixed(1),
    vigorRatio: `${(sumVigor / count).toFixed(1)} / ${(sumNoVigor / count).toFixed(1)}`,
    basalesRatio: `${(sumBasales / count).toFixed(1)} / ${(sumRetonos / count).toFixed(1)}`,
  };

  const activeWeekModules: Record<string, WeeklyModuleStats> = {};
  Object.keys(modSums).forEach((m) => {
    const mc = modSums[m];
    activeWeekModules[m] = {
      long_global: +(mc.longSum / mc.count).toFixed(1),
      diam_global: +(mc.diamSum / mc.count).toFixed(1),
      brotes_planta: +(mc.brotesSum / mc.count).toFixed(1),
      f1_long: +(mc.f1LongSum / mc.count).toFixed(1),
      f2_long: +(mc.f2LongSum / mc.count).toFixed(1),
      f3_long: +(mc.f3LongSum / mc.count).toFixed(1),
      induccion: +(mc.indSum / mc.count).toFixed(1),
      inactivos: +(mc.inactSum / mc.count).toFixed(1),
      vigorosos: +(mc.vigSum / mc.count).toFixed(1),
      no_vigorosos: +(mc.noVigSum / mc.count).toFixed(1),
      basales: +(mc.basSum / mc.count).toFixed(1),
      retonos: +(mc.retSum / mc.count).toFixed(1),
      despunte: +(mc.despSum / mc.count).toFixed(1),
      altura_planta: +(mc.alturaSum / mc.count).toFixed(1),
      tasa_global: +(mc.tasaGlobalSum / mc.count).toFixed(2),
      tasa_f1: +(mc.tasaF1Sum / mc.count).toFixed(2),
      tasa_f2: +(mc.tasaF2Sum / mc.count).toFixed(2),
      tasa_f3: +(mc.tasaF3Sum / mc.count).toFixed(2),
    };
  });

  const activeWeekTurnos: Record<string, WeeklyTurnoStats> = {};
  Object.keys(turnoSums).forEach((mtKey) => {
    const tc = turnoSums[mtKey];
    activeWeekTurnos[mtKey] = {
      modulo: tc.modulo,
      turno: tc.turno,
      long_global: +(tc.longSum / tc.count).toFixed(1),
      diam_global: +(tc.diamSum / tc.count).toFixed(1),
      brotes_planta: +(tc.brotesSum / tc.count).toFixed(1),
      f1_long: +(tc.f1LongSum / tc.count).toFixed(1),
      f2_long: +(tc.f2LongSum / tc.count).toFixed(1),
      f3_long: +(tc.f3LongSum / tc.count).toFixed(1),
      induccion: +(tc.indSum / tc.count).toFixed(1),
      inactivos: +(tc.inactSum / tc.count).toFixed(1),
      vigorosos: +(tc.vigSum / tc.count).toFixed(1),
      no_vigorosos: +(tc.noVigSum / tc.count).toFixed(1),
      basales: +(tc.basSum / tc.count).toFixed(1),
      retonos: +(tc.retSum / tc.count).toFixed(1),
      despunte: +(tc.despSum / tc.count).toFixed(1),
      altura_planta: +(tc.alturaSum / tc.count).toFixed(1),
      tasa_global: +(tc.tasaGlobalSum / tc.count).toFixed(2),
      tasa_f1: +(tc.tasaF1Sum / tc.count).toFixed(2),
      tasa_f2: +(tc.tasaF2Sum / tc.count).toFixed(2),
      tasa_f3: +(tc.tasaF3Sum / tc.count).toFixed(2),
    };
  });

  const updatedWeeklyData: WeeklyModuleData = {
    ...weeklyModuleData,
    [normWeek]: {
      ...(weeklyModuleData[normWeek] || {}),
      ...activeWeekModules,
    },
  };

  const updatedWeeklyTurnoData: WeeklyTurnoData = {
    ...weeklyTurnoData,
    [normWeek]: activeWeekTurnos,
  };

  const basisLabel =
    growthRateBasis === 'flujo1'
      ? '1er Flujo: (Actual - Ant.) / días'
      : growthRateBasis === 'flujo2'
        ? '2do Flujo: (Actual - Ant.) / días'
        : growthRateBasis === 'flujo3'
          ? '3er Flujo: (Actual - Ant.) / días'
          : '(Long. actual - Long. anterior) / días';

  const updatedKpis = kpis.map((kpi) => {
    if (kpi.boundKey && calculatedValues[kpi.boundKey] !== undefined) {
      if (kpi.boundKey === 'avgTasaGlobal') {
        return { ...kpi, value: calculatedValues[kpi.boundKey], desc: basisLabel };
      }
      return { ...kpi, value: calculatedValues[kpi.boundKey] };
    }
    return kpi;
  });

  return { updatedWeeklyData, updatedWeeklyTurnoData, updatedWeeklyPlantHistory, updatedKpis };
}

export interface GrowthComparisonRow {
  key: string;
  modulo: string;
  label: string;
  ratesByWeek: Record<string, number | null>;
  deltaVsPrev: number | null;
  avgRate: number | null;
}

export function buildGrowthRateComparisonMatrix(
  valvesData: ValveData[],
  masterCatalog: MasterCatalogItem[],
  weeklyModuleData: WeeklyModuleData,
  weeklyTurnoData: WeeklyTurnoData,
  weeklyDates: Record<string, string>,
  activeWeek: string,
  basis: GrowthRateBasis,
  turnoFilter = 'ALL',
): {
  weeks: string[];
  availableTurnos: string[];
  rows: GrowthComparisonRow[];
  weekAverages: Record<string, number | null>;
} {
  const allWeeks = getSortedWeekKeys(weeklyModuleData);
  const weeks = allWeeks.length > 1 ? allWeeks.slice(1) : allWeeks;

  const turnoSet = new Set<string>();
  const modulesAll = new Set<string>();
  const modulesForTurno = new Set<string>();

  valvesData.forEach((v) => {
    const modulo = normalizeModuleNumber(v.modulo);
    const turno = resolveValveTurno(v, masterCatalog);
    turnoSet.add(turno);
    modulesAll.add(modulo);
    if (turnoFilter === 'ALL' || turno === turnoFilter) {
      modulesForTurno.add(modulo);
    }
  });

  Object.values(weeklyTurnoData || {}).forEach((weekMap) => {
    Object.values(weekMap || {}).forEach((stats) => {
      const m = stats.modulo ? normalizeModuleNumber(stats.modulo) : '';
      const t = stats.turno ? normalizeTurnoNumber(stats.turno) : '';
      if (t) turnoSet.add(t);
      if (m) {
        modulesAll.add(m);
        if (turnoFilter === 'ALL' || t === turnoFilter) {
          modulesForTurno.add(m);
        }
      }
    });
  });

  if (turnoFilter === 'ALL') {
    Object.values(weeklyModuleData || {}).forEach((weekObj) => {
      Object.keys(weekObj || {}).forEach((mod) => modulesAll.add(normalizeModuleNumber(mod)));
    });
  }

  const cmpNum = (a: string, b: string) => {
    const na = parseFloat(a);
    const nb = parseFloat(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b);
  };

  const availableTurnos = Array.from(turnoSet).sort(cmpNum);
  const targetModules = Array.from(turnoFilter === 'ALL' ? modulesAll : modulesForTurno).sort(
    cmpNum,
  );

  const tasaProp: 'tasa_global' | 'tasa_f1' | 'tasa_f2' | 'tasa_f3' =
    basis === 'flujo1'
      ? 'tasa_f1'
      : basis === 'flujo2'
        ? 'tasa_f2'
        : basis === 'flujo3'
          ? 'tasa_f3'
          : 'tasa_global';

  const longProp: 'long_global' | 'f1_long' | 'f2_long' | 'f3_long' =
    basis === 'flujo1'
      ? 'f1_long'
      : basis === 'flujo2'
        ? 'f2_long'
        : basis === 'flujo3'
          ? 'f3_long'
          : 'long_global';

  const rows: GrowthComparisonRow[] = targetModules.map((modulo) => {
    const ratesByWeek: Record<string, number | null> = {};
    const validRates: number[] = [];

    weeks.forEach((w) => {
      const wIdx = allWeeks.indexOf(w);
      const prevW = wIdx > 0 ? allWeeks[wIdx - 1] : null;
      let rate: number | null = null;

      if (turnoFilter === 'ALL') {
        const modStats = weeklyModuleData?.[w]?.[modulo];
        if (modStats && modStats[tasaProp] !== undefined) {
          rate = modStats[tasaProp] ?? null;
        } else {
          const matchingTurnoEntries = Object.values(weeklyTurnoData?.[w] || {}).filter(
            (e) => e.modulo === modulo && e[tasaProp] !== undefined,
          );
          if (matchingTurnoEntries.length > 0) {
            const sum = matchingTurnoEntries.reduce((acc, e) => acc + (e[tasaProp] || 0), 0);
            rate = +(sum / matchingTurnoEntries.length).toFixed(2);
          } else if (prevW) {
            const prevModStats = weeklyModuleData?.[prevW]?.[modulo];
            if (modStats && prevModStats) {
              const days = getDaysBetweenDates(weeklyDates?.[prevW], weeklyDates?.[w]) || 7;
              rate = +((modStats[longProp] - prevModStats[longProp]) / days).toFixed(2);
            }
          }
        }
      } else {
        const mtKey = `${modulo}||${turnoFilter}`;
        const turnoStats = weeklyTurnoData?.[w]?.[mtKey];
        if (turnoStats && turnoStats[tasaProp] !== undefined) {
          rate = turnoStats[tasaProp] ?? null;
        } else if (prevW) {
          const currStats = turnoStats || weeklyModuleData?.[w]?.[modulo];
          const prevTurnoStats = weeklyTurnoData?.[prevW]?.[mtKey];
          const prevStats = prevTurnoStats || weeklyModuleData?.[prevW]?.[modulo];
          if (currStats && prevStats) {
            const days = getDaysBetweenDates(weeklyDates?.[prevW], weeklyDates?.[w]) || 7;
            rate = +((currStats[longProp] - prevStats[longProp]) / days).toFixed(2);
          }
        }
      }

      ratesByWeek[w] = rate;
      if (rate !== null) validRates.push(rate);
    });

    const normActive = normalizeWeekKey(activeWeek);
    const activeIdx = weeks.indexOf(normActive);
    const currWeekForDelta = activeIdx >= 0 ? normActive : weeks[weeks.length - 1];
    const prevWeekForDelta =
      activeIdx > 0
        ? weeks[activeIdx - 1]
        : weeks.length >= 2
          ? weeks[weeks.length - 2]
          : null;

    const currVal = currWeekForDelta ? ratesByWeek[currWeekForDelta] : null;
    const prevVal = prevWeekForDelta ? ratesByWeek[prevWeekForDelta] : null;
    const deltaVsPrev =
      currVal !== null && prevVal !== null ? +(currVal - prevVal).toFixed(2) : null;

    const avgRate =
      validRates.length > 0
        ? +(validRates.reduce((acc, v) => acc + v, 0) / validRates.length).toFixed(2)
        : null;

    return {
      key: modulo,
      modulo,
      label: modulo,
      ratesByWeek,
      deltaVsPrev,
      avgRate,
    };
  });

  const weekAverages: Record<string, number | null> = {};
  weeks.forEach((w) => {
    const vals = rows.map((r) => r.ratesByWeek[w]).filter((v): v is number => v !== null);
    weekAverages[w] =
      vals.length > 0 ? +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : null;
  });

  return { weeks, availableTurnos, rows, weekAverages };
}

export interface SegmentedKpiResult {
  kpis: KpiCard[];
  sampleCount: number;
  sourceType: 'plantas' | 'turno_historico' | 'modulo_historico' | 'sin_datos';
  availableModules: string[];
  availableTurnos: string[];
  weeks: string[];
}

export function computeSegmentedKpis(params: {
  kpis: KpiCard[];
  valvesData: ValveData[];
  masterCatalog: MasterCatalogItem[];
  weeklyModuleData: WeeklyModuleData;
  weeklyTurnoData: WeeklyTurnoData;
  weeklyPlantHistory?: WeeklyPlantHistory;
  weeklyDates: Record<string, string>;
  activeWeek: string;
  fechaEvaluacion: string;
  fechaAnterior: string;
  growthRateBasis: GrowthRateBasis;
  filterWeek: string;
  filterModulo: string;
  filterTurno: string;
  defaultFundo?: string;
}): SegmentedKpiResult {
  const {
    kpis,
    valvesData,
    masterCatalog,
    weeklyModuleData,
    weeklyTurnoData,
    weeklyPlantHistory = {},
    weeklyDates,
    activeWeek,
    fechaEvaluacion,
    fechaAnterior,
    growthRateBasis,
    filterWeek,
    filterModulo,
    filterTurno,
    defaultFundo = '',
  } = params;

  const weeks = getSortedWeekKeys(weeklyModuleData);
  const normActive = normalizeWeekKey(activeWeek);
  const targetWeek = normalizeWeekKey(filterWeek || normActive);

  const moduleSet = new Set<string>();
  const turnoSet = new Set<string>();
  const modulesForSelectedTurno = new Set<string>();

  valvesData.forEach((v) => {
    const m = normalizeModuleNumber(v.modulo);
    const t = resolveValveTurno(v, masterCatalog);
    moduleSet.add(m);
    turnoSet.add(t);
    if (filterTurno === 'ALL' || t === filterTurno) {
      modulesForSelectedTurno.add(m);
    }
  });

  Object.values(weeklyModuleData || {}).forEach((wObj) => {
    Object.keys(wObj || {}).forEach((m) => moduleSet.add(normalizeModuleNumber(m)));
  });

  Object.values(weeklyTurnoData || {}).forEach((wMap) => {
    Object.values(wMap || {}).forEach((s) => {
      const m = s.modulo ? normalizeModuleNumber(s.modulo) : '';
      const t = s.turno ? normalizeTurnoNumber(s.turno) : '';
      if (m) moduleSet.add(m);
      if (t) {
        turnoSet.add(t);
        if (filterTurno === 'ALL' || t === filterTurno) {
          if (m) modulesForSelectedTurno.add(m);
        }
      }
    });
  });

  const cmpNum = (a: string, b: string) => {
    const na = parseFloat(a);
    const nb = parseFloat(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b);
  };

  const availableModules = Array.from(moduleSet).sort(cmpNum);
  const availableTurnos = Array.from(turnoSet).sort(cmpNum);

  const basisLabel =
    growthRateBasis === 'flujo1'
      ? '1er Flujo: (Actual - Ant.) / días'
      : growthRateBasis === 'flujo2'
        ? '2do Flujo: (Actual - Ant.) / días'
        : growthRateBasis === 'flujo3'
          ? '3er Flujo: (Actual - Ant.) / días'
          : '(Long. actual - Long. anterior) / días';

  const mapValuesToKpis = (vals: Record<string, string>): KpiCard[] =>
    kpis.map((kpi) => {
      if (kpi.boundKey && vals[kpi.boundKey] !== undefined) {
        if (kpi.boundKey === 'avgTasaGlobal') {
          return { ...kpi, value: vals[kpi.boundKey], desc: basisLabel };
        }
        return { ...kpi, value: vals[kpi.boundKey] };
      }
      return kpi;
    });

  const emptyValues: Record<string, string> = {
    avgLongGlobal: '-',
    avgDiamGlobal: '-',
    avgTasaGlobal: '-',
    avgBrotesGlobal: '-',
    avgInduccion: '-',
    avgInactivos: '-',
    vigorRatio: '- / -',
    basalesRatio: '- / -',
  };

  if (targetWeek === normActive) {
    const flatRows = getFlattenedPlantRows(valvesData, {
      weeklyModuleData,
      weeklyPlantHistory,
      activeWeek: normActive,
      fechaEvaluacion,
      fechaAnterior,
      growthRateBasis,
      masterCatalog,
      defaultFundo,
      onlyWithInput: true,
    });

    const filtered = flatRows.filter((r) => {
      const modMatch = filterModulo === 'ALL' || r.modulo === filterModulo;
      const turnoMatch = filterTurno === 'ALL' || String(r.turno || '1') === filterTurno;
      return modMatch && turnoMatch;
    });

    if (filtered.length === 0) {
      return {
        kpis: mapValuesToKpis(emptyValues),
        sampleCount: 0,
        sourceType: 'sin_datos',
        availableModules,
        availableTurnos,
        weeks,
      };
    }

    const c = filtered.length;
    const sum = (fn: (r: FlattenedPlantRow) => number) =>
      filtered.reduce((acc, r) => acc + fn(r), 0);

    const calculated: Record<string, string> = {
      avgLongGlobal: (sum((r) => r.long_prom) / c).toFixed(1),
      avgDiamGlobal: (sum((r) => r.diam_prom) / c).toFixed(1),
      avgTasaGlobal: (sum((r) => r.tasa) / c).toFixed(2),
      avgBrotesGlobal: (sum((r) => r.total_brotes) / c).toFixed(1),
      avgInduccion: (sum((r) => r.induccion) / c).toFixed(1),
      avgInactivos: (sum((r) => r.inactivos) / c).toFixed(1),
      vigorRatio: `${(sum((r) => r.vigorosos) / c).toFixed(1)} / ${(sum((r) => r.no_vigorosos) / c).toFixed(1)}`,
      basalesRatio: `${(sum((r) => r.basales) / c).toFixed(1)} / ${(sum((r) => r.retonos) / c).toFixed(1)}`,
    };

    return {
      kpis: mapValuesToKpis(calculated),
      sampleCount: c,
      sourceType: 'plantas',
      availableModules,
      availableTurnos,
      weeks,
    };
  }

  // Historical week calculation
  const tasaProp: 'tasa_global' | 'tasa_f1' | 'tasa_f2' | 'tasa_f3' =
    growthRateBasis === 'flujo1'
      ? 'tasa_f1'
      : growthRateBasis === 'flujo2'
        ? 'tasa_f2'
        : growthRateBasis === 'flujo3'
          ? 'tasa_f3'
          : 'tasa_global';

  const longProp: 'long_global' | 'f1_long' | 'f2_long' | 'f3_long' =
    growthRateBasis === 'flujo1'
      ? 'f1_long'
      : growthRateBasis === 'flujo2'
        ? 'f2_long'
        : growthRateBasis === 'flujo3'
          ? 'f3_long'
          : 'long_global';

  const wIdx = weeks.indexOf(targetWeek);
  const prevW = wIdx > 0 ? weeks[wIdx - 1] : null;
  const days = prevW ? getDaysBetweenDates(weeklyDates?.[prevW], weeklyDates?.[targetWeek]) || 7 : 0;

  if (filterTurno !== 'ALL') {
    const turnoEntries = Object.values(weeklyTurnoData?.[targetWeek] || {}).filter(
      (s) =>
        s.turno === filterTurno &&
        (filterModulo === 'ALL' || s.modulo === filterModulo) &&
        s.diam_global !== undefined,
    );

    if (turnoEntries.length > 0) {
      const c = turnoEntries.length;
      const tasaVals = turnoEntries
        .map((s) => {
          if (s[tasaProp] !== undefined) return s[tasaProp] as number;
          if (prevW) {
            const prevStats =
              weeklyTurnoData?.[prevW]?.[`${s.modulo}||${s.turno}`] ||
              weeklyModuleData?.[prevW]?.[s.modulo];
            if (prevStats && days > 0) {
              return +((s[longProp] - prevStats[longProp]) / days).toFixed(2);
            }
          }
          return null;
        })
        .filter((v): v is number => v !== null);

      const avg = (fn: (s: WeeklyTurnoStats) => number) =>
        (turnoEntries.reduce((acc, s) => acc + fn(s), 0) / c).toFixed(1);

      const calculated: Record<string, string> = {
        avgLongGlobal: avg((s) => s.long_global),
        avgDiamGlobal: avg((s) => s.diam_global || 0),
        avgTasaGlobal:
          tasaVals.length > 0
            ? (tasaVals.reduce((a, b) => a + b, 0) / tasaVals.length).toFixed(2)
            : '-',
        avgBrotesGlobal: avg((s) => s.brotes_planta || 0),
        avgInduccion: avg((s) => s.induccion || 0),
        avgInactivos: avg((s) => s.inactivos || 0),
        vigorRatio: `${avg((s) => s.vigorosos || 0)} / ${avg((s) => s.no_vigorosos || 0)}`,
        basalesRatio: `${avg((s) => s.basales || 0)} / ${avg((s) => s.retonos || 0)}`,
      };

      return {
        kpis: mapValuesToKpis(calculated),
        sampleCount: c,
        sourceType: 'turno_historico',
        availableModules,
        availableTurnos,
        weeks,
      };
    }
  }

  const weekModMap = weeklyModuleData?.[targetWeek] || {};
  const matchedModKeys = Object.keys(weekModMap).filter((mod) => {
    if (filterModulo !== 'ALL' && mod !== filterModulo) return false;
    if (filterTurno !== 'ALL' && modulesForSelectedTurno.size > 0 && !modulesForSelectedTurno.has(mod)) {
      return false;
    }
    return true;
  });

  if (matchedModKeys.length === 0) {
    return {
      kpis: mapValuesToKpis(emptyValues),
      sampleCount: 0,
      sourceType: 'sin_datos',
      availableModules,
      availableTurnos,
      weeks,
    };
  }

  const modEntries = matchedModKeys.map((mod) => ({ mod, stats: weekModMap[mod] }));
  const c = modEntries.length;
  const avgMod = (fn: (s: WeeklyModuleStats) => number) =>
    (modEntries.reduce((acc, item) => acc + fn(item.stats), 0) / c).toFixed(1);

  const tasaVals = modEntries
    .map(({ mod, stats }) => {
      if (stats[tasaProp] !== undefined) return stats[tasaProp] as number;
      if (prevW) {
        const prevStats = weeklyModuleData?.[prevW]?.[mod];
        if (prevStats && days > 0) {
          return +((stats[longProp] - prevStats[longProp]) / days).toFixed(2);
        }
      }
      return null;
    })
    .filter((v): v is number => v !== null);

  const calculated: Record<string, string> = {
    avgLongGlobal: avgMod((s) => s.long_global),
    avgDiamGlobal: avgMod((s) => s.diam_global),
    avgTasaGlobal:
      tasaVals.length > 0
        ? (tasaVals.reduce((a, b) => a + b, 0) / tasaVals.length).toFixed(2)
        : '-',
    avgBrotesGlobal: avgMod((s) => s.brotes_planta),
    avgInduccion: avgMod((s) => s.induccion),
    avgInactivos: avgMod((s) => s.inactivos),
    vigorRatio: `${avgMod((s) => s.vigorosos)} / ${avgMod((s) => s.no_vigorosos)}`,
    basalesRatio: `${avgMod((s) => s.basales)} / ${avgMod((s) => s.retonos)}`,
  };

  return {
    kpis: mapValuesToKpis(calculated),
    sampleCount: c,
    sourceType: 'modulo_historico',
    availableModules,
    availableTurnos,
    weeks,
  };
}

export function getAutoVariety(
  masterCatalog: MasterCatalogItem[],
  modulo: string,
  valvula: string,
): string | null {
  return getAutoCatalogMatch(masterCatalog, modulo, valvula)?.variedad || null;
}

export function parseCatalogFromExcelText(txt: string): MasterCatalogItem[] {
  const lines = txt.split('\n');
  const parsed: MasterCatalogItem[] = [];
  lines.forEach((line) => {
    const parts = line.split('\t').map((p) => p.trim());
    if (parts.length >= 4) {
      parsed.push({
        modulo: normalizeModuleNumber(parts[0]),
        turno: normalizeTurnoNumber(parts[1]),
        valvula: normalizeValveNumber(parts[2]),
        variedad: parts[3],
      });
    } else if (parts.length === 3) {
      parsed.push({
        modulo: normalizeModuleNumber(parts[0]),
        turno: '1',
        valvula: normalizeValveNumber(parts[1]),
        variedad: parts[2],
      });
    } else if (parts.length === 2) {
      parsed.push({
        modulo: '1',
        turno: '1',
        valvula: normalizeValveNumber(parts[0]),
        variedad: parts[1],
      });
    }
  });
  return parsed;
}
