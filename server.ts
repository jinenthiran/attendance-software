import express from 'express';
import dotenv from 'dotenv';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type, type GenerateContentParameters } from '@google/genai';
import { chunkArray, parseGeminiError } from './src/utils/geminiErrors';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '50mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Extraction & embedding caches (avoid repeated Gemini calls for identical docs)
const extractionCache = new Map<string, unknown>();
const embeddingCache = new Map<string, number[]>();

type FreeTierTextModel = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

async function withQuotaBackoff<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt <= maxRetries) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const parsed = parseGeminiError(err);
      // Never waste quota/time retrying daily quota exhaustion or multi-minute waits
      if (!parsed.isQuotaError || parsed.isDailyQuota || attempt === maxRetries) {
        throw err;
      }
      const waitMs = parsed.retryAfterSeconds
        ? Math.min(4000, Math.max(800, parsed.retryAfterSeconds * 1000))
        : 800 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, waitMs));
      attempt++;
    }
  }
  throw lastError;
}

async function generateContentWithFreeTierFallback(
  ai: GoogleGenAI,
  buildParams: (model: FreeTierTextModel) => GenerateContentParameters
) {
  try {
    return await withQuotaBackoff(
      () => ai.models.generateContent(buildParams('gemini-4-hydrogen')),
      1
    );
  } catch (primaryErr: unknown) {
    const parsed = parseGeminiError(primaryErr);
    if (!parsed.isQuotaError) {
      throw primaryErr;
    }
    return await withQuotaBackoff(
      () => ai.models.generateContent(buildParams('gemini-3.1-flash-lite')),
      1
    );
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function next() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'SHARP ATTENDANCE SOFTWARE' });
});

const singleJobCardSchema = {
  type: Type.OBJECT,
  properties: {
    customerNameDetected: { type: Type.STRING },
    locationNameDetected: { type: Type.STRING },
    technicianNameDetected: { type: Type.STRING },
    monthDetected: { type: Type.INTEGER, nullable: true },
    yearDetected: { type: Type.INTEGER, nullable: true },
    dates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rawDate: { type: Type.STRING },
          day: { type: Type.INTEGER, nullable: true },
          month: { type: Type.INTEGER, nullable: true },
          year: { type: Type.INTEGER, nullable: true },
          pageNumber: { type: Type.INTEGER },
          confidence: { type: Type.NUMBER },
          unclearHandwriting: { type: Type.BOOLEAN },
          inTime: { type: Type.STRING },
          outTime: { type: Type.STRING },
          notes: { type: Type.STRING },
        },
      },
    },
    warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
};

/**
 * Extracts handwritten present dates & key metadata from uploaded pest-control job cards.
 */
