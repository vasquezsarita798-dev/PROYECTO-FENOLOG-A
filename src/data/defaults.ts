import type {
  BasalTrackingEntry,
  ChecklistItem,
  KpiCard,
  MasterCatalogItem,
  PlantData,
  ShootMeasurement,
  TableColumn,
  ValveData,
  WeeklyModuleData,
} from '../types/phenology';

export const STORAGE_KEY_STATE = 'reiter_fenologia_semanal_v5';
export const STORAGE_KEY_CATALOG = 'reiter_master_catalog_v1';
export const STORAGE_KEY_APIKEY = 'reiter_firebase_apikey';
export const STORAGE_KEY_ACTIVE_USER = 'reiter_active_user_v1';
export const STORAGE_KEY_USERS_LIST = 'reiter_users_registry_v1';

export const VARIETY_OPTIONS = ['Arana', 'Breeze', 'Cascade', 'Rosita', 'Raymi'] as const;
export const MODULE_OPTIONS = ['1', '2', '3', '4'] as const;
export const EVALUATOR_OPTIONS = [
  'Mayli Chate',
  'Fiorella Arias',
  'Alison Riva',
  'María Ormeño',
  'Isabel Resurrección',
  'Anyela Ramos',
] as const;

export function createDefaultShoots(baseLong: number, baseDiam: number): ShootMeasurement[] {
  return [
    {
      num: 1,
      longitud: +(baseLong + (Math.random() * 3 - 1.5)).toFixed(1),
      diametro: +(baseDiam + (Math.random() * 0.5 - 0.25)).toFixed(1),
    },
    {
      num: 2,
      longitud: +(baseLong + (Math.random() * 3 - 1.5)).toFixed(1),
      diametro: +(baseDiam + (Math.random() * 0.5 - 0.25)).toFixed(1),
    },
    {
      num: 3,
      longitud: +(baseLong + (Math.random() * 3 - 1.5)).toFixed(1),
      diametro: +(baseDiam + (Math.random() * 0.5 - 0.25)).toFixed(1),
    },
    {
      num: 4,
      longitud: +(baseLong + (Math.random() * 3 - 1.5)).toFixed(1),
      diametro: +(baseDiam + (Math.random() * 0.5 - 0.25)).toFixed(1),
    },
    {
      num: 5,
      longitud: +(baseLong + (Math.random() * 3 - 1.5)).toFixed(1),
      diametro: +(baseDiam + (Math.random() * 0.5 - 0.25)).toFixed(1),
    },
  ];
}

export function createZeroShoots(): ShootMeasurement[] {
  return [1, 2, 3, 4, 5].map((num) => ({
    num,
    longitud: '',
    diametro: '',
  }));
}

export function createZeroPlant(num: number): PlantData {
  return {
    id: `P-${num}`,
    nombre: `Planta ${num}`,
    cant_flujo1: '',
    cant_flujo2: '',
    cant_flujo3: '',
    induccion: '',
    inactivos: '',
    vigorosos: '',
    no_vigorosos: '',
    basales: '',
    retonos: '',
    despunte: '',
    altura_planta: '',
    dias: 7,
    observaciones: '',
    flujo1: createZeroShoots(),
    flujo2: createZeroShoots(),
    flujo3: createZeroShoots(),
  };
}

export function createZeroBasalEntry(
  id: string,
  fundo = 'San Antonio',
  evaluador = '',
  valvula = '01',
  modulo = '1',
  turno = '1',
  variedad = 'Arana',
): BasalTrackingEntry {
  return {
    id,
    modulo,
    turno,
    valvula,
    fundo,
    variedad,
    evaluador,
    updatedAt: 0,
    cant_flujo1: '',
    cant_flujo2: '',
    cant_flujo3: '',
    induccion: '',
    inactivos: '',
    vigorosos: '',
    no_vigorosos: '',
    basales: '',
    retonos: '',
    despunte: '',
    altura_planta: '',
    dias: 7,
    observaciones: '',
    flujo1: createZeroShoots(),
    flujo2: createZeroShoots(),
    flujo3: createZeroShoots(),
  };
}

export const DEFAULT_VALVES_DATA: ValveData[] = [
  {
    id: 'V-01',
    nombre: '01',
    modulo: '1',
    turno: '1',
    fundo: 'San Antonio',
    variedad: 'Arana',
    plantas: [createZeroPlant(1), createZeroPlant(2), createZeroPlant(3)],
  },
];

