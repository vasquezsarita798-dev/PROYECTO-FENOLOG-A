import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  setDoc,
  updateDoc,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  DEFAULT_ADMIN_PIN,
  EVALUATOR_OPTIONS,
  STORAGE_KEY_ADMIN_PIN,
  STORAGE_KEY_APIKEY,
  STORAGE_KEY_USERS_LIST,
} from '../data/defaults';
import type {
  AppState,
  EvaluatorProfile,
  MasterCatalogItem,
  ValveData,
  WeeklyPlantHistory,
} from '../types/phenology';
import { extractPlantHistoryFromValves, normalizeWeekKey } from '../utils/calculations';

async function getDocServerFirst(
  docRef: DocumentReference<DocumentData>,
): Promise<DocumentSnapshot<DocumentData>> {
  try {
    return await getDocFromServer(docRef);
  } catch {
    return await getDoc(docRef);
  }
}

async function getDocsServerFirst(
  colRef: CollectionReference<DocumentData>,
): Promise<QuerySnapshot<DocumentData>> {
  try {
    return await getDocsFromServer(colRef);
  } catch {
    return await getDocs(colRef);
  }
}

export const DEFAULT_USER_PROFILE: EvaluatorProfile = {
  id: 'default',
  name: 'Espacio General (Anterior)',
};

export function sanitizeEvaluatorId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `u_${slug || 'evaluadora'}`;
}

export function getEvaluationDocId(userId?: string): string {
  if (!userId || userId === 'default') return 'reiter_fenologia';
  return `reiter_fenologia__${userId}`;
}

export function buildPresetEvaluatorProfiles(): EvaluatorProfile[] {
  return EVALUATOR_OPTIONS.map((name) => ({
    id: sanitizeEvaluatorId(name),
    name,
  }));
}

function loadCachedEvaluators(): EvaluatorProfile[] {
  const map = new Map<string, EvaluatorProfile>();
  buildPresetEvaluatorProfiles().forEach((p) => map.set(p.id, p));
  try {
    const raw = localStorage.getItem(STORAGE_KEY_USERS_LIST);
    if (raw) {
      const parsed = JSON.parse(raw) as EvaluatorProfile[];
      if (Array.isArray(parsed)) {
        parsed.forEach((u) => {
          if (u && u.id && u.name && !map.has(u.id)) {
            map.set(u.id, u);
          }
        });
      }
    }
  } catch {
    // ignore
  }
  return Array.from(map.values());
}

function saveCachedEvaluators(users: EvaluatorProfile[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_USERS_LIST, JSON.stringify(users));
  } catch {
    // ignore
  }
}

export async function fetchRegisteredEvaluators(): Promise<EvaluatorProfile[]> {
  const cached = loadCachedEvaluators();
  if (!firestoreDb) return cached;
  try {
    const presetList = buildPresetEvaluatorProfiles();
    const presetIds = new Set(presetList.map((p) => p.id));
    const map = new Map<string, EvaluatorProfile>();
    presetList.forEach((p) => map.set(p.id, p));
    cached.forEach((u) => {
      if (!presetIds.has(u.id)) map.set(u.id, u);
    });

    const docRef = doc(firestoreDb, 'evaluaciones', 'reiter_fenologia__usuarios');
    const snap = await getDocServerFirst(docRef);
    if (snap.exists()) {
      const data = snap.data() as { usuarios?: EvaluatorProfile[] };
      (data.usuarios || []).forEach((u) => {
        if (u && u.id && u.name && u.id !== 'default') {
          map.set(u.id, u);
        }
      });
    }

    // Also discover any dedicated user workspace doc directly in `evaluaciones`
    try {
      const colSnap = await getDocsServerFirst(collection(firestoreDb, 'evaluaciones'));
      colSnap.forEach((d) => {
        if (!d.id.startsWith('reiter_fenologia__u_')) return;
        const uid = d.id.replace('reiter_fenologia__', '');
        if (!map.has(uid)) {
          const data = d.data() as Partial<AppState>;
          const fallbackName =
            (data.evaluador && data.evaluador.trim()) ||
            uid.replace(/^u_/, '').replace(/_/g, ' ');
          map.set(uid, { id: uid, name: fallbackName });
        }
      });
    } catch {
      // Ignore collection scan failure if rules restrict listing
    }

    const merged = Array.from(map.values()).sort((a, b) => {
      const idxA = EVALUATOR_OPTIONS.indexOf(a.name as (typeof EVALUATOR_OPTIONS)[number]);
      const idxB = EVALUATOR_OPTIONS.indexOf(b.name as (typeof EVALUATOR_OPTIONS)[number]);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.name.localeCompare(b.name);
    });
    saveCachedEvaluators(merged);
    return merged;
  } catch (err) {
    console.warn('No se pudo cargar lista de evaluadoras:', err);
    return cached;
  }
}

