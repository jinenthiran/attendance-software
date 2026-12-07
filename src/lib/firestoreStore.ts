import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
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
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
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
          status: (data.status === 'Inactive' ? 'Inactive' : 'Active') as 'Active' | 'Inactive',
        };
      })
      .sort((a, b) => a.customerName.localeCompare(b.customerName));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUserCustomer(uid: string, item: CustomerLocation, isNew: boolean): Promise<void> {
  const id = sanitizeId(item.id);
  const path = `users/${uid}/customers/${id}`;
  const safeLocation = clamp(item.locationName, 150) || 'Registered Site';
  const payload: Record<string, unknown> = {
    uid,
    customerName: clamp(item.customerName, 150) || 'Customer',
    locationName: safeLocation,
    fullAddress: clamp(item.fullAddress, 400) || safeLocation,
    city: clamp(item.city, 100),
    state: clamp(item.state, 100),
    pinCode: clamp(item.pinCode, 20),
    status: item.status === 'Inactive' ? 'Inactive' : 'Active',
    updatedAt: serverTimestamp(),
  };
  if (item.customerCode && item.customerCode.trim()) {
    payload.customerCode = clamp(item.customerCode, 64);
  }

  let opType: OperationType = isNew ? OperationType.CREATE : OperationType.UPDATE;
  try {
    const ref = doc(db, `users/${uid}/customers`, id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      opType = OperationType.CREATE;
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      opType = OperationType.UPDATE;
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, opType, path);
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
  const rawWidth = Number(tpl.pageWidth);
  const rawHeight = Number(tpl.pageHeight);
  const rawPages = Number(tpl.pageCount);
  const rawCols = Number(tpl.detectedDayColumnsCount);

  const safeName = clamp(tpl.name, 160) || 'Master Attendance Template';
  const safeFileName = clamp(tpl.fileName, 200) || 'template.pdf';
  const safeFileType = clamp(tpl.fileType, 40) || 'application/pdf';
  const safeDayCols = Number.isFinite(rawCols) ? Math.max(0, Math.min(62, Math.round(rawCols))) : 0;

  let opType: OperationType = OperationType.CREATE;
  try {
    const ref = doc(db, `users/${uid}/templates`, id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      opType = OperationType.CREATE;
      const createPayload: Record<string, unknown> = {
        uid,
        name: safeName,
        fileName: safeFileName,
        fileType: safeFileType,
        pageWidth: Number.isFinite(rawWidth) && rawWidth > 0 ? Math.min(5000, rawWidth) : 842,
        pageHeight: Number.isFinite(rawHeight) && rawHeight > 0 ? Math.min(5000, rawHeight) : 595,
        pageCount: Number.isFinite(rawPages) ? Math.max(1, Math.min(200, Math.round(rawPages))) : 1,
        orientation: tpl.orientation === 'portrait' ? 'portrait' : 'landscape',
        detectedDayColumnsCount: safeDayCols,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (tpl.detectedMonthLabel && tpl.detectedMonthLabel.trim()) {
        createPayload.detectedMonthLabel = clamp(tpl.detectedMonthLabel, 80);
      }
      if (tpl.detectedAddressSnippet && tpl.detectedAddressSnippet.trim()) {
        createPayload.detectedAddressSnippet = clamp(tpl.detectedAddressSnippet, 300);
      }
      await setDoc(ref, createPayload);
    } else {
      opType = OperationType.UPDATE;
      const updatePayload: Record<string, unknown> = {
        name: safeName,
        detectedDayColumnsCount: safeDayCols,
        updatedAt: serverTimestamp(),
      };
      if (tpl.detectedMonthLabel && tpl.detectedMonthLabel.trim()) {
        updatePayload.detectedMonthLabel = clamp(tpl.detectedMonthLabel, 80);
      }
      if (tpl.detectedAddressSnippet && tpl.detectedAddressSnippet.trim()) {
        updatePayload.detectedAddressSnippet = clamp(tpl.detectedAddressSnippet, 300);
      }
      await updateDoc(ref, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, opType, path);
  }
}

export async function updateUserTemplateLayout(
  uid: string,
  templateId: string,
  metadata: {
    detectedMonthLabel?: string;
    detectedAddressSnippet?: string;
    detectedDayColumnsCount: number;
  }
): Promise<void> {
  const id = sanitizeId(templateId);
  const path = `users/${uid}/templates/${id}`;
  const rawCols = Number(metadata.detectedDayColumnsCount);
  const safeDayCols = Number.isFinite(rawCols) ? Math.max(0, Math.min(62, Math.round(rawCols))) : 0;

  try {
    const ref = doc(db, `users/${uid}/templates`, id);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;

    const updatePayload: Record<string, unknown> = {
      detectedDayColumnsCount: safeDayCols,
      updatedAt: serverTimestamp(),
    };
    if (metadata.detectedMonthLabel && metadata.detectedMonthLabel.trim()) {
      updatePayload.detectedMonthLabel = clamp(metadata.detectedMonthLabel, 80);
    }
    if (metadata.detectedAddressSnippet && metadata.detectedAddressSnippet.trim()) {
      updatePayload.detectedAddressSnippet = clamp(metadata.detectedAddressSnippet, 300);
    }
    await updateDoc(ref, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserTemplateName(
  uid: string,
  templateId: string,
  newName: string
): Promise<void> {
  const id = sanitizeId(templateId);
  const path = `users/${uid}/templates/${id}`;
  try {
    await updateDoc(doc(db, `users/${uid}/templates`, id), {
      name: clamp(newName, 160) || 'Master Attendance Template',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserTemplate(uid: string, templateId: string): Promise<void> {
  const id = sanitizeId(templateId);
  const path = `users/${uid}/templates/${id}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/templates`, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserReports(uid: string): Promise<GeneratedReportRecord[]> {
  const path = `users/${uid}/reports`;
  try {
    const q = query(
      collection(db, path),
      where('uid', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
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
          validationStatus: (data.validationStatus === 'Needs Review' ? 'Needs Review' : 'Passed') as
            | 'Needs Review'
            | 'Passed',
          templateName: String(data.templateName ?? ''),
          createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
      customerName: clamp(report.customerName, 150) || 'Customer',
      locationName: clamp(report.locationName, 150) || 'Registered Site',
      fullAddress: clamp(report.fullAddress, 400) || 'Registered Site Address',
      employeeName: clamp(report.employeeName, 150) || 'Technician',
      month: clamp(report.month, 30) || 'January',
      year: Math.max(1900, Math.min(2500, Math.round(report.year || 2026))),
      presentDatesCount: Math.max(0, Math.min(31, Math.round(report.presentDatesCount || 0))),
      presentDays: report.presentDays.slice(0, 31).map((s) => String(s).slice(0, 32)),
      filename: clamp(report.filename, 220) || 'attendance_report.pdf',
      validationStatus: report.validationStatus === 'Needs Review' ? 'Needs Review' : 'Passed',
      templateName: clamp(report.templateName, 160) || 'Master Template',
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
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          action: String(data.action ?? ''),
          customerName: String(data.customerName ?? ''),
          locationName: String(data.locationName ?? ''),
          monthLabel: String(data.monthLabel ?? ''),
          documentsProcessed: Number(data.documentsProcessed ?? 0),
          datesExtracted: Number(data.datesExtracted ?? 0),
          status: (data.status === 'Failed'
            ? 'Failed'
            : data.status === 'Warning'
              ? 'Warning'
              : 'Completed') as 'Completed' | 'Warning' | 'Failed',
          notes: String(data.notes ?? ''),
          createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
      action: clamp(item.action, 120) || 'Attendance Action',
      customerName: clamp(item.customerName, 150) || 'Customer',
      locationName: clamp(item.locationName, 150) || 'Registered Site',
      monthLabel: clamp(item.monthLabel, 40) || 'Current Period',
      documentsProcessed: Math.max(0, Math.min(500, Math.round(item.documentsProcessed || 0))),
      datesExtracted: Math.max(0, Math.min(500, Math.round(item.datesExtracted || 0))),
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
    const threshold = Number(settings.fuzzyMatchThreshold);
    await setDoc(doc(db, `users/${uid}/settings`, 'preferences'), {
      uid,
      companyName: clamp(settings.companyName, 150) || 'SHARP PEST CONTROL SERVICES',
      defaultTechnician: clamp(settings.defaultTechnician, 150),
      fuzzyMatchThreshold: Number.isFinite(threshold) ? Math.max(0.1, Math.min(1.0, threshold)) : 0.72,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserSettings(uid: string): Promise<Partial<AppSettings> | null> {
  const path = `users/${uid}/settings/preferences`;
  try {
    const snap = await getDoc(doc(db, `users/${uid}/settings`, 'preferences'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      ...(data.companyName ? { companyName: String(data.companyName) } : {}),
      ...(data.defaultTechnician !== undefined
        ? { defaultTechnician: String(data.defaultTechnician) }
        : {}),
      ...(typeof data.fuzzyMatchThreshold === 'number'
        ? { fuzzyMatchThreshold: data.fuzzyMatchThreshold }
        : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}
