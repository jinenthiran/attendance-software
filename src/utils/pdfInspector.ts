import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PdfFieldBox, PdfTemplateLayout } from '../types/attendance';
import { analyzePageSpans, TextSpanInput } from './pdfTemplateEngine';
import { normalizeText } from './locationMatcher';
import {
  PdfExtractedSpanItem,
  ThreePointPdfVerificationResult,
  verifyGeneratedPdfSpansThreeRequirements,
} from './addressMapper';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export interface InspectedPdfResult {
  layout: PdfTemplateLayout;
  pagePreviews: string[]; // PNG data URLs per page (first few pages)
  pageTexts: string[];
}

function sampleFieldColorsFromCanvas(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  pageHeight: number,
  scale: number,
  field: PdfFieldBox | null,
  fallbackLeftShift = 0
): PdfFieldBox | null {
  if (!field) return null;
  const xStartPdf = Math.max(0, field.x - fallbackLeftShift);
  const rectX = Math.max(0, Math.floor(xStartPdf * scale));
  const rectW = Math.min(canvasWidth - rectX, Math.max(16, Math.ceil((field.width + fallbackLeftShift) * scale)));
  const topPdf = field.y + field.height + 2;
  const rectY = Math.max(0, Math.floor((pageHeight - topPdf) * scale));
  const rectH = Math.min(canvasHeight - rectY, Math.max(10, Math.ceil((field.height + 5) * scale)));

  if (rectW < 4 || rectH < 4) return field;

  try {
    const data = ctx.getImageData(rectX, rectY, rectW, rectH).data;
    const darkPixels: Array<{ r: number; g: number; b: number; lum: number }> = [];
    const bgPixels: Array<{ r: number; g: number; b: number; lum: number }> = [];

    for (let p = 0; p < data.length; p += 4) {
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 175) {
        darkPixels.push({ r, g, b, lum });
      } else if (lum > 205) {
        bgPixels.push({ r, g, b, lum });
      }
    }

    let textColor = field.textColor;
    if (darkPixels.length >= 6) {
      darkPixels.sort((a, b) => a.lum - b.lum);
      const sampleCount = Math.max(1, Math.floor(darkPixels.length * 0.35));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let i = 0; i < sampleCount; i++) {
        sr += darkPixels[i].r;
        sg += darkPixels[i].g;
        sb += darkPixels[i].b;
      }
      textColor = {
        r: Number((sr / sampleCount / 255).toFixed(3)),
        g: Number((sg / sampleCount / 255).toFixed(3)),
        b: Number((sb / sampleCount / 255).toFixed(3)),
      };
    }

    let backgroundColor = field.backgroundColor;
    if (bgPixels.length >= 16) {
      let br = 0;
      let bg = 0;
      let bb = 0;
      for (const px of bgPixels) {
        br += px.r;
        bg += px.g;
        bb += px.b;
      }
      const avgR = br / bgPixels.length / 255;
      const avgG = bg / bgPixels.length / 255;
      const avgB = bb / bgPixels.length / 255;
      // Preserve crisp white unless there is an explicit tinted header/box fill
      if (avgR < 0.96 || avgG < 0.96 || avgB < 0.96) {
        backgroundColor = {
          r: Number(avgR.toFixed(3)),
          g: Number(avgG.toFixed(3)),
          b: Number(avgB.toFixed(3)),
        };
      }
    }

    return {
      ...field,
      textColor,
      backgroundColor,
    };
  } catch {
    return field;
  }
}

