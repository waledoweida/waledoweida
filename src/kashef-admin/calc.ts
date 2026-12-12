/* حسابات لوحة تحكم كاشف الدرر من مستندات usage/ (lib/services/analytics.dart في التطبيق).
   كل مستند = موبايل واحد في يوم واحد: id = <رقم تثبيت عشوائي>_<اليوم>، d = اليوم، v = النسخة،
   feat = {ميزة: مرات الفتح}، act = {فعل: عدد}، err = {عطل: عدد}. مفيش أي بيانات شخصية.
   دوال من غير أي اعتماد على الصفحة عشان تتختبر (tests/kashef-admin.test.js). */

interface UsageDoc {
  id: string;
  d: string;
  v?: string;
  feat?: Record<string, number>;
  act?: Record<string, number>;
  err?: Record<string, number>;
}

interface UsageSummary {
  devices: number;
  days: Record<string, number>;
  feat: Record<string, number>;
  featDevices: Record<string, number>;
  act: Record<string, number>;
  err: Record<string, number>;
  errDevices: Record<string, number>;
  versions: Record<string, number>;
  devicesWithErr: number;
}

/* محتوى التطبيق (assets/data/<file>.json في مستودع kashef-aldurar) زي ما اللوحة بتعدّله.
   الأذكار ملف واحد فيه قايمتين (morning / evening)، فاللوحة بتعرضهم كبابين ثابتين. */
interface ContentItemJ { id: string; text: string; count?: number; source?: string; title?: string; virtue?: string; explanation?: string }
interface ContentSectionJ { id: string; title: string; items: ContentItemJ[] }
interface EditableBook { file: string; source: string; fixed: boolean; sections: ContentSectionJ[] }