export async function registerEvaluatorProfile(name: string): Promise<EvaluatorProfile> {
  const cleanName = name.trim();
  const id = sanitizeEvaluatorId(cleanName);
  const existingList = await fetchRegisteredEvaluators();
  const existing = existingList.find((u) => u.id === id);
  const profile: EvaluatorProfile = existing
    ? { ...existing, name: cleanName }
    : { id, name: cleanName, createdAt: new Date().toISOString() };

  const map = new Map<string, EvaluatorProfile>();
  existingList.forEach((u) => map.set(u.id, u));
  map.set(profile.id, profile);
  const updatedList = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  saveCachedEvaluators(updatedList);

  if (firestoreDb) {
    try {
      const docRef = doc(firestoreDb, 'evaluaciones', 'reiter_fenologia__usuarios');
      await setDoc(
        docRef,
        { usuarios: updatedList, updatedAt: serverTimestamp() },
        { merge: true },
      );
    } catch (err) {
      console.warn('No se pudo guardar usuario en Firestore:', err);
    }
  }
  return profile;
}

const ADMIN_CONFIG_DOC_ID = 'reiter_fenologia__config';

export function getCachedAdminPin(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_ADMIN_PIN);
    if (saved && /^\d{4,8}$/.test(saved.trim())) {
      return saved.trim();
    }
  } catch {
    // ignore
  }
  return DEFAULT_ADMIN_PIN;
}

function saveCachedAdminPin(pin: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_ADMIN_PIN, pin.trim());
  } catch {
    // ignore
  }
}

export async function fetchAdminPin(): Promise<string> {
  const cached = getCachedAdminPin();
  if (!firestoreDb) return cached;
  try {
    const docRef = doc(firestoreDb, 'evaluaciones', ADMIN_CONFIG_DOC_ID);
    const snap = await getDocServerFirst(docRef);
    if (snap.exists()) {
      const data = snap.data() as { adminPin?: unknown };
      if (typeof data.adminPin === 'string' && /^\d{4,8}$/.test(data.adminPin.trim())) {
        const clean = data.adminPin.trim();
        saveCachedAdminPin(clean);
        return clean;
      }
    }
  } catch {
    // Use cached/default PIN if offline or unreachable
  }
  return cached;
}

export async function saveAdminPin(newPin: string): Promise<{ ok: boolean; error?: string }> {
  const clean = newPin.trim();
  if (!/^\d{4,8}$/.test(clean)) {
    return { ok: false, error: 'El PIN debe tener entre 4 y 8 dígitos numéricos.' };
  }
  saveCachedAdminPin(clean);
  if (!firestoreDb) return { ok: true };
  try {
    const docRef = doc(firestoreDb, 'evaluaciones', ADMIN_CONFIG_DOC_ID);
    await setDoc(docRef, { adminPin: clean, updatedAt: serverTimestamp() }, { merge: true });
    return { ok: true };
  } catch {
    return { ok: true };
  }
}

