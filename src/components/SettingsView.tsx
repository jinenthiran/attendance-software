import React, { useState } from 'react';
import { Save, CheckCircle2 } from 'lucide-react';
import { AppSettings } from '../types/attendance';

interface SettingsViewProps {
  settings: AppSettings;
  onSaveSettings: (next: AppSettings) => Promise<void> | void;
  userEmail?: string | null;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onSaveSettings,
  userEmail,
}) => {
  const [companyName, setCompanyName] = useState(settings.companyName);
  const [defaultTechnician, setDefaultTechnician] = useState(settings.defaultTechnician);
  const [fuzzyMatchThreshold, setFuzzyMatchThreshold] = useState(settings.fuzzyMatchThreshold);
  const [savedToast, setSavedToast] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings({
      companyName: companyName.trim() || 'SHARP PEST CONTROL SERVICES',
      defaultTechnician: defaultTechnician.trim(),
      fuzzyMatchThreshold,
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 3000);
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="bg-white border border-[#C0C7D1]/80 rounded-xl p-6">
        <h2 className="text-xl font-bold text-[#172B4D]">Software Settings</h2>
        <p className="text-sm text-slate-600 mt-1">
          Configure company defaults, location matching sensitivity, and attendance preparation preferences.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div>
            <label htmlFor="company-name" className="block text-sm font-medium text-[#172B4D] mb-1.5">
              Company Name
            </label>
            <input
              id="company-name"
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25 focus:border-[#123B78]"
            />
          </div>

          <div>
            <label htmlFor="default-tech" className="block text-sm font-medium text-[#172B4D] mb-1.5">
              Default PCO / Employee Name (fallback when not visible on card)
            </label>
            <input
              id="default-tech"
              type="text"
              value={defaultTechnician}
              onChange={(e) => setDefaultTechnician(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#C0C7D1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B78]/25 focus:border-[#123B78]"
            />
          </div>

          <div>
            <label htmlFor="match-threshold" className="block text-sm font-medium text-[#172B4D] mb-1.5">
              Location Fuzzy Matching Threshold ({Math.round(fuzzyMatchThreshold * 100)}%)
            </label>
            <input
              id="match-threshold"
              type="range"
              min="0.4"
              max="0.9"
              step="0.05"
              value={fuzzyMatchThreshold}
              onChange={(e) => setFuzzyMatchThreshold(Number(e.target.value))}
              className="w-full accent-[#123B78]"
            />
            <p className="text-xs text-slate-500 mt-1">
              Higher values require closer location spelling; lower values surface more candidate suggestions.
            </p>
          </div>

          <div className="pt-4 border-t border-[#C0C7D1]/50 flex items-center justify-between gap-4">
            <p className="text-xs text-slate-500">
              {userEmail ? `Synced to cloud workspace (${userEmail})` : 'Local session active · Sign in with Google to sync across devices'}
            </p>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#123B78] text-white text-sm font-semibold rounded-lg hover:bg-[#0D2B59] transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>Save Settings</span>
            </button>
          </div>

          {savedToast && (
            <div className="flex items-center gap-2 text-sm text-[#059669] font-medium">
              <CheckCircle2 className="w-4 h-4" />
              <span>Preferences saved.</span>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
