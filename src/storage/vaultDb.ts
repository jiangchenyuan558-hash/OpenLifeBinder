import type { EncryptedEnvelope } from '../types';

export const DB_NAME = 'family_emergency_care_handbook_v1';
export const STORE_NAME = 'vault';
export const VAULT_KEY = 'primary_encrypted_vault';
export const PREF_KEY = 'fech_ui_prefs_v1';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGetVault(): Promise<EncryptedEnvelope | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(VAULT_KEY);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as EncryptedEnvelope | undefined) || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function idbPutVault(encryptedRecord: EncryptedEnvelope): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(encryptedRecord, VAULT_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function wipeAllLocalData(): Promise<void> {
  try {
    localStorage.removeItem(PREF_KEY);
  } catch {
    // ignore storage access issues
  }
  try {
    sessionStorage.clear();
  } catch {
    // ignore
  }
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}