export async function inspectPdfWithPdfJs(
  pdfBytes: Uint8Array,
  options?: {
    preferredCustomerName?: string;
    preferredLocationName?: string;
    forcedPageIndex?: number;
  }
): Promise<InspectedPdfResult> {
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;

  const pageAnalyses: Array<ReturnType<typeof analyzePageSpans>> = [];
  const pageTexts: string[] = [];
  const pagePreviews: string[] = [];
  const pageContexts: Array<{
    ctx: CanvasRenderingContext2D;
    width: number;
    height: number;
    pageHeight: number;
    scale: number;
  } | null> = [];

  for (let i = 1; i <= pageCount; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.0 });
    const textContent = await page.getTextContent();

    // Render crisp preview for up to 5 pages (also populates page.commonObjs font objects)
    let pageCtx: {
      ctx: CanvasRenderingContext2D;
      width: number;
      height: number;
      pageHeight: number;
      scale: number;
    } | null = null;

    if (i <= 5 && typeof document !== 'undefined') {
      const renderScale = Math.min(1.6, 1100 / viewport.width);
      const renderVp = page.getViewport({ scale: renderScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(renderVp.width);
      canvas.height = Math.round(renderVp.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        await page.render({ canvas, canvasContext: ctx, viewport: renderVp }).promise;
        pagePreviews.push(canvas.toDataURL('image/png'));
        pageCtx = {
          ctx,
          width: canvas.width,
          height: canvas.height,
          pageHeight: viewport.height,
          scale: renderScale,
        };
      }
    } else {
      await page.getOperatorList();
    }
    pageContexts.push(pageCtx);

    const styles = (textContent.styles ?? {}) as Record<string, { fontFamily?: string }>;
    const spans: TextSpanInput[] = [];
    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      if (!str || !str.trim()) continue;
      const tx = item.transform;
      const fontSize = Math.hypot(tx[0], tx[1]) || item.height || 10;

      let resolvedFontName = item.fontName || '';
      if (item.fontName && page.commonObjs.has(item.fontName)) {
        const fontObj = page.commonObjs.get(item.fontName) as
          | { name?: string; bold?: boolean; italic?: boolean }
          | undefined;
        if (fontObj) {
          const baseName = fontObj.name || item.fontName;
          resolvedFontName = `${baseName}${fontObj.bold ? '-Bold' : ''}`;
        }
      }
      const styleFamily = item.fontName ? styles[item.fontName]?.fontFamily || '' : '';
      if (styleFamily && !resolvedFontName.toLowerCase().includes(styleFamily.toLowerCase())) {
        resolvedFontName = `${resolvedFontName} ${styleFamily}`.trim();
      }

      spans.push({
        str,
        x: tx[4],
        y: tx[5],
        width: item.width || str.length * fontSize * 0.5,
        height: item.height || fontSize,
        fontName: resolvedFontName,
      });
    }

    const analysis = analyzePageSpans(spans, i - 1, viewport.width, viewport.height);
    pageAnalyses.push(analysis);
    pageTexts.push(analysis.rawTextPreview);
  }

  // Choose target page index: forced -> matching customer/location text -> page 0
  let targetPageIndex = 0;
  if (
    typeof options?.forcedPageIndex === 'number' &&
    options.forcedPageIndex >= 0 &&
    options.forcedPageIndex < pageCount
  ) {
    targetPageIndex = options.forcedPageIndex;
  } else if (options?.preferredCustomerName || options?.preferredLocationName) {
    const custNorm = normalizeText(options.preferredCustomerName || '');
    const locNorm = normalizeText(options.preferredLocationName || '');
    let bestScore = -1;
    pageTexts.forEach((text, idx) => {
      const norm = normalizeText(text);
      let s = 0;
      if (locNorm && norm.includes(locNorm)) s += 2;
      if (custNorm && norm.includes(custNorm)) s += 1;
      if (s > bestScore && s > 0) {
        bestScore = s;
        targetPageIndex = idx;
      }
    });
  }

  let chosen = pageAnalyses[targetPageIndex] ?? pageAnalyses[0];
  const targetCanvasCtx = pageContexts[targetPageIndex] ?? null;

  // Sample actual ink textColor and backgroundColor from rendered target page canvas
  if (targetCanvasCtx) {
    const { ctx, width, height, pageHeight, scale } = targetCanvasCtx;
    chosen = {
      ...chosen,
      monthField: sampleFieldColorsFromCanvas(
        ctx,
        width,
        height,
        pageHeight,
        scale,
        chosen.monthField,
        chosen.monthField?.originalText ? 0 : 80
      ),
      locationField: sampleFieldColorsFromCanvas(
        ctx,
        width,
        height,
        pageHeight,
        scale,
        chosen.locationField,
        chosen.locationField?.originalText ? 0 : 40
      ),
      addressField: sampleFieldColorsFromCanvas(
        ctx,
        width,
        height,
        pageHeight,
        scale,
        chosen.addressField
      ),
      customerNameField: sampleFieldColorsFromCanvas(
        ctx,
        width,
        height,
        pageHeight,
        scale,
        chosen.customerNameField
      ),
      employeeField: sampleFieldColorsFromCanvas(
        ctx,
        width,
        height,
        pageHeight,
        scale,
        chosen.employeeField
      ),
    };
  }

  const isScannedOrImage = chosen.rawTextPreview.trim().length < 20 && chosen.dayCells.length === 0;

  return {
    layout: {
      ...chosen,
      pageCount,
      targetPageIndex,
      isScannedOrImage,
    },
    pagePreviews,
    pageTexts,
  };
}

export async function renderPdfFirstPagePreview(pdfBytes: Uint8Array, pageIndex = 0): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
  const pdf = await loadingTask.promise;
  const pageNum = Math.min(Math.max(1, pageIndex + 1), pdf.numPages);
  const page = await pdf.getPage(pageNum);
  const baseVp = page.getViewport({ scale: 1.0 });
  const scale = Math.min(1.8, 1200 / baseVp.width);
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
  return canvas.toDataURL('image/png');
}

