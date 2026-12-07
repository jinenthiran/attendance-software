import React, { useEffect, useRef, useState } from 'react';
import { X, Crosshair, CheckCircle2 } from 'lucide-react';
import { PdfFieldBox } from '../types/attendance';

export type MappableFieldKey = 'address' | 'location' | 'month';

interface AddressFieldMapperModalProps {
  isOpen: boolean;
  previewImageUrl: string | null;
  pageWidth: number;
  pageHeight: number;
  pageIndex: number;
  existingAddressField: PdfFieldBox | null;
  existingLocationField: PdfFieldBox | null;
  existingMonthField: PdfFieldBox | null;
  initialTab?: MappableFieldKey;
  sampleAddress: string;
  sampleCustomerName: string;
  sampleMonthYear: string;
  onClose: () => void;
  onSaveFields: (updated: {
    addressField: PdfFieldBox | null;
    locationField: PdfFieldBox | null;
    monthField: PdfFieldBox | null;
  }) => void;
}

interface FieldDraft {
  boxX: number;
  boxTopPdf: number;
  boxWidth: number;
  fontSize: number;
  maxLines: number;
  textAlign: 'left' | 'center' | 'right';
  isBold: boolean;
  baseField: PdfFieldBox | null;
}

function fieldToDraft(
  field: PdfFieldBox | null,
  pageWidth: number,
  pageHeight: number,
  defaults: { xPct: number; topPct: number; wPct: number; fontSize: number; maxLines: number; isBold: boolean }
): FieldDraft {
  if (field) {
    const initX = field.maskBox ? field.maskBox.x + 2 : field.x;
    const initTop = field.maskBox
      ? field.maskBox.y + field.maskBox.height - 2
      : field.y + field.fontSize + 2;
    return {
      boxX: Math.max(12, Math.round(initX)),
      boxTopPdf: Math.min(pageHeight - 8, Math.max(30, Math.round(initTop))),
      boxWidth: Math.min(
        Math.max(90, Math.round(field.maxWidth ?? field.width)),
        Math.round(pageWidth - 24)
      ),
      fontSize: Math.min(18, Math.max(7, Number((field.fontSize || defaults.fontSize).toFixed(1)))),
      maxLines: Math.min(4, Math.max(1, field.maxLines ?? defaults.maxLines)),
      textAlign: field.textAlign ?? 'left',
      isBold: Boolean(field.isBold ?? defaults.isBold),
      baseField: field,
    };
  }
  return {
    boxX: Math.round(pageWidth * defaults.xPct),
    boxTopPdf: Math.round(pageHeight * defaults.topPct),
    boxWidth: Math.min(420, Math.round(pageWidth * defaults.wPct)),
    fontSize: defaults.fontSize,
    maxLines: defaults.maxLines,
    textAlign: 'left',
    isBold: defaults.isBold,
    baseField: null,
  };
}

function draftToPdfFieldBox(
  draft: FieldDraft,
  pageWidth: number,
  pageIndex: number,
  includeMaskBox: boolean
): PdfFieldBox {
  const lineStep = draft.fontSize + 2;
  const boxHeight = Math.max(draft.fontSize + 6, draft.maxLines * lineStep + 4);
  const clampedWidth = Math.min(draft.boxWidth, Math.max(80, pageWidth - draft.boxX - 12));
  const baselineY = draft.boxTopPdf - draft.fontSize - 1;
  const maskBottomY = Math.max(4, draft.boxTopPdf - boxHeight);

  return {
    ...(draft.baseField ?? {}),
    pageIndex,
    x: Number(draft.boxX.toFixed(1)),
    y: Number(baselineY.toFixed(1)),
    width: Number(clampedWidth.toFixed(1)),
    height: draft.fontSize + 2,
    fontSize: draft.fontSize,
    originalText: draft.baseField?.originalText || 'Manual Coordinate Selection',
    isBold: draft.isBold,
    maxWidth: Number(clampedWidth.toFixed(1)),
    maxLines: draft.maxLines,
    textAlign: draft.textAlign,
    ...(includeMaskBox
      ? {
          maskBox: {
            x: Math.max(0, Number((draft.boxX - 2).toFixed(1))),
            y: Number(maskBottomY.toFixed(1)),
            width: Number((clampedWidth + 4).toFixed(1)),
            height: Number((boxHeight + 2).toFixed(1)),
          },
        }
      : {}),
  };
}