const KashefCalc = (() => {
  const add = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] || 0) + n; };
  const device = (d: UsageDoc) => String(d.id || '').split('_')[0];

  /** اليوم ± n بصيغة YYYY-MM-DD (UTC عشان مايتأثرش بمنطقة المتصفح) */
  function addDays(day: string, n: number): string {
    const p = day.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
  }

  function summarize(docs: UsageDoc[]): UsageSummary {
    const out: UsageSummary = { devices: 0, days: {}, feat: {}, featDevices: {}, act: {}, err: {}, errDevices: {}, versions: {}, devicesWithErr: 0 };
    const all = new Set<string>();
    // نفس الموبايل بيتحسب مرة واحدة في كل ميزة وفي كل نسخة (عدد الناس، مش عدد المرات)
    const featSeen = new Set<string>();
    const errSeen = new Set<string>();
    const anyErr = new Set<string>();
    const verSeen = new Map<string, string>();
    for (const d of docs) {
      const dev = device(d);
      all.add(dev);
      add(out.days, d.d);
      for (const [k, n] of Object.entries(d.feat || {})) {
        add(out.feat, k, n);
        if (!featSeen.has(dev + '|' + k)) { featSeen.add(dev + '|' + k); add(out.featDevices, k); }
      }
      for (const [k, n] of Object.entries(d.act || {})) add(out.act, k, n);
      for (const [k, n] of Object.entries(d.err || {})) {
        add(out.err, k, n);
        anyErr.add(dev);
        if (!errSeen.has(dev + '|' + k)) { errSeen.add(dev + '|' + k); add(out.errDevices, k); }
      }
      // آخر نسخة لكل موبايل في الفترة
      const prev = verSeen.get(dev);
      if (d.v && (!prev || prev < d.d + '|' + d.v)) verSeen.set(dev, d.d + '|' + d.v);
    }
    for (const v of verSeen.values()) add(out.versions, v.split('|')[1]);
    out.devices = all.size;
    out.devicesWithErr = anyErr.size;
    return out;
  }

  /** أكبر n عناصر مرتبة تنازلي */
  function top(m: Record<string, number>, n = 20): [string, number][] {
    return Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
  }

  /** نسبة الموبايلات اللي ماحصلش فيها أي عطل في الفترة (زي «crash-free users» في جوجل بلاي) */
  function crashFreeRate(s: UsageSummary): number | null {
    return s.devices ? 1 - s.devicesWithErr / s.devices : null;
  }

  /** 1234567 → 1,234,567 */
  const fmt = (n: number | null | undefined) => (n == null ? '—' : Math.round(n).toLocaleString('en-US'));

  /** صلاحية رابط إذاعة: https بس (أندرويد بيمنع http، والتطبيق نفسه بيرفضه) */
  const validStreamUrl = (u: string) => /^https:\/\/[^\s]+$/.test(u.trim());


  // ───────── المحتوى ─────────
  const CONTENT_FILES = ['adhkar', 'hisn', 'nawawi'];
  const ADHKAR_KINDS: [string, string][] = [['morning', '☀️ أذكار الصباح'], ['evening', '🌙 أذكار المساء']];
  const OPTIONAL = ['source', 'title', 'virtue', 'explanation'] as const;

  /** عنصر نضيف: النص من غير مسافات زيادة، والتكرار رقم صحيح 1 أو أكتر، والحقول الفاضية بتتشال */
  function cleanItem(raw: Record<string, unknown>, fallbackId: string): ContentItemJ {
    const it: ContentItemJ = { id: String(raw.id ?? '').trim() || fallbackId, text: String(raw.text ?? '').trim() };
    const n = Math.floor(Number(raw.count));
    if (Number.isFinite(n) && n > 1) it.count = n;
    for (const k of OPTIONAL) {
      const v = String(raw[k] ?? '').trim();
      if (v) it[k] = v;
    }
    return it;
  }

  /** ملف المحتوى ← كتاب بأبواب تتعدّل */
  function bookFromFile(file: string, j: Record<string, unknown> | null): EditableBook {
    const o = (j || {}) as Record<string, unknown>;
    const list = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
    if (file === 'adhkar') {
      return { file, source: String(o.source ?? ''), fixed: true, sections: ADHKAR_KINDS.map(([id, title]) => ({
        id, title, items: list(o[id]).map((x, i) => cleanItem(x, String(i + 1))) })) };
    }
    return { file, source: String(o.source ?? ''), fixed: false, sections: list(o.sections).map((sec, i) => {
      const id = String(sec.id ?? '').trim() || String(i + 1);
      return { id, title: String(sec.title ?? '').trim(), items: list(sec.items).map((x, k) => cleanItem(x, `${id}.${k + 1}`)) };
    }) };
  }

  /** الكتاب ← نفس شكل الملف اللي التطبيق بيقراه */
  function fileFromBook(b: EditableBook): Record<string, unknown> {
    const items = (s: ContentSectionJ) => s.items.map((x) => cleanItem(x as unknown as Record<string, unknown>, x.id));
    if (b.file === 'adhkar') {
      const by = Object.fromEntries(b.sections.map((s) => [s.id, items(s)]));
      return { source: b.source, morning: by.morning || [], evening: by.evening || [] };
    }
    return { source: b.source, sections: b.sections.map((s) => ({ id: s.id, title: s.title.trim(), items: items(s) })) };
  }

  /** نقل عنصر من مكان لمكان (لإعادة الترتيب بالسحب أو بالأسهم). بيرجّع قايمة جديدة */
  function move<T>(list: T[], from: number, to: number): T[] {
    const out = list.slice();
    if (from < 0 || from >= out.length) return out;
    const [x] = out.splice(from, 1);
    out.splice(Math.max(0, Math.min(to, out.length)), 0, x);
    return out;
  }

  /** رقم جديد مش مستخدم، عشان المفضلة والتقدم في التطبيق يفضلوا مربوطين بنفس الذكر بعد الترتيب */
  function newId(prefix: string, taken: Iterable<string>, now = Date.now()): string {
    const used = new Set(taken);
    let n = now;
    let id = `${prefix}n${n.toString(36)}`;
    while (used.has(id)) id = `${prefix}n${(++n).toString(36)}`;
    return id;
  }

  /** مشاكل تمنع الحفظ: نص فاضي، باب من غير اسم، أرقام متكررة، كتاب فاضي كله، أو ملف أكبر من حد Firestore */
  function contentProblems(b: EditableBook): string[] {
    const out: string[] = [];
    // في الأذكار نفس الذكر موجود في الصباح والمساء بنفس الرقم (رقمه في الكتاب)، فالتكرار بيتشاف جوه كل قائمة بس.
    // في الكتب التانية الرقم لازم يبقى فريد في الكتاب كله.
    let ids = new Set<string>();
    let total = 0;
    b.sections.forEach((s, si) => {
      if (b.fixed) ids = new Set<string>();
      if (!b.fixed && !s.title.trim()) out.push(`الباب رقم ${si + 1} من غير اسم`);
      s.items.forEach((it, i) => {
        total++;
        if (!it.text.trim()) out.push(`${s.title || 'باب ' + (si + 1)}: الذكر رقم ${i + 1} من غير نص`);
        if (ids.has(it.id)) out.push(`رقم مكرر: ${it.id}`);
        ids.add(it.id);
      });
    });
    if (!total) out.push('الكتاب كله فاضي، والتطبيق مش هيقبله');
    if (JSON.stringify(fileFromBook(b)).length > 850000) out.push('الملف أكبر من المسموح في Firestore');
    return out;
  }

  return { addDays, summarize, top, crashFreeRate, fmt, validStreamUrl,
    CONTENT_FILES, cleanItem, bookFromFile, fileFromBook, move, newId, contentProblems };
})();

if (typeof module !== 'undefined') module.exports = KashefCalc;