function checkInkInFieldRegion(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  pageHeight: number,
  scale: number,
  field: PdfFieldBox | null,
  extraLines = 0
): boolean {
  if (!field) return false;
  const rectX = Math.max(0, Math.floor(field.x * scale));
  const boxW = Math.min(canvasWidth - rectX, Math.ceil((field.maxWidth ?? field.width) * scale));
  const boxTopPdf = field.y + field.height + 4;
  const boxBottomPdf = field.y - extraLines * (field.fontSize + 2) - 4;
  const rectY = Math.max(0, Math.floor((pageHeight - boxTopPdf) * scale));
  const rectH = Math.min(
    canvasHeight - rectY,
    Math.max(10, Math.ceil((boxTopPdf - boxBottomPdf) * scale))
  );
  if (boxW < 4 || rectH < 4) return false;

  const imgData = ctx.getImageData(rectX, rectY, boxW, rectH).data;
  let darkPixels = 0;
  for (let p = 0; p < imgData.length; p += 4) {
    const lum = 0.299 * imgData[p] + 0.587 * imgData[p + 1] + 0.114 * imgData[p + 2];
    if (lum < 175) darkPixels++;
  }
  return darkPixels >= 6;
}

export async function verifyModifiedPdfWithPdfJs(options: {
  generatedPdfBytes: Uint8Array;
  pageIndex: number;
  expectedCustomerName: string;
  expectedMonthName: string;
  expectedYear: number;
  expectedSavedAddress: string;
  expectedLocationName: string;
  expectedPdfAddress: string;
  locationField: PdfFieldBox | null;
  monthField: PdfFieldBox | null;
  addressField: PdfFieldBox | null;
  isScannedOrImage: boolean;
}): Promise<{
  verified: boolean;
  detail: string;
  previewDataUrl: string | null;
  threePointResult: ThreePointPdfVerificationResult;
}> {
  const loadingTask = pdfjsLib.getDocument({ data: options.generatedPdfBytes.slice() });
  const pdf = await loadingTask.promise;
  const pageNum = Math.min(Math.max(1, options.pageIndex + 1), pdf.numPages);
  const page = await pdf.getPage(pageNum);
  const textContent = await page.getTextContent();

  const extractedSpans: PdfExtractedSpanItem[] = [];
  for (const item of textContent.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const tx = item.transform;
    const fontSize = Math.hypot(tx[0], tx[1]) || item.height || 10;
    extractedSpans.push({
      str: item.str,
      x: tx[4],
      y: tx[5],
      width: item.width || item.str.length * fontSize * 0.5,
      height: item.height || fontSize,
    });
  }

  const threePointResult = verifyGeneratedPdfSpansThreeRequirements({
    spans: extractedSpans,
    expectedCustomerName: options.expectedCustomerName,
    expectedMonthName: options.expectedMonthName,
    expectedYear: options.expectedYear,
    expectedSavedAddress: options.expectedSavedAddress,
    expectedLocationName: options.expectedLocationName,
    expectedPdfAddress: options.expectedPdfAddress,
    locationField: options.locationField,
    monthField: options.monthField,
    addressField: options.addressField,
  });

  // Render preview and inspect visual ink pixels inside all three field boxes
  let previewDataUrl: string | null = null;
  let hasLocationInk = true;
  let hasMonthInk = true;
  let hasAddressInk = true;

  if (typeof document !== 'undefined') {
    const baseVp = page.getViewport({ scale: 1.0 });
    const scale = Math.min(1.8, 1200 / baseVp.width);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      previewDataUrl = canvas.toDataURL('image/png');

      hasLocationInk = checkInkInFieldRegion(
        ctx,
        canvas.width,
        canvas.height,
        baseVp.height,
        scale,
        options.locationField,
        0
      );
      hasMonthInk = checkInkInFieldRegion(
        ctx,
        canvas.width,
        canvas.height,
        baseVp.height,
        scale,
        options.monthField,
        0
      );
      hasAddressInk = checkInkInFieldRegion(
        ctx,
        canvas.width,
        canvas.height,
        baseVp.height,
        scale,
        options.addressField,
        options.addressField?.maxLines ?? 3
      );
    }
  }

  const allVisualInkOk = hasLocationInk && hasMonthInk && hasAddressInk;
  const verified = threePointResult.allPassed && allVisualInkOk;

  const extraVisualFailures: string[] = [];
  if (!hasLocationInk) extraVisualFailures.push('No visible customer ink found in "Location:" box.');
  if (!hasMonthInk) extraVisualFailures.push('No visible month/year ink found in heading box.');
  if (!hasAddressInk) extraVisualFailures.push('ADDRESS REPLACEMENT FAILED. THE ORIGINAL ADDRESS HAS NOT BEEN MODIFIED.');

  return {
    verified,
    detail: verified
      ? threePointResult.detail
      : [...threePointResult.failures, ...extraVisualFailures].join(' '),
    previewDataUrl,
    threePointResult,
  };
}
