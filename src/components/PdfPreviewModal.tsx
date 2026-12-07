import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Minimize2,
  Printer,
  Scan,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

interface PdfPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  fileName: string;
  pdfBytes?: Uint8Array | null;
  loadPdfBytes?: () => Promise<Uint8Array>;
  fallbackImageDataUrl?: string | null;
  onDownload?: () => void;
}

type FitMode = 'width' | 'page' | 'custom';

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  fileName,
  pdfBytes,
  loadPdfBytes,
  fallbackImageDataUrl,
  onDownload,
}) => {
  const [resolvedBytes, setResolvedBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageImages, setPageImages] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState<FitMode>('width');
  const [fullscreen, setFullscreen] = useState(false);

  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  const safePdfTeardown = (
    doc: pdfjsLib.PDFDocumentProxy | null,
    task: pdfjsLib.PDFDocumentLoadingTask | null
  ) => {
    try {
      const maybeDoc = doc as unknown as {
        destroy?: () => unknown;
        cleanup?: () => unknown;
      } | null;
      if (maybeDoc && typeof maybeDoc.destroy === 'function') {
        Promise.resolve(maybeDoc.destroy()).catch(() => undefined);
      } else if (maybeDoc && typeof maybeDoc.cleanup === 'function') {
        Promise.resolve(maybeDoc.cleanup()).catch(() => undefined);
      }
      const maybeTask = task as unknown as { destroy?: () => unknown } | null;
      if (maybeTask && typeof maybeTask.destroy === 'function') {
        Promise.resolve(maybeTask.destroy()).catch(() => undefined);
      }
    } catch {
      // Ignore pdfjs teardown errors
    }
  };

  useEffect(() => {
    if (!open) {
      setPageImages({});
      setCurrentPage(1);
      setZoom(1);
      setFitMode('width');
      setFullscreen(false);
      setError('');
      return;
    }

    let cancelled = false;

    const init = async () => {
      setLoading(true);
      setError('');
      try {
        let bytes = pdfBytes ?? null;
        if (!bytes && loadPdfBytes) {
          bytes = await loadPdfBytes();
        }
        if (cancelled) return;

        if (!bytes) {
          if (fallbackImageDataUrl) {
            setResolvedBytes(null);
            setPageCount(1);
            setPageImages({ 1: fallbackImageDataUrl });
            setLoading(false);
            return;
          }
          throw new Error('PDF preview data is unavailable.');
        }

        setResolvedBytes(bytes);
        const task = pdfjsLib.getDocument({ data: bytes.slice() });
        loadingTaskRef.current = task;
        const doc = await task.promise;
        if (cancelled) {
          safePdfTeardown(doc, task);
          return;
        }
        pdfDocRef.current = doc;
        setPageCount(doc.numPages);
        setCurrentPage(1);

        const page = await doc.getPage(1);
        const baseVp = page.getViewport({ scale: 1 });
        const scale = Math.min(2.2, 1400 / baseVp.width);
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas context unavailable.');
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        if (!cancelled) {
          setPageImages({ 1: canvas.toDataURL('image/png') });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to render PDF preview.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    init();

    return () => {
      cancelled = true;
      safePdfTeardown(pdfDocRef.current, loadingTaskRef.current);
      pdfDocRef.current = null;
      loadingTaskRef.current = null;
    };
  }, [open, pdfBytes, loadPdfBytes, fallbackImageDataUrl]);

  useEffect(() => {
    if (!open || !pdfDocRef.current || pageImages[currentPage]) return;
    let cancelled = false;
    const renderPage = async () => {
      setLoading(true);
      try {
        const doc = pdfDocRef.current;
        if (!doc) return;
        const page = await doc.getPage(currentPage);
        const baseVp = page.getViewport({ scale: 1 });
        const scale = Math.min(2.2, 1400 / baseVp.width);
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        if (!cancelled) {
          setPageImages((prev) => ({ ...prev, [currentPage]: canvas.toDataURL('image/png') }));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    renderPage();
    return () => {
      cancelled = true;
    };
  }, [open, currentPage, pageImages]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleDownloadInternal = () => {
    if (onDownload) {
      onDownload();
      return;
    }
    if (!resolvedBytes) return;
    const blob = new Blob([resolvedBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    const imgUrl = pageImages[currentPage];
    if (!imgUrl || !printFrameRef.current) return;
    const iframe = printFrameRef.current;
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) return;
    doc.open();
    doc.write(`
      <!doctype html>
      <html>
        <head>
          <title>${fileName}</title>
          <style>
            @page { margin: 8mm; }
            body { margin: 0; display: flex; align-items: center; justify-content: center; background: #fff; }
            img { max-width: 100%; max-height: 100vh; height: auto; }
          </style>
        </head>
        <body>
          <img src="${imgUrl}" alt="${fileName}" />
        </body>
      </html>
    `);
    doc.close();
    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    }, 150);
  };

  const activeImage = pageImages[currentPage] ?? null;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 bg-[#071426]/75 backdrop-blur-[2px]"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pdf-viewer-title"
            initial={{ opacity: 0, scale: 0.98, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ duration: 0.18 }}
            className={`relative z-10 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
              fullscreen ? 'w-[98vw] h-[96vh]' : 'max-w-5xl w-full h-[90vh]'
            }`}
          >
            {/* Header Bar */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE3EC] dark:border-[#1E3A63] flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0D1F38]">
              <div className="min-w-0">
                <h3
                  id="pdf-viewer-title"
                  className="text-sm sm:text-base font-bold text-[#071426] dark:text-[#F1F5FB] truncate"
                >
                  {title}
                </h3>
                {subtitle && (
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] truncate mt-0.5">
                    {subtitle}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handlePrint}
                  disabled={!activeImage}
                  title="Print document"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#071426] dark:text-[#DCE3EC] bg-[#F5F7FC] dark:bg-[#102644] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#EBF1FA] dark:hover:bg-[#163159] disabled:opacity-45"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Print</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadInternal}
                  disabled={!resolvedBytes && !onDownload}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#164B91] hover:bg-[#0E356B] text-white text-xs font-semibold rounded-lg disabled:opacity-45 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreen((f) => !f)}
                  aria-label={fullscreen ? 'Exit fullscreen preview' : 'Enter fullscreen preview'}
                  title={fullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded-lg border border-[#DCE3EC] dark:border-[#1E3A63]"
                >
                  {fullscreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close document preview"
                  className="p-1.5 text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Interactive Toolbar */}
            <div className="px-4 py-2 border-b border-[#DCE3EC] dark:border-[#1E3A63] bg-[#F5F7FC] dark:bg-[#071426] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setFitMode('custom');
                    setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))));
                  }}
                  aria-label="Zoom out"
                  className="p-1.5 rounded-md bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] text-[#071426] dark:text-[#DCE3EC] hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono tabular-nums font-semibold text-[#071426] dark:text-[#F1F5FB] min-w-[3.5rem] text-center whitespace-nowrap">
                  {fitMode === 'width'
                    ? 'Width'
                    : fitMode === 'page'
                      ? 'Page'
                      : `${Math.round(zoom * 100)}%`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFitMode('custom');
                    setZoom((z) => Math.min(2.0, Number((z + 0.25).toFixed(2))));
                  }}
                  aria-label="Zoom in"
                  className="p-1.5 rounded-md bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] text-[#071426] dark:text-[#DCE3EC] hover:bg-[#EBF1FA] dark:hover:bg-[#163159]"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>

                <div className="h-4 w-px bg-[#DCE3EC] dark:bg-[#1E3A63] mx-1" />

                <button
                  type="button"
                  onClick={() => {
                    setFitMode('width');
                    setZoom(1);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium border transition-colors ${
                    fitMode === 'width'
                      ? 'bg-[#164B91] text-white border-[#164B91]'
                      : 'bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-[#DCE3EC] border-[#DCE3EC] dark:border-[#1E3A63]'
                  }`}
                >
                  <Scan className="w-3 h-3" />
                  <span>Fit Width</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFitMode('page');
                    setZoom(1);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium border transition-colors ${
                    fitMode === 'page'
                      ? 'bg-[#164B91] text-white border-[#164B91]'
                      : 'bg-white dark:bg-[#0D1F38] text-[#071426] dark:text-[#DCE3EC] border-[#DCE3EC] dark:border-[#1E3A63]'
                  }`}
                >
                  <Square className="w-3 h-3" />
                  <span>Fit Page</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  aria-label="Previous page"
                  className="p-1.5 rounded-md bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] text-[#071426] dark:text-[#DCE3EC] disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono tabular-nums text-[#071426] dark:text-[#DCE3EC]">
                  Page {currentPage} / {pageCount}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}
                  disabled={currentPage >= pageCount}
                  aria-label="Next page"
                  className="p-1.5 rounded-md bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] text-[#071426] dark:text-[#DCE3EC] disabled:opacity-40"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Canvas Viewport */}
            <div className="flex-1 overflow-auto bg-[#E8EEF6] dark:bg-[#050E1C] p-4 sm:p-6 flex items-start justify-center">
              {loading && !activeImage ? (
                <div className="my-auto text-center space-y-2">
                  <div className="w-8 h-8 border-2 border-[#164B91] dark:border-[#3478F6] border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="text-xs font-medium text-[#5A6B82] dark:text-[#94A7C2]">
                    Rendering high-resolution PDF preview...
                  </p>
                </div>
              ) : error ? (
                <div className="my-auto p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-[#EF4444]">
                  {error}
                </div>
              ) : activeImage ? (
                <div className="my-auto flex justify-center w-full">
                  <img
                    src={activeImage}
                    alt={fileName}
                    referrerPolicy="no-referrer"
                    style={
                      fitMode === 'custom'
                        ? { width: `${Math.round(zoom * 100)}%`, maxWidth: 'none' }
                        : undefined
                    }
                    className={`rounded-md bg-white shadow-xl border border-[#DCE3EC] dark:border-[#1E3A63] transition-all duration-150 ${
                      fitMode === 'width'
                        ? 'w-full max-w-4xl h-auto'
                        : fitMode === 'page'
                          ? 'max-h-[70vh] w-auto object-contain'
                          : 'h-auto'
                    }`}
                  />
                </div>
              ) : null}
            </div>

            <iframe
              ref={printFrameRef}
              title="PDF print frame"
              className="hidden"
              aria-hidden="true"
            />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
