import type { WorkspaceState } from '../types/retail';

const DB_NAME = 'retailbrain_ai_db';
const DB_VERSION = 1;
const STORE_NAME = 'workspaces';
const KEY_WORKSPACE = 'active_workspace_v1';
const LS_FALLBACK_KEY = 'retailbrain_ai_workspace_fallback_v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function isValidWorkspaceShape(candidate: unknown): candidate is WorkspaceState {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  const obj = candidate as Record<string, unknown>;
  if (!obj.businessProfile || typeof obj.businessProfile !== 'object') return false;
  if (!Array.isArray(obj.stores) || !Array.isArray(obj.products)) return false;
  if (!Array.isArray(obj.rawSales) || !Array.isArray(obj.validatedSales)) return false;
  if (!Array.isArray(obj.dailyReports) || !Array.isArray(obj.reviewItems)) return false;
  return true;
}

export async function loadWorkspaceState(): Promise<{
  state: WorkspaceState | null;
  engine: 'IndexedDB' | 'localStorage' | 'None';
}> {
  try {
    const db = await openDb();
    const data = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(KEY_WORKSPACE);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (isValidWorkspaceShape(data)) {
      return { state: data, engine: 'IndexedDB' };
    }
  } catch {
    // Fall back to localStorage below
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isValidWorkspaceShape(parsed)) {
          return { state: parsed, engine: 'localStorage' };
        }
      }
    }
  } catch {
    // Ignore parse errors
  }

  return { state: null, engine: 'None' };
}

export async function saveWorkspaceState(
  state: WorkspaceState
): Promise<'IndexedDB' | 'localStorage'> {
  const payload: WorkspaceState = {
    ...state,
    lastUpdatedAt: new Date().toISOString(),
  };

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(payload, KEY_WORKSPACE);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
    return 'IndexedDB';
  } catch {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(payload));
      return 'localStorage';
    }
    throw new Error('No persistent browser storage engine is available.');
  }
}

export async function clearWorkspaceStorage(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(KEY_WORKSPACE);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    // Ignore
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LS_FALLBACK_KEY);
    }
  } catch {
    // Ignore
  }
}
