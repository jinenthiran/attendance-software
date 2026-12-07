export type DocumentAnalysisMode = 'summarize' | 'extract' | 'qa';

const EXTENSION_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
};

const SUPPORTED_MIME_SET = new Set<string>(Object.values(EXTENSION_TO_MIME));

export function getFileExtension(fileName: string): string {
  const trimmed = fileName.trim().toLowerCase();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0) return '';
  return trimmed.slice(lastDot);
}

/**
 * Resolves a reliable IANA MIME type for uploaded documents using the filename
 * extension when the browser sends empty or generic octet-stream MIME types.
 */
export function resolveDocumentMimeType(
  fileName: string,
  reportedMimeType?: string | null
): string | null {
  const cleanedReported = (reportedMimeType ?? '').trim().toLowerCase().split(';')[0];
  if (cleanedReported && cleanedReported !== 'application/octet-stream') {
    if (SUPPORTED_MIME_SET.has(cleanedReported)) {
      return cleanedReported;
    }
  }
  const ext = getFileExtension(fileName);
  return EXTENSION_TO_MIME[ext] ?? null;
}

export function buildDocumentAnalysisPrompt(
  mode: DocumentAnalysisMode,
  customQuestion?: string
): string {
  const trimmedQuestion = (customQuestion ?? '').trim();
  if (mode === 'summarize') {
    return (
      trimmedQuestion ||
      'Provide a clear executive summary of this document: key parties, covered sites/locations, service scope, contract dates, and critical compliance obligations.'
    );
  }
  if (mode === 'extract') {
    return (
      trimmedQuestion ||
      'Extract all structured entities found strictly in this document: customer names, branch/location names, registered full addresses, city/state/PIN codes, service dates, and technician or contact names.'
    );
  }
  return (
    trimmedQuestion ||
    'Answer questions strictly using facts, numbers, dates, and addresses visible in this uploaded document.'
  );
}
