/* حسابات لوحة تحكم مصحف وترتيل من مستندات users/ (lib/account/account_service.dart في التطبيق).
   كل مستند = مستخدم دخل بحساب جوجل: name, email, photo, createdAt, lastSeen, backupAt (مللي ثانية بعد التحويل)،
   version, lang, platform، و stats = {memorized, streak, lastPage, kidsStars, readingDays}.
   دوال من غير أي اعتماد على الصفحة عشان تتختبر (tests/mushaf-admin.test.js). */

interface MushafUser {
  id: string;
  name?: string;
  email?: string;
  createdAt?: number;
  lastSeen?: number;
  backupAt?: number;
  version?: string;
  lang?: string;
  stats?: { memorized?: number; streak?: number; lastPage?: number; kidsStars?: number; readingDays?: number };
}

interface MushafSummary {
  users: number;
  new7: number;
  new30: number;
  active1: number;
  active7: number;
  active30: number;
  memorized: number;
  readers: number;
  versions: Record<string, number>;
  langs: Record<string, number>;
  joinsByDay: Record<string, number>;
}

const MushafCalc = (() => {
  const DAY = 86400000;
  const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : 0);

  function summarize(users: MushafUser[], now: number): MushafSummary {
    const s: MushafSummary = { users: users.length, new7: 0, new30: 0, active1: 0, active7: 0, active30: 0,
      memorized: 0, readers: 0, versions: {}, langs: {}, joinsByDay: {} };
    for (const u of users) {
      const c = num(u.createdAt), seen = num(u.lastSeen);
      if (c && now - c <= 7 * DAY) s.new7++;
      if (c && now - c <= 30 * DAY) s.new30++;
      if (seen && now - seen <= DAY) s.active1++;
      if (seen && now - seen <= 7 * DAY) s.active7++;
      if (seen && now - seen <= 30 * DAY) s.active30++;
      s.memorized += num(u.stats?.memorized);
      if (num(u.stats?.lastPage) > 0) s.readers++;
      const v = u.version || '؟';
      s.versions[v] = (s.versions[v] || 0) + 1;
      const l = u.lang === 'en' ? 'English' : 'عربي';
      s.langs[l] = (s.langs[l] || 0) + 1;
      if (c && now - c <= 30 * DAY) {
        const d = new Date(c).toISOString().slice(0, 10);
        s.joinsByDay[d] = (s.joinsByDay[d] || 0) + 1;
      }
    }
    return s;
  }

  const top = (m: Record<string, number>, n: number): [string, number][] =>
    Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);

  const fmt = (n: number | null | undefined) => (n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('en-US'));

  /** بحث في الاسم والإيميل (من غير فرق بين الحروف الكبيرة والصغيرة) */
  function filter(users: MushafUser[], q: string): MushafUser[] {
    const t = q.trim().toLowerCase();
    if (!t) return users;
    return users.filter((u) => (u.name || '').toLowerCase().includes(t) || (u.email || '').toLowerCase().includes(t));
  }

  type SortKey = 'lastSeen' | 'createdAt' | 'memorized' | 'name';
  function sort(users: MushafUser[], key: SortKey): MushafUser[] {
    const val = (u: MushafUser) => (key === 'memorized' ? num(u.stats?.memorized) : key === 'name' ? 0 : num(u[key]));
    return [...users].sort((a, b) => key === 'name' ? (a.name || a.email || '').localeCompare(b.name || b.email || '', 'ar') : val(b) - val(a));
  }

  /** «من 3 ساعات» … بالمصري */
  function ago(t: number | undefined, now: number): string {
    if (!t) return '—';
    const m = Math.max(0, Math.round((now - t) / 60000));
    if (m < 2) return 'دلوقتي';
    if (m < 60) return `من ${m} دقيقة`;
    const h = Math.round(m / 60);
    if (h < 24) return `من ${h} ساعة`;
    const d = Math.round(h / 24);
    if (d < 31) return `من ${d} يوم`;
    return new Date(t).toISOString().slice(0, 10);
  }

  /** CSV فيه علامة BOM علشان Excel يقرا العربي صح، وحماية من الصيغ (= + - @) في أول الخانة */
  function toCsv(users: MushafUser[]): string {
    const cell = (v: unknown) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const day = (t?: number) => (t ? new Date(t).toISOString().slice(0, 10) : '');
    const head = ['الاسم', 'الإيميل', 'تاريخ التسجيل', 'آخر ظهور', 'آيات محفوظة', 'أيام متتالية', 'آخر صفحة', 'نجوم الأطفال', 'أيام القراءة', 'النسخة', 'اللغة'];
    const rows = users.map((u) => [u.name, u.email, day(u.createdAt), day(u.lastSeen), num(u.stats?.memorized), num(u.stats?.streak),
      num(u.stats?.lastPage), num(u.stats?.kidsStars), num(u.stats?.readingDays), u.version, u.lang]);
    return '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  }

  return { summarize, top, fmt, filter, sort, ago, toCsv };
})();

if (typeof module !== 'undefined') module.exports = MushafCalc;
