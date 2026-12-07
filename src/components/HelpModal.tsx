import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CalendarDays, FileCheck2, HelpCircle, Keyboard, ShieldCheck, X } from 'lucide-react';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ open, onClose }) => {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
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
            aria-labelledby="help-modal-title"
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="relative z-10 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl max-w-2xl w-full p-6 shadow-2xl max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#DCE3EC] dark:border-[#1E3A63]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center">
                  <HelpCircle className="w-5 h-5" />
                </div>
                <div>
                  <h2
                    id="help-modal-title"
                    className="text-base font-bold text-[#071426] dark:text-[#F1F5FB]"
                  >
                    SHARP Attendance Operations Guide
                  </h2>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                    Quick workflow overview, template rules, and keyboard shortcuts
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close help dialog"
                className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-xs leading-relaxed text-[#071426] dark:text-[#DCE3EC]">
              <div className="p-4 rounded-xl bg-[#F5F7FC] dark:bg-[#102644] border border-[#DCE3EC] dark:border-[#1E3A63]">
                <div className="flex items-center gap-2 font-bold text-[#164B91] dark:text-[#60A5FA] mb-1.5">
                  <FileCheck2 className="w-4 h-4" />
                  <span>1. Three-Stage Attendance Generation</span>
                </div>
                <p className="text-[#5A6B82] dark:text-[#94A7C2]">
                  Select your target month/year and customer site, upload one or more handwritten job card scans or PDFs, verify extracted dates against the handwritten scan, and approve to generate an exact-layout report PDF without altering your saved Primary Master Template.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#F5F7FC] dark:bg-[#102644] border border-[#DCE3EC] dark:border-[#1E3A63]">
                <div className="flex items-center gap-2 font-bold text-[#00B887] mb-1.5">
                  <CalendarDays className="w-4 h-4" />
                  <span>2. Dynamic Monthly Calendar &amp; Leap Year Engine</span>
                </div>
                <p className="text-[#5A6B82] dark:text-[#94A7C2]">
                  Calendar columns adjust automatically using Gregorian rules (28/29 days for February, 30 days for Apr/Jun/Sep/Nov, 31 days otherwise). Invalid trailing columns are cleanly cleared so day headers and &quot;P&quot; marks stay aligned.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#F5F7FC] dark:bg-[#102644] border border-[#DCE3EC] dark:border-[#1E3A63]">
                <div className="flex items-center gap-2 font-bold text-[#164B91] dark:text-[#60A5FA] mb-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  <span>3. Saved Master Template Protection</span>
                </div>
                <p className="text-[#5A6B82] dark:text-[#94A7C2]">
                  Your designated Primary Template loads automatically each month in Prepare Attendance. Every generated report outputs a fresh copy with updated Month/Year, Customer Location, Registered Address, and verified &quot;P&quot; marks.
                </p>
              </div>

              <div className="p-4 rounded-xl border border-[#DCE3EC] dark:border-[#1E3A63]">
                <div className="flex items-center gap-2 font-bold text-[#071426] dark:text-[#F1F5FB] mb-2">
                  <Keyboard className="w-4 h-4 text-[#3478F6]" />
                  <span>Keyboard Shortcuts</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[#5A6B82] dark:text-[#94A7C2]">
                  <div className="flex items-center justify-between py-1">
                    <span>Open Global Search</span>
                    <kbd className="px-2 py-0.5 font-mono text-[11px] bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded">
                      Ctrl / ⌘ + K
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between py-1">
                    <span>Close Active Dialog</span>
                    <kbd className="px-2 py-0.5 font-mono text-[11px] bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded">
                      ESC
                    </kbd>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-[#164B91] hover:bg-[#0E356B] text-white text-xs font-semibold rounded-lg transition-colors"
              >
                Got it
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