export const AddressFieldMapperModal: React.FC<AddressFieldMapperModalProps> = ({
  isOpen,
  previewImageUrl,
  pageWidth,
  pageHeight,
  pageIndex,
  existingAddressField,
  existingLocationField,
  existingMonthField,
  initialTab = 'address',
  sampleAddress,
  sampleCustomerName,
  sampleMonthYear,
  onClose,
  onSaveFields,
}) => {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [activeTab, setActiveTab] = useState<MappableFieldKey>(initialTab);

  const [drafts, setDrafts] = useState<Record<MappableFieldKey, FieldDraft>>({
    location: fieldToDraft(existingLocationField, pageWidth, pageHeight, {
      xPct: 0.18,
      topPct: 0.8,
      wPct: 0.35,
      fontSize: 10,
      maxLines: 1,
      isBold: true,
    }),
    month: fieldToDraft(existingMonthField, pageWidth, pageHeight, {
      xPct: 0.55,
      topPct: 0.88,
      wPct: 0.25,
      fontSize: 11.5,
      maxLines: 1,
      isBold: true,
    }),
    address: fieldToDraft(existingAddressField, pageWidth, pageHeight, {
      xPct: 0.18,
      topPct: 0.75,
      wPct: 0.55,
      fontSize: 10,
      maxLines: 3,
      isBold: false,
    }),
  });

  const [dirtyTabs, setDirtyTabs] = useState<Record<MappableFieldKey, boolean>>({
    location: Boolean(existingLocationField),
    month: Boolean(existingMonthField),
    address: Boolean(existingAddressField),
  });

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setDrafts({
      location: fieldToDraft(existingLocationField, pageWidth, pageHeight, {
        xPct: 0.18,
        topPct: 0.8,
        wPct: 0.35,
        fontSize: 10,
        maxLines: 1,
        isBold: true,
      }),
      month: fieldToDraft(existingMonthField, pageWidth, pageHeight, {
        xPct: 0.55,
        topPct: 0.88,
        wPct: 0.25,
        fontSize: 11.5,
        maxLines: 1,
        isBold: true,
      }),
      address: fieldToDraft(existingAddressField, pageWidth, pageHeight, {
        xPct: 0.18,
        topPct: 0.75,
        wPct: 0.55,
        fontSize: 10,
        maxLines: 3,
        isBold: false,
      }),
    });
    setDirtyTabs({
      location: Boolean(existingLocationField),
      month: Boolean(existingMonthField),
      address: Boolean(existingAddressField),
    });
  }, [
    isOpen,
    initialTab,
    existingAddressField,
    existingLocationField,
    existingMonthField,
    pageWidth,
    pageHeight,
  ]);

  if (!isOpen) return null;

  const current = drafts[activeTab];
  const updateCurrent = (patch: Partial<FieldDraft>) => {
    setDirtyTabs((prev) => ({ ...prev, [activeTab]: true }));
    setDrafts((prev) => ({
      ...prev,
      [activeTab]: { ...prev[activeTab], ...patch },
    }));
  };

  const lineStep = current.fontSize + 2;
  const boxHeight = Math.max(current.fontSize + 6, current.maxLines * lineStep + 4);
  const clampedWidth = Math.min(current.boxWidth, Math.max(80, pageWidth - current.boxX - 12));

  const leftPct = (current.boxX / pageWidth) * 100;
  const topPct = ((pageHeight - current.boxTopPdf) / pageHeight) * 100;
  const widthPct = (clampedWidth / pageWidth) * 100;
  const heightPct = (boxHeight / pageHeight) * 100;

  const previewSample =
    activeTab === 'location'
      ? sampleCustomerName || 'ABC Industries'
      : activeTab === 'month'
        ? sampleMonthYear || 'DECEMBER 2026'
        : sampleAddress || 'Registered Address + Location';

  const handleImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const relX = Math.min(0.95, Math.max(0, (e.clientX - rect.left) / rect.width));
    const relY = Math.min(0.95, Math.max(0, (e.clientY - rect.top) / rect.height));

    const clickedPdfX = Math.max(12, Math.min(pageWidth - 90, Math.round(relX * pageWidth)));
    const clickedPdfTop = Math.max(
      boxHeight + 10,
      Math.min(pageHeight - 8, Math.round((1 - relY) * pageHeight))
    );

    updateCurrent({ boxX: clickedPdfX, boxTopPdf: clickedPdfTop });
  };

  const handleConfirmSave = () => {
    onSaveFields({
      locationField: dirtyTabs.location
        ? draftToPdfFieldBox(drafts.location, pageWidth, pageIndex, false)
        : existingLocationField,
      monthField: dirtyTabs.month
        ? draftToPdfFieldBox(drafts.month, pageWidth, pageIndex, false)
        : existingMonthField,
      addressField: dirtyTabs.address
        ? draftToPdfFieldBox(drafts.address, pageWidth, pageIndex, true)
        : existingAddressField,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071426]/70 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Map PDF template field coordinates"
        className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl max-w-5xl w-full p-5 sm:p-6 shadow-2xl max-h-[94vh] flex flex-col gap-3.5"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#DCE3EC] dark:border-[#1E3A63] pb-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#164B91] dark:text-[#60A5FA] uppercase tracking-wide">
              <Crosshair className="w-4 h-4" />
              <span>PDF Field Coordinate Mapping (Page {pageIndex + 1})</span>
            </div>
            <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1">
              Select a field tab below, click directly on the corresponding value position in the original PDF template, and save.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close address field mapper"
            className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Field Switcher Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'location', label: '1. Location: (Customer Name)' },
              { key: 'month', label: '2. Heading Month & Year' },
              { key: 'address', label: '3. Address Block' },
            ] as Array<{ key: MappableFieldKey; label: string }>
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                activeTab === t.key
                  ? 'bg-[#164B91] text-white border-[#164B91]'
                  : dirtyTabs[t.key]
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-[#00B887] border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Controls Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl p-3 text-xs">
          <div>
            <label htmlFor="mapper-width" className="block font-semibold text-[#5A6B82] dark:text-[#94A7C2] mb-1">
              Available Width (pt)
            </label>
            <input
              id="mapper-width"
              type="number"
              min={80}
              max={Math.round(pageWidth - 20)}
              value={current.boxWidth}
              onChange={(e) => updateCurrent({ boxWidth: Math.max(80, Number(e.target.value) || 80) })}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] text-[#071426] dark:text-white rounded font-mono"
            />
          </div>
          <div>
            <label htmlFor="mapper-fontsize" className="block font-semibold text-[#5A6B82] dark:text-[#94A7C2] mb-1">
              Font Size (pt)
            </label>
            <input
              id="mapper-fontsize"
              type="number"
              min={7}
              max={18}
              step={0.5}
              value={current.fontSize}
              onChange={(e) =>
                updateCurrent({ fontSize: Math.min(18, Math.max(7, Number(e.target.value) || 10)) })
              }
              className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] text-[#071426] dark:text-white rounded font-mono"
            />
          </div>
          <div>
            <label htmlFor="mapper-maxlines" className="block font-semibold text-[#5A6B82] dark:text-[#94A7C2] mb-1">
              Max Lines
            </label>
            <select
              id="mapper-maxlines"
              value={current.maxLines}
              onChange={(e) => updateCurrent({ maxLines: Number(e.target.value) })}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] text-[#071426] dark:text-white rounded"
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n} line{n > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="mapper-align" className="block font-semibold text-[#5A6B82] dark:text-[#94A7C2] mb-1">
              Text Alignment
            </label>
            <select
              id="mapper-align"
              value={current.textAlign}
              onChange={(e) => updateCurrent({ textAlign: e.target.value as 'left' | 'center' | 'right' })}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] text-[#071426] dark:text-white rounded"
            >
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select>
          </div>
          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={current.isBold}
                onChange={(e) => updateCurrent({ isBold: e.target.checked })}
                className="w-4 h-4 accent-[#164B91]"
              />
              <span className="font-semibold text-[#071426] dark:text-white">Bold Font</span>
            </label>
          </div>
        </div>

        {/* Interactive Template Canvas */}
        <div className="flex-1 overflow-auto bg-[#F4F6FA] border border-[#C0C7D1] rounded-lg p-3 flex items-start justify-center">
          {previewImageUrl ? (
            <div
              onClick={handleImageClick}
              role="button"
              tabIndex={0}
              aria-label="Template preview click area to position selected field box"
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmSave();
              }}
              className="relative inline-block cursor-crosshair select-none shadow-sm border border-[#C0C7D1]"
            >
              <img
                ref={imgRef}
                src={previewImageUrl}
                alt="Template Page Preview for Field Coordinate Mapping"
                referrerPolicy="no-referrer"
                className="block max-w-full h-auto"
                draggable={false}
              />
              {/* Live Coordinate Overlay */}
              <div
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                  textAlign: current.textAlign,
                }}
                className="absolute border-2 border-dashed border-[#123B78] bg-white px-1 py-0.5 overflow-hidden pointer-events-none shadow-sm"
              >
                <p
                  className={`text-[10px] leading-tight text-[#172B4D] break-words ${
                    current.isBold ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {previewSample}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-10">Template preview image unavailable.</p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#DCE3EC] dark:border-[#1E3A63]">
          <p className="text-xs font-mono text-[#5A6B82] dark:text-[#94A7C2]">
            Coordinates: x={current.boxX}pt, y={Math.round(current.boxTopPdf - current.fontSize - 1)}pt · width={Math.round(clampedWidth)}pt · {current.maxLines} line(s)
          </p>
          <div className="flex items-center gap-2.5 self-end sm:self-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#F5F7FC] dark:hover:bg-[#163159]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#164B91] rounded-xl hover:bg-[#0E356B]"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Save Field Coordinates</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
