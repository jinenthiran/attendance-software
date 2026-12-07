import { AttendanceTemplateRecord } from '../types/attendance';

const DB_NAME = 'sharp_attendance_master_templates_db';
const DB_VERSION = 1;
const STORE_BYTES = 'template_pdf_bytes';
const TEMPLATES_META_KEY = 'sharp_attendance_templates_meta_v1';

function openTemplateDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_BYTES)) {
          db.createObjectStore(STORE_BYTES);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveMasterTemplateBytes(
  templateId: string,
  bytes: Uint8Array
): Promise<void> {
  const db = await openTemplateDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_BYTES, 'readwrite');
      tx.objectStore(STORE_BYTES).put(new Uint8Array(bytes), templateId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage failures safely
  } finally {
    db.close();
  }
}

export async function loadMasterTemplateBytes(
  templateId: string
): Promise<Uint8Array | null> {
  const db = await openTemplateDb();
  if (!db) return null;
  try {
    return await new Promise<Uint8Array | null>((resolve) => {
      const tx = db.transaction(STORE_BYTES, 'readonly');
      const req = tx.objectStore(STORE_BYTES).get(templateId);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof Uint8Array) {
          resolve(new Uint8Array(val));
        } else if (val instanceof ArrayBuffer) {
          resolve(new Uint8Array(val));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function deleteMasterTemplateBytes(templateId: string): Promise<void> {
  const db = await openTemplateDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_BYTES, 'readwrite');
      tx.objectStore(STORE_BYTES).delete(templateId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage failures
  } finally {
    db.close();
  }
}

export function saveTemplatesMeta(templates: AttendanceTemplateRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TEMPLATES_META_KEY, JSON.stringify(templates));
  } catch {
    // Ignore storage quota limits safely
  }
}

export function loadTemplatesMeta(
  fallback: AttendanceTemplateRecord[]
): AttendanceTemplateRecord[] {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(TEMPLATES_META_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as AttendanceTemplateRecord[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}