export const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAHa7VagCe3BNRkJSh3SNgfYzCRF64KBMQ',
  authDomain: 'do-proyecto-fenologia.firebaseapp.com',
  projectId: 'do-proyecto-fenologia',
  storageBucket: 'do-proyecto-fenologia.firebasestorage.app',
  messagingSenderId: '923279603998',
  appId: '1:923279603998:web:c8053f551e3848c601710f',
  measurementId: 'G-NGXGMMETT6',
};

let firestoreDb: Firestore | null = null;
let currentApiKey = DEFAULT_FIREBASE_CONFIG.apiKey;

export function getActiveFirebaseApiKey(): string {
  const stored = localStorage.getItem(STORAGE_KEY_APIKEY);
  return stored || DEFAULT_FIREBASE_CONFIG.apiKey;
}

export function initFirestoreClient(): {
  db: Firestore | null;
  online: boolean;
  statusText: string;
} {
  try {
    const storedApiKey = localStorage.getItem(STORAGE_KEY_APIKEY);
    currentApiKey = storedApiKey || DEFAULT_FIREBASE_CONFIG.apiKey;

    const config = {
      ...DEFAULT_FIREBASE_CONFIG,
      apiKey: currentApiKey,
    };

    let app: FirebaseApp;
    if (!getApps().length) {
      app = initializeApp(config);
      try {
        firestoreDb = initializeFirestore(app, {
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        });
      } catch {
        firestoreDb = getFirestore(app);
      }
    } else {
      app = getApps()[0];
      firestoreDb = getFirestore(app);
    }

    return {
      db: firestoreDb,
      online: true,
      statusText: 'Conectado',
    };
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn('Inicialización Firestore:', e);
    return {
      db: null,
      online: false,
      statusText: `Error: ${message}`,
    };
  }
}

export function subscribeToEvaluationDoc(
  onData: (state: Partial<AppState>) => void,
  onMissing: () => void,
  onStatus: (online: boolean, text: string) => void,
  userId = 'default',
): Unsubscribe | null {
  if (!firestoreDb) return null;

  let cancelled = false;
  try {
    const docRef = doc(firestoreDb, 'evaluaciones', getEvaluationDocId(userId));
    const unsub = onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          if (!snap.metadata.hasPendingWrites) {
            onData(snap.data() as Partial<AppState>);
            onStatus(true, snap.metadata.fromCache ? 'Sincronizando con nube...' : 'Sincronizado');
          } else {
            onStatus(true, 'Sincronizando cambios locales...');
          }
        } else if (snap.metadata.fromCache) {
          // Local IndexedDB cache hasn't fetched this doc yet; verify against server before initializing
          void getDocFromServer(docRef)
            .then((serverSnap) => {
              if (cancelled) return;
              if (serverSnap.exists()) {
                onData(serverSnap.data() as Partial<AppState>);
                onStatus(true, 'Sincronizado');
              } else {
                onMissing();
              }
            })
            .catch(() => {
              // Offline cache miss: do NOT overwrite potential server data
              onStatus(false, 'Sin conexión (esperando sincronización)');
            });
        } else {
          onMissing();
        }
      },
      (err) => {
        console.warn('Listener Firestore:', err);
        let errDesc = 'Sin conexión';
        if (err.code === 'permission-denied') {
          errDesc = "Permiso denegado (Revisa pestaña 'Reglas' en Firebase Console)";
        }
        onStatus(false, errDesc);
      },
    );
    return () => {
      cancelled = true;
      unsub();
    };
  } catch (err) {
    console.error('Error al suscribirse a Firestore:', err);
    return null;
  }
}

