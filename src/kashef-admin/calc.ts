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

  return { addDays, summarize, top, crashFreeRate, fmt, validStreamUrl };
})();

if (typeof module !== 'undefined') module.exports = KashefCalc;
