import test from 'node:test';
import assert from 'node:assert/strict';
import { searchWorkspace } from './globalSearch';
import { SEED_CUSTOMERS, SEED_HISTORY, SEED_REPORTS, SEED_TEMPLATES } from './seedData';

test('searchWorkspace returns quick-jump items when query is empty', () => {
  const res = searchWorkspace('', {
    customers: SEED_CUSTOMERS,
    reports: SEED_REPORTS,
    templates: SEED_TEMPLATES,
    history: SEED_HISTORY,
  });
  assert.ok(res.totalCount > 0);
  assert.ok(res.items.some((i) => i.category === 'customer'));
  assert.ok(res.items.some((i) => i.category === 'report'));
});

test('searchWorkspace matches across customers, locations, employees, reports, and templates', () => {
  const ambattur = searchWorkspace('Ambattur', {
    customers: SEED_CUSTOMERS,
    reports: SEED_REPORTS,
    templates: SEED_TEMPLATES,
    history: SEED_HISTORY,
  });
  assert.ok(ambattur.items.some((i) => i.category === 'location'));
  assert.ok(ambattur.items.some((i) => i.category === 'report'));
  assert.ok(ambattur.items.some((i) => i.category === 'history'));

  const karthik = searchWorkspace('Karthikeyan', {
    customers: SEED_CUSTOMERS,
    reports: SEED_REPORTS,
    templates: SEED_TEMPLATES,
    history: SEED_HISTORY,
  });
  assert.ok(karthik.items.some((i) => i.category === 'employee' && i.targetSection === 'reports'));

  const tpl = searchWorkspace('SHARP_MASTER', {
    customers: SEED_CUSTOMERS,
    reports: SEED_REPORTS,
    templates: SEED_TEMPLATES,
    history: SEED_HISTORY,
  });
  assert.ok(tpl.items.some((i) => i.category === 'template' && i.targetSection === 'templates'));
});
