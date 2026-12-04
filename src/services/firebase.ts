import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { STORAGE_KEY_APIKEY, STORAGE_KEY_USERS_LIST } from '../data/defaults';
import type {
  AppState,
  EvaluatorProfile,
  MasterCatalogItem,
  ValveData,
  WeeklyPlantHistory,
} from '../types/phenology';
import { extractPlantHistoryFromValves, normalizeWeekKey } from '../utils/calculations';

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

function loadCachedEvaluators(): EvaluatorProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_USERS_LIST);
    if (raw) {
      const parsed = JSON.parse(raw) as EvaluatorProfile[];
      if (Array.isArray(parsed)) return parsed.filter((u) => u && u.id && u.name);
    }
  } catch {
    // ignore
  }
  return [];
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
    const docRef = doc(firestoreDb, 'evaluaciones', 'reiter_fenologia__usuarios');
    const snap = await getDoc(docRef);
    const map = new Map<string, EvaluatorProfile>();
    cached.forEach((u) => map.set(u.id, u));
    if (snap.exists()) {
      const data = snap.data() as { usuarios?: EvaluatorProfile[] };
      (data.usuarios || []).forEach((u) => {
        if (u && u.id && u.name && u.id !== 'default') {
          map.set(u.id, u);
        }
      });
    }
    const merged = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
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

  try {
    const docRef = doc(firestoreDb, 'evaluaciones', getEvaluationDocId(userId));
    return onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          if (!snap.metadata.hasPendingWrites) {
            onData(snap.data() as Partial<AppState>);
          }
          onStatus(true, 'Sincronizado');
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
  } catch (err) {
    console.error('Error al suscribirse a Firestore:', err);
    return null;
  }
}

export async function saveStateToFirestore(
  state: AppState,
  dirtyValveIds?: string[],
  userId = 'default',
): Promise<{
  ok: boolean;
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
      ...metadataWithoutValves
    } = cleanState;
    void _ignoredMap;

    const isDedicatedUser = Boolean(userId && userId !== 'default');
    const dirtySet =
      !isDedicatedUser && dirtyValveIds && dirtyValveIds.length > 0
        ? new Set(dirtyValveIds)
        : null;
    const partialValvesById: Record<string, AppState['valves'][number]> = {};
    cleanState.valves.forEach((v) => {
      if (!dirtySet || dirtySet.has(v.id)) {
        partialValvesById[v.id] = v;
      }
    });

    const payload: Record<string, unknown> = {
      ...metadataWithoutValves,
      valves: _allValves,
      ultimaActualizacion: serverTimestamp(),
    };
    if (Object.keys(partialValvesById).length > 0) {
      payload.valvesById = partialValvesById;
    }

    const evalDocRef = doc(firestoreDb, 'evaluaciones', getEvaluationDocId(userId));
    const updatePayload: Record<string, unknown> = {
      ...metadataWithoutValves,
      ultimaActualizacion: serverTimestamp(),
    };
    const canUseDotPaths =
      Boolean(dirtySet) && Object.keys(partialValvesById).every((id) => !id.includes('.'));

    if (!dirtySet) {
      updatePayload.valves = _allValves;
      updatePayload.valvesById = partialValvesById;
    } else if (canUseDotPaths) {
      Object.entries(partialValvesById).forEach(([id, valve]) => {
        updatePayload[`valvesById.${id}`] = valve;
      });
    } else if (Object.keys(partialValvesById).length > 0) {
      updatePayload.valvesById = partialValvesById;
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
    const histDocId = isDedicatedUser ? `${userId}__${safeWeek}` : safeWeek;
    const histPayload: Record<string, unknown> = {
      semana: safeWeek,
      fecha: new Date().toISOString(),
      fundo: cleanState.fundo || '',
      modulo: cleanState.modulo || '',
    };
    if (!dirtySet) {
      histPayload.valves = _allValves;
    }
    if (Object.keys(partialValvesById).length > 0) {
      histPayload.valvesById = partialValvesById;
    }

    const writeHistPromise = safeWeek
      ? setDoc(
          doc(collection(firestoreDb, 'evaluaciones_historicas'), histDocId),
          histPayload,
          { merge: true },
        )
      : Promise.resolve();

    // Wait up to 6s so weak mobile signal does not leave the UI stuck in "Enviando..."
    // (Firestore's persistentLocalCache still queues and syncs the write in the background).
    const timeoutMarker = Symbol('timeout');
    const result = await Promise.race([
      Promise.all([writeEvalPromise, writeHistPromise]).then(() => 'ok' as const),
      new Promise<typeof timeoutMarker>((resolve) =>
        setTimeout(() => resolve(timeoutMarker), 6000),
      ),
    ]);

    if (result === timeoutMarker) {
      return {
        ok: true,
        statusText: 'En cola (se sincronizará al mejorar la señal)',
      };
    }

    return { ok: true, statusText: 'Sincronizado' };
  } catch (e: unknown) {
    const err = e as { code?: string; message?: string };
    console.error('Firestore error al guardar:', err);
    let errText = 'Error al guardar';
    if (err.code === 'permission-denied') {
      errText = 'Permiso denegado (revisa Reglas en Firebase Console)';
    } else if (err.code === 'unauthenticated') {
      errText = 'API Key no autorizada';
    }
    return {
      ok: false,
      statusText: errText,
      errorMessage: err.message || errText,
    };
  }
}

export async function reloadStateFromFirestore(userId = 'default'): Promise<{
  exists: boolean;
  data?: Partial<AppState>;
  error?: string;
}> {
  if (!firestoreDb) {
    return { exists: false, error: 'Firestore no está inicializado.' };
  }
  try {
    const docRef = doc(firestoreDb, 'evaluaciones', getEvaluationDocId(userId));
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return { exists: true, data: snap.data() as Partial<AppState> };
    }
    return { exists: false };
  } catch (e: unknown) {
    return {
      exists: false,
      error: e instanceof Error ? e.message : 'Error desconocido al consultar Firestore',
    };
  }
}

export async function fetchAllEvaluatorsWorkspaces(): Promise<
  { user: EvaluatorProfile; state: Partial<AppState> }[]
> {
  if (!firestoreDb) return [];
  try {
    const users = await fetchRegisteredEvaluators();
    const targets: EvaluatorProfile[] = [...users, DEFAULT_USER_PROFILE];
    const results = await Promise.all(
      targets.map(async (u) => {
        try {
          const snap = await getDoc(doc(firestoreDb!, 'evaluaciones', getEvaluationDocId(u.id)));
          if (!snap.exists()) return null;
          return { user: u, state: snap.data() as Partial<AppState> };
        } catch {
          return null;
        }
      }),
    );
    return results.filter(
      (item): item is { user: EvaluatorProfile; state: Partial<AppState> } => item !== null,
    );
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
    const snap = await getDocs(colRef);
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
