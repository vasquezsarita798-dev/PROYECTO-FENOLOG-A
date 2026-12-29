import React, { useEffect, useState } from 'react';
import { MODULE_OPTIONS, VARIETY_OPTIONS } from '../data/defaults';
import type {
  CloudWorkspaceSummary,
  EvaluatorProfile,
  MasterCatalogItem,
} from '../types/phenology';
import {
  normalizeModuleOption,
  normalizeVarietyOption,
  parseCatalogFromExcelText,
} from '../utils/calculations';

function formatCloudSummaryCount(ws?: CloudWorkspaceSummary): string {
  if (!ws) return '';
  const parts: string[] = [];
  if (ws.valvesWithDataCount > 0) {
    parts.push(`${ws.valvesWithDataCount} válv. (${ws.plantsWithDataCount} pl.)`);
  }
  if ((ws.basalesWithDataCount || 0) > 0) {
    parts.push(`${ws.basalesWithDataCount} basales`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Sin datos';
}

interface NewMetricModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (title: string, value: string, unit: string, desc: string) => void;
}

export const NewMetricModal: React.FC<NewMetricModalProps> = ({ open, onClose, onCreate }) => {
  const [title, setTitle] = useState('');
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState('');
  const [desc, setDesc] = useState('');

  if (!open) return null;

  const handleCreate = () => {
    onCreate(
      title.trim() || 'Nueva Métrica',
      value.trim() || '0',
      unit.trim() || '',
      desc.trim() || 'Evaluación en campo',
    );
    setTitle('');
    setValue('');
    setUnit('');
    setDesc('');
    onClose();
  };

  return (
    <div className="modal-overlay active" id="modalMetric">
      <div className="modal-content">
        <div className="modal-header">
          <div className="modal-title">
            <i className="fa-solid fa-chart-pie" /> Nueva Métrica Personalizada
          </div>
          <button
            style={{ border: 'none', background: 'none', fontSize: '1.2rem', cursor: 'pointer' }}
            onClick={onClose}
          >
            &times;
          </button>
        </div>
        <div className="modal-body">
          <div className="form-group">
            <label>Nombre / Título de la Métrica:</label>
            <input
              type="text"
              className="form-input"
              placeholder="Ej. Entrenudos Promedio, N° Hojas"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Valor Inicial:</label>
            <input
              type="text"
              className="form-input"
              placeholder="Ej. 12.5 o Automático"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Unidad de Medida:</label>
            <input
              type="text"
              className="form-input"
              placeholder="Ej. cm, mm, %, und/planta"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Descripción / Observación:</label>
            <input
              type="text"
              className="form-input"
              placeholder="Ej. Medición en tercio apical"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" onClick={handleCreate}>
            Crear Tarjeta
          </button>
        </div>
      </div>
    </div>
  );
};

interface NewColumnModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (title: string, type: 'text' | 'number') => void;
}

export const NewColumnModal: React.FC<NewColumnModalProps> = ({ open, onClose, onCreate }) => {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<'text' | 'number'>('text');

  if (!open) return null;

  const handleCreate = () => {
    if (!title.trim()) return;
    onCreate(title.trim(), type);
    setTitle('');
    setType('text');
    onClose();
  };

  return (
    <div className="modal-overlay active" id="modalColumn">
      <div className="modal-content">
        <div className="modal-header">
          <div className="modal-title">
            <i className="fa-solid fa-table-columns" /> Agregar Nueva Columna
          </div>
          <button
            style={{ border: 'none', background: 'none', fontSize: '1.2rem', cursor: 'pointer' }}
            onClick={onClose}
          >
            &times;
          </button>
        </div>
        <div className="modal-body">
          <div className="form-group">
            <label>Título de la Columna:</label>
            <input
              type="text"
              className="form-input"
              placeholder="Ej. Clorofila SPAD, Poda, Sustrato"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label>Tipo de Dato:</label>
            <select
              className="form-input"
              value={type}
              onChange={(e) => setType(e.target.value as 'text' | 'number')}
            >
              <option value="text">Texto (Observación / Estado)</option>
              <option value="number">Numérico (Calcula promedio)</option>
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" onClick={handleCreate}>
            Crear Columna
          </button>
        </div>
      </div>
    </div>
  );
};