app.post('/api/extract-job-cards', async (req, res) => {
  try {
    const { documents, selectedMonth, selectedYear } = req.body as {
      documents?: Array<{
        id: string;
        fileName: string;
        mimeType: string;
        base64Data: string;
        hash?: string;
      }>;
      selectedMonth?: number;
      selectedYear?: number;
    };

    if (!Array.isArray(documents) || documents.length === 0) {
      return res.status(400).json({ error: 'Please upload at least one job card document.' });
    }

    const ai = getGeminiClient();

    type ExtractedResultItem = {
      documentId: string;
      fileName: string;
      cached: boolean;
      result: unknown;
    };

    const results: ExtractedResultItem[] = new Array(documents.length);
    const uncached: Array<{ index: number; doc: (typeof documents)[number]; cacheKey: string }> = [];

    documents.forEach((docItem, index) => {
      const cacheKey = `${docItem.hash || docItem.fileName}_${selectedMonth}_${selectedYear}`;
      if (extractionCache.has(cacheKey)) {
        results[index] = {
          documentId: docItem.id,
          fileName: docItem.fileName,
          cached: true,
          result: extractionCache.get(cacheKey),
        };
      } else {
        uncached.push({ index, doc: docItem, cacheKey });
      }
    });

    if (uncached.length > 0) {
      // Batch up to 4 job cards per Gemini request to minimize Free Tier quota usage
      const batches = chunkArray(uncached, 4);

      await runWithConcurrency(batches, 2, async (batch) => {
        if (batch.length === 1) {
          const item = batch[0];
          const allowedMime = item.doc.mimeType || 'image/jpeg';
          const prompt = `You are reading a handwritten pest-control service job card for SHARP PEST CONTROL SERVICES.
Target Reporting Period: Month=${selectedMonth}, Year=${selectedYear}.
Extract ONLY visibly written information:
1. Customer name (if visible)
2. Location / branch name (if visible)
3. PCO / technician name (if visible)
4. Month and year written on the card (numeric)
5. All visibly written SERVICE / PRESENT DATES.

CRITICAL RULES:
- Extract ONLY dates visibly written on the job card.
- Do NOT invent dates or assume unreadable dates.
- Do NOT count signatures that do not have a readable date next to them.
- If handwriting for a date is ambiguous or smudged, set unclearHandwriting=true and lower confidence (<0.75).
- Prioritize accurate service date recognition.`;

          const response = await generateContentWithFreeTierFallback(ai, (model) => ({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: allowedMime,
                    data: item.doc.base64Data,
                  },
                },
                { text: prompt },
              ],
            },
            config: {
              responseMimeType: 'application/json',
              ...(model === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              responseSchema: singleJobCardSchema,
            },
          }));

          const parsed = JSON.parse((response.text ?? '{}').trim());
          extractionCache.set(item.cacheKey, parsed);
          results[item.index] = {
            documentId: item.doc.id,
            fileName: item.doc.fileName,
            cached: false,
            result: parsed,
          };
          return;
        }

        const parts: Array<
          { text: string } | { inlineData: { mimeType: string; data: string } }
        > = [];
        batch.forEach((entry, bIdx) => {
          parts.push({ text: `Document index ${bIdx} (${entry.doc.fileName}):` });
          parts.push({
            inlineData: {
              mimeType: entry.doc.mimeType || 'image/jpeg',
              data: entry.doc.base64Data,
            },
          });
        });

        parts.push({
          text: `You are reading ${batch.length} handwritten pest-control service job cards for SHARP PEST CONTROL SERVICES.
Target Reporting Period: Month=${selectedMonth}, Year=${selectedYear}.
For EACH documentIndex (0 to ${batch.length - 1}), extract ONLY visibly written information:
1. Customer name (if visible)
2. Location / branch name (if visible)
3. PCO / technician name (if visible)
4. Month and year written on the card (numeric)
5. All visibly written SERVICE / PRESENT DATES.

CRITICAL RULES:
- Extract ONLY dates visibly written on each job card.
- Do NOT invent dates or assume unreadable dates.
- Do NOT count signatures that do not have a readable date next to them.
- If handwriting for a date is ambiguous or smudged, set unclearHandwriting=true and lower confidence (<0.75).`,
        });

        const response = await generateContentWithFreeTierFallback(ai, (model) => ({
          model,
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            ...(model === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      documentIndex: { type: Type.INTEGER },
                      ...singleJobCardSchema.properties,
                    },
                  },
                },
              },
            },
          },
        }));

        const parsedBatch = JSON.parse((response.text ?? '{"items":[]}').trim()) as {
          items?: Array<{ documentIndex?: number; [key: string]: unknown }>;
        };
        const returnedItems = Array.isArray(parsedBatch.items) ? parsedBatch.items : [];

        batch.forEach((entry, bIdx) => {
          const matched =
            returnedItems.find((item) => item.documentIndex === bIdx) ??
            returnedItems[bIdx] ?? {
              dates: [],
              warnings: ['No dates extracted from this card.'],
            };
          const { documentIndex: _ignored, ...cleanResult } = matched;
          extractionCache.set(entry.cacheKey, cleanResult);
          results[entry.index] = {
            documentId: entry.doc.id,
            fileName: entry.doc.fileName,
            cached: false,
            result: cleanResult,
          };
        });
      });
    }

    res.json({ results });
  } catch (error: unknown) {
    const parsed = parseGeminiError(error);
    console.error('Job card extraction error:', parsed.userMessage);
    res.status(parsed.status).json({
      error: parsed.userMessage,
      code: parsed.isQuotaError ? 'QUOTA_EXHAUSTED' : 'EXTRACTION_ERROR',
      isDailyQuota: parsed.isDailyQuota,
      retryAfterSeconds: parsed.retryAfterSeconds,
    });
  }
});

