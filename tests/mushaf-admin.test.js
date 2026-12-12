// لوحة تحكم مصحف وترتيل: الحسابات (src/mushaf-admin/calc.ts)
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../.build/mushaf-admin/calc.js');

const DAY = 86400000;
const now = Date.UTC(2026, 11, 12, 12);
const users = [
  { id: 'a', name: 'أحمد', email: 'ahmed@example.com', createdAt: now - 2 * DAY, lastSeen: now - 3600000, version: '1.4.0', lang: 'ar', stats: { memorized: 120, lastPage: 30, streak: 4 } },
  { id: 'b', name: 'Sara', email: 'SARA@example.com', createdAt: now - 20 * DAY, lastSeen: now - 10 * DAY, version: '1.3.0', lang: 'en', stats: { memorized: 5 } },
  { id: 'c', email: '=cmd@example.com', createdAt: now - 60 * DAY, version: '1.4.0' },
];

test('summarize: الجداد والنشطين والمحفوظ', () => {
  const s = calc.summarize(users, now);
  assert.equal(s.users, 3);
  assert.equal(s.new7, 1);
  assert.equal(s.new30, 2);
  assert.equal(s.active1, 1);
  assert.equal(s.active7, 1);
  assert.equal(s.active30, 2);
  assert.equal(s.memorized, 125);
  assert.equal(s.readers, 1);
  assert.deepEqual(s.versions, { '1.4.0': 2, '1.3.0': 1 });
  assert.deepEqual(s.langs, { 'عربي': 2, English: 1 });
  assert.equal(Object.values(s.joinsByDay).reduce((a, b) => a + b, 0), 2);
});

test('filter و sort', () => {
  assert.deepEqual(calc.filter(users, 'sara').map((u) => u.id), ['b']);
  assert.deepEqual(calc.filter(users, ' ').length, 3);
  assert.deepEqual(calc.sort(users, 'memorized').map((u) => u.id), ['a', 'b', 'c']);
  assert.deepEqual(calc.sort(users, 'createdAt').map((u) => u.id), ['a', 'b', 'c']);
});

test('ago و fmt', () => {
  assert.equal(calc.ago(undefined, now), '—');
  assert.equal(calc.ago(now - 30000, now), 'دلوقتي');
  assert.equal(calc.ago(now - 3 * 3600000, now), 'من 3 ساعة');
  assert.equal(calc.fmt(12345), '12,345');
  assert.equal(calc.fmt(null), '—');
});

test('toCsv: BOM وحماية الصيغ', () => {
  const csv = calc.toCsv(users);
  assert.ok(csv.startsWith('﻿'));
  assert.equal(csv.split('\r\n').length, 4);
  assert.ok(csv.includes("'=cmd@example.com"));
});
