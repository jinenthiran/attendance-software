import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  AppSettings,
  AttendanceTemplateRecord,
  CustomerLocation,
  GeneratedReportRecord,
  ProcessingHistoryItem,
} from '../types/attendance';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return cleaned || `id_${Date.now()}`;
}

function clamp(str: string, maxLen: number): string {
  return str.trim().slice(0, maxLen);
}

export async function ensureUserProfile(uid: string, email: string, displayName: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        email: clamp(email || 'user@example.com', 254),
        displayName: clamp(displayName || 'Sharp Operator', 150),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email: clamp(email || 'user@example.com', 254),
        displayName: clamp(displayName || 'Sharp Operator', 150),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserCustomers(uid: string): Promise<CustomerLocation[]> {
  const path = `users/${uid}/customers`;
  try {
    const q = query(
      collection(db, path),
      where('uid', '==', uid),
      orderBy('customerName', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        customerName: String(data.customerName ?? ''),
        locationName: String(data.locationName ?? ''),
        fullAddress: String(data.fullAddress ?? ''),
        city: String(data.city ?? ''),
        state: String(data.state ?? ''),
        pinCode: String(data.pinCode ?? ''),
        ...(data.customerCode ? { customerCode: String(data.customerCode) } : {}),
        status: data.status === 'Inactive' ? 'Inactive' : 'Active',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUserCustomer(uid: string, item: CustomerLocation, isNew: boolean): Promise<void> {
  const id = sanitizeId(item.id);
  const path = `users/${uid}/customers/${id}`;
  try {
    const ref = doc(db, `users/${uid}/customers`, id);
    const payload: Record<string, unknown> = {
      uid,
      customerName: clamp(item.customerName, 150),
      locationName: clamp(item.locationName, 150),
      fullAddress: clamp(item.fullAddress, 400),
      city: clamp(item.city, 100),
      state: clamp(item.state, 100),
      pinCode: clamp(item.pinCode, 20),
      status: item.status === 'Inactive' ? 'Inactive' : 'Active',
      updatedAt: serverTimestamp(),
    };
    if (item.customerCode && item.customerCode.trim()) {
      payload.customerCode = clamp(item.customerCode, 64);
    }

    if (isNew) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteUserCustomer(uid: string, id: string): Promise<void> {
  const safeId = sanitizeId(id);
  const path = `users/${uid}/customers/${safeId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/customers`, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserTemplates(uid: string): Promise<AttendanceTemplateRecord[]> {
  const path = `users/${uid}/templates`;
  try {
    const q = query(collection(db, path), where('uid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? ''),
        fileName: String(data.fileName ?? ''),
        fileType: String(data.fileType ?? 'application/pdf'),
        pageWidth: Number(data.pageWidth ?? 842),
        pageHeight: Number(data.pageHeight ?? 595),
        pageCount: Number(data.pageCount ?? 1),
        orientation: data.orientation === 'portrait' ? 'portrait' : 'landscape',
        detectedMonthLabel: data.detectedMonthLabel ? String(data.detectedMonthLabel) : undefined,
        detectedAddressSnippet: data.detectedAddressSnippet ? String(data.detectedAddressSnippet) : undefined,
        detectedDayColumnsCount: Number(data.detectedDayColumnsCount ?? 0),
        createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
        updatedAt: data.updatedAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUserTemplate(uid: string, tpl: AttendanceTemplateRecord): Promise<void> {
  const id = sanitizeId(tpl.id);
  const path = `users/${uid}/templates/${id}`;
  try {
    const payload: Record<string, unknown> = {
      uid,
      name: clamp(tpl.name, 160),
      fileName: clamp(tpl.fileName, 200),
      fileType: clamp(tpl.fileType, 40),
      pageWidth: Math.max(1, Math.min(5000, Number(tpl.pageWidth))),
      pageHeight: Math.max(1, Math.min(5000, Number(tpl.pageHeight))),
      pageCount: Math.max(1, Math.min(200, Math.round(tpl.pageCount))),
      orientation: tpl.orientation === 'portrait' ? 'portrait' : 'landscape',
      detectedDayColumnsCount: Math.max(0, Math.min(62, Math.round(tpl.detectedDayColumnsCount))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (tpl.detectedMonthLabel) {
      payload.detectedMonthLabel = clamp(tpl.detectedMonthLabel, 80);
    }
    if (tpl.detectedAddressSnippet) {
      payload.detectedAddressSnippet = clamp(tpl.detectedAddressSnippet, 300);
    }
    await setDoc(doc(db, `users/${uid}/templates`, id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchUserReports(uid: string): Promise<GeneratedReportRecord[]> {
  const path = `users/${uid}/reports`;
  try {
    const q = query(
      collection(db, path),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        customerName: String(data.customerName ?? ''),
        locationName: String(data.locationName ?? ''),
        fullAddress: String(data.fullAddress ?? ''),
        employeeName: String(data.employeeName ?? ''),
        month: String(data.month ?? ''),
        year: Number(data.year ?? 2026),
        presentDatesCount: Number(data.presentDatesCount ?? 0),
        presentDays: Array.isArray(data.presentDays) ? data.presentDays.map(String) : [],
        filename: String(data.filename ?? ''),
        validationStatus: data.validationStatus === 'Needs Review' ? 'Needs Review' : 'Passed',
        templateName: String(data.templateName ?? ''),
        createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUserReport(uid: string, report: GeneratedReportRecord): Promise<void> {
  const id = sanitizeId(report.id);
  const path = `users/${uid}/reports/${id}`;
  try {
    await setDoc(doc(db, `users/${uid}/reports`, id), {
      uid,
      customerName: clamp(report.customerName, 150),
      locationName: clamp(report.locationName, 150),
      fullAddress: clamp(report.fullAddress, 400),
      employeeName: clamp(report.employeeName, 150),
      month: clamp(report.month, 30),
      year: Math.max(2000, Math.min(2100, Math.round(report.year))),
      presentDatesCount: Math.max(0, Math.min(31, Math.round(report.presentDatesCount))),
      presentDays: report.presentDays.slice(0, 31).map((s) => String(s).slice(0, 32)),
      filename: clamp(report.filename, 220),
      validationStatus: report.validationStatus === 'Needs Review' ? 'Needs Review' : 'Passed',
      templateName: clamp(report.templateName, 160),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchUserHistory(uid: string): Promise<ProcessingHistoryItem[]> {
  const path = `users/${uid}/history`;
  try {
    const q = query(
      collection(db, path),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        action: String(data.action ?? ''),
        customerName: String(data.customerName ?? ''),
        locationName: String(data.locationName ?? ''),
        monthLabel: String(data.monthLabel ?? ''),
        documentsProcessed: Number(data.documentsProcessed ?? 0),
        datesExtracted: Number(data.datesExtracted ?? 0),
        status:
          data.status === 'Failed'
            ? 'Failed'
            : data.status === 'Warning'
              ? 'Warning'
              : 'Completed',
        notes: String(data.notes ?? ''),
        createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUserHistory(uid: string, item: ProcessingHistoryItem): Promise<void> {
  const id = sanitizeId(item.id);
  const path = `users/${uid}/history/${id}`;
  try {
    await setDoc(doc(db, `users/${uid}/history`, id), {
      uid,
      action: clamp(item.action, 120),
      customerName: clamp(item.customerName, 150),
      locationName: clamp(item.locationName, 150),
      monthLabel: clamp(item.monthLabel, 40),
      documentsProcessed: Math.max(0, Math.min(500, Math.round(item.documentsProcessed))),
      datesExtracted: Math.max(0, Math.min(500, Math.round(item.datesExtracted))),
      status: item.status,
      notes: clamp(item.notes, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveUserSettings(uid: string, settings: AppSettings): Promise<void> {
  const path = `users/${uid}/settings/preferences`;
  try {
    await setDoc(doc(db, `users/${uid}/settings`, 'preferences'), {
      uid,
      companyName: clamp(settings.companyName, 150),
      defaultTechnician: clamp(settings.defaultTechnician, 150),
      fuzzyMatchThreshold: Math.max(0.1, Math.min(1.0, Number(settings.fuzzyMatchThreshold))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