export const DEFAULT_WEEKLY_MODULE_DATA: WeeklyModuleData = {
  '44': {
    '1': {
      long_global: 21.5,
      diam_global: 4.1,
      brotes_planta: 14.0,
      f1_long: 27.5,
      f2_long: 21.0,
      f3_long: 16.0,
      induccion: 1.0,
      inactivos: 2.5,
      vigorosos: 5.8,
      no_vigorosos: 2.8,
      basales: 1.5,
      retonos: 1.4,
    },
    '2': {
      long_global: 19.8,
      diam_global: 3.9,
      brotes_planta: 13.0,
      f1_long: 24.5,
      f2_long: 19.5,
      f3_long: 15.4,
      induccion: 0.6,
      inactivos: 2.8,
      vigorosos: 5.0,
      no_vigorosos: 3.2,
      basales: 1.2,
      retonos: 1.2,
    },
  },
  '45': {
    '1': {
      long_global: 23.8,
      diam_global: 4.3,
      brotes_planta: 15.2,
      f1_long: 29.8,
      f2_long: 23.4,
      f3_long: 18.2,
      induccion: 1.6,
      inactivos: 1.9,
      vigorosos: 6.6,
      no_vigorosos: 2.4,
      basales: 2.0,
      retonos: 1.6,
    },
    '2': {
      long_global: 21.4,
      diam_global: 4.1,
      brotes_planta: 14.1,
      f1_long: 26.2,
      f2_long: 21.0,
      f3_long: 17.0,
      induccion: 1.1,
      inactivos: 2.2,
      vigorosos: 5.8,
      no_vigorosos: 2.8,
      basales: 1.6,
      retonos: 1.4,
    },
  },
  '46': {
    '1': {
      long_global: 26.2,
      diam_global: 4.6,
      brotes_planta: 16.8,
      f1_long: 31.8,
      f2_long: 26.0,
      f3_long: 20.8,
      induccion: 2.5,
      inactivos: 1.2,
      vigorosos: 7.4,
      no_vigorosos: 1.9,
      basales: 2.4,
      retonos: 1.8,
    },
    '2': {
      long_global: 23.6,
      diam_global: 4.3,
      brotes_planta: 15.3,
      f1_long: 28.0,
      f2_long: 23.4,
      f3_long: 19.4,
      induccion: 1.7,
      inactivos: 1.6,
      vigorosos: 6.4,
      no_vigorosos: 2.3,
      basales: 1.9,
      retonos: 1.5,
    },
  },
  '47': {},
};

export const DEFAULT_WEEKLY_DATES: Record<string, string> = {
  '44': '2026-10-26',
  '45': '2026-11-02',
  '46': '2026-11-09',
  '47': '2026-11-16',
};

