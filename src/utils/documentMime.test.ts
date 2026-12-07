import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDocumentAnalysisPrompt,
  getFileExtension,
  resolveDocumentMimeType,
} from './documentMime';

test('getFileExtension extracts normalized lowercase extension', () => {
  assert.equal(getFileExtension('Contract_2026.PDF '), '.pdf');
  assert.equal(getFileExtension('branch.list.xlsx'), '.xlsx');
  assert.equal(getFileExtension('noext'), '');
});

test('resolveDocumentMimeType preserves valid reported MIME type', () => {
  assert.equal(resolveDocumentMimeType('report.pdf', 'application/pdf'), 'application/pdf');
  assert.equal(
    resolveDocumentMimeType('card.png', 'image/png; charset=binary'),
    'image/png'
  );
});

test('resolveDocumentMimeType falls back to filename extension on octet-stream or blank MIME', () => {
  assert.equal(
    resolveDocumentMimeType('agreement.docx', 'application/octet-stream'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(
    resolveDocumentMimeType('branches.xlsx', ''),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  assert.equal(
    resolveDocumentMimeType('deck.pptx', undefined),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  );
});

test('resolveDocumentMimeType returns null for unsupported file extensions', () => {
  assert.equal(resolveDocumentMimeType('archive.zip', 'application/zip'), null);
  assert.equal(resolveDocumentMimeType('script.exe', 'application/octet-stream'), null);
});

test('buildDocumentAnalysisPrompt returns mode-appropriate instructions and honors custom input', () => {
  assert.match(buildDocumentAnalysisPrompt('summarize'), /executive summary/i);
  assert.match(buildDocumentAnalysisPrompt('extract'), /structured entities/i);
  assert.equal(
    buildDocumentAnalysisPrompt('qa', 'What is the renewal date?'),
    'What is the renewal date?'
  );
});
