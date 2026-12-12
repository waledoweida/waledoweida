// لوحة تحكم كاشف الدرر: الحسابات (src/kashef-admin/calc.ts) ودوال الـ API (api/kashef-*.ts)
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../.build/kashef-admin/calc.js');
const kashef = require('../.build/_lib/kashef.js');
const push = require('../.build/_lib/kashef-push.js');
const play = require('../.build/_lib/kashef-play.js');

const docs = [
  { id: 'aaaaaaaaaa_2026-12-08', d: '2026-12-08', v: '0.1.0+5', feat: { tasbeeh: 3, prayer: 1 }, act: { tasbeeh_round: 2 } },
  { id: 'aaaaaaaaaa_2026-12-09', d: '2026-12-09', v: '0.1.0+7', feat: { tasbeeh: 2 }, err: { StateError_home_12: 1 } },
  { id: 'bbbbbbbbbb_2026-12-09', d: '2026-12-09', v: '0.1.0+7', feat: { radio: 4 } },
];

test('summarize: موبايلات مختلفة، والميزة بتتعدّ مرة لكل موبايل', () => {
  const s = calc.summarize(docs);
  assert.equal(s.devices, 2);
  assert.deepEqual(s.days, { '2026-12-08': 1, '2026-12-09': 2 });
  assert.equal(s.feat.tasbeeh, 5);
  assert.equal(s.featDevices.tasbeeh, 1);
  assert.equal(s.featDevices.radio, 1);
  assert.equal(s.act.tasbeeh_round, 2);
  assert.equal(s.err.StateError_home_12, 1);
  assert.equal(s.devicesWithErr, 1);
  // آخر نسخة لكل موبايل بس
  assert.deepEqual(s.versions, { '0.1.0+7': 2 });
});

test('crashFreeRate و top و fmt', () => {
  const s = calc.summarize(docs);
  assert.equal(calc.crashFreeRate(s), 0.5);
  assert.equal(calc.crashFreeRate(calc.summarize([])), null);
  assert.deepEqual(calc.top({ a: 1, b: 3, c: 3 }, 2), [['b', 3], ['c', 3]]);
  assert.equal(calc.fmt(1234567), '1,234,567');
  assert.equal(calc.fmt(null), '—');
});