export async function saveStateToFirestore(
  state: AppState,
  dirtyValveIds?: string[],
  userId = 'default',
  dirtyBasalIds?: string[],
): Promise<{
  ok: boolean;
  queued?: boolean;
  statusText: string;
  errorMessage?: string;
}> {
  if (!firestoreDb) {
    return { ok: false, statusText: 'Modo Local' };
  }

  try {
    const cleanState = JSON.parse(JSON.stringify(state)) as AppState;
    const {
      valves: _allValves,
      valvesById: _ignoredMap,
      seguimientoBasales: _allBasales,
      basalesById: _ignoredBasalesMap,
      ...metadataWithoutArrays
    } = cleanState;
    void _ignoredMap;
    void _ignoredBasalesMap;

    const isDedicatedUser = Boolean(userId && userId !== 'default');
    const isFullValveSync = dirtyValveIds === undefined;
    const dirtyValveSet = isFullValveSync ? null : new Set(dirtyValveIds);

    const partialValvesById: Record<string, AppState['valves'][number]> = {};
    cleanState.valves.forEach((v) => {
      if (!v || !v.id) return;
      if (dirtyValveSet) {
        if (dirtyValveSet.has(v.id)) {
          partialValvesById[v.id] = v;
        }
      } else if ((v.updatedAt || 0) > 0 || Boolean(v.submittedAt)) {
        partialValvesById[v.id] = v;
      }
    });

    const isFullBasalSync = dirtyBasalIds === undefined;
    const dirtyBasalSet = isFullBasalSync ? null : new Set(dirtyBasalIds);

    const partialBasalesById: Record<string, NonNullable<AppState['seguimientoBasales']>[number]> =
      {};
    (_allBasales || []).forEach((b) => {
      if (!b || !b.id) return;
      if (dirtyBasalSet) {
        if (dirtyBasalSet.has(b.id)) {
          partialBasalesById[b.id] = b;
        }
      } else if ((b.updatedAt || 0) > 0 || Boolean(b.submittedAt)) {
        partialBasalesById[b.id] = b;
      }
    });

    const payload: Record<string, unknown> = {
      ...metadataWithoutArrays,
      valves: _allValves,
      seguimientoBasales: _allBasales || [],
      ultimaActualizacion: serverTimestamp(),
    };
    if (Object.keys(partialValvesById).length > 0) {
      payload.valvesById = partialValvesById;
    }
    if (Object.keys(partialBasalesById).length > 0) {
      payload.basalesById = partialBasalesById;
    }

    const evalDocId = getEvaluationDocId(userId);
    const evalDocRef = doc(firestoreDb, 'evaluaciones', evalDocId);
    const updatePayload: Record<string, unknown> = {
      ...metadataWithoutArrays,
      ultimaActualizacion: serverTimestamp(),
    };

    if (isFullValveSync) {
      updatePayload.valves = _allValves;
    }
    const canUseValveDotPaths = Object.keys(partialValvesById).every((id) => !id.includes('.'));
    if (Object.keys(partialValvesById).length > 0) {
      if (canUseValveDotPaths) {
        Object.entries(partialValvesById).forEach(([id, valve]) => {
          updatePayload[`valvesById.${id}`] = valve;
        });
      } else if (isFullValveSync) {
        updatePayload.valvesById = partialValvesById;
      }
    }

    if (isFullBasalSync) {
      updatePayload.seguimientoBasales = _allBasales || [];
    }
    const canUseBasalDotPaths = Object.keys(partialBasalesById).every((id) => !id.includes('.'));
    if (Object.keys(partialBasalesById).length > 0) {
      if (canUseBasalDotPaths) {
        Object.entries(partialBasalesById).forEach(([id, entry]) => {
          updatePayload[`basalesById.${id}`] = entry;
        });
      } else if (isFullBasalSync) {
        updatePayload.basalesById = partialBasalesById;
      }
    }

    const writeEvalPromise = updateDoc(evalDocRef, updatePayload).catch(async (err: unknown) => {
      const code = (err as { code?: string })?.code;
      if (code === 'not-found') {
        await setDoc(evalDocRef, payload, { merge: true });
        return;
      }
      throw err;
    });

    const safeWeek = (cleanState.activeWeek || '').trim();
    const shouldWriteHist =
      Boolean(safeWeek) && (isFullValveSync || Object.keys(partialValvesById).length > 0);
    const histDocId = isDedicatedUser ? `${userId}__${safeWeek}` : safeWeek;
    const histPayload: Record<string, unknown> = {
      semana: safeWeek,
      fecha: new Date().toISOString(),
      fundo: cleanState.fundo || '',
      modulo: cleanState.modulo || '',
    };
    if (isFullValveSync) {
      histPayload.valves = _allValves;
    }
    if (Object.keys(partialValvesById).length > 0) {
      histPayload.valvesById = partialValvesById;
    }

    const writeHistPromise = shouldWriteHist
      ? setDoc(
          doc(collection(firestoreDb, 'evaluaciones_historicas'), histDocId),
          histPayload,
          { merge: true },
        )
      : Promise.resolve();

    const tryRestPatchFallback = async (): Promise<boolean> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return false;
      }
      const restEvalFields: Record<string, unknown> = {
        ...metadataWithoutArrays,
        ultimaActualizacion: new Date(),
      };
      if (isFullValveSync) {
        restEvalFields.valves = _allValves;
      }
      if (Object.keys(partialValvesById).length > 0) {
        if (canUseValveDotPaths) {
          Object.entries(partialValvesById).forEach(([id, valve]) => {
            restEvalFields[`valvesById.${id}`] = valve;
          });
        } else if (isFullValveSync) {
          restEvalFields.valvesById = partialValvesById;
        }
      }
      if (isFullBasalSync) {
        restEvalFields.seguimientoBasales = _allBasales || [];
      }
      if (Object.keys(partialBasalesById).length > 0) {
        if (canUseBasalDotPaths) {
          Object.entries(partialBasalesById).forEach(([id, entry]) => {
            restEvalFields[`basalesById.${id}`] = entry;
          });
        } else if (isFullBasalSync) {
          restEvalFields.basalesById = partialBasalesById;
        }
      }

      const evalRestOk = await patchFirestoreDocViaRest('evaluaciones', evalDocId, restEvalFields);
      if (!evalRestOk) return false;

      if (shouldWriteHist) {
        const restHistFields: Record<string, unknown> = {
          semana: safeWeek,
          fecha: histPayload.fecha,
          fundo: cleanState.fundo || '',
          modulo: cleanState.modulo || '',
        };
        if (isFullValveSync) {
          restHistFields.valves = _allValves;
        }
        if (canUseValveDotPaths) {
          Object.entries(partialValvesById).forEach(([id, valve]) => {
            restHistFields[`valvesById.${id}`] = valve;
          });
        } else if (Object.keys(partialValvesById).length > 0 && isFullValveSync) {
          restHistFields.valvesById = partialValvesById;
        }
        await patchFirestoreDocViaRest('evaluaciones_historicas', histDocId, restHistFields);
      }
      return true;
    };

    // Wait up to 5s for SDK WebChannel; if it stalls on shaky mobile signal, fall back to direct REST PATCH
    const timeoutMarker = Symbol('timeout');
    let sdkError: unknown = null;
    const result = await Promise.race([
      Promise.all([writeEvalPromise, writeHistPromise])
        .then(() => 'ok' as const)
        .catch((err) => {
          sdkError = err;
          return 'sdk-error' as const;
        }),
      new Promise<typeof timeoutMarker>((resolve) =>
        setTimeout(() => resolve(timeoutMarker), 5000),
      ),
    ]);

    if (result === 'ok') {
      return { ok: true, queued: false, statusText: 'Sincronizado' };
    }

    const sdkCode = (sdkError as { code?: string } | null)?.code;
    if (
      result === timeoutMarker ||
      sdkCode === 'unavailable' ||
      sdkCode === 'deadline-exceeded' ||
      sdkCode === 'aborted' ||
      sdkCode === 'unknown'
    ) {
      const restOk = await tryRestPatchFallback();
      if (restOk) {
        return { ok: true, queued: false, statusText: 'Sincronizado' };
      }
      return {
        ok: false,
        queued: true,
        statusText: 'Sin señal: guardado en celular (pendiente de subir)',
      };
    }

    throw sdkError;
  } catch (e: unknown) {
    const err = e as { code?: string; message?: string };
    console.error('Firestore error al guardar:', err);
    let errText = 'Pendiente de subir (reintentando)';
    let isQueued = true;
    if (err.code === 'permission-denied') {
      errText = 'Permiso denegado (revisa Reglas en Firebase Console)';
      isQueued = false;
    } else if (err.code === 'unauthenticated') {
      errText = 'API Key no autorizada';
      isQueued = false;
    }
    return {
      ok: false,
      queued: isQueued,
      statusText: errText,
      errorMessage: err.message || errText,
    };
  }
}

function toFirestoreRestValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreRestValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    Object.entries(val as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        fields[k] = toFirestoreRestValue(v);
      }
    });
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function escapeFirestoreFieldPath(path: string): string {
  return path
    .split('.')
    .map((seg) =>
      /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(seg) ? seg : `\`${seg.replace(/`/g, '\\`')}\``,
    )
    .join('.');
}

async function patchFirestoreDocViaRest(
  collectionName: string,
  docId: string,
  fieldsPayload: Record<string, unknown>,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const apiKey = encodeURIComponent(getActiveFirebaseApiKey());
    const rootFields: Record<string, unknown> = {};
    const fieldPaths: string[] = [];

    Object.entries(fieldsPayload).forEach(([key, value]) => {
      if (value === undefined) return;
      if (key.includes('.')) {
        const dotIdx = key.indexOf('.');
        const mapName = key.slice(0, dotIdx);
        const childKey = key.slice(dotIdx + 1);
        const existingMap = (rootFields[mapName] as { mapValue?: { fields: Record<string, unknown> } }) || {
          mapValue: { fields: {} },
        };
        existingMap.mapValue!.fields[childKey] = toFirestoreRestValue(value);
        rootFields[mapName] = existingMap;
        fieldPaths.push(escapeFirestoreFieldPath(key));
      } else {
        rootFields[key] = toFirestoreRestValue(value);
        fieldPaths.push(escapeFirestoreFieldPath(key));
      }
    });

    if (fieldPaths.length === 0) return true;

    const maskQuery = fieldPaths
      .map((fp) => `updateMask.fieldPaths=${encodeURIComponent(fp)}`)
      .join('&');
    const url = `https://firestore.googleapis.com/v1/projects/${DEFAULT_FIREBASE_CONFIG.projectId}/databases/(default)/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}?${maskQuery}&key=${apiKey}`;

    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: rootFields }),
      signal: controller.signal,
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function unwrapFirestoreRestValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return null;
  const obj = val as Record<string, unknown>;
  if ('stringValue' in obj) return obj.stringValue;
  if ('integerValue' in obj) return Number(obj.integerValue);
  if ('doubleValue' in obj) return Number(obj.doubleValue);
  if ('booleanValue' in obj) return Boolean(obj.booleanValue);
  if ('nullValue' in obj) return null;
  if ('timestampValue' in obj) return obj.timestampValue;
  if ('arrayValue' in obj) {
    const arr = obj.arrayValue as { values?: unknown[] } | undefined;
    return (arr?.values || []).map(unwrapFirestoreRestValue);
  }
  if ('mapValue' in obj) {
    const map = obj.mapValue as { fields?: Record<string, unknown> } | undefined;
    const out: Record<string, unknown> = {};
    Object.entries(map?.fields || {}).forEach(([k, v]) => {
      out[k] = unwrapFirestoreRestValue(v);
    });
    return out;
  }
  return val;
}

