import React from 'react';
import { createZeroShoots, MODULE_OPTIONS, VARIETY_OPTIONS } from '../data/defaults';
import type {
  BasalTrackingEntry,
  FlushKey,
  GrowthRateBasis,
  MasterCatalogItem,
  NumericInput,
  PlantData,
} from '../types/phenology';
import {
  averageActiveFlushes,
  filterBasalEntryPlantsWithData,
  getBasalEntryPlants,
  getDaysBetweenDates,
  getShootsAvg,
  hasBasalEntryInputData,
  hasShootMeasurements,
  normalizeModuleOption,
  normalizeVarietyOption,
  resolveValveTurno,
  toNumericValue,
} from '../utils/calculations';

export type BasalNumericField =
  | 'cant_flujo1'
  | 'cant_flujo2'
  | 'cant_flujo3'
  | 'prev_long_f1'
  | 'prev_long_f2'
  | 'prev_long_f3'
  | 'induccion'
  | 'inactivos'
  | 'vigorosos'
  | 'no_vigorosos'
  | 'basales'
  | 'retonos'
  | 'despunte'
  | 'altura_planta';

interface BasalesTrackingViewProps {
  basalesData: BasalTrackingEntry[];
  masterCatalog: MasterCatalogItem[];
  currentIndex: number;
  selectedModuleFilter: string;
  isAdmin?: boolean;
  fechaEvaluacion: string;
  fechaAnterior: string;
  growthRateBasis: GrowthRateBasis;
  onFilterByModule: (mod: string) => void;
  onSelectEntry: (idx: number) => void;
  onAddNewEntry: () => void;
  onClearAllForNewDay: () => void;
  onDeleteEntry: (idx: number) => void;
  onUpdateEntryMeta: (
    idx: number,
    field: 'modulo' | 'turno' | 'valvula' | 'variedad',
    value: string,
  ) => void;
  onAddPlantToEntry: (idx: number) => void;
  onDeletePlantFromEntry: (idx: number, pIdx: number) => void;
  onUpdatePlantField: <K extends keyof PlantData>(
    idx: number,
    pIdx: number,
    field: K,
    value: PlantData[K],
  ) => void;
  onUpdateShootValue: (
    idx: number,
    pIdx: number,
    flushKey: FlushKey,
    bIdx: number,
    prop: 'longitud' | 'diametro',
    value: NumericInput,
  ) => void;
  onSubmitAndNext: () => void;
  onResetCurrentToZero: () => void;
  isSubmitting?: boolean;
  lastSubmissionNotice?: string | null;
  onDismissSubmissionNotice?: () => void;
}

