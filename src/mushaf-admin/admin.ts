/* لوحة تحكم مصحف وترتيل — مستقلة عن باقي اللوحات، بتكلم مشروع Firebase بتاع التطبيق (Auth + Firestore)
   عن طريق REST. بتعرض أرقام التطبيق وقائمة المستخدمين اللي دخلوا بحساب جوجل (الاسم والإيميل وملخص تقدمهم).
   الدخول بحساب الأدمن (إيميل وباسورد) اللي firestore.rules في مستودع mushaf-tarteel بتسمحله بس.
   بيانات المشروع في config.ts. */

(() => {
  'use strict';

  type Json = Record<string, unknown>;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
  const store = {
    get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
    set(k: string, v: string | null) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* وضع التصفح الخاص */ } },
  };
  const C = MushafCalc;

  let CFG: { apiKey: string; projectId: string } | null = null;
  const docsUrl = () => `https://firestore.googleapis.com/v1/projects/${CFG!.projectId}/databases/(default)/documents`;
  const docName = (path: string) => `projects/${CFG!.projectId}/databases/(default)/documents/${path}`;

  // ───────── الدخول (Firebase Auth بالإيميل والباسورد) ─────────
  interface Session { idToken: string; refreshToken: string; exp: number; email: string }
  let session: Session | null = null;

  async function signIn(email: string, password: string) {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${CFG!.apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error?.message || 'login failed');
    session = { idToken: d.idToken, refreshToken: d.refreshToken, exp: Date.now() + (+d.expiresIn - 60) * 1000, email: d.email };
    store.set('mushaf_refresh', d.refreshToken);
    store.set('mushaf_email', d.email);
  }

  async function refresh(): Promise<boolean> {
    const rt = session?.refreshToken || store.get('mushaf_refresh');
    if (!rt) return false;
    const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${CFG!.apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(rt)}`,
    });
    if (!r.ok) { store.set('mushaf_refresh', null); return false; }
    const d = await r.json();
    session = { idToken: d.id_token, refreshToken: d.refresh_token, exp: Date.now() + (+d.expires_in - 60) * 1000, email: store.get('mushaf_email') || '' };
    store.set('mushaf_refresh', d.refresh_token);
    return true;
  }

  async function token(): Promise<string> {
    if (!session || Date.now() > session.exp) {
      if (!(await refresh())) { showLogin(); throw new Error('انتهت الجلسة، سجّل الدخول تاني'); }
    }
    return session!.idToken;
  }

  // ───────── Firestore REST ─────────
  function dec(f: Json | undefined): unknown {
    if (!f) return null;
    if (f.integerValue !== undefined) return +(f.integerValue as string);
    if (f.doubleValue !== undefined) return f.doubleValue;
    if (f.booleanValue !== undefined) return f.booleanValue;
    if (f.timestampValue !== undefined) return Date.parse(f.timestampValue as string);
    if (f.mapValue !== undefined) {
      const fields = ((f.mapValue as Json).fields || {}) as Record<string, Json>;
      return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, dec(v)]));
    }
    if (f.arrayValue !== undefined) return (((f.arrayValue as Json).values || []) as Json[]).map(dec);
    if (f.nullValue !== undefined) return null;
    return f.stringValue ?? '';
  }
  const fromDoc = (d: { name: string; fields?: Record<string, Json> }) =>
    ({ id: d.name.split('/').pop() as string, ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, dec(v)])) }) as MushafUser;

  async function fs(path: string, opts: RequestInit = {}) {
    const r = await fetch(docsUrl() + path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}`, ...(opts.headers || {}) },
    });
    if (r.status === 404) return null;
    const d = await r.json().catch(() => ({}));
    if (r.status === 403) throw new Error('الحساب ده مش مسموحله (راجع ADMIN_UID في firestore.rules)');
    if (!r.ok) throw new Error(d.error?.message || `Firestore ${r.status}`);
    return d;
  }

  /** كل المستخدمين، صفحة ورا صفحة */
  async function loadUsers(): Promise<MushafUser[]> {
    const out: MushafUser[] = [];
    let pageToken = '';
    for (let i = 0; i < 100; i++) {
      const d = await fs(`/users?pageSize=300${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`);
      for (const doc of (d?.documents || []) as { name: string; fields?: Record<string, Json> }[]) out.push(fromDoc(doc));
      pageToken = d?.nextPageToken || '';
      if (!pageToken) break;
    }
    return out;
  }

  /** حذف بيانات مستخدم (لطلبات الحذف بالإيميل): نسخة التقدم وملفه. حساب الدخول نفسه بيتمسح من Firebase Console. */
  async function deleteUserData(uid: string) {
    const writes = [
      ...Array.from({ length: 21 }, (_, i) => ({ delete: docName(`users/${uid}/data/p${i}`) })),
      { delete: docName(`users/${uid}/data/progress`) },
      { delete: docName(`users/${uid}`) },
    ];
    await fs(':commit', { method: 'POST', body: JSON.stringify({ writes }) });
  }

  // ───────── الواجهة ─────────
  const TITLES: Record<string, string> = { overview: 'نظرة عامة', users: 'المستخدمين' };
  let users: MushafUser[] | null = null;
  const ui = { q: '', sort: 'lastSeen' as 'lastSeen' | 'createdAt' | 'memorized' | 'name' };

  function toast(msg: string, bad = false) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast show' + (bad ? ' bad' : '');
    setTimeout(() => { t.className = 'toast'; }, 3500);
  }

  async function getUsers(force = false) {
    if (!users || force) users = await loadUsers();
    return users;
  }

  function bars(list: [string, number][]) {
    if (!list.length) return '<p class="muted">لسه مفيش بيانات.</p>';
    const max = Math.max(...list.map((x) => x[1])) || 1;
    return '<div class="bars">' + list.map(([k, n]) => `
      <div class="bar"><span class="label">${esc(k)}</span>
      <span class="track"><span class="fill" data-w="${Math.round((n / max) * 100)}"></span></span>
      <b>${C.fmt(n)}</b></div>`).join('') + '</div>';
  }

  /** العرض بيتحط بـ data-w ويتطبق هنا، عشان CSP بتمنع style="" جوه الـ HTML */
  function applyWidths(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('.fill[data-w]').forEach((el) => { el.style.width = el.dataset.w + '%'; });
  }

  const card = (label: string, value: string, sub = '') =>
    `<div class="stat"><small>${esc(label)}</small><b>${value}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;

  async function renderOverview(el: HTMLElement) {
    const list = await getUsers();
    const s = C.summarize(list, Date.now());
    const joins = Object.entries(s.joinsByDay).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
    el.innerHTML = `
      <div class="stats">
        ${card('المستخدمين المسجلين', C.fmt(s.users), `${C.fmt(s.new7)} جديد في آخر 7 أيام · ${C.fmt(s.new30)} في 30 يوم`)}
        ${card('نشطين النهارده', C.fmt(s.active1), 'فتحوا التطبيق في آخر 24 ساعة')}
        ${card('نشطين في الأسبوع', C.fmt(s.active7), `${C.fmt(s.active30)} في آخر 30 يوم`)}
        ${card('آيات محفوظة (مجموع الكل)', C.fmt(s.memorized), `${C.fmt(s.readers)} مستخدم بدأ القراءة`)}
      </div>
      <p class="muted">الأرقام دي للي دخلوا بحساب جوجل بس. اللي بيستخدم التطبيق من غير حساب مش بيظهر هنا (التطبيق مفيهوش تتبع).</p>
      <h3>التسجيلات الجديدة (آخر 30 يوم)</h3>${bars(joins)}
      <h3>النسخ المستخدمة</h3>${bars(C.top(s.versions, 10))}
      <h3>لغة التطبيق</h3>${bars(C.top(s.langs, 5))}`;
  }

  function usersTable(list: MushafUser[]) {
    const now = Date.now();
    if (!list.length) return '<p class="muted">مفيش مستخدمين بالبحث ده.</p>';
    return `<div class="tablewrap"><table class="users">
      <thead><tr><th>الاسم</th><th>الإيميل</th><th>التسجيل</th><th>آخر ظهور</th><th>محفوظ</th><th>آخر صفحة</th><th>متتالي</th><th>النسخة</th><th></th></tr></thead>
      <tbody>${list.map((u) => `<tr>
        <td>${esc(u.name || '—')}</td>
        <td dir="ltr" class="mail">${esc(u.email || '—')}</td>
        <td>${esc(C.ago(u.createdAt, now))}</td>
        <td>${esc(C.ago(u.lastSeen, now))}</td>
        <td>${C.fmt(u.stats?.memorized ?? 0)}</td>
        <td>${C.fmt(u.stats?.lastPage ?? 0)}</td>
        <td>${C.fmt(u.stats?.streak ?? 0)}</td>
        <td dir="ltr">${esc(u.version || '—')}</td>
        <td><button type="button" class="btn small danger" data-del="${esc(u.id)}">حذف البيانات</button></td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  async function renderUsers(el: HTMLElement) {
    const all = await getUsers();
    el.innerHTML = `
      <div class="row tight toolbar">
        <input id="uq" type="search" placeholder="دوّر بالاسم أو الإيميل" value="${esc(ui.q)}" aria-label="بحث">
        <select id="us" aria-label="الترتيب">
          <option value="lastSeen">آخر ظهور</option>
          <option value="createdAt">الأحدث تسجيلًا</option>
          <option value="memorized">الأكتر حفظًا</option>
          <option value="name">الاسم</option>
        </select>
        <button type="button" class="btn" id="csv">⬇️ تحميل Excel (CSV)</button>
      </div>
      <p class="muted" id="ucount"></p>
      <div id="ulist"></div>`;
    $<HTMLSelectElement>('us').value = ui.sort;
    const draw = () => {
      const list = C.sort(C.filter(all, ui.q), ui.sort);
      $('ucount').textContent = `${C.fmt(list.length)} من ${C.fmt(all.length)} مستخدم`;
      $('ulist').innerHTML = usersTable(list);
    };
    draw();
    $<HTMLInputElement>('uq').addEventListener('input', (e) => { ui.q = (e.target as HTMLInputElement).value; draw(); });
    $<HTMLSelectElement>('us').addEventListener('change', (e) => { ui.sort = (e.target as HTMLSelectElement).value as typeof ui.sort; draw(); });
    $('csv').addEventListener('click', () => {
      const blob = new Blob([C.toCsv(C.sort(C.filter(all, ui.q), ui.sort))], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `mushaf-users-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    $('ulist').addEventListener('click', async (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-del]');
      if (!b) return;
      const u = all.find((x) => x.id === b.dataset.del);
      if (!u || !confirm(`هتمسح نهائيًا ملف «${u.name || u.email}» والتقدم المحفوظ على حسابه.\n\nحساب الدخول نفسه امسحه بعدها من Firebase Console ← Authentication ← Users.\n\nتمسح؟`)) return;
      b.disabled = true;
      try {
        await deleteUserData(u.id);
        users = all.filter((x) => x.id !== u.id);
        toast('اتمسحت بيانات المستخدم ✓');
        renderUsers(el);
      } catch (err) {
        b.disabled = false;
        toast('ماتمسحتش: ' + (err as Error).message, true);
      }
    });
  }

  const RENDER: Record<string, (el: HTMLElement) => Promise<void>> = { overview: renderOverview, users: renderUsers };
  let current = 'overview';

  async function show(tab: string) {
    current = RENDER[tab] ? tab : 'overview';
    document.querySelectorAll<HTMLButtonElement>('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === current));
    $('title').textContent = TITLES[current];
    const el = $('content');
    el.innerHTML = '<p class="muted">بيحمّل…</p>';
    try {
      await RENDER[current](el);
      applyWidths(el);
    } catch (e) {
      el.innerHTML = `<div class="note bad">حصلت مشكلة: ${esc((e as Error).message)}</div>`;
    }
    $('side').classList.remove('open');
  }

  function showLogin() {
    $('appView').hidden = true;
    $('loginView').hidden = false;
  }

  function showApp() {
    $('loginView').hidden = true;
    $('appView').hidden = false;
    $('who').textContent = session?.email || store.get('mushaf_email') || '';
    show(current);
  }

  async function start() {
    // المفتاح يا إما في config.ts، يا إما الأدمن بيلصقه مرة واحدة هنا ويتحفظ في المتصفح ده (مش سر، بس مش في الكود)
    const apiKey = MUSHAF_FIREBASE.apiKey || store.get('mushaf_api_key') || '';
    if (!apiKey) {
      $('setupView').hidden = false;
      $('setupForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const k = $<HTMLInputElement>('apiKeyInput').value.trim();
        if (!/^AIza[0-9A-Za-z_-]{30,}$/.test(k)) { $('setupErr').textContent = 'ده مش شكل مفتاح Web API (بيبدأ بـ AIza)'; return; }
        store.set('mushaf_api_key', k);
        location.reload();
      });
      return;
    }
    CFG = { projectId: MUSHAF_FIREBASE.projectId, apiKey };
    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('loginErr').textContent = '';
      try {
        await signIn($<HTMLInputElement>('email').value.trim(), $<HTMLInputElement>('password').value);
        showApp();
      } catch {
        $('loginErr').textContent = 'الإيميل أو الباسورد غلط';
      }
    });
    document.querySelectorAll<HTMLButtonElement>('#nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab!)));
    $('menuBtn').addEventListener('click', () => $('side').classList.toggle('open'));
    $('logout').addEventListener('click', () => { session = null; users = null; store.set('mushaf_refresh', null); showLogin(); });
    $('resetKey').addEventListener('click', () => { store.set('mushaf_api_key', null); store.set('mushaf_refresh', null); location.reload(); });
    $('refreshBtn').addEventListener('click', () => { users = null; show(current); });
    if (await refresh()) showApp(); else showLogin();
  }

  start();
})();