/**
 * Semantic location similarity ranking using gemini-embedding-2.
 */
app.post('/api/semantic-location-match', async (req, res) => {
  try {
    const { queryText, locations } = req.body as {
      queryText?: string;
      locations?: Array<{
        id: string;
        customerName: string;
        locationName: string;
        fullAddress: string;
      }>;
    };

    if (!queryText?.trim() || !Array.isArray(locations) || locations.length === 0) {
      return res.json({ scores: {} });
    }

    const ai = getGeminiClient();
    const textsToEmbed: string[] = [];
    const keysToFetch: string[] = [];

    const queryKey = `q:${queryText.trim().toLowerCase()}`;
    if (!embeddingCache.has(queryKey)) {
      keysToFetch.push(queryKey);
      textsToEmbed.push(queryText.trim());
    }

    for (const loc of locations) {
      const locText = `${loc.locationName} — ${loc.customerName} — ${loc.fullAddress}`;
      const locKey = `loc:${loc.id}:${locText}`;
      if (!embeddingCache.has(locKey)) {
        keysToFetch.push(locKey);
        textsToEmbed.push(locText);
      }
    }

    if (textsToEmbed.length > 0) {
      const embResponse = await withQuotaBackoff(() =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: textsToEmbed,
        })
      );
      const embeddings = embResponse.embeddings ?? [];
      keysToFetch.forEach((key, idx) => {
        const values = embeddings[idx]?.values;
        if (Array.isArray(values)) {
          embeddingCache.set(key, values);
        }
      });
    }

    const queryVec = embeddingCache.get(queryKey) ?? [];
    const scores: Record<string, number> = {};
    for (const loc of locations) {
      const locText = `${loc.locationName} — ${loc.customerName} — ${loc.fullAddress}`;
      const locVec = embeddingCache.get(`loc:${loc.id}:${locText}`) ?? [];
      if (queryVec.length && locVec.length) {
        scores[loc.id] = Number(cosineSimilarity(queryVec, locVec).toFixed(4));
      }
    }

    res.json({ scores });
  } catch (error: unknown) {
    const parsed = parseGeminiError(error);
    console.error('Semantic location match error:', parsed.userMessage);
    res.status(parsed.status).json({ error: parsed.userMessage, scores: {} });
  }
});

/**
 * Inspects scanned PDFs or image attendance templates (PNG/JPG) to detect normalized coordinates
 * for month heading, customer address, employee name, and day cells 1..31.
 */
app.post('/api/inspect-scanned-template', async (req, res) => {
  try {
    const { imageBase64, mimeType, pageWidth, pageHeight } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      pageWidth?: number;
      pageHeight?: number;
    };

    if (!imageBase64 || !pageWidth || !pageHeight) {
      return res.status(400).json({ error: 'Missing template image or page dimensions.' });
    }

    const ai = getGeminiClient();
    const prompt = `Inspect this attendance sheet image (${pageWidth}x${pageHeight} pt).
Locate bounding boxes in normalized 0..1000 coordinates (top-left origin: x from 0..1000 left-to-right, y from 0..1000 top-to-bottom):
1. monthField: the reporting month & year text area (e.g. NOVEMBER 2026).
2. addressField: the customer site address value area (after the Address label).
3. employeeField: the technician/employee name value area (if present).
4. dayCells: array of calendar attendance cells for days 1..31 where the letter "P" should be placed (NOT on top of the day number header, inside the attendance row cell beneath each day column).`;

    const response = await generateContentWithFreeTierFallback(ai, (model) => ({
      model,
      contents: {
        parts: [
          { inlineData: { mimeType: mimeType || 'image/png', data: imageBase64 } },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            monthField: {
              type: Type.OBJECT,
              nullable: true,
              properties: {
                xNorm: { type: Type.NUMBER },
                yNorm: { type: Type.NUMBER },
                wNorm: { type: Type.NUMBER },
                hNorm: { type: Type.NUMBER },
                originalText: { type: Type.STRING },
              },
            },
            addressField: {
              type: Type.OBJECT,
              nullable: true,
              properties: {
                xNorm: { type: Type.NUMBER },
                yNorm: { type: Type.NUMBER },
                wNorm: { type: Type.NUMBER },
                hNorm: { type: Type.NUMBER },
                originalText: { type: Type.STRING },
              },
            },
            employeeField: {
              type: Type.OBJECT,
              nullable: true,
              properties: {
                xNorm: { type: Type.NUMBER },
                yNorm: { type: Type.NUMBER },
                wNorm: { type: Type.NUMBER },
                hNorm: { type: Type.NUMBER },
                originalText: { type: Type.STRING },
              },
            },
            dayCells: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  day: { type: Type.INTEGER },
                  xCenterNorm: { type: Type.NUMBER },
                  yBottomNorm: { type: Type.NUMBER },
                },
              },
            },
          },
        },
      },
    }));

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json({ detected: parsed });
  } catch (error: unknown) {
    const parsed = parseGeminiError(error);
    console.error('Template scan inspection error:', parsed.userMessage);
    res.status(parsed.status).json({ error: parsed.userMessage, code: parsed.isQuotaError ? 'QUOTA_EXHAUSTED' : 'API_ERROR' });
  }
});

