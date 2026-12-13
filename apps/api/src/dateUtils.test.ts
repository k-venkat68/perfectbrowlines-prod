import assert from 'node:assert/strict';
import test from 'node:test';
import { getBusinessDateString } from './dateUtils';

test('uses the Michigan business date after UTC midnight in standard time', () => {
  assert.equal(getBusinessDateString(new Date('2026-12-14T00:30:00.000Z'), 'America/Detroit'), '2026-12-13');
});

test('uses the Michigan business date after UTC midnight in daylight time', () => {
  assert.equal(getBusinessDateString(new Date('2025-07-14T00:30:00.000Z'), 'America/Detroit'), '2025-07-13');
});
