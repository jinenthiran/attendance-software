import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Search,
  RotateCcw,
  Calendar,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { ProcessingHistoryItem } from '../types/attendance';
import { MONTHS } from '../utils/dateVerifier';
import {
  filterHistoryItems,
  HistorySortDirection,
  HistorySortField,
  sortHistoryItems,
} from '../utils/historyFilter';

interface HistoryViewProps {
  history: ProcessingHistoryItem[];
  initialSearch?: string;
  onClearInitialSearch?: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  history,
  initialSearch,
  onClearInitialSearch,
}) => {
  const [search, setSearch] = useState(initialSearch ?? '');
  const [customerFilter, setCustomerFilter] = useState('All');
  const [locationFilter, setLocationFilter] = useState('All');
  const [monthFilter, setMonthFilter] = useState('All');
  const [yearFilter, setYearFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Completed' | 'Warning' | 'Failed'>('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortField, setSortField] = useState<HistorySortField>('createdAt');
  const [sortDirection, setSortDirection] = useState<HistorySortDirection>('desc');

  useEffect(() => {
    if (initialSearch) {
      setSearch(initialSearch);
      onClearInitialSearch?.();
    }
  }, [initialSearch, onClearInitialSearch]);

  const uniqueCustomers = useMemo(
    () => Array.from(new Set(history.map((h) => h.customerName).filter(Boolean))).sort(),
    [history]
  );

  const uniqueLocations = useMemo(
    () => Array.from(new Set(history.map((h) => h.locationName).filter(Boolean))).sort(),
    [history]
  );

  const uniqueYears = useMemo(() => {
    const yrs = new Set<string>();
    history.forEach((h) => {
      const m = h.monthLabel.match(/\b(20\d{2})\b/);
      if (m) yrs.add(m[1]);
    });
    return Array.from(yrs).sort((a, b) => Number(b) - Number(a));
  }, [history]);

  const filtered = useMemo(
    () =>
      filterHistoryItems(history, {
        search,
        customerFilter,
        locationFilter,
        monthFilter,
        yearFilter,
        statusFilter,
        startDate,
        endDate,
      }),
    [history, customerFilter, locationFilter, monthFilter, yearFilter, statusFilter, search, startDate, endDate]
  );

  const sorted = useMemo(
    () => sortHistoryItems(filtered, sortField, sortDirection),
    [filtered, sortField, sortDirection]
  );

  const handleToggleSort = (field: HistorySortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'createdAt' || field === 'status' ? 'desc' : 'asc');
    }
  };

  const renderSortIcon = (field: HistorySortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 shrink-0 text-[#5A6B82]/70 dark:text-[#7F97B8]" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3 h-3 shrink-0 text-[#164B91] dark:text-[#60A5FA]" />
    ) : (
      <ArrowDown className="w-3 h-3 shrink-0 text-[#164B91] dark:text-[#60A5FA]" />
    );
  };

  const isInvalidDateRange = Boolean(startDate && endDate && startDate > endDate);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    customerFilter !== 'All' ||
    locationFilter !== 'All' ||
    monthFilter !== 'All' ||
    yearFilter !== 'All' ||
    statusFilter !== 'All' ||
    Boolean(startDate) ||
    Boolean(endDate);

  const handleResetFilters = () => {
    setSearch('');
    setCustomerFilter('All');
    setLocationFilter('All');
    setMonthFilter('All');
    setYearFilter('All');
    setStatusFilter('All');
    setStartDate('');
    setEndDate('');
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[#00B887]">
            Compliance &amp; Audit Trail · {history.length} Recorded Events
          </p>
          <h2 className="text-xl sm:text-2xl font-bold text-[#071426] dark:text-white mt-1">
            Processing History
          </h2>
          <p className="text-sm text-[#5A6B82] dark:text-[#94A7C2] mt-1">
            Track uploaded job cards, extracted dates, customer matching, report generation, and downloads.
          </p>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159] self-start"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Clear Filters</span>
          </button>
        )}
      </div>

      {/* Multi-Criteria Filter Bar */}
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-4 space-y-3 shadow-[0_1px_2px_rgba(7,20,38,0.03)]">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative sm:col-span-2 lg:col-span-2">
            <Search className="w-4 h-4 text-[#5A6B82] dark:text-[#94A7C2] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, notes, customer..."
              aria-label="Filter processing history"
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white placeholder:text-[#5A6B82] dark:placeholder:text-[#7F97B8] focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30 focus:border-[#3478F6]"
            />
          </div>

          <select
            aria-label="Filter history by customer"
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
          >
            <option value="All">All Customers</option>
            {uniqueCustomers.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter history by location"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
          >
            <option value="All">All Locations</option>
            {uniqueLocations.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter history by month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="px-2.5 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
            >
              <option value="All">Month</option>
              {MONTHS.map((m) => (
                <option key={m} value={m}>
                  {m.slice(0, 3)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter history by year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="px-2.5 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white font-mono"
            >
              <option value="All">Year</option>
              {uniqueYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <select
            aria-label="Filter history by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'All' | 'Completed' | 'Warning' | 'Failed')
            }
            className="px-3 py-2 text-xs font-medium border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white"
          >
            <option value="All">All Statuses</option>
            <option value="Completed">Completed</option>
            <option value="Warning">Warning</option>
            <option value="Failed">Failed</option>
          </select>
        </div>

        {/* Date-Range Filter Row */}
        <div className="pt-3 border-t border-[#DCE3EC]/60 dark:border-[#1E3A63] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA]">
              <Calendar className="w-3.5 h-3.5" />
              <span>Date Range:</span>
            </span>

            <div className="flex items-center gap-1.5">
              <label htmlFor="history-start-date" className="text-xs text-[#5A6B82] dark:text-[#94A7C2] font-medium">
                From
              </label>
              <input
                id="history-start-date"
                type="date"
                aria-label="Filter history from date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="history-end-date" className="text-xs text-[#5A6B82] dark:text-[#94A7C2] font-medium">
                To
              </label>
              <input
                id="history-end-date"
                type="date"
                aria-label="Filter history to date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg bg-white dark:bg-[#071426] text-[#071426] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3478F6]/30"
              />
            </div>

            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                className="px-2.5 py-1 text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#164B91] dark:hover:text-white hover:bg-[#F5F7FC] dark:hover:bg-[#163159] rounded-md transition-colors"
              >
                Reset Dates
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs">
            {isInvalidDateRange && (
              <span className="text-[#F59E0B] font-semibold">
                Start date should be on or before end date.
              </span>
            )}
            <span className="font-mono tabular-nums text-[#5A6B82] dark:text-[#94A7C2]">
              Showing {filtered.length} of {history.length} event(s)
            </span>
          </div>
        </div>
      </div>

      {/* History Table */}
      <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5A6B82] dark:text-[#94A7C2]">
            No processing records match your selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F7FC] dark:bg-[#071426] text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2] border-b border-[#DCE3EC] dark:border-[#1E3A63]">
                  <th
                    className="py-3 px-4 whitespace-nowrap"
                    aria-sort={
                      sortField === 'createdAt'
                        ? sortDirection === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleSort('createdAt')}
                      className={`inline-flex items-center gap-1 text-left whitespace-nowrap transition-colors ${
                        sortField === 'createdAt'
                          ? 'text-[#164B91] dark:text-[#60A5FA]'
                          : 'hover:text-[#071426] dark:hover:text-white'
                      }`}
                    >
                      <span>Timestamp</span>
                      {renderSortIcon('createdAt')}
                    </button>
                  </th>
                  <th
                    className="py-3 px-4 whitespace-nowrap"
                    aria-sort={
                      sortField === 'action'
                        ? sortDirection === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleSort('action')}
                      className={`inline-flex items-center gap-1 text-left whitespace-nowrap transition-colors ${
                        sortField === 'action'
                          ? 'text-[#164B91] dark:text-[#60A5FA]'
                          : 'hover:text-[#071426] dark:hover:text-white'
                      }`}
                    >
                      <span>Action</span>
                      {renderSortIcon('action')}
                    </button>
                  </th>
                  <th
                    className="py-3 px-4 whitespace-nowrap"
                    aria-sort={
                      sortField === 'customerName'
                        ? sortDirection === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleSort('customerName')}
                      className={`inline-flex items-center gap-1 text-left whitespace-nowrap transition-colors ${
                        sortField === 'customerName'
                          ? 'text-[#164B91] dark:text-[#60A5FA]'
                          : 'hover:text-[#071426] dark:hover:text-white'
                      }`}
                    >
                      <span>Customer &amp; Location</span>
                      {renderSortIcon('customerName')}
                    </button>
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap">Period</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Docs / Dates</th>
                  <th
                    className="py-3 px-4 whitespace-nowrap"
                    aria-sort={
                      sortField === 'status'
                        ? sortDirection === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleSort('status')}
                      title="Sort by status severity (Completed, Warning, Failed)"
                      className={`inline-flex items-center gap-1 text-left whitespace-nowrap transition-colors ${
                        sortField === 'status'
                          ? 'text-[#164B91] dark:text-[#60A5FA]'
                          : 'hover:text-[#071426] dark:hover:text-white'
                      }`}
                    >
                      <span>Status</span>
                      {renderSortIcon('status')}
                    </button>
                  </th>
                  <th className="py-3 px-4">Audit Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63] text-sm">
                {sorted.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-[#F5F7FC]/80 dark:hover:bg-[#102644] transition-colors"
                  >
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#5A6B82] dark:text-[#94A7C2] whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#071426] dark:text-white">
                      {item.action}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#071426] dark:text-white">
                        {item.customerName}
                      </div>
                      <div className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                        {item.locationName}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[#071426] dark:text-[#DCE3EC] whitespace-nowrap">
                      {item.monthLabel}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#071426] dark:text-white whitespace-nowrap">
                      {item.documentsProcessed} / {item.datesExtracted}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                          item.status === 'Completed'
                            ? 'text-[#00B887]'
                            : item.status === 'Warning'
                              ? 'text-[#F59E0B]'
                              : 'text-[#EF4444]'
                        }`}
                      >
                        {item.status === 'Completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : item.status === 'Warning' ? (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>{item.status}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#5A6B82] dark:text-[#94A7C2] max-w-xs">
                      {item.notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
