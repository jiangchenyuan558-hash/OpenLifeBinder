import type { EncryptedEnvelope, EncryptedVoiceRecord, VoiceSlotId } from '../types';

export const DB_NAME = 'openlifebinder_vault_v1';
export const LEGACY_DB_NAME = 'family_emergency_care_handbook_v1';
export const VAULT_STORE = 'vault';
export const VOICE_STORE = 'voice_blobs';
export const VAULT_KEY = 'primary_encrypted_vault';
export const PREF_KEY = 'openlifebinder_ui_prefs_v1';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VAULT_STORE)) {
        db.createObjectStore(VAULT_STORE);
      }
      if (!db.objectStoreNames.contains(VOICE_STORE)) {
        db.createObjectStore(VOICE_STORE, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGetVault(): Promise<EncryptedEnvelope | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE, 'readonly');
    const req = tx.objectStore(VAULT_STORE).get(VAULT_KEY);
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
    const tx = db.transaction(VAULT_STORE, 'readwrite');
    tx.objectStore(VAULT_STORE).put(encryptedRecord, VAULT_KEY);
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

export async function idbPutVoice(voiceRecord: EncryptedVoiceRecord): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VOICE_STORE, 'readwrite');
    tx.objectStore(VOICE_STORE).put(voiceRecord);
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

export async function idbGetVoice(slot: VoiceSlotId): Promise<EncryptedVoiceRecord | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VOICE_STORE, 'readonly');
    const req = tx.objectStore(VOICE_STORE).get(slot);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as EncryptedVoiceRecord | undefined) || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function idbGetAllVoices(): Promise<EncryptedVoiceRecord[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VOICE_STORE, 'readonly');
    const req = tx.objectStore(VOICE_STORE).getAll();
    req.onsuccess = () => {
      db.close();
      resolve((req.result as EncryptedVoiceRecord[] | undefined) || []);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function idbDeleteVoice(slot: VoiceSlotId): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VOICE_STORE, 'readwrite');
    tx.objectStore(VOICE_STORE).delete(slot);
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

function deleteDbByName(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

export async function wipeAllLocalData(): Promise<void> {
  try {
    localStorage.removeItem(PREF_KEY);
    localStorage.removeItem('fech_ui_prefs_v1');
  } catch {
    // ignore
  }
  try {
    sessionStorage.clear();
  } catch {
    // ignore
  }
  await deleteDbByName(DB_NAME);
  await deleteDbByName(LEGACY_DB_NAME);
}