interface FirebaseModalProps {
  open: boolean;
  firestoreOnline: boolean;
  firestoreStatusText: string;
  initialApiKey: string;
  activeDocId: string;
  workspaceSummaries: CloudWorkspaceSummary[];
  isLoadingSummaries: boolean;
  onRefreshSummaries: () => void;
  onExportConsolidatedExcel: () => void;
  onClose: () => void;
  onForceSync: () => void;
  onForceReload: () => void;
  onSaveSettings: (rawApiKey: string) => void;
}

export const FirebaseModal: React.FC<FirebaseModalProps> = ({
  open,
  firestoreOnline,
  firestoreStatusText,
  initialApiKey,
  activeDocId,
  workspaceSummaries,
  isLoadingSummaries,
  onRefreshSummaries,
  onExportConsolidatedExcel,
  onClose,
  onForceSync,
  onForceReload,
  onSaveSettings,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState(initialApiKey);

  useEffect(() => {
    if (open) {
      setApiKeyInput(initialApiKey);
    }
  }, [open, initialApiKey]);

  if (!open) return null;

  return (
    <div className="modal-overlay active" id="modalFirebase">
      <div className="modal-content" style={{ maxWidth: '580px' }}>
        <div className="modal-header">
          <div
            className="modal-title"
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <i className="fa-solid fa-fire" style={{ color: '#ea580c' }} />
            <span>Conexión Firebase Cloud Firestore</span>
          </div>
          <button
            style={{ border: 'none', background: 'none', fontSize: '1.2rem', cursor: 'pointer' }}
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <div className="modal-body">
          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '10px',
              padding: '12px',
              fontSize: '0.85rem',
            }}
          >
            <div style={{ marginBottom: '6px' }}>
              <strong>Proyecto Firebase:</strong>{' '}
              <code style={{ color: '#ea580c', fontWeight: 700 }}>do-proyecto-fenologia</code>
            </div>
            <div style={{ marginBottom: '6px' }}>
              <strong>Colección / Documento Activo:</strong>{' '}
              <code>evaluaciones/{activeDocId}</code>
            </div>
            <div>
              <strong>Estado de Conexión:</strong>{' '}
              <span
                id="modalFirestoreStatus"
                style={{
                  fontWeight: 700,
                  color: firestoreOnline ? '#059669' : '#dc2626',
                }}
              >
                {firestoreStatusText}
              </span>
            </div>
          </div>

          <div
            style={{
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: '10px',
              padding: '10px 12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                marginBottom: '8px',
                flexWrap: 'wrap',
              }}
            >
              <strong style={{ fontSize: '0.84rem', color: '#0f172a' }}>
                <i className="fa-solid fa-database" style={{ color: '#2563eb' }} /> Registros
                guardados por evaluadora en la nube:
              </strong>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={onRefreshSummaries}
                disabled={isLoadingSummaries}
              >
                <i className="fa-solid fa-rotate" />{' '}
                {isLoadingSummaries ? 'Consultando...' : 'Actualizar BD'}
              </button>
            </div>
            {workspaceSummaries.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                {isLoadingSummaries
                  ? 'Consultando documentos en Cloud Firestore...'
                  : 'No se encontraron documentos todavía.'}
              </div>
            ) : (
              <div
                style={{
                  maxHeight: '160px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                }}
              >
                {workspaceSummaries.map((ws) => {
                  const hasAny = ws.valvesWithDataCount > 0 || (ws.basalesWithDataCount || 0) > 0;
                  return (
                    <div
                      key={ws.userId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '6px 8px',
                        borderRadius: '7px',
                        background: hasAny ? '#f0fdf4' : '#f8fafc',
                        border: `1px solid ${hasAny ? '#bbf7d0' : '#e2e8f0'}`,
                        fontSize: '0.79rem',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{ws.userName}</div>
                        <div style={{ color: '#64748b', fontSize: '0.72rem' }}>
                          <code>{ws.docId}</code>
                        </div>
                      </div>
                      <div
                        style={{
                          fontWeight: 700,
                          color: hasAny ? '#166534' : '#64748b',
                          textAlign: 'right',
                        }}
                      >
                        {formatCloudSummaryCount(ws)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="form-group">
            <label>Firebase Web API Key (opcional / configurable):</label>
            <input
              type="text"
              id="cfgFirebaseApiKey"
              className="form-input"
              placeholder="AIzaSy... (o dejar en blanco para usar la clave por defecto)"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            <small style={{ color: '#64748b', fontSize: '0.75rem' }}>
              Si registraste una Web App en la consola de Firebase, puedes ingresar tu API Key aquí.
            </small>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button className="btn btn-sm btn-primary" onClick={onForceSync}>
              <i className="fa-solid fa-cloud-arrow-up" /> Forzar Guardado a Firestore
            </button>
            <button className="btn btn-sm btn-secondary" onClick={onForceReload}>
              <i className="fa-solid fa-cloud-arrow-down" /> Recargar desde Firestore
            </button>
            <button className="btn btn-sm btn-success" onClick={onExportConsolidatedExcel}>
              <i className="fa-solid fa-users" /> Excel Consolidado
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button className="btn btn-secondary" onClick={onClose}>
            Cerrar
          </button>
          <button className="btn btn-success" onClick={() => onSaveSettings(apiKeyInput)}>
            Guardar Configuración
          </button>
        </div>
      </div>
    </div>
  );
};

interface MasterCatalogModalProps {
  open: boolean;
  catalog: MasterCatalogItem[];
  onClose: () => void;
  onSaveCatalog: (updatedCatalog: MasterCatalogItem[]) => void;
  onNotify: (msg: string) => void;
}

export const MasterCatalogModal: React.FC<MasterCatalogModalProps> = ({
  open,
  catalog,
  onClose,
  onSaveCatalog,
  onNotify,
}) => {
  const [draftCatalog, setDraftCatalog] = useState<MasterCatalogItem[]>(catalog);
  const [modInput, setModInput] = useState('1');
  const [turnoInput, setTurnoInput] = useState('');
  const [valvInput, setValvInput] = useState('');
  const [varInput, setVarInput] = useState<string>(VARIETY_OPTIONS[0]);
  const [excelPaste, setExcelPaste] = useState('');

  useEffect(() => {
    if (open) {
      setDraftCatalog(catalog);
    }
  }, [open, catalog]);

  if (!open) return null;

  const handleAddSingle = () => {
    if (!valvInput.trim() || !varInput.trim()) {
      onNotify('Por favor ingresa al menos el número de Válvula y la Variedad.');
      return;
    }
    setDraftCatalog((prev) => [
      ...prev,
      {
        modulo: normalizeModuleOption(modInput),
        turno: turnoInput.trim() || '1',
        valvula: valvInput.trim(),
        variedad: normalizeVarietyOption(varInput),
      },
    ]);
    setValvInput('');
    setVarInput(VARIETY_OPTIONS[0]);
  };

  const handleImportExcel = () => {
    const txt = excelPaste.trim();
    if (!txt) {
      onNotify('Pega primero el texto con columnas desde Excel.');
      return;
    }
    const items = parseCatalogFromExcelText(txt);
    setDraftCatalog((prev) => [...prev, ...items]);
    setExcelPaste('');
    onNotify(
      `Se procesaron ${items.length} registros desde Excel. Haz clic en 'Guardar Catálogo' para confirmar.`,
    );
  };

  return (
    <div className="modal-overlay active" id="modalMasterCatalog">
      <div className="modal-content" style={{ maxWidth: '620px' }}>
        <div className="modal-header">
          <div
            className="modal-title"
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <i className="fa-solid fa-book-bookmark" style={{ color: '#0284c7' }} />
            <span>Catálogo Maestro: Válvulas y Variedades Automáticas</span>
          </div>
          <button
            style={{ border: 'none', background: 'none', fontSize: '1.2rem', cursor: 'pointer' }}
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: '0.85rem', color: '#475569', marginBottom: '12px' }}>
            Define la correspondencia entre <strong>Módulo</strong>, <strong>Turno</strong>,{' '}
            <strong>Válvula</strong> y <strong>Variedad</strong>. Al registrar o cambiar una válvula
            en campo, la variedad se asignará en automático sin tener que escribirla.
          </p>

          <div
            style={{
              maxHeight: '200px',
              overflowY: 'auto',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              marginBottom: '14px',
            }}
          >
            <table
              style={{
                width: '100%',
                fontSize: '0.8rem',
                borderCollapse: 'collapse',
                textAlign: 'left',
              }}
            >
              <thead style={{ background: '#f1f5f9', position: 'sticky', top: 0 }}>
                <tr>
                  <th style={{ padding: '6px 10px', borderBottom: '1px solid #cbd5e1' }}>
                    Módulo
                  </th>
                  <th style={{ padding: '6px 10px', borderBottom: '1px solid #cbd5e1' }}>Turno</th>
                  <th style={{ padding: '6px 10px', borderBottom: '1px solid #cbd5e1' }}>
                    Válvula
                  </th>
                  <th style={{ padding: '6px 10px', borderBottom: '1px solid #cbd5e1' }}>
                    Variedad
                  </th>
                  <th
                    style={{
                      padding: '6px 10px',
                      borderBottom: '1px solid #cbd5e1',
                      textAlign: 'center',
                    }}
                  >
                    Acción
                  </th>
                </tr>
              </thead>
              <tbody id="catalogTableBody">
                {draftCatalog.map((item, idx) => (
                  <tr key={`${item.valvula}-${idx}`}>
                    <td style={{ padding: '6px 10px', borderBottom: '1px solid #f1f5f9' }}>
                      <b>{item.modulo || '-'}</b>
                    </td>
                    <td style={{ padding: '6px 10px', borderBottom: '1px solid #f1f5f9' }}>
                      {item.turno || '-'}
                    </td>
                    <td
                      style={{
                        padding: '6px 10px',
                        borderBottom: '1px solid #f1f5f9',
                        color: 'var(--primary)',
                        fontWeight: 700,
                      }}
                    >
                      {item.valvula || '-'}
                    </td>
                    <td
                      style={{
                        padding: '6px 10px',
                        borderBottom: '1px solid #f1f5f9',
                        color: 'var(--secondary)',
                        fontWeight: 700,
                      }}
                    >
                      {item.variedad || '-'}
                    </td>
                    <td
                      style={{
                        padding: '6px 10px',
                        borderBottom: '1px solid #f1f5f9',
                        textAlign: 'center',
                      }}
                    >
                      <button
                        className="action-icon-btn"
                        onClick={() =>
                          setDraftCatalog((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title="Quitar"
                      >
                        <i className="fa-solid fa-times" style={{ color: '#dc2626' }} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              padding: '10px',
              marginBottom: '14px',
            }}
          >
            <div
              style={{
                fontSize: '0.8rem',
                fontWeight: 700,
                color: '#1e293b',
                marginBottom: '6px',
              }}
            >
              <i className="fa-solid fa-plus-circle" /> Agregar Válvula Individual al Catálogo:
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr 1fr auto',
                gap: '6px',
                alignItems: 'end',
              }}
            >
              <div>
                <label style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>
                  N° Módulo:
                </label>
                <select
                  className="form-input"
                  style={{ height: '30px', padding: '2px 6px', fontSize: '0.8rem' }}
                  value={normalizeModuleOption(modInput)}
                  onChange={(e) => setModInput(e.target.value)}
                >
                  {MODULE_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>
                  N° Turno:
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  className="form-input"
                  style={{ height: '30px', padding: '2px 6px', fontSize: '0.8rem' }}
                  placeholder="Ej. 1"
                  value={turnoInput}
                  onChange={(e) => setTurnoInput(e.target.value.replace(/\D+/g, ''))}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>
                  N° Válvula:
                </label>
                <input
                  type="text"
                  className="form-input"
                  style={{ height: '30px', padding: '2px 6px', fontSize: '0.8rem' }}
                  placeholder="Ej. 01 o 1A"
                  value={valvInput}
                  onChange={(e) => setValvInput(e.target.value)}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>
                  Variedad:
                </label>
                <select
                  className="form-input"
                  style={{ height: '30px', padding: '2px 6px', fontSize: '0.8rem' }}
                  value={normalizeVarietyOption(varInput)}
                  onChange={(e) => setVarInput(e.target.value)}
                >
                  {VARIETY_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <button
                className="btn btn-sm btn-primary"
                onClick={handleAddSingle}
                style={{ height: '30px', padding: '0 10px' }}
              >
                <i className="fa-solid fa-plus" />
              </button>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label style={{ fontSize: '0.8rem', fontWeight: 700, color: '#1e293b' }}>
              <i className="fa-solid fa-paste" /> O Pega tu lista masiva desde Excel:
            </label>
            <textarea
              className="form-input"
              style={{
                fontSize: '0.75rem',
                fontFamily: 'monospace',
                height: '75px',
                resize: 'vertical',
              }}
              placeholder="Copia de Excel y pega aquí columnas: Módulo [Tab] Turno [Tab] Válvula [Tab] Variedad"
              value={excelPaste}
              onChange={(e) => setExcelPaste(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
              <button className="btn btn-sm btn-secondary" onClick={handleImportExcel}>
                <i className="fa-solid fa-file-import" /> Procesar Texto Pegado
              </button>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button className="btn btn-secondary" onClick={onClose}>
            Cerrar
          </button>
          <button
            className="btn btn-success"
            onClick={() => {
              onSaveCatalog(draftCatalog);
              onClose();
            }}
          >
            Guardar Catálogo
          </button>
        </div>
      </div>
    </div>
  );
};

export interface DialogRequest {
  mode: 'confirm' | 'prompt-week' | 'prompt-valve' | 'prompt-section';
  title: string;
  message?: string;
  defaultValue?: string;
  defaultModule?: string;
  defaultVariety?: string;
  defaultTurno?: string;
  onConfirm: (values: {
    primary: string;
    secondary?: string;
    tertiary?: string;
    quaternary?: string;
  }) => void;
}

interface ActionDialogModalProps {
  dialog: DialogRequest | null;
  onClose: () => void;
  lookupAutoCatalog: (
    modulo: string,
    valvula: string,
  ) => { variedad?: string; turno?: string } | null;
}

export const ActionDialogModal: React.FC<ActionDialogModalProps> = ({
  dialog,
  onClose,
  lookupAutoCatalog,
}) => {
  const [primary, setPrimary] = useState('');
  const [secondary, setSecondary] = useState('');
  const [tertiary, setTertiary] = useState('');
  const [quaternary, setQuaternary] = useState('');
  const [autoMatchedVar, setAutoMatchedVar] = useState<string | null>(null);

  useEffect(() => {
    if (dialog) {
      setPrimary(dialog.defaultValue || '');
      if (dialog.mode === 'prompt-valve') {
        const modVal = normalizeModuleOption(dialog.defaultModule);
        const varVal = normalizeVarietyOption(dialog.defaultVariety);
        setSecondary(modVal);
        setTertiary(varVal);
        setQuaternary(dialog.defaultTurno || '1');
        const matched = lookupAutoCatalog(modVal, dialog.defaultValue || '');
        setAutoMatchedVar(matched?.variedad || null);
        if (matched?.variedad) setTertiary(normalizeVarietyOption(matched.variedad));
        if (matched?.turno) setQuaternary(matched.turno);
      } else {
        setSecondary(dialog.defaultModule || '');
        setTertiary(dialog.defaultVariety || '');
        setQuaternary(dialog.defaultTurno || '1');
        setAutoMatchedVar(null);
      }
    }
  }, [dialog, lookupAutoCatalog]);

  if (!dialog) return null;

  const handleValveOrModuleChange = (nextValv: string, nextMod: string) => {
    setPrimary(nextValv);
    setSecondary(nextMod);
    if (dialog.mode === 'prompt-valve') {
      const matched = lookupAutoCatalog(nextMod, nextValv);
      setAutoMatchedVar(matched?.variedad || null);
      if (matched?.variedad) setTertiary(normalizeVarietyOption(matched.variedad));
      if (matched?.turno) setQuaternary(matched.turno);
    }
  };

  return (
    <div className="modal-overlay active">
      <div className="modal-content" style={{ maxWidth: '460px' }}>
        <div className="modal-header">
          <div className="modal-title">{dialog.title}</div>
          <button
            style={{ border: 'none', background: 'none', fontSize: '1.2rem', cursor: 'pointer' }}
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <div className="modal-body">
          {dialog.message && (
            <p style={{ fontSize: '0.9rem', color: '#334155', lineHeight: 1.5 }}>{dialog.message}</p>
          )}

          {dialog.mode === 'prompt-week' && (
            <>
              <div className="form-group">
                <label>Número de la nueva semana de evaluación:</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Ej. 48"
                  value={primary}
                  onChange={(e) => setPrimary(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="form-group">
                <label>Fecha de Evaluación:</label>
                <input
                  type="date"
                  className="form-input"
                  value={secondary}
                  onChange={(e) => setSecondary(e.target.value)}
                />
              </div>
            </>
          )}

          {dialog.mode === 'prompt-section' && (
            <div className="form-group">
              <label>Título de la nueva sección:</label>
              <input
                type="text"
                className="form-input"
                placeholder="Ej. 5. Parámetros de Riego, CE y pH"
                value={primary}
                onChange={(e) => setPrimary(e.target.value)}
                autoFocus
              />
            </div>
          )}

          {dialog.mode === 'prompt-valve' && (
            <>
              <div className="form-group">
                <label>Número de la nueva válvula:</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Ej. 04 o 1A"
                  value={primary}
                  onChange={(e) => handleValveOrModuleChange(e.target.value, secondary)}
                  autoFocus
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div className="form-group">
                  <label>N° Módulo:</label>
                  <select
                    className="form-input"
                    value={normalizeModuleOption(secondary)}
                    onChange={(e) => handleValveOrModuleChange(primary, e.target.value)}
                  >
                    {MODULE_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        Módulo {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>N° Turno:</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    className="form-input"
                    placeholder="Ej. 1"
                    value={quaternary}
                    onChange={(e) => setQuaternary(e.target.value.replace(/\D+/g, ''))}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>
                  Variedad de arándano:{' '}
                  {autoMatchedVar && (
                    <span style={{ color: '#059669', fontWeight: 700 }}>
                      (Auto-detectada por Catálogo Maestro)
                    </span>
                  )}
                </label>
                <select
                  className="form-input"
                  value={normalizeVarietyOption(tertiary)}
                  onChange={(e) => setTertiary(e.target.value)}
                >
                  {VARIETY_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            className={`btn ${dialog.mode === 'confirm' ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => {
              dialog.onConfirm({ primary, secondary, tertiary, quaternary });
              onClose();
            }}
          >
            {dialog.mode === 'confirm' ? 'Confirmar' : 'Aceptar'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface EvaluatorProfileModalProps {
  open: boolean;
  mandatory: boolean;
  activeUser: EvaluatorProfile | null;
  isAdmin: boolean;
  users: EvaluatorProfile[];
  isLoadingUsers: boolean;
  workspaceSummaries: CloudWorkspaceSummary[];
  isLoadingSummaries: boolean;
  onRefreshSummaries: () => void;
  onClose: () => void;
  onSelectUser: (user: EvaluatorProfile) => void;
  onCreateUser: (name: string) => void;
  onExportConsolidatedExcel: () => void;
  onOpenAdminModal: () => void;
}

export const EvaluatorProfileModal: React.FC<EvaluatorProfileModalProps> = ({
  open,
  mandatory,
  activeUser,
  isAdmin,
  users,
  isLoadingUsers,
  workspaceSummaries,
  isLoadingSummaries,
  onRefreshSummaries,
  onClose,
  onSelectUser,
  onCreateUser,
  onExportConsolidatedExcel,
  onOpenAdminModal,
}) => {
  const [newName, setNewName] = useState('');

  if (!open) return null;

  const summaryByUserId = new Map<string, CloudWorkspaceSummary>();
  workspaceSummaries.forEach((s) => summaryByUserId.set(s.userId, s));

  const handleCreate = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateUser(trimmed);
    setNewName('');
  };

  return (
    <div className="modal-overlay active" id="modalEvaluatorProfile">
      <div className="modal-content" style={{ maxWidth: '540px' }}>
        <div className="modal-header">
          <div className="modal-title">
            <i className="fa-solid fa-user-shield" style={{ color: 'var(--primary)' }} />{' '}
            {isAdmin ? 'Usuario Independiente de Evaluadora' : 'Selecciona tu Nombre de Evaluadora'}
          </div>
          {!mandatory && (
            <button
              style={{ border: 'none', background: 'none', fontSize: '1.2rem', cursor: 'pointer' }}
              onClick={onClose}
            >
              &times;
            </button>
          )}
        </div>

        <div className="modal-body">
          <div
            style={{
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: '10px',
              padding: '10px 12px',
              fontSize: '0.84rem',
              color: '#1e3a8a',
              lineHeight: 1.45,
            }}
          >
            {isAdmin ? (
              <>
                Cada evaluadora trabaja en su <b>propio espacio independiente</b> en Cloud
                Firestore. Para ver o juntar lo que subieron todas las evaluadoras en un solo
                archivo, usa el botón verde <b>Excel Consolidado</b>.
              </>
            ) : (
              <>
                Elige tu nombre para ingresar al formulario de campo. Solo verás y registrarás{' '}
                <b>tus propios datos</b>.
              </>
            )}
          </div>

          {isAdmin && (
            <div className="form-group">
              <label>Crear nuevo usuario (Nombre de Evaluadora):</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ flex: 1 }}
                  placeholder="Otro nombre de evaluadora..."
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreate();
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleCreate}
                  disabled={!newName.trim()}
                >
                  <i className="fa-solid fa-user-plus" /> Crear y Entrar
                </button>
              </div>
            </div>
          )}

          <div className="form-group">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '6px',
              }}
            >
              <label style={{ marginBottom: 0 }}>
                {isAdmin ? 'Seleccionar usuario existente' : 'Tu usuario'}{' '}
                {isLoadingUsers ? '(cargando...)' : ''}:
              </label>
              {isAdmin && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={onRefreshSummaries}
                  disabled={isLoadingSummaries}
                  title="Consultar qué evaluadoras tienen datos guardados en la nube"
                >
                  <i className="fa-solid fa-rotate" />{' '}
                  {isLoadingSummaries ? 'Actualizando...' : 'Ver BD en nube'}
                </button>
              )}
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                maxHeight: '260px',
                overflowY: 'auto',
              }}
            >
              {users.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: '#64748b', padding: '6px 0' }}>
                  Aún no hay evaluadoras registradas.
                </div>
              ) : (
                users.map((u) => {
                  const isActive = activeUser?.id === u.id;
                  const summary = isAdmin ? summaryByUserId.get(u.id) : undefined;
                  const countText = isAdmin ? formatCloudSummaryCount(summary) : '';
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`btn ${isActive ? 'btn-primary' : 'btn-secondary'}`}
                      style={{
                        justifyContent: 'space-between',
                        width: '100%',
                        padding: '9px 12px',
                      }}
                      onClick={() => onSelectUser(u)}
                    >
                      <span>
                        <i className="fa-solid fa-user" /> {u.name}
                      </span>
                      <span
                        style={{
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          opacity: isActive ? 0.95 : 0.8,
                        }}
                      >
                        {countText
                          ? `${countText}${isActive ? ' · ACTIVO' : ''}`
                          : isActive
                            ? 'ACTIVO'
                            : ''}
                      </span>
                    </button>
                  );
                })
              )}

              {isAdmin &&
                (() => {
                  const defSummary = summaryByUserId.get('default');
                  const defCount = formatCloudSummaryCount(defSummary);
                  const isDefActive = activeUser?.id === 'default';
                  return (
                    <button
                      type="button"
                      className={`btn ${isDefActive ? 'btn-primary' : 'btn-secondary'}`}
                      style={{
                        justifyContent: 'space-between',
                        width: '100%',
                        padding: '8px 12px',
                        marginTop: '4px',
                        borderStyle: 'dashed',
                      }}
                      onClick={() =>
                        onSelectUser({ id: 'default', name: 'Espacio General (Anterior)' })
                      }
                    >
                      <span>
                        <i className="fa-solid fa-database" /> Espacio General (Anterior)
                      </span>
                      <span style={{ fontSize: '0.74rem', fontWeight: 700 }}>
                        {defCount
                          ? `${defCount}${isDefActive ? ' · ACTIVO' : ''}`
                          : isDefActive
                            ? 'ACTIVO'
                            : ''}
                      </span>
                    </button>
                  );
                })()}
            </div>
          </div>

          <div
            style={{
              borderTop: '1px dashed #cbd5e1',
              paddingTop: '12px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            {isAdmin ? (
              <button
                type="button"
                className="btn btn-success"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={onExportConsolidatedExcel}
              >
                <i className="fa-solid fa-users" /> Descargar Excel Consolidado (Todas las Evaluadoras)
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={onOpenAdminModal}
              >
                <i className="fa-solid fa-lock" /> Acceso Administradora (PIN)
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface AdminAccessModalProps {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
  onUnlock: (pin: string) => Promise<boolean>;
  onLock: () => void;
  onChangePin: (newPin: string) => Promise<{ ok: boolean; error?: string }>;
}

export const AdminAccessModal: React.FC<AdminAccessModalProps> = ({
  open,
  isAdmin,
  onClose,
  onUnlock,
  onLock,
  onChangePin,
}) => {
  const [pinInput, setPinInput] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setPinInput('');
      setNewPin('');
      setConfirmPin('');
      setErrorMsg(null);
      setSuccessMsg(null);
      setBusy(false);
    }
  }, [open, isAdmin]);

  if (!open) return null;

  const handleSubmitUnlock = async () => {
    if (!pinInput.trim()) {
      setErrorMsg('Ingresa el PIN de administradora.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    const ok = await onUnlock(pinInput.trim());
    setBusy(false);
    if (!ok) {
      setErrorMsg('PIN incorrecto. Intenta nuevamente.');
      setPinInput('');
    }
  };

  const handleSubmitChangePin = async () => {
    const clean = newPin.trim();
    if (!/^\d{4,8}$/.test(clean)) {
      setErrorMsg('El nuevo PIN debe tener entre 4 y 8 dígitos.');
      return;
    }
    if (clean !== confirmPin.trim()) {
      setErrorMsg('Los dos campos del PIN no coinciden.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    const res = await onChangePin(clean);
    setBusy(false);
    if (res.ok) {
      setSuccessMsg('PIN de administradora actualizado correctamente.');
      setNewPin('');
      setConfirmPin('');
    } else {
      setErrorMsg(res.error || 'No se pudo actualizar el PIN.');
    }
  };

  return (
    <div className="modal-overlay active" id="modalAdminAccess">
      <div className="modal-content" style={{ maxWidth: '420px' }}>
        <div className="modal-header">
          <div className="modal-title">
            <i
              className={`fa-solid ${isAdmin ? 'fa-lock-open' : 'fa-lock'}`}
              style={{ color: isAdmin ? '#059669' : '#0f172a' }}
            />{' '}
            {isAdmin ? 'Panel de Administradora' : 'Acceso Administradora'}
          </div>
          <button
            style={{ border: 'none', background: 'none', fontSize: '1.2rem', cursor: 'pointer' }}
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        <div className="modal-body">
          {!isAdmin ? (
            <>
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  fontSize: '0.84rem',
                  color: '#334155',
                  lineHeight: 1.45,
                }}
              >
                Ingresa el <b>PIN de administradora</b> para ver reportería, gráficos, consolidado
                de todas las evaluadoras y herramientas de edición.
              </div>

              <div className="form-group">
                <label>PIN de Administradora:</label>
                <input
                  type="password"
                  inputMode="numeric"
                  className="form-input"
                  placeholder="Ingresa el PIN"
                  autoFocus
                  value={pinInput}
                  onChange={(e) => {
                    setPinInput(e.target.value.replace(/\D+/g, '').slice(0, 8));
                    setErrorMsg(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSubmitUnlock();
                  }}
                />
              </div>

              {errorMsg && (
                <div
                  style={{
                    color: '#991b1b',
                    background: '#fee2e2',
                    border: '1px solid #fca5a5',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                  }}
                >
                  {errorMsg}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void handleSubmitUnlock()}
                >
                  <i className="fa-solid fa-lock-open" /> {busy ? 'Verificando...' : 'Ingresar'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div
                style={{
                  background: '#ecfdf5',
                  border: '1px solid #86efac',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  fontSize: '0.84rem',
                  color: '#166534',
                  lineHeight: 1.45,
                }}
              >
                Tienes acceso total a reportería, descargas de Excel, cambio de evaluadora,
                catálogo y configuración. Al cerrar esta pestaña, la app volverá automáticamente a
                <b> Modo Evaluadora</b>.
              </div>

              <div
                style={{
                  borderTop: '1px dashed #cbd5e1',
                  paddingTop: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <label style={{ fontWeight: 700, fontSize: '0.84rem', color: '#334155' }}>
                  Cambiar PIN de Administradora (4 a 8 dígitos):
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  className="form-input"
                  placeholder="Nuevo PIN"
                  value={newPin}
                  onChange={(e) => {
                    setNewPin(e.target.value.replace(/\D+/g, '').slice(0, 8));
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                />
                <input
                  type="password"
                  inputMode="numeric"
                  className="form-input"
                  placeholder="Confirmar nuevo PIN"
                  value={confirmPin}
                  onChange={(e) => {
                    setConfirmPin(e.target.value.replace(/\D+/g, '').slice(0, 8));
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                />

                {errorMsg && (
                  <div
                    style={{
                      color: '#991b1b',
                      background: '#fee2e2',
                      border: '1px solid #fca5a5',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                    }}
                  >
                    {errorMsg}
                  </div>
                )}

                {successMsg && (
                  <div
                    style={{
                      color: '#166534',
                      background: '#dcfce7',
                      border: '1px solid #86efac',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                    }}
                  >
                    {successMsg}
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%', justifyContent: 'center' }}
                  disabled={busy || !newPin || !confirmPin}
                  onClick={() => void handleSubmitChangePin()}
                >
                  <i className="fa-solid fa-key" /> Guardar Nuevo PIN
                </button>
              </div>

              <div
                style={{
                  borderTop: '1px dashed #cbd5e1',
                  paddingTop: '12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cerrar
                </button>
                <button type="button" className="btn btn-danger" onClick={onLock}>
                  <i className="fa-solid fa-lock" /> Bloquear y Volver a Evaluadora
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