export const DEFAULT_COLUMNS: TableColumn[] = [
  { id: 'modulo', title: 'Módulo', type: 'text', deletable: false },
  { id: 'turno', title: 'Turno', type: 'text', deletable: true },
  { id: 'valvula', title: 'N° Válvula', type: 'text', deletable: false },
  { id: 'variedad', title: 'Variedad', type: 'text', deletable: true },
  { id: 'planta', title: 'Planta', type: 'text', deletable: false },
  { id: 'cant_f1', title: 'Brotes 1er Flujo', type: 'number', calcAvg: true, deletable: true },
  { id: 'long_f1', title: 'Long. 1er Flujo (cm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'diam_f1', title: 'Diám. 1er Flujo (mm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'cant_f2', title: 'Brotes 2do Flujo', type: 'number', calcAvg: true, deletable: true },
  { id: 'long_f2', title: 'Long. 2do Flujo (cm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'diam_f2', title: 'Diám. 2do Flujo (mm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'cant_f3', title: 'Brotes 3er Flujo', type: 'number', calcAvg: true, deletable: true },
  { id: 'long_f3', title: 'Long. 3er Flujo (cm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'diam_f3', title: 'Diám. 3er Flujo (mm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'total_brotes', title: 'Total Brotes Planta', type: 'number', calcAvg: true, deletable: true },
  { id: 'long_prom', title: 'Longitud Global (cm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'prev_long_prom', title: 'Long. Anterior (cm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'dias_eval', title: 'Días Eval.', type: 'number', calcAvg: true, deletable: true },
  { id: 'diam_prom', title: 'Diámetro Global (mm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'tasa', title: 'Tasa Crec. (cm/día)', type: 'number', calcAvg: true, deletable: true },
  { id: 'induccion', title: 'Brotes c/ Inducción', type: 'number', calcAvg: true, deletable: true },
  { id: 'inactivos', title: 'Brotes Inactivos', type: 'number', calcAvg: true, deletable: true },
  { id: 'despunte', title: 'Despunte', type: 'number', calcAvg: true, deletable: true },
  { id: 'vigorosos', title: 'Brotes Vigorosos', type: 'number', calcAvg: true, deletable: true },
  { id: 'no_vigorosos', title: 'No Vigorosos', type: 'number', calcAvg: true, deletable: true },
  { id: 'basales', title: 'Brotes Basales', type: 'number', calcAvg: true, deletable: true },
  { id: 'retonos', title: 'Retoños', type: 'number', calcAvg: true, deletable: true },
  { id: 'altura_planta', title: 'Altura Planta (cm)', type: 'number', calcAvg: true, deletable: true },
  { id: 'observaciones', title: 'Observaciones', type: 'text', deletable: true },
];

export const DEFAULT_KPIS: KpiCard[] = [
  {
    id: 'kpi-longitud',
    title: 'Longitud Promedio Global',
    value: '26.8',
    unit: 'cm',
    desc: 'Promedio 1er, 2do y 3er flujo',
    icon: 'fa-ruler-vertical',
    color: 'icon-blue',
    boundKey: 'avgLongGlobal',
  },
  {
    id: 'kpi-diametro',
    title: 'Diámetro Promedio Global',
    value: '4.7',
    unit: 'mm',
    desc: 'Calibre para soporte y cargadores',
    icon: 'fa-circle-dot',
    color: 'icon-green',
    boundKey: 'avgDiamGlobal',
  },
  {
    id: 'kpi-tasa',
    title: 'Tasa de Crecimiento',
    value: '0.23',
    unit: 'cm/día',
    desc: '(Long. actual - Long. anterior) / días',
    icon: 'fa-bolt',
    color: 'icon-purple',
    boundKey: 'avgTasaGlobal',
  },
  {
    id: 'kpi-brotes',
    title: 'Brotes Promedio por Planta',
    value: '17.2',
    unit: 'brotes/pta',
    desc: 'Total brotes por planta evaluada',
    icon: 'fa-spa',
    color: 'icon-amber',
    boundKey: 'avgBrotesGlobal',
  },
  {
    id: 'kpi-induccion',
    title: 'Brotes con Inducción',
    value: '2.8',
    unit: 'brotes/pta',
    desc: 'Diferenciación floral incipiente',
    icon: 'fa-sun',
    color: 'icon-rose',
    boundKey: 'avgInduccion',
  },
  {
    id: 'kpi-inactivos',
    title: 'Brotes Inactivos',
    value: '0.7',
    unit: 'brotes/pta',
    desc: 'Brotes detenidos / ciegos',
    icon: 'fa-moon',
    color: 'icon-cyan',
    boundKey: 'avgInactivos',
  },
  {
    id: 'kpi-vigorosos',
    title: 'Vigorosos vs No Vigorosos',
    value: '7.8 / 1.7',
    unit: 'und/pta',
    desc: 'Relación de vigor estructural',
    icon: 'fa-gauge-high',
    color: 'icon-green',
    boundKey: 'vigorRatio',
  },
  {
    id: 'kpi-basales',
    title: 'Basales y Retoños',
    value: '2.6 / 1.9',
    unit: 'und/pta',
    desc: 'Emisión desde corona y basales',
    icon: 'fa-seedling',
    color: 'icon-purple',
    boundKey: 'basalesRatio',
  },
];

export const DEFAULT_MASTER_CATALOG: MasterCatalogItem[] = [
  { modulo: '1', turno: '1', valvula: '01', variedad: 'Arana' },
  { modulo: '1', turno: '1', valvula: '02', variedad: 'Arana' },
  { modulo: '1', turno: '2', valvula: '03', variedad: 'Breeze' },
  { modulo: '2', turno: '1', valvula: '04', variedad: 'Cascade' },
  { modulo: '2', turno: '2', valvula: '05', variedad: 'Rosita' },
  { modulo: '3', turno: '1', valvula: '06', variedad: 'Raymi' },
  { modulo: '4', turno: '1', valvula: '07', variedad: 'Breeze' },
];

export const DEFAULT_NOTES =
  'El análisis semanal de longitud y diámetro por módulo evidencia un desarrollo estructural óptimo. El Módulo 1 presenta mayor homogeneidad en el calibre del 1er y 2do flujo, mientras que el 3er flujo avanza con tasa de elongación activa superior a 0.65 cm/día. En la comparativa semanal, los brotes con inducción muestran un incremento sostenido, reduciendo la presencia de brotes inactivos gracias al manejo hídrico y nutricional por válvula.';

export const DEFAULT_CHECKLIST: ChecklistItem[] = [
  {
    id: 'chk-1',
    checked: true,
    text: 'Poda de formación: desbrotar chupones basales y retoños que resten luz a los cargadores.',
  },
  {
    id: 'chk-2',
    checked: true,
    text: 'Verificar conductividad eléctrica y balance de nitrógeno en módulos con menor calibre de 2do flujo.',
  },
  {
    id: 'chk-3',
    checked: false,
    text: 'Seguimiento semanal a la evolución de brotes con inducción en variedades tempranas.',
  },
];

export const DEFAULT_HEADER_METADATA = {
  companyTitle: 'REITER PERUVIAN BERRY S.A.C.',
  reportTitle: 'EVALUACIÓN FENOLÓGICA - ARÁNDANOS: 1er, 2do Y 3er FLUJO VEGETATIVO',
  fundo: 'San Antonio',
  modulo: '1',
  turno: '1',
  valvula: '01',
  variedad: 'Arana',
  semana: '47',
  fechaEvaluacion: '2026-11-16',
  fechaAnterior: '2026-11-09',
  growthRateBasis: 'global' as const,
  evaluador: 'Mayli Chate',
  titleTable: 'Registro Consolidado por Módulo, Válvula y Planta',
  titleCharts: '3. Análisis Gráfico: Evolución Semanal por Módulo',
  titleGrowthSummary:
    'Resumen General: Comparativo de Tasa de Crecimiento por Módulo y Semana',
  titleKpis: 'Resumen Ejecutivo de Métricas Clave (1er, 2do y 3er Flujo)',
  titleAgronomia: '4. Observaciones Agronómicas & Plan de Acción por Módulo (Reiter Peruvian Berry)',
};