async function fetchEvaluationDocViaRest(
  docId: string,
): Promise<{ exists: boolean; data?: Partial<AppState>; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const apiKey = encodeURIComponent(getActiveFirebaseApiKey());
    const url = `https://firestore.googleapis.com/v1/projects/${DEFAULT_FIREBASE_CONFIG.projectId}/databases/(default)/documents/evaluaciones/${encodeURIComponent(docId)}?key=${apiKey}`;
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (res.status === 404) {
      return { exists: false };
    }
    if (!res.ok) {
      return { exists: false, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as { fields?: Record<string, unknown> };
    if (!json.fields) {
      return { exists: false };
    }
    const out: Record<string, unknown> = {};
    Object.entries(json.fields).forEach(([k, v]) => {
      out[k] = unwrapFirestoreRestValue(v);
    });
    return { exists: true, data: out as Partial<AppState> };
  } catch (e: unknown) {
    return {
      exists: false,
      error: e instanceof Error ? e.message : 'Error de red al consultar Firestore',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function reloadStateFromFirestore(userId = 'default'): Promise<{
  exists: boolean;
  data?: Partial<AppState>;
  error?: string;
}> {
  const docId = getEvaluationDocId(userId);
  const restRes = await fetchEvaluationDocViaRest(docId);
  if (restRes.exists || !restRes.error) {
    return restRes;
  }

  if (firestoreDb) {
    try {
      const docRef = doc(firestoreDb, 'evaluaciones', docId);
      const snap = await getDocServerFirst(docRef);
      if (snap.exists()) {
        return { exists: true, data: snap.data() as Partial<AppState> };
      }
      return { exists: false };
    } catch {
      // ignore fallback error
    }
  }

  return restRes;
}

async function fetchAllEvaluationsViaRest(): Promise<Map<string, Partial<AppState>> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const apiKey = encodeURIComponent(getActiveFirebaseApiKey());
    const result = new Map<string, Partial<AppState>>();
    let pageToken = '';
    do {
      const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const url = `https://firestore.googleapis.com/v1/projects/${DEFAULT_FIREBASE_CONFIG.projectId}/databases/(default)/documents/evaluaciones?pageSize=100${tokenParam}&key=${apiKey}`;
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        documents?: { name: string; fields?: Record<string, unknown> }[];
        nextPageToken?: string;
      };
      (json.documents || []).forEach((docItem) => {
        const docId = docItem.name.split('/').pop() || '';
        if (!docId || !docItem.fields) return;
        const out: Record<string, unknown> = {};
        Object.entries(docItem.fields).forEach(([k, v]) => {
          out[k] = unwrapFirestoreRestValue(v);
        });
        result.set(docId, out as Partial<AppState>);
      });
      pageToken = json.nextPageToken || '';
    } while (pageToken);
    return result;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAllEvaluatorsWorkspaces(): Promise<
  { user: EvaluatorProfile; state: Partial<AppState> }[]
> {
  try {
    const users = await fetchRegisteredEvaluators();
    const userById = new Map<string, EvaluatorProfile>();
    users.forEach((u) => userById.set(u.id, u));
    userById.set(DEFAULT_USER_PROFILE.id, DEFAULT_USER_PROFILE);

    const byDocUserId = new Map<string, { user: EvaluatorProfile; state: Partial<AppState> }>();

    const registerDoc = (docId: string, state: Partial<AppState>) => {
      if (docId === 'reiter_fenologia__usuarios') return;
      const isDefault = docId === 'reiter_fenologia';
      const isUserDoc = docId.startsWith('reiter_fenologia__u_');
      if (!isDefault && !isUserDoc) return;

      const uid = isDefault ? 'default' : docId.replace('reiter_fenologia__', '');
      const known = userById.get(uid);
      const profile: EvaluatorProfile = known || {
        id: uid,
        name:
          (state.evaluador && state.evaluador.trim()) ||
          uid.replace(/^u_/, '').replace(/_/g, ' '),
      };
      byDocUserId.set(uid, { user: profile, state });
    };

    const restDocs = await fetchAllEvaluationsViaRest();
    if (restDocs && restDocs.size > 0) {
      restDocs.forEach((state, docId) => registerDoc(docId, state));
    } else if (firestoreDb) {
      try {
        const colSnap = await getDocsServerFirst(collection(firestoreDb, 'evaluaciones'));
        colSnap.forEach((docSnap) => {
          registerDoc(docSnap.id, docSnap.data() as Partial<AppState>);
        });
      } catch {
        // Fallback to targeted doc lookups below
      }
    }

    // Ensure every registered user not found via scan is still checked directly
    const missingTargets = Array.from(userById.values()).filter((u) => !byDocUserId.has(u.id));
    if (missingTargets.length > 0) {
      await Promise.all(
        missingTargets.map(async (u) => {
          const res = await reloadStateFromFirestore(u.id);
          if (res.exists && res.data) {
            byDocUserId.set(u.id, { user: u, state: res.data });
          }
        }),
      );
    }

    return Array.from(byDocUserId.values());
  } catch (err) {
    console.warn('No se pudieron consultar workspaces de evaluadoras:', err);
    return [];
  }
}

export async function loadHistoricalWeeksFromFirestore(
  masterCatalog: MasterCatalogItem[] = [],
  defaultFundo = '',
): Promise<WeeklyPlantHistory> {
  if (!firestoreDb) return {};
  try {
    const colRef = collection(firestoreDb, 'evaluaciones_historicas');
    const snap = await getDocsServerFirst(colRef);
    const history: WeeklyPlantHistory = {};

    snap.forEach((docSnap) => {
      const data = docSnap.data() as {
        semana?: string;
        fecha?: string;
        fundo?: string;
        valves?: ValveData[];
        valvesById?: Record<string, ValveData>;
      };
      const weekKey = normalizeWeekKey(data.semana || docSnap.id);
      const map = new Map<string, ValveData>();
      (data.valves || []).forEach((v) => {
        if (v && v.id) map.set(v.id, v);
      });
      Object.entries(data.valvesById || {}).forEach(([id, v]) => {
        if (!v) return;
        const existing = map.get(id);
        if (!existing || (v.updatedAt || 0) >= (existing.updatedAt || 0)) {
          map.set(id, v);
        }
      });
      const weekValves = Array.from(map.values());
      if (weekValves.length === 0) return;

      const entries = extractPlantHistoryFromValves(
        weekValves,
        masterCatalog,
        data.fundo || defaultFundo,
        data.fecha,
      );
      if (Object.keys(entries).length > 0) {
        history[weekKey] = {
          ...(history[weekKey] || {}),
          ...entries,
        };
      }
    });

    return history;
  } catch (err) {
    console.warn('No se pudieron cargar semanas históricas:', err);
    return {};
  }
}

export async function deleteEvaluationDocFromFirestore(userId = 'default'): Promise<void> {
  if (!firestoreDb) return;
  try {
    const docRef = doc(firestoreDb, 'evaluaciones', getEvaluationDocId(userId));
    await deleteDoc(docRef);
  } catch (e) {
    console.warn('Error al eliminar documento en Firestore:', e);
  }
}

export function extractAndSaveCustomFirebaseKey(rawInput: string): {
  saved: boolean;
  key?: string;
} {
  let val = rawInput.trim();
  if (!val) {
    localStorage.removeItem(STORAGE_KEY_APIKEY);
    return { saved: false };
  }
  const matchKey = val.match(/["']?apiKey["']?\s*:\s*["']([^"']+)["']/);
  if (matchKey) {
    val = matchKey[1];
  }
  try {
    const parsed = JSON.parse(val);
    if (parsed.apiKey) val = parsed.apiKey;
  } catch {
    // Plain API key string
  }
  localStorage.setItem(STORAGE_KEY_APIKEY, val);
  return { saved: true, key: val };
}

export function hasConfiguredFirebaseKey(): boolean {
  return Boolean(currentApiKey);
}