test('addDays عبر نهاية السنة، وروابط الإذاعة https بس', () => {
  assert.equal(calc.addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(calc.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(calc.validStreamUrl('https://stream.example.com/x'), true);
  assert.equal(calc.validStreamUrl('http://stream.example.com/x'), false);
  assert.equal(calc.validStreamUrl('javascript:alert(1)'), false);
});

test('kashefConfig: محتاج المشروع والمفتاح بصيغة سليمة', () => {
  assert.equal(kashef.kashefConfig({}), null);
  assert.equal(kashef.kashefConfig({ KASHEF_FIREBASE_PROJECT: 'Bad Project', KASHEF_FIREBASE_WEB_KEY: 'x'.repeat(39) }), null);
  assert.deepEqual(
    kashef.kashefConfig({ KASHEF_FIREBASE_PROJECT: 'kashef-aldurar', KASHEF_FIREBASE_WEB_KEY: 'AIza' + 'x'.repeat(35) }),
    { projectId: 'kashef-aldurar', apiKey: 'AIza' + 'x'.repeat(35) });
});

test('kashefServiceAccount مابيرجعش لمفتاح أذكاري لو مفتاح كاشف مش موجود', () => {
  const saved = process.env.ATHKARI_SERVICE_ACCOUNT;
  process.env.ATHKARI_SERVICE_ACCOUNT = JSON.stringify({ client_email: 'a@b', private_key: 'k' });
  try {
    assert.equal(kashef.kashefServiceAccount({}), null);
  } finally {
    if (saved === undefined) delete process.env.ATHKARI_SERVICE_ACCOUNT; else process.env.ATHKARI_SERVICE_ACCOUNT = saved;
  }
});

test('رسالة الإشعار رايحة لموضوع all وقناة التطبيق', () => {
  const m = push.pushMessage('عنوان', 'نص').message;
  assert.equal(m.topic, 'all');
  assert.equal(m.android.notification.channel_id, 'kashef_general');
  assert.equal(m.android.notification.icon, 'ic_stat_kashef');
});

test('اسم تقرير جوجل بلاي بحزمة كاشف الدرر', () => {
  assert.equal(play.reportName('installs', '202612'),
    'stats/installs/installs_com.kashefaldurar.kashef_aldurar_202612_overview.csv');
});

test('المحتوى: الأذكار بتتحول لبابين ثابتين وبترجع لنفس شكل الملف', () => {
  const file = { source: 'س', morning: [{ id: '1', text: ' أ ', count: 3, source: 'م' }, { text: 'ب', count: 1, title: '' }], evening: [] };
  const b = calc.bookFromFile('adhkar', file);
  assert.equal(b.fixed, true);
  assert.deepEqual(b.sections.map((s) => s.id), ['morning', 'evening']);
  assert.deepEqual(b.sections[0].items[1], { id: '2', text: 'ب' }, 'الرقم بيتعمل، والتكرار 1 والحقول الفاضية بتتشال');
  assert.deepEqual(calc.fileFromBook(b), { source: 'س', morning: [{ id: '1', text: 'أ', count: 3, source: 'م' }, { id: '2', text: 'ب' }], evening: [] });
});

test('المحتوى: كتاب الأبواب، والترتيب، والأرقام الجديدة', () => {
  const b = calc.bookFromFile('hisn', { source: 'ح', sections: [{ id: '1', title: 'باب', items: [{ text: 'ا' }, { text: 'ب' }] }, { title: 'تاني', items: [] }] });
  assert.equal(b.fixed, false);
  assert.equal(b.sections[0].items[1].id, '1.2');
  assert.equal(b.sections[1].id, '2');
  assert.deepEqual(calc.move(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(calc.move(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(calc.move(['a', 'b'], 5, 0), ['a', 'b']);
  const id = calc.newId('1.', ['1.n0'], 0);
  assert.equal(id, '1.n1');
  assert.deepEqual(calc.fileFromBook(b).sections[0], { id: '1', title: 'باب', items: [{ id: '1.1', text: 'ا' }, { id: '1.2', text: 'ب' }] });
});

test('المحتوى: مشاكل تمنع الحفظ', () => {
  assert.deepEqual(calc.contentProblems(calc.bookFromFile('hisn', { sections: [{ id: '1', title: 'باب', items: [{ text: 'ا' }] }] })), []);
  const bad = calc.bookFromFile('hisn', { sections: [{ id: '1', title: '', items: [{ id: 'x', text: ' ' }, { id: 'x', text: 'ب' }] }] });
  const p = calc.contentProblems(bad);
  assert.equal(p.length, 3);
  assert.deepEqual(calc.contentProblems(calc.bookFromFile('adhkar', {})), ['الكتاب كله فاضي، والتطبيق مش هيقبله']);
  // نفس الذكر في الصباح والمساء بنفس الرقم زي ملف التطبيق: مقبول، والتكرار جوه قائمة واحدة لأ
  const both = { id: '1', text: 'ا', count: 1 };
  assert.deepEqual(calc.contentProblems(calc.bookFromFile('adhkar', { morning: [both], evening: [both] })), []);
  assert.deepEqual(calc.contentProblems(calc.bookFromFile('adhkar', { morning: [both, both], evening: [] })), ['رقم مكرر: 1']);
  assert.equal(calc.contentProblems(calc.bookFromFile('hisn', { sections: [
    { id: '1', title: 'أ', items: [{ id: 'x', text: 'ا' }] }, { id: '2', title: 'ب', items: [{ id: 'x', text: 'ب' }] }] })).length, 1);
});

test('المحتوى: ملفات التطبيق الحقيقية مقبولة', () => {
  const fs = require('node:fs');
  const dir = process.env.KASHEF_DATA;
  if (!dir) return;
  for (const f of ['adhkar', 'hisn', 'nawawi']) {
    const j = JSON.parse(fs.readFileSync(`${dir}/${f}.json`, 'utf8'));
    assert.deepEqual(calc.contentProblems(calc.bookFromFile(f, j)), [], f);
  }
});
