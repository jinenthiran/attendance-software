import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Building2,
  FileSpreadsheet,
  FolderArchive,
  History,
  MapPin,
  Search,
  UserCheck,
  X,
  ArrowRight,
} from 'lucide-react';
import {
  AttendanceTemplateRecord,
  CustomerLocation,
  GeneratedReportRecord,
  ProcessingHistoryItem,
} from '../types/attendance';
import {
  GlobalSearchItem,
  SearchResultCategory,
  searchWorkspace,
} from '../utils/globalSearch';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  customers: CustomerLocation[];
  reports: GeneratedReportRecord[];
  templates: AttendanceTemplateRecord[];
  history: ProcessingHistoryItem[];
  defaultTechnician?: string;
  onSelectResult: (item: GlobalSearchItem) => void;
}

const CATEGORY_LABEL: Record<SearchResultCategory, string> = {
  customer: 'Customers',
  location: 'Locations',
  employee: 'Employees & Technicians',
  report: 'Attendance Reports',
  template: 'Master Templates',
  history: 'Processing History',
};

const CategoryIcon: React.FC<{ category: SearchResultCategory }> = ({ category }) => {
  switch (category) {
    case 'customer':
      return <Building2 className="w-4 h-4 text-[#164B91] dark:text-[#3478F6]" />;
    case 'location':
      return <MapPin className="w-4 h-4 text-[#00B887]" />;
    case 'employee':
      return <UserCheck className="w-4 h-4 text-[#3478F6]" />;
    case 'report':
      return <FolderArchive className="w-4 h-4 text-[#164B91] dark:text-[#60A5FA]" />;
    case 'template':
      return <FileSpreadsheet className="w-4 h-4 text-[#00B887]" />;
    case 'history':
      return <History className="w-4 h-4 text-[#5A6B82] dark:text-[#94A7C2]" />;
  }
};

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onClose,
  customers,
  reports,
  templates,
  history,
  defaultTechnician,
  onSelectResult,
}) => {
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setRawQuery('');
      setDebouncedQuery('');
      setActiveIndex(0);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    const handleGlobalEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleGlobalEscape);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleGlobalEscape);
    };
  }, [open, onClose]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedQuery(rawQuery);
      setActiveIndex(0);
    }, 120);
    return () => window.clearTimeout(id);
  }, [rawQuery]);

  const results = useMemo(
    () =>
      searchWorkspace(debouncedQuery, {
        customers,
        reports,
        templates,
        history,
        defaultTechnician,
      }),
    [debouncedQuery, customers, reports, templates, history, defaultTechnician]
  );

  const grouped = useMemo(() => {
    const groups: Array<{ category: SearchResultCategory; items: GlobalSearchItem[] }> = [];
    const order: SearchResultCategory[] = [
      'customer',
      'location',
      'employee',
      'report',
      'template',
      'history',
    ];
    for (const cat of order) {
      const catItems = results.items.filter((i) => i.category === cat);
      if (catItems.length > 0) groups.push({ category: cat, items: catItems });
    }
    return groups;
  }, [results]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.items.length > 0 ? (prev + 1) % results.items.length : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.items.length > 0
          ? (prev - 1 + results.items.length) % results.items.length
          : 0
      );
    } else if (e.key === 'Enter' && results.items[activeIndex]) {
      e.preventDefault();
      onSelectResult(results.items[activeIndex]);
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4"
          onKeyDown={handleKeyDown}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 bg-[#071426]/65 backdrop-blur-[2px]"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Global workspace search"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="relative z-10 w-full max-w-2xl bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl shadow-2xl overflow-hidden"
          >
            {/* Search input */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#DCE3EC] dark:border-[#1E3A63]">
              <Search className="w-4 h-4 text-[#164B91] dark:text-[#3478F6] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={rawQuery}
                onChange={(e) => setRawQuery(e.target.value)}
                placeholder="Search customers, locations, employees, reports, templates..."
                className="flex-1 bg-transparent text-sm text-[#071426] dark:text-[#F1F5FB] placeholder:text-[#5A6B82] dark:placeholder:text-[#7F97B8] focus:outline-none"
              />
              {rawQuery && (
                <button
                  type="button"
                  onClick={() => setRawQuery('')}
                  aria-label="Clear search query"
                  className="p-1 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-2 py-1 text-[11px] font-mono text-[#5A6B82] dark:text-[#94A7C2] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-md"
              >
                ESC
              </button>
            </div>

            {/* Results */}
            <div className="max-h-[60vh] overflow-y-auto py-2">
              {results.items.length === 0 ? (
                <div className="py-12 px-6 text-center">
                  <p className="text-sm font-semibold text-[#071426] dark:text-[#F1F5FB]">
                    No matching records found
                  </p>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1">
                    Try searching by customer name, location, employee, month, or template filename.
                  </p>
                </div>
              ) : (
                grouped.map((group) => (
                  <div key={group.category} className="mb-2 last:mb-0">
                    <p className="px-4 py-1.5 text-[10.5px] font-bold tracking-[0.1em] uppercase text-[#5A6B82] dark:text-[#7F97B8]">
                      {CATEGORY_LABEL[group.category]}
                    </p>
                    <div>
                      {group.items.map((item) => {
                        const flatIdx = results.items.findIndex((x) => x.id === item.id);
                        const isSelected = flatIdx === activeIndex;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            onClick={() => {
                              onSelectResult(item);
                              onClose();
                            }}
                            className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                              isSelected
                                ? 'bg-[#EBF1FA] dark:bg-[#163159]'
                                : 'hover:bg-[#F5F7FC] dark:hover:bg-[#102644]'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] flex items-center justify-center shrink-0">
                                <CategoryIcon category={item.category} />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#071426] dark:text-[#F1F5FB] truncate">
                                  {item.title}
                                </p>
                                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] truncate">
                                  {item.subtitle}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-medium text-[#5A6B82] dark:text-[#94A7C2] font-mono tabular-nums">
                                {item.meta}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5 text-[#5A6B82] dark:text-[#7F97B8]" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-[#DCE3EC] dark:border-[#1E3A63] bg-[#F5F7FC] dark:bg-[#071426] flex items-center justify-between text-[11px] text-[#5A6B82] dark:text-[#7F97B8]">
              <span>Use ↑ ↓ to navigate · Enter to open</span>
              <span className="font-mono tabular-nums">{results.totalCount} matches</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