export const BasalesTrackingView: React.FC<BasalesTrackingViewProps> = ({
  basalesData,
  masterCatalog,
  currentIndex,
  selectedModuleFilter,
  isAdmin = true,
  fechaEvaluacion,
  fechaAnterior,
  growthRateBasis,
  onFilterByModule,
  onSelectEntry,
  onAddNewEntry,
  onClearAllForNewDay,
  onDeleteEntry,
  onUpdateEntryMeta,
  onAddPlantToEntry,
  onDeletePlantFromEntry,
  onUpdatePlantField,
  onUpdateShootValue,
  onSubmitAndNext,
  onResetCurrentToZero,
  isSubmitting = false,
  lastSubmissionNotice = null,
  onDismissSubmissionNotice,
}) => {
  const safeIdx = currentIndex >= 0 && currentIndex < basalesData.length ? currentIndex : 0;
  const currentEntry = basalesData[safeIdx];
  const diasTranscurridos = getDaysBetweenDates(fechaAnterior, fechaEvaluacion);
  const submittedCount = basalesData.filter((b) => Boolean(b.submittedAt)).length;
  const currentPlants = currentEntry ? getBasalEntryPlants(currentEntry) : [];

  const formatSubmittedTime = (iso?: string) => {
    if (!iso) return '';
    try {
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return '';
      return dt.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const parseIntInput = (raw: string): NumericInput => {
    if (raw === '') return '';
    const n = parseInt(raw, 10);
    return Number.isNaN(n) ? '' : n;
  };

  const parseDecimalInput = (raw: string): NumericInput => {
    if (raw === '') return '';
    const n = parseFloat(raw);
    return Number.isNaN(n) ? '' : n;
  };

  const resolveEntryTurno = (entry: BasalTrackingEntry) => {
    if (entry.turno !== undefined && entry.turno !== '') return entry.turno;
    return resolveValveTurno(
      {
        id: entry.id,
        nombre: entry.valvula,
        modulo: entry.modulo,
        turno: entry.turno,
        fundo: entry.fundo,
        variedad: entry.variedad,
        plantas: [],
      },
      masterCatalog,
    );
  };

  const computePlantMetrics = (plant: PlantData) => {
    const flujo1 = plant.flujo1 && plant.flujo1.length === 5 ? plant.flujo1 : createZeroShoots();
    const flujo2 = plant.flujo2 && plant.flujo2.length === 5 ? plant.flujo2 : createZeroShoots();
    const flujo3 = plant.flujo3 && plant.flujo3.length === 5 ? plant.flujo3 : createZeroShoots();

    const hasF1Long = hasShootMeasurements(flujo1, 'longitud');
    const hasF2Long = hasShootMeasurements(flujo2, 'longitud');
    const hasF3Long = hasShootMeasurements(flujo3, 'longitud');
    const hasF1Diam = hasShootMeasurements(flujo1, 'diametro');
    const hasF2Diam = hasShootMeasurements(flujo2, 'diametro');
    const hasF3Diam = hasShootMeasurements(flujo3, 'diametro');

    const f1LongAvg = getShootsAvg(flujo1, 'longitud');
    const f1DiamAvg = getShootsAvg(flujo1, 'diametro');
    const f2LongAvg = getShootsAvg(flujo2, 'longitud');
    const f2DiamAvg = getShootsAvg(flujo2, 'diametro');
    const f3LongAvg = getShootsAvg(flujo3, 'longitud');
    const f3DiamAvg = getShootsAvg(flujo3, 'diametro');

    const globalLongAvg = averageActiveFlushes(
      [f1LongAvg, f2LongAvg, f3LongAvg],
      [hasF1Long, hasF2Long, hasF3Long],
    );
    const globalDiamAvg = averageActiveFlushes(
      [f1DiamAvg, f2DiamAvg, f3DiamAvg],
      [hasF1Diam, hasF2Diam, hasF3Diam],
    );

    const hasPrevF1 = plant.prev_long_f1 !== undefined && plant.prev_long_f1 !== '';
    const hasPrevF2 = plant.prev_long_f2 !== undefined && plant.prev_long_f2 !== '';
    const hasPrevF3 = plant.prev_long_f3 !== undefined && plant.prev_long_f3 !== '';
    const prevF1 = toNumericValue(plant.prev_long_f1, 0);
    const prevF2 = toNumericValue(plant.prev_long_f2, 0);
    const prevF3 = toNumericValue(plant.prev_long_f3, 0);
    const prevProm = averageActiveFlushes([prevF1, prevF2, prevF3], [hasPrevF1, hasPrevF2, hasPrevF3]);

    const effectiveDays = diasTranscurridos > 0 ? diasTranscurridos : plant.dias || 0;
    const tasaF1 =
      effectiveDays > 0 && hasPrevF1 && hasF1Long
        ? +((f1LongAvg - prevF1) / effectiveDays).toFixed(2)
        : 0;
    const tasaF2 =
      effectiveDays > 0 && hasPrevF2 && hasF2Long
        ? +((f2LongAvg - prevF2) / effectiveDays).toFixed(2)
        : 0;
    const tasaF3 =
      effectiveDays > 0 && hasPrevF3 && hasF3Long
        ? +((f3LongAvg - prevF3) / effectiveDays).toFixed(2)
        : 0;
    const tasaGlobal =
      effectiveDays > 0 &&
      (hasPrevF1 || hasPrevF2 || hasPrevF3) &&
      (hasF1Long || hasF2Long || hasF3Long)
        ? +((globalLongAvg - prevProm) / effectiveDays).toFixed(2)
        : 0;

    let tasaCrec = tasaGlobal;
    if (growthRateBasis === 'flujo1') tasaCrec = tasaF1;
    else if (growthRateBasis === 'flujo2') tasaCrec = tasaF2;
    else if (growthRateBasis === 'flujo3') tasaCrec = tasaF3;

    const totalBrotes =
      toNumericValue(plant.cant_flujo1, 0) +
      toNumericValue(plant.cant_flujo2, 0) +
      toNumericValue(plant.cant_flujo3, 0);

    return {
      flujo1,
      flujo2,
      flujo3,
      hasF1Long,
      hasF2Long,
      hasF3Long,
      f1LongAvg,
      f1DiamAvg,
      f2LongAvg,
      f2DiamAvg,
      f3LongAvg,
      f3DiamAvg,
      globalLongAvg,
      globalDiamAvg,
      tasaF1,
      tasaF2,
      tasaF3,
      tasaCrec,
      effectiveDays,
      totalBrotes,
    };
  };

  const summaryRows = basalesData.flatMap((entry, idx) =>
    filterBasalEntryPlantsWithData(entry).map((plant, pIdx) => ({
      entry,
      idx,
      plant,
      pIdx,
      metrics: computePlantMetrics(plant),
    })),
  );

  return (
    <section id="viewBasalesSection">
      <div className="module-filter-bar">
        <div className="filter-item">
          <label>
            <i className="fa-solid fa-filter" /> Filtrar Módulo:
          </label>
          <select
            className="filter-select"
            value={selectedModuleFilter}
            onChange={(e) => onFilterByModule(e.target.value)}
          >
            <option value="ALL">Todos los Módulos</option>
            {MODULE_OPTIONS.map((m) => (
              <option key={m} value={m}>
                Módulo {m}
              </option>
            ))}
          </select>
        </div>

        <div
          style={{
            fontSize: '0.85rem',
            color: '#64748b',
            marginLeft: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          {submittedCount > 0 && (
            <span
              style={{
                background: '#dcfce7',
                color: '#166534',
                border: '1px solid #86efac',
                padding: '2px 9px',
                borderRadius: '8px',
                fontWeight: 700,
                fontSize: '0.78rem',
              }}
            >
              <i className="fa-solid fa-circle-check" /> {submittedCount} de {basalesData.length}{' '}
              enviadas
            </span>
          )}
          <span>
            Cada válvula registra 3 plantas (<b>Planta 1, Planta 2, Planta 3</b>) y sus 3 flujos en{' '}
            <b>Seguimiento Basales</b>.
          </span>
          {isAdmin && (
            <button
              className="btn btn-sm btn-secondary"
              style={{
                whiteSpace: 'nowrap',
                color: '#b45309',
                borderColor: '#f59e0b',
                background: '#fffbeb',
                fontWeight: 700,
              }}
              onClick={onClearAllForNewDay}
              title="Limpia la lista de Seguimiento Basales para iniciar una nueva jornada"
            >
              <i className="fa-solid fa-broom" /> Nueva Jornada Basales
            </button>
          )}
        </div>
      </div>

      {lastSubmissionNotice && (
        <div
          style={{
            marginBottom: '12px',
            background: '#ecfdf5',
            border: '1px solid #6ee7b7',
            color: '#065f46',
            borderRadius: '10px',
            padding: '10px 14px',
            fontSize: '0.85rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <span>
            <i className="fa-solid fa-circle-check" style={{ color: '#059669', marginRight: '6px' }} />
            {lastSubmissionNotice}
          </span>
          {onDismissSubmissionNotice && (
            <button
              onClick={onDismissSubmissionNotice}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#065f46',
                cursor: 'pointer',
                fontSize: '1rem',
                fontWeight: 800,
              }}
              title="Cerrar aviso"
            >
              &times;
            </button>
          )}
        </div>
      )}

      <div className="valve-tabs-bar">
        {basalesData.map((entry, idx) => {
          if (selectedModuleFilter !== 'ALL' && entry.modulo !== selectedModuleFilter) {
            return null;
          }
          const hasData = hasBasalEntryInputData(entry);
          return (
            <div
              key={`${entry.id}-${idx}`}
              className={`valve-tab ${idx === safeIdx ? 'active' : ''}`}
              onClick={() => onSelectEntry(idx)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <i className="fa-solid fa-seedling" /> Válvula {entry.valvula}
                {(entry.submittedAt || hasData) && (
                  <i
                    className="fa-solid fa-circle-check"
                    style={{ color: entry.submittedAt ? '#059669' : '#7c3aed', fontSize: '0.8rem' }}
                    title={entry.submittedAt ? 'Datos enviados' : 'Con datos ingresados'}
                  />
                )}
              </span>
              <span
                style={{
                  fontSize: '0.75rem',
                  background: '#f1f5f9',
                  padding: '1px 6px',
                  borderRadius: '6px',
                  color: '#475569',
                }}
              >
                Mód. {entry.modulo} · Turno {resolveEntryTurno(entry)}
              </span>
              {isAdmin && (
                <span
                  className="valve-tab-del"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteEntry(idx);
                  }}
                  title="Eliminar registro"
                >
                  &times;
                </span>
              )}
            </div>
          );
        })}

        <button
          className="btn btn-sm btn-secondary"
          style={{ whiteSpace: 'nowrap' }}
          onClick={onAddNewEntry}
        >
          <i className="fa-solid fa-plus" /> Nuevo Seguimiento Basales
        </button>
      </div>

      {currentEntry && (
        <>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '16px',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#6d28d9' }}>
              <i className="fa-solid fa-seedling" style={{ color: '#7c3aed' }} /> Seguimiento
              Basales — Válvula {currentEntry.valvula} (Módulo {currentEntry.modulo} · Turno{' '}
              {resolveEntryTurno(currentEntry)}) - Variedad: {currentEntry.variedad} -{' '}
              {currentPlants.length} Plantas
            </h3>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
                  Módulo:
                </label>
                <select
                  className="form-input"
                  style={{
                    width: '68px',
                    padding: '4px 6px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    textAlign: 'center',
                    cursor: 'pointer',
                  }}
                  value={normalizeModuleOption(currentEntry.modulo)}
                  onChange={(e) => onUpdateEntryMeta(safeIdx, 'modulo', e.target.value)}
                  title="Selecciona el módulo (1, 2, 3 o 4)"
                >
                  {MODULE_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
                  Turno:
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  className="form-input"
                  style={{
                    width: '58px',
                    padding: '4px 6px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                  value={resolveEntryTurno(currentEntry)}
                  onChange={(e) =>
                    onUpdateEntryMeta(safeIdx, 'turno', e.target.value.replace(/\D+/g, ''))
                  }
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
                  N° Válv:
                </label>
                <input
                  type="text"
                  className="form-input"
                  style={{
                    width: '72px',
                    padding: '4px 6px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                  value={currentEntry.valvula}
                  onChange={(e) => onUpdateEntryMeta(safeIdx, 'valvula', e.target.value)}
                  title="Número o código de válvula (ej. 01, 1A)"
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
                  Variedad:
                </label>
                <select
                  className="form-input"
                  style={{
                    width: '132px',
                    padding: '4px 8px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                  value={normalizeVarietyOption(currentEntry.variedad)}
                  onChange={(e) => onUpdateEntryMeta(safeIdx, 'variedad', e.target.value)}
                  title="Selecciona la variedad"
                >
                  {VARIETY_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              {isAdmin && (
                <>
                  <button
                    className="btn btn-sm btn-secondary"
                    onClick={() => onAddPlantToEntry(safeIdx)}
                    title="Agregar una planta adicional a este Seguimiento Basales"
                  >
                    <i className="fa-solid fa-plus" /> Agregar Planta
                  </button>
                  <button
                    className="btn btn-sm btn-secondary"
                    onClick={onResetCurrentToZero}
                    title="Dejar vacíos todos los espacios de este Seguimiento Basales"
                  >
                    <i className="fa-solid fa-eraser" /> Vaciar Ficha
                  </button>
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => onDeleteEntry(safeIdx)}
                  >
                    <i className="fa-solid fa-trash" /> Eliminar
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="plants-valve-grid">
            {currentPlants.map((plant, pIdx) => {
              const m = computePlantMetrics(plant);
              return (
                <div
                  key={`${currentEntry.id}-${plant.id}-${pIdx}`}
                  className="plant-evaluation-card"
                  style={{ borderColor: '#ddd6fe' }}
                >
                  <div className="plant-card-header">
                    <div className="plant-badge-title">
                      <i className="fa-solid fa-seedling" style={{ color: '#7c3aed' }} />
                      <span style={{ fontWeight: 800, color: '#4c1d95' }}>{plant.nombre}</span>
                      <span
                        style={{
                          fontSize: '0.73rem',
                          background: '#f5f3ff',
                          padding: '2px 8px',
                          borderRadius: '12px',
                          fontWeight: 700,
                          color: '#5b21b6',
                          border: '1px solid #ddd6fe',
                        }}
                      >
                        Seguimiento Basales · Mód. {currentEntry.modulo} | Válv.{' '}
                        {currentEntry.valvula}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '0.75rem',
                          background: '#ecfdf5',
                          color: '#065f46',
                          border: '1px solid #a7f3d0',
                          padding: '2px 8px',
                          borderRadius: '12px',
                          fontWeight: 700,
                        }}
                        title="Suma total de brotes de 1er, 2do y 3er flujo"
                      >
                        <i className="fa-solid fa-leaf" /> Total Brotes: <b>{m.totalBrotes}</b>
                      </span>
                      <span
                        style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--primary)' }}
                        title={`Fórmula: (Long. Actual - Long. Anterior) / ${m.effectiveDays} días`}
                      >
                        Tasa: <b>{m.tasaCrec}</b> cm/d
                      </span>
                      {isAdmin && (
                        <button
                          className="action-icon-btn"
                          onClick={() => onDeletePlantFromEntry(safeIdx, pIdx)}
                          title="Eliminar planta"
                        >
                          <i className="fa-solid fa-trash" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      color: '#475569',
                      marginBottom: '6px',
                    }}
                  >
                    <i className="fa-solid fa-list-check" style={{ color: 'var(--primary)' }} />{' '}
                    Estados de los Brotes ({plant.nombre}):
                  </div>

                  <div className="parameters-subgrid">
                    <div className="param-box">
                      <span className="param-label">
                        <i className="fa-solid fa-sun" style={{ color: '#e11d48' }} /> Con
                        Inducción
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        className="param-input"
                        value={plant.induccion ?? ''}
                        onChange={(e) =>
                          onUpdatePlantField(
                            safeIdx,
                            pIdx,
                            'induccion',
                            parseIntInput(e.target.value),
                          )
                        }
                      />
                    </div>
                    <div className="param-box">
                      <span className="param-label">
                        <i className="fa-solid fa-moon" style={{ color: '#0891b2' }} /> Inactivos
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        className="param-input"
                        value={plant.inactivos ?? ''}
                        onChange={(e) =>
                          onUpdatePlantField(
                            safeIdx,
                            pIdx,
                            'inactivos',
                            parseIntInput(e.target.value),
                          )
                        }
                      />
                    </div>
                    <div className="param-box">
                      <span className="param-label">
                        <i className="fa-solid fa-arrow-trend-up" style={{ color: '#059669' }} />{' '}
                        Vigorosos
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        className="param-input"
                        value={plant.vigorosos ?? ''}
                        onChange={(e) =>
                          onUpdatePlantField(
                            safeIdx,
                            pIdx,
                            'vigorosos',
                            parseIntInput(e.target.value),
                          )
                        }
                      />
                    </div>
                    <div className="param-box">
                      <span className="param-label">
                        <i className="fa-solid fa-arrow-trend-down" style={{ color: '#d97706' }} />{' '}
                        No Vigorosos
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        className="param-input"
                        value={plant.no_vigorosos ?? ''}
                        onChange={(e) =>
                          onUpdatePlantField(
                            safeIdx,
                            pIdx,
                            'no_vigorosos',
                            parseIntInput(e.target.value),
                          )
                        }
                      />
                    </div>
                    <div className="param-box">
                      <span className="param-label">
                        <i className="fa-solid fa-seedling" style={{ color: '#7c3aed' }} /> Basales
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        className="param-input"
                        value={plant.basales ?? ''}
                        onChange={(e) =>
                          onUpdatePlantField(
                            safeIdx,
                            pIdx,
                            'basales',
                            parseIntInput(e.target.value),
                          )
                        }
                      />
                    </div>
                    <div className="param-box">
                      <span className="param-label">
                        <i className="fa-solid fa-spa" style={{ color: '#2563eb' }} /> Retoños
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        className="param-input"
                        value={plant.retonos ?? ''}
                        onChange={(e) =>
                          onUpdatePlantField(
                            safeIdx,
                            pIdx,
                            'retonos',
                            parseIntInput(e.target.value),
                          )
                        }
                      />
                    </div>
                    <div className="param-box">
                      <span className="param-label">
                        <i className="fa-solid fa-scissors" style={{ color: '#db2777' }} /> Despunte
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        className="param-input"
                        value={plant.despunte ?? ''}
                        onChange={(e) =>
                          onUpdatePlantField(
                            safeIdx,
                            pIdx,
                            'despunte',
                            parseIntInput(e.target.value),
                          )
                        }
                      />
                    </div>
                    <div className="param-box">
                      <span className="param-label">
                        <i className="fa-solid fa-ruler-vertical" style={{ color: '#0284c7' }} />{' '}
                        Altura Planta (cm)
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.1"
                        className="param-input"
                        value={plant.altura_planta ?? ''}
                        onChange={(e) =>
                          onUpdatePlantField(
                            safeIdx,
                            pIdx,
                            'altura_planta',
                            parseDecimalInput(e.target.value),
                          )
                        }
                      />
                    </div>
                  </div>

                  {/* 1er FLUJO */}
                  <div className="flush-section-box flush-box-1">
                    <div
                      className="flush-header"
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <div className="flush-title">
                        <i className="fa-solid fa-layer-group" /> 1er Flujo (5 Brotes Evaluados)
                      </div>
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
                      >
                        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#1e40af' }}>
                          Total Brotes:
                        </label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          className="param-input"
                          style={{
                            width: '58px',
                            height: '26px',
                            padding: '2px 4px',
                            fontWeight: 800,
                            textAlign: 'center',
                            background: '#ffffff',
                          }}
                          value={plant.cant_flujo1 ?? ''}
                          onChange={(e) =>
                            onUpdatePlantField(
                              safeIdx,
                              pIdx,
                              'cant_flujo1',
                              parseIntInput(e.target.value),
                            )
                          }
                        />
                        <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#1e40af' }}>
                          Long. Ant:
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          className="param-input"
                          style={{
                            width: '62px',
                            height: '26px',
                            padding: '2px 4px',
                            fontWeight: 700,
                            textAlign: 'center',
                            background: '#ffffff',
                          }}
                          value={plant.prev_long_f1 ?? ''}
                          onChange={(e) =>
                            onUpdatePlantField(
                              safeIdx,
                              pIdx,
                              'prev_long_f1',
                              parseDecimalInput(e.target.value),
                            )
                          }
                        />
                        <span
                          style={{
                            fontSize: '0.75rem',
                            color: '#1e40af',
                            fontWeight: 700,
                            borderLeft: '1px solid #93c5fd',
                            paddingLeft: '8px',
                          }}
                        >
                          Prom: {m.f1LongAvg} cm | {m.f1DiamAvg} mm | Tasa: {m.tasaF1} cm/d
                        </span>
                      </div>
                    </div>

                    <table className="shoots-mini-table">
                      <thead>
                        <tr>
                          <th>Brote</th>
                          <th>Longitud (cm)</th>
                          <th>Diámetro (mm)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.flujo1.map((b, bIdx) => (
                          <tr key={b.num}>
                            <td>
                              <b>Brote {b.num}</b>
                            </td>
                            <td>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.1"
                                className="shoot-input"
                                value={b.longitud}
                                onChange={(e) =>
                                  onUpdateShootValue(
                                    safeIdx,
                                    pIdx,
                                    'flujo1',
                                    bIdx,
                                    'longitud',
                                    parseDecimalInput(e.target.value),
                                  )
                                }
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.1"
                                className="shoot-input"
                                value={b.diametro}
                                onChange={(e) =>
                                  onUpdateShootValue(
                                    safeIdx,
                                    pIdx,
                                    'flujo1',
                                    bIdx,
                                    'diametro',
                                    parseDecimalInput(e.target.value),
                                  )
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* 2do FLUJO */}
                  <div className="flush-section-box flush-box-2">
                    <div
                      className="flush-header"
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <div className="flush-title">
                        <i className="fa-solid fa-layer-group" /> 2do Flujo (5 Brotes Evaluados)
                      </div>
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
                      >
                        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#047857' }}>
                          Total Brotes:
                        </label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          className="param-input"
                          style={{
                            width: '58px',
                            height: '26px',
                            padding: '2px 4px',
                            fontWeight: 800,
                            textAlign: 'center',
                            background: '#ffffff',
                          }}
                          value={plant.cant_flujo2 ?? ''}
                          onChange={(e) =>
                            onUpdatePlantField(
                              safeIdx,
                              pIdx,
                              'cant_flujo2',
                              parseIntInput(e.target.value),
                            )
                          }
                        />
                        <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#047857' }}>
                          Long. Ant:
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          className="param-input"
                          style={{
                            width: '62px',
                            height: '26px',
                            padding: '2px 4px',
                            fontWeight: 700,
                            textAlign: 'center',
                            background: '#ffffff',
                          }}
                          value={plant.prev_long_f2 ?? ''}
                          onChange={(e) =>
                            onUpdatePlantField(
                              safeIdx,
                              pIdx,
                              'prev_long_f2',
                              parseDecimalInput(e.target.value),
                            )
                          }
                        />
                        <span
                          style={{
                            fontSize: '0.75rem',
                            color: '#047857',
                            fontWeight: 700,
                            borderLeft: '1px solid #6ee7b7',
                            paddingLeft: '8px',
                          }}
                        >
                          Prom: {m.f2LongAvg} cm | {m.f2DiamAvg} mm | Tasa: {m.tasaF2} cm/d
                        </span>
                      </div>
                    </div>

                    <table className="shoots-mini-table">
                      <thead>
                        <tr>
                          <th>Brote</th>
                          <th>Longitud (cm)</th>
                          <th>Diámetro (mm)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.flujo2.map((b, bIdx) => (
                          <tr key={b.num}>
                            <td>
                              <b>Brote {b.num}</b>
                            </td>
                            <td>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.1"
                                className="shoot-input"
                                value={b.longitud}
                                onChange={(e) =>
                                  onUpdateShootValue(
                                    safeIdx,
                                    pIdx,
                                    'flujo2',
                                    bIdx,
                                    'longitud',
                                    parseDecimalInput(e.target.value),
                                  )
                                }
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.1"
                                className="shoot-input"
                                value={b.diametro}
                                onChange={(e) =>
                                  onUpdateShootValue(
                                    safeIdx,
                                    pIdx,
                                    'flujo2',
                                    bIdx,
                                    'diametro',
                                    parseDecimalInput(e.target.value),
                                  )
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* 3er FLUJO */}
                  <div className="flush-section-box flush-box-3">
                    <div
                      className="flush-header"
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <div className="flush-title">
                        <i className="fa-solid fa-layer-group" /> 3er Flujo (5 Brotes Evaluados)
                      </div>
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
                      >
                        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#5b21b6' }}>
                          Total Brotes:
                        </label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          className="param-input"
                          style={{
                            width: '58px',
                            height: '26px',
                            padding: '2px 4px',
                            fontWeight: 800,
                            textAlign: 'center',
                            background: '#ffffff',
                          }}
                          value={plant.cant_flujo3 ?? ''}
                          onChange={(e) =>
                            onUpdatePlantField(
                              safeIdx,
                              pIdx,
                              'cant_flujo3',
                              parseIntInput(e.target.value),
                            )
                          }
                        />
                        <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#5b21b6' }}>
                          Long. Ant:
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          className="param-input"
                          style={{
                            width: '62px',
                            height: '26px',
                            padding: '2px 4px',
                            fontWeight: 700,
                            textAlign: 'center',
                            background: '#ffffff',
                          }}
                          value={plant.prev_long_f3 ?? ''}
                          onChange={(e) =>
                            onUpdatePlantField(
                              safeIdx,
                              pIdx,
                              'prev_long_f3',
                              parseDecimalInput(e.target.value),
                            )
                          }
                        />
                        <span
                          style={{
                            fontSize: '0.75rem',
                            color: '#5b21b6',
                            fontWeight: 700,
                            borderLeft: '1px solid #c4b5fd',
                            paddingLeft: '8px',
                          }}
                        >
                          Prom: {m.f3LongAvg} cm | {m.f3DiamAvg} mm | Tasa: {m.tasaF3} cm/d
                        </span>
                      </div>
                    </div>

                    <table className="shoots-mini-table">
                      <thead>
                        <tr>
                          <th>Brote</th>
                          <th>Longitud (cm)</th>
                          <th>Diámetro (mm)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.flujo3.map((b, bIdx) => (
                          <tr key={b.num}>
                            <td>
                              <b>Brote {b.num}</b>
                            </td>
                            <td>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.1"
                                className="shoot-input"
                                value={b.longitud}
                                onChange={(e) =>
                                  onUpdateShootValue(
                                    safeIdx,
                                    pIdx,
                                    'flujo3',
                                    bIdx,
                                    'longitud',
                                    parseDecimalInput(e.target.value),
                                  )
                                }
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.1"
                                className="shoot-input"
                                value={b.diametro}
                                onChange={(e) =>
                                  onUpdateShootValue(
                                    safeIdx,
                                    pIdx,
                                    'flujo3',
                                    bIdx,
                                    'diametro',
                                    parseDecimalInput(e.target.value),
                                  )
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ marginTop: '10px' }}>
                    <input
                      type="text"
                      className="cell-input"
                      placeholder={`Observaciones de ${plant.nombre} (Seguimiento Basales)...`}
                      value={plant.observaciones || ''}
                      onChange={(e) =>
                        onUpdatePlantField(safeIdx, pIdx, 'observaciones', e.target.value)
                      }
                      style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div
            style={{
              marginTop: '18px',
              background: currentEntry.submittedAt ? '#f0fdf4' : '#ffffff',
              border: `1.5px solid ${currentEntry.submittedAt ? '#86efac' : '#cbd5e1'}`,
              borderRadius: '14px',
              padding: '14px 18px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              boxShadow: '0 2px 8px rgba(15, 23, 42, 0.05)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {currentEntry.submittedAt ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    background: '#16a34a',
                    color: '#ffffff',
                    padding: '5px 12px',
                    borderRadius: '8px',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                  }}
                >
                  <i className="fa-solid fa-circle-check" /> Datos enviados{' '}
                  {formatSubmittedTime(currentEntry.submittedAt)
                    ? `· ${formatSubmittedTime(currentEntry.submittedAt)}`
                    : ''}
                </span>
              ) : (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    background: '#f5f3ff',
                    color: '#5b21b6',
                    border: '1px solid #ddd6fe',
                    padding: '5px 12px',
                    borderRadius: '8px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                  }}
                >
                  <i className="fa-solid fa-seedling" /> Seguimiento Basales (Válvula{' '}
                  {currentEntry.valvula}) listo para enviar
                </span>
              )}
              <span style={{ fontSize: '0.82rem', color: '#475569' }}>
                Al enviar, se guarda este registro en la nube y se abre la siguiente ficha vacía.
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {isAdmin && (
                <button
                  className="btn btn-secondary"
                  onClick={onResetCurrentToZero}
                  title="Dejar vacíos todos los espacios de este Seguimiento Basales"
                >
                  <i className="fa-solid fa-eraser" /> Vaciar esta Ficha
                </button>
              )}
              <button
                className="btn btn-success"
                onClick={onSubmitAndNext}
                disabled={isSubmitting}
                style={{ fontWeight: 800, padding: '10px 18px' }}
              >
                <i className="fa-solid fa-paper-plane" />{' '}
                {isSubmitting
                  ? 'Enviando...'
                  : 'Datos Enviados → Siguiente Basales (Vacía)'}
              </button>
            </div>
          </div>
        </>
      )}

      {isAdmin && summaryRows.length > 0 && (
        <div className="table-container-card" style={{ marginTop: '20px' }}>
          <div className="section-header">
            <div className="section-title-wrap">
              <span style={{ color: '#7c3aed', fontSize: '1.2rem' }}>
                <i className="fa-solid fa-table-list" />
              </span>
              <h2 className="section-title">Resumen de Seguimientos Basales Ingresados</h2>
            </div>
          </div>
          <div className="table-responsive">
            <table>
              <thead>
                <tr style={{ background: '#f5f3ff', fontSize: '0.76rem' }}>
                  <th>Módulo</th>
                  <th>Turno</th>
                  <th>Válvula</th>
                  <th>Variedad</th>
                  <th>Planta</th>
                  <th>F1 Long</th>
                  <th>F1 Diám</th>
                  <th>F2 Long</th>
                  <th>F2 Diám</th>
                  <th>F3 Long</th>
                  <th>F3 Diám</th>
                  <th>Total Brotes</th>
                  <th>Prom. Long</th>
                  <th>Prom. Diám</th>
                  <th>Tasa (cm/d)</th>
                </tr>
              </thead>
              <tbody>
                {summaryRows.map(({ entry, idx, plant, pIdx, metrics: m }) => (
                  <tr
                    key={`${entry.id}-${plant.id}-${pIdx}-row`}
                    onClick={() => onSelectEntry(idx)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td style={{ fontWeight: 700 }}>{entry.modulo}</td>
                    <td>{resolveEntryTurno(entry)}</td>
                    <td style={{ fontWeight: 700 }}>{entry.valvula}</td>
                    <td>{entry.variedad}</td>
                    <td style={{ fontWeight: 700, color: '#5b21b6' }}>{plant.nombre}</td>
                    <td style={{ textAlign: 'right' }}>{m.hasF1Long ? m.f1LongAvg : '-'}</td>
                    <td style={{ textAlign: 'right' }}>{m.f1DiamAvg || '-'}</td>
                    <td style={{ textAlign: 'right' }}>{m.hasF2Long ? m.f2LongAvg : '-'}</td>
                    <td style={{ textAlign: 'right' }}>{m.f2DiamAvg || '-'}</td>
                    <td style={{ textAlign: 'right' }}>{m.hasF3Long ? m.f3LongAvg : '-'}</td>
                    <td style={{ textAlign: 'right' }}>{m.f3DiamAvg || '-'}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{m.totalBrotes}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>
                      {m.globalLongAvg || '-'}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>
                      {m.globalDiamAvg || '-'}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{m.tasaCrec}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
