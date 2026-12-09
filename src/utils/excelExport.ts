import * as XLSX from 'xlsx';
import { createZeroShoots } from '../data/defaults';
import type {
  BasalTrackingEntry,
  GrowthRateBasis,
  MasterCatalogItem,
  TableColumn,
  ValveData,
  WeeklyModuleData,
  WeeklyPlantHistory,
  WeeklyTurnoData,
} from '../types/phenology';
import {
  buildGrowthRateComparisonMatrix,
  filterBasalEntryPlantsWithData,
  filterValvesWithInputData,
  getFlattenedPlantRows,
  getShootsAvg,
  hasBasalEntryInputData,
  hasShootMeasurements,
  resolveValveTurno,
} from './calculations';

function formatExportDate(raw?: string): string {
  if (!raw) return '';
  const clean = raw.trim().slice(0, 10);
  if (clean.includes('-')) {
    const parts = clean.split('-');
    if (parts.length === 3) {
      const y = parts[0];
      const m = parseInt(parts[1], 10);
      const d = parseInt(parts[2], 10);
      if (!Number.isNaN(m) && !Number.isNaN(d)) {
        return `${d}/${m}/${y}`;
      }
    }
  }
  if (clean.includes('/')) {
    const parts = clean.split('/');
    if (parts.length === 3) {
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      const y = parts[2];
      if (!Number.isNaN(m) && !Number.isNaN(d)) {
        return `${d}/${m}/${y}`;
      }
    }
  }
  return raw;
}

function formatExportFundo(raw?: string): string {
  const cleaned = (raw || '').trim();
  if (!cleaned || /^(fundo\s+)?don\s+luis(\s*-\s*pisco)?$/i.test(cleaned)) {
    return 'San Antonio';
  }
  const withoutPrefix = cleaned.replace(/^fundo\s+/i, '').trim();
  return withoutPrefix || 'San Antonio';
}

function formatExportPlantNumber(raw?: string): string {
  const cleaned = (raw || '').trim();
  const match = cleaned.match(/^(?:planta|pta\.?|p-?)\s*0*(\d+)$/i) || cleaned.match(/^0*(\d+)$/);
  if (match) return match[1];
  return cleaned.replace(/^planta\s*/i, '').trim() || cleaned;
}

function formatUploadDateTime(submittedAt?: string, updatedAt?: number): string {
  const raw = submittedAt || (updatedAt ? new Date(updatedAt).toISOString() : '');
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  const d = dt.getDate();
  const m = dt.getMonth() + 1;
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  const ss = String(dt.getSeconds()).padStart(2, '0');
  return `${d}/${m}/${yyyy} ${hh}:${min}:${ss}`;
}

