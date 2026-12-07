import {
  AttendanceTemplateRecord,
  CustomerLocation,
  GeneratedReportRecord,
  NavSection,
  ProcessingHistoryItem,
} from '../types/attendance';
import { extractUniqueEmployees } from './dashboardAnalytics';

export type SearchResultCategory =
  | 'customer'
  | 'location'
  | 'employee'
  | 'report'
  | 'template'
  | 'history';

export interface GlobalSearchItem {
  id: string;
  category: SearchResultCategory;
  title: string;
  subtitle: string;
  meta: string;
  targetSection: NavSection;
  customerId?: string;
  reportId?: string;
  searchHint?: string;
}

export interface GlobalSearchResults {
  totalCount: number;
  items: GlobalSearchItem[];
}

export function searchWorkspace(
  rawQuery: string,
  data: {
    customers: CustomerLocation[];
    reports: GeneratedReportRecord[];
    templates: AttendanceTemplateRecord[];
    history: ProcessingHistoryItem[];
    defaultTechnician?: string;
  },
  maxPerCategory = 4
): GlobalSearchResults {
  const query = rawQuery.trim().toLowerCase();
  const items: GlobalSearchItem[] = [];

  if (!query) {
    // Provide helpful quick-jump items when palette opens empty
    data.customers.slice(0, 3).forEach((c) => {
      items.push({
        id: `cust_${c.id}`,
        category: 'customer',
        title: c.customerName,
        subtitle: c.locationName,
        meta: c.city || c.status,
        targetSection: 'directory',
        customerId: c.id,
      });
    });
    data.reports.slice(0, 3).forEach((r) => {
      items.push({
        id: `rep_${r.id}`,
        category: 'report',
        title: `${r.customerName} — ${r.month} ${r.year}`,
        subtitle: r.locationName,
        meta: `${r.presentDatesCount} P`,
        targetSection: 'reports',
        reportId: r.id,
      });
    });
    data.templates.slice(0, 2).forEach((t) => {
      items.push({
        id: `tpl_${t.id}`,
        category: 'template',
        title: t.name,
        subtitle: t.fileName,
        meta: t.isDefault ? 'Primary' : 'Template',
        targetSection: 'templates',
      });
    });
    return { totalCount: items.length, items };
  }

  // Customers (grouped unique customerName)
  const seenCustomers = new Set<string>();
  let custCount = 0;
  for (const c of data.customers) {
    if (custCount >= maxPerCategory) break;
    const custKey = c.customerName.toLowerCase();
    if (
      !seenCustomers.has(custKey) &&
      (custKey.includes(query) || (c.customerCode ?? '').toLowerCase().includes(query))
    ) {
      seenCustomers.add(custKey);
      items.push({
        id: `cust_${c.id}`,
        category: 'customer',
        title: c.customerName,
        subtitle: c.customerCode ? `Code ${c.customerCode} · ${c.city}` : c.city,
        meta: c.status,
        targetSection: 'directory',
        customerId: c.id,
      });
      custCount += 1;
    }
  }

  // Locations
  let locCount = 0;
  for (const c of data.customers) {
    if (locCount >= maxPerCategory) break;
    if (
      c.locationName.toLowerCase().includes(query) ||
      c.fullAddress.toLowerCase().includes(query) ||
      c.city.toLowerCase().includes(query) ||
      c.pinCode.toLowerCase().includes(query)
    ) {
      items.push({
        id: `loc_${c.id}`,
        category: 'location',
        title: c.locationName,
        subtitle: `${c.customerName} · ${c.fullAddress}`,
        meta: c.pinCode || c.city,
        targetSection: 'locations',
        customerId: c.id,
      });
      locCount += 1;
    }
  }

  // Employees
  const employees = extractUniqueEmployees(data.reports, data.defaultTechnician);
  let empCount = 0;
  for (const emp of employees) {
    if (empCount >= maxPerCategory) break;
    if (emp.employeeName.toLowerCase().includes(query)) {
      items.push({
        id: `emp_${emp.employeeName}`,
        category: 'employee',
        title: emp.employeeName,
        subtitle: `${emp.lastCustomerName} · ${emp.lastLocationName}`,
        meta: `${emp.reportsCount} reports`,
        targetSection: 'reports',
        searchHint: emp.employeeName,
      });
      empCount += 1;
    }
  }

  // Reports
  let repCount = 0;
  for (const r of data.reports) {
    if (repCount >= maxPerCategory) break;
    if (
      r.filename.toLowerCase().includes(query) ||
      r.customerName.toLowerCase().includes(query) ||
      r.locationName.toLowerCase().includes(query) ||
      r.month.toLowerCase().includes(query) ||
      String(r.year).includes(query) ||
      r.employeeName.toLowerCase().includes(query)
    ) {
      items.push({
        id: `rep_${r.id}`,
        category: 'report',
        title: `${r.customerName} (${r.month} ${r.year})`,
        subtitle: `${r.locationName} · ${r.employeeName}`,
        meta: r.validationStatus,
        targetSection: 'reports',
        reportId: r.id,
      });
      repCount += 1;
    }
  }

  // Templates
  let tplCount = 0;
  for (const t of data.templates) {
    if (tplCount >= maxPerCategory) break;
    if (
      t.name.toLowerCase().includes(query) ||
      t.fileName.toLowerCase().includes(query) ||
      (t.detectedMonthLabel ?? '').toLowerCase().includes(query)
    ) {
      items.push({
        id: `tpl_${t.id}`,
        category: 'template',
        title: t.name,
        subtitle: t.fileName,
        meta: t.isDefault ? 'Primary' : `${t.detectedDayColumnsCount} cols`,
        targetSection: 'templates',
      });
      tplCount += 1;
    }
  }

  // History
  let histCount = 0;
  for (const h of data.history) {
    if (histCount >= maxPerCategory) break;
    if (
      h.action.toLowerCase().includes(query) ||
      h.customerName.toLowerCase().includes(query) ||
      h.locationName.toLowerCase().includes(query) ||
      h.notes.toLowerCase().includes(query)
    ) {
      items.push({
        id: `hist_${h.id}`,
        category: 'history',
        title: h.action,
        subtitle: `${h.customerName} · ${h.locationName} (${h.monthLabel})`,
        meta: h.status,
        targetSection: 'history',
        searchHint: h.locationName || h.customerName,
      });
      histCount += 1;
    }
  }

  return {
    totalCount: items.length,
    items,
  };
}
