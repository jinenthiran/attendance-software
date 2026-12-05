import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Search } from 'lucide-react';
import { ProcessingHistoryItem } from '../types/attendance';

interface HistoryViewProps {
  history: ProcessingHistoryItem[];
}

export const HistoryView: React.FC<HistoryViewProps> = ({ history }) => {
  const [search, setSearch] = useState('');

  const filtered = history.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.customerName.toLowerCase().includes(q) ||
      item.locationName.toLowerCase().includes(q) ||
      item.monthLabel.toLowerCase().includes(q) ||
      item.action.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#172B4D]">Processing History</h2>
          <p className="text-sm text-slate-600 mt-1">
            Audit trail of handwritten job card extractions, location matches, and PDF generations.
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter history by customer or month..."
            aria-label="Filter processing history"
            className="w-full pl-9 pr-3 py-2 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25 focus:border-[#123B78]"
          />
        </div>
      </div>

      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No processing records match your filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6FA] text-xs font-semibold text-slate-600 border-b border-[#C0C7D1]/60">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Customer &amp; Location</th>
                  <th className="py-3 px-4">Period</th>
                  <th className="py-3 px-4 text-right">Docs / Dates</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C0C7D1]/40 text-sm">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F4F6FA]/60">
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#172B4D]">{item.action}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#172B4D]">{item.customerName}</div>
                      <div className="text-xs text-slate-500">{item.locationName}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{item.monthLabel}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {item.documentsProcessed} / {item.datesExtracted}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          item.status === 'Completed'
                            ? 'text-[#059669]'
                            : item.status === 'Warning'
                              ? 'text-amber-700'
                              : 'text-red-700'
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
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">{item.notes}</td>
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