export function exportToExcel(
  valvesData: ValveData[],
  currentColumns: TableColumn[],
  weeklyModuleData: WeeklyModuleData,
  weeklyTurnoData: WeeklyTurnoData,
  weeklyDates: Record<string, string>,
  masterCatalog: MasterCatalogItem[],
  activeWeek: string,
  fechaEvaluacion: string,
  fechaAnterior: string,
  growthRateBasis: GrowthRateBasis,
  evaluador = '',
  fundo = '',
  weeklyPlantHistory: WeeklyPlantHistory = {},
  fileLabel = '',
  basalesData: BasalTrackingEntry[] = [],
): number {
  const enteredValves = filterValvesWithInputData(valvesData);
  const enteredBasales = (basalesData || []).filter(hasBasalEntryInputData);
  if (enteredValves.length === 0 && enteredBasales.length === 0) {
    return 0;
  }

  const flatRows = getFlattenedPlantRows(valvesData, {
    weeklyModuleData,
    weeklyPlantHistory,
    activeWeek,
    fechaEvaluacion,
    fechaAnterior,
    growthRateBasis,
    masterCatalog,
    defaultFundo: fundo,
    onlyWithInput: true,
  });

  // 1. Hoja Principal Detallada (solo válvulas y plantas con información ingresada)
  const wsShootsData: Record<string, string | number | undefined>[] = [];
  enteredValves.forEach(({ valve: v, plants }) => {
    const fechaHoraSubida = formatUploadDateTime(v.submittedAt, v.updatedAt);
    const valveEvaluador = v.evaluador || evaluador || '';
    const valveFundo = formatExportFundo(v.fundo || fundo);
    const valveFechaAnt = formatExportDate(v.fechaAnterior || fechaAnterior);
    const valveFechaEval = formatExportDate(v.fechaEvaluacion || fechaEvaluacion);
    const valveTurno = v.turno || resolveValveTurno(v, masterCatalog);

    plants.forEach(({ plant: p }) => {
      const f2 = p.flujo2 || createZeroShoots();
      const cantF1 = p.cant_flujo1 ?? '';
      const cantF2 = p.cant_flujo2 ?? '';
      const cantF3 = p.cant_flujo3 ?? '';

      wsShootsData.push({
        Fecha_Hora_Subida: fechaHoraSubida,
        Evaluador: valveEvaluador,
        Fecha_Anterior: valveFechaAnt,
        Fecha_Evaluacion: valveFechaEval,
        Fundo: valveFundo,
        Módulo: v.modulo,
        Turno: valveTurno,
        Válvula: v.nombre,
        Variedad: v.variedad,
        'N°_Planta': formatExportPlantNumber(p.nombre),
        'Altura_Planta(cm)': p.altura_planta === undefined ? '' : p.altura_planta,
        Total_Brotes_1er_Flujo: cantF1,
        Inactivo: p.inactivos,
        Inducido: p.induccion,
        Despunte: p.despunte === undefined ? '' : p.despunte,
        Retoño: p.retonos,
        Vigoroso: p.vigorosos,
        No_Vigoroso: p.no_vigorosos,
        Basales: p.basales,
        'F1_B1_Long(cm)': p.flujo1[0]?.longitud ?? '',
        'F1_B1_Diam(mm)': p.flujo1[0]?.diametro ?? '',
        'F1_B2_Long(cm)': p.flujo1[1]?.longitud ?? '',
        'F1_B2_Diam(mm)': p.flujo1[1]?.diametro ?? '',
        'F1_B3_Long(cm)': p.flujo1[2]?.longitud ?? '',
        'F1_B3_Diam(mm)': p.flujo1[2]?.diametro ?? '',
        'F1_B4_Long(cm)': p.flujo1[3]?.longitud ?? '',
        'F1_B4_Diam(mm)': p.flujo1[3]?.diametro ?? '',
        'F1_B5_Long(cm)': p.flujo1[4]?.longitud ?? '',
        'F1_B5_Diam(mm)': p.flujo1[4]?.diametro ?? '',
        Cant_Brotes_2do_Flujo: cantF2,
        'F2_B1_Long(cm)': f2[0]?.longitud ?? '',
        'F2_B1_Diam(mm)': f2[0]?.diametro ?? '',
        'F2_B2_Long(cm)': f2[1]?.longitud ?? '',
        'F2_B2_Diam(mm)': f2[1]?.diametro ?? '',
        'F2_B3_Long(cm)': f2[2]?.longitud ?? '',
        'F2_B3_Diam(mm)': f2[2]?.diametro ?? '',
        'F2_B4_Long(cm)': f2[3]?.longitud ?? '',
        'F2_B4_Diam(mm)': f2[3]?.diametro ?? '',
        'F2_B5_Long(cm)': f2[4]?.longitud ?? '',
        'F2_B5_Diam(mm)': f2[4]?.diametro ?? '',
        Cant_Brotes_3er_Flujo: cantF3,
        'F3_B1_Long(cm)': p.flujo3[0]?.longitud ?? '',
        'F3_B1_Diam(mm)': p.flujo3[0]?.diametro ?? '',
        'F3_B2_Long(cm)': p.flujo3[1]?.longitud ?? '',
        'F3_B2_Diam(mm)': p.flujo3[1]?.diametro ?? '',
        'F3_B3_Long(cm)': p.flujo3[2]?.longitud ?? '',
        'F3_B3_Diam(mm)': p.flujo3[2]?.diametro ?? '',
        'F3_B4_Long(cm)': p.flujo3[3]?.longitud ?? '',
        'F3_B4_Diam(mm)': p.flujo3[3]?.diametro ?? '',
        'F3_B5_Long(cm)': p.flujo3[4]?.longitud ?? '',
        'F3_B5_Diam(mm)': p.flujo3[4]?.diametro ?? '',
        Semana: activeWeek,
        Observaciones: p.observaciones || '',
      });
    });
  });

  // 2. Hoja Resumen por Planta y Válvula
  const exportFechaAnterior = formatExportDate(fechaAnterior);
  const exportFechaEvaluacion = formatExportDate(fechaEvaluacion);

  const wsSummaryData: Record<string, string | number>[] = flatRows.map((r) => {
    const valve = valvesData[r.vIdx];
    const rowObj: Record<string, string | number> = {
      'Fecha y Hora Subida': valve ? formatUploadDateTime(valve.submittedAt, valve.updatedAt) : '',
      Evaluador: valve?.evaluador || evaluador || '',
      'Fecha Anterior': exportFechaAnterior,
      'Fecha Evaluación': exportFechaEvaluacion,
      Fundo: formatExportFundo(String(r.fundo || fundo || '')),
      Semana: activeWeek,
    };
    currentColumns.forEach((c) => {
      if (c.id === 'prev_long_prom' && !r.has_prev_long) {
        rowObj[c.title] = '';
      } else if (c.id === 'planta') {
        rowObj[c.title] = formatExportPlantNumber(String(r[c.id] ?? ''));
      } else {
        rowObj[c.title] = r[c.id] ?? '';
      }
    });
    return rowObj;
  });

  const avgRow: Record<string, string | number> = {
    'Fecha y Hora Subida': '-',
    Evaluador: '-',
    'Fecha Anterior': exportFechaAnterior,
    'Fecha Evaluación': exportFechaEvaluacion,
    Fundo: '-',
    Semana: activeWeek,
  };
  currentColumns.forEach((c, idx) => {
    if (idx === 0) {
      avgRow[c.title] = 'PROMEDIO GENERAL';
    } else if (c.calcAvg && flatRows.length > 0) {
      if (c.id === 'prev_long_prom') {
        const rowsWithPrev = flatRows.filter((r) => Boolean(r.has_prev_long));
        if (rowsWithPrev.length === 0) {
          avgRow[c.title] = '-';
        } else {
          const sumPrev = rowsWithPrev.reduce(
            (acc, r) => acc + (parseFloat(String(r[c.id])) || 0),
            0,
          );
          avgRow[c.title] = +(sumPrev / rowsWithPrev.length).toFixed(1);
        }
        return;
      }
      let sum = 0;
      flatRows.forEach((r) => {
        sum += parseFloat(String(r[c.id])) || 0;
      });
      avgRow[c.title] = +(sum / flatRows.length).toFixed(c.id === 'tasa' ? 2 : 1);
    } else {
      avgRow[c.title] = '-';
    }
  });
  wsSummaryData.push(avgRow);

  // 3. Hoja Histórico Semanal por Módulo
  const wsWeeklyData: Record<string, string | number>[] = [];
  Object.keys(weeklyModuleData).forEach((w) => {
    const wObj = weeklyModuleData[w];
    Object.keys(wObj).forEach((m) => {
      const row = wObj[m];
      wsWeeklyData.push({
        Semana: w,
        Módulo: m,
        'Longitud Global (cm)': row.long_global,
        'Diámetro Global (mm)': row.diam_global,
        'Brotes por Planta': row.brotes_planta,
        '1er Flujo Long (cm)': row.f1_long,
        '2do Flujo Long (cm)': row.f2_long,
        '3er Flujo Long (cm)': row.f3_long,
        'Con Inducción': row.induccion,
        Inactivos: row.inactivos,
        Despunte: row.despunte ?? '',
        Vigorosos: row.vigorosos,
        'No Vigorosos': row.no_vigorosos,
        Basales: row.basales,
        Retoños: row.retonos,
        'Altura Planta (cm)': row.altura_planta ?? '',
      });
    });
  });

  // 4. Hoja Comparativa Tasa de Crecimiento por Módulo y Semana
  const { weeks, rows: rateRows } = buildGrowthRateComparisonMatrix(
    enteredValves.map((e) => e.valve),
    masterCatalog,
    weeklyModuleData,
    weeklyTurnoData,
    weeklyDates,
    activeWeek,
    growthRateBasis,
    'ALL',
  );
  const wsRatesData: Record<string, string | number>[] = rateRows.map((r) => {
    const obj: Record<string, string | number> = {
      Módulo: r.modulo,
    };
    weeks.forEach((w) => {
      obj[`Sem_${w}_(cm/d)`] = r.ratesByWeek[w] ?? '-';
    });
    obj['Var_vs_Sem_Ant'] = r.deltaVsPrev ?? '-';
    obj['Promedio_Historico'] = r.avgRate ?? '-';
    return obj;
  });

  const wsBasalesData: Record<string, string | number | undefined>[] = [];
  enteredBasales.forEach((b) => {
    const fechaHoraSubida = formatUploadDateTime(b.submittedAt, b.updatedAt);
    const bEvaluador = b.evaluador || evaluador || '';
    const bFundo = formatExportFundo(b.fundo || fundo);
    const bFechaAnt = formatExportDate(b.fechaAnterior || fechaAnterior);
    const bFechaEval = formatExportDate(b.fechaEvaluacion || fechaEvaluacion);
    const bTurno =
      b.turno ||
      resolveValveTurno(
        {
          id: b.id,
          nombre: b.valvula,
          modulo: b.modulo,
          turno: b.turno,
          fundo: bFundo,
          variedad: b.variedad,
          plantas: [],
        },
        masterCatalog,
      );

    const plants = filterBasalEntryPlantsWithData(b);
    plants.forEach((p) => {
      const f1 = p.flujo1 && p.flujo1.length === 5 ? p.flujo1 : createZeroShoots();
      const f2 = p.flujo2 && p.flujo2.length === 5 ? p.flujo2 : createZeroShoots();
      const f3 = p.flujo3 && p.flujo3.length === 5 ? p.flujo3 : createZeroShoots();

      wsBasalesData.push({
        Fecha_Hora_Subida: fechaHoraSubida,
        Evaluador: bEvaluador,
        Fecha_Anterior: bFechaAnt,
        Fecha_Evaluacion: bFechaEval,
        Fundo: bFundo,
        Módulo: b.modulo,
        Turno: bTurno,
        Válvula: b.valvula,
        Variedad: b.variedad,
        Seguimiento: 'Seguimiento Basales',
        'N°_Planta': formatExportPlantNumber(p.nombre),
        'Altura_Planta(cm)': p.altura_planta === undefined ? '' : p.altura_planta,
        Total_Brotes_1er_Flujo: p.cant_flujo1 ?? '',
        Inactivo: p.inactivos ?? '',
        Inducido: p.induccion ?? '',
        Despunte: p.despunte === undefined ? '' : p.despunte,
        Retoño: p.retonos ?? '',
        Vigoroso: p.vigorosos ?? '',
        No_Vigoroso: p.no_vigorosos ?? '',
        Basales: p.basales ?? '',
        'F1_B1_Long(cm)': f1[0]?.longitud ?? '',
        'F1_B1_Diam(mm)': f1[0]?.diametro ?? '',
        'F1_B2_Long(cm)': f1[1]?.longitud ?? '',
        'F1_B2_Diam(mm)': f1[1]?.diametro ?? '',
        'F1_B3_Long(cm)': f1[2]?.longitud ?? '',
        'F1_B3_Diam(mm)': f1[2]?.diametro ?? '',
        'F1_B4_Long(cm)': f1[3]?.longitud ?? '',
        'F1_B4_Diam(mm)': f1[3]?.diametro ?? '',
        'F1_B5_Long(cm)': f1[4]?.longitud ?? '',
        'F1_B5_Diam(mm)': f1[4]?.diametro ?? '',
        'Prom_F1_Long(cm)': hasShootMeasurements(f1, 'longitud') ? getShootsAvg(f1, 'longitud') : '',
        'Prom_F1_Diam(mm)': hasShootMeasurements(f1, 'diametro') ? getShootsAvg(f1, 'diametro') : '',
        Cant_Brotes_2do_Flujo: p.cant_flujo2 ?? '',
        'F2_B1_Long(cm)': f2[0]?.longitud ?? '',
        'F2_B1_Diam(mm)': f2[0]?.diametro ?? '',
        'F2_B2_Long(cm)': f2[1]?.longitud ?? '',
        'F2_B2_Diam(mm)': f2[1]?.diametro ?? '',
        'F2_B3_Long(cm)': f2[2]?.longitud ?? '',
        'F2_B3_Diam(mm)': f2[2]?.diametro ?? '',
        'F2_B4_Long(cm)': f2[3]?.longitud ?? '',
        'F2_B4_Diam(mm)': f2[3]?.diametro ?? '',
        'F2_B5_Long(cm)': f2[4]?.longitud ?? '',
        'F2_B5_Diam(mm)': f2[4]?.diametro ?? '',
        'Prom_F2_Long(cm)': hasShootMeasurements(f2, 'longitud') ? getShootsAvg(f2, 'longitud') : '',
        'Prom_F2_Diam(mm)': hasShootMeasurements(f2, 'diametro') ? getShootsAvg(f2, 'diametro') : '',
        Cant_Brotes_3er_Flujo: p.cant_flujo3 ?? '',
        'F3_B1_Long(cm)': f3[0]?.longitud ?? '',
        'F3_B1_Diam(mm)': f3[0]?.diametro ?? '',
        'F3_B2_Long(cm)': f3[1]?.longitud ?? '',
        'F3_B2_Diam(mm)': f3[1]?.diametro ?? '',
        'F3_B3_Long(cm)': f3[2]?.longitud ?? '',
        'F3_B3_Diam(mm)': f3[2]?.diametro ?? '',
        'F3_B4_Long(cm)': f3[3]?.longitud ?? '',
        'F3_B4_Diam(mm)': f3[3]?.diametro ?? '',
        'F3_B5_Long(cm)': f3[4]?.longitud ?? '',
        'F3_B5_Diam(mm)': f3[4]?.diametro ?? '',
        'Prom_F3_Long(cm)': hasShootMeasurements(f3, 'longitud') ? getShootsAvg(f3, 'longitud') : '',
        'Prom_F3_Diam(mm)': hasShootMeasurements(f3, 'diametro') ? getShootsAvg(f3, 'diametro') : '',
        Semana: activeWeek,
        Observaciones: p.observaciones || b.observaciones || '',
      });
    });
  });

  const wb = XLSX.utils.book_new();
  if (enteredValves.length > 0) {
    const wsShoots = XLSX.utils.json_to_sheet(wsShootsData);
    const wsSummary = XLSX.utils.json_to_sheet(wsSummaryData);
    const wsWeekly = XLSX.utils.json_to_sheet(wsWeeklyData);
    const wsRates = XLSX.utils.json_to_sheet(wsRatesData);

    XLSX.utils.book_append_sheet(wb, wsShoots, 'Registro_Detallado');
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen_Plantas_Valvula');
    XLSX.utils.book_append_sheet(wb, wsWeekly, 'Historico_Semanal_Modulo');
    XLSX.utils.book_append_sheet(wb, wsRates, 'Tasa_Crec_Modulo');
  }
  if (wsBasalesData.length > 0) {
    const wsBasales = XLSX.utils.json_to_sheet(wsBasalesData);
    XLSX.utils.book_append_sheet(wb, wsBasales, 'Seguimiento_Basales');
  }

  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const datePart = fechaEvaluacion || now.toISOString().slice(0, 10);
  const safeLabel = fileLabel
    ? `_${fileLabel
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')}`
    : '';
  const fileName = `Reiter_Fenologia${safeLabel}_Sem${activeWeek}_${datePart}_${hh}-${mm}.xlsx`;

  try {
    const wbArray = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbArray], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 10000);
  } catch {
    XLSX.writeFile(wb, fileName);
  }

  return wsShootsData.length + wsBasalesData.length;
}