/**
 * Analyze uploaded PDF, DOCX, XLSX, PPTX, or image documents using gemini-4-hydrogen
 * (with ThinkingLevel.HIGH for deep compliance/reconciliation analysis).
 */
app.post('/api/analyze-document', upload.single('file'), async (req, res) => {
  try {
    const file = req.file;
    const question =
      (req.body?.question as string) ||
      'Summarize key points, customer locations, dates, and structured records in this document.';
    const highThinking = req.body?.highThinking === 'true';

    if (!file) {
      return res.status(400).json({ error: 'Please upload a PDF, DOCX, XLSX, PPTX, or image file.' });
    }

    const ai = getGeminiClient();
    const base64Data = file.buffer.toString('base64');

    const response = await generateContentWithFreeTierFallback(ai, (model) => ({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: file.mimetype || 'application/pdf',
              data: base64Data,
            },
          },
          { text: question },
        ],
      },
      config: {
        systemInstruction:
          'You are a precision document analyst for SHARP PEST CONTROL SERVICES. Ground every answer strictly in the uploaded file. Never fabricate dates, addresses, or numbers.',
        ...(highThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } } : {}),
      },
    }));

    res.json({
      fileName: file.originalname,
      mimeType: file.mimetype,
      analysis: response.text ?? '',
    });
  } catch (error: unknown) {
    const parsed = parseGeminiError(error);
    console.error('Document analysis error:', parsed.userMessage);
    res.status(parsed.status).json({ error: parsed.userMessage, code: parsed.isQuotaError ? 'QUOTA_EXHAUSTED' : 'API_ERROR' });
  }
});

/**
 * High-thinking attendance verification audit endpoint.
 */
app.post('/api/reconcile-attendance', async (req, res) => {
  try {
    const { customerName, locationName, monthLabel, extractedDates, warnings } = req.body as {
      customerName?: string;
      locationName?: string;
      monthLabel?: string;
      extractedDates?: Array<Record<string, unknown>>;
      warnings?: string[];
    };

    const ai = getGeminiClient();
    const prompt = `Audit this attendance preparation batch for ${customerName || 'Customer'} (${locationName || 'Location'}) for ${monthLabel || 'Reporting Period'}.
Extracted Date Records: ${JSON.stringify(extractedDates ?? [])}
Template Warnings: ${JSON.stringify(warnings ?? [])}

Identify any anomalies: duplicate dates across job cards, out-of-month dates, low-confidence handwriting needing manual sign-off, or missing weekend/holiday consistency checks. Be concise and actionable.`;

    const response = await generateContentWithFreeTierFallback(ai, (model) => ({
      model,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      },
    }));

    res.json({ auditSummary: response.text ?? '' });
  } catch (error: unknown) {
    const parsed = parseGeminiError(error);
    console.error('Reconciliation audit error:', parsed.userMessage);
    res.status(parsed.status).json({ error: parsed.userMessage, code: parsed.isQuotaError ? 'QUOTA_EXHAUSTED' : 'API_ERROR' });
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SHARP ATTENDANCE SOFTWARE server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
