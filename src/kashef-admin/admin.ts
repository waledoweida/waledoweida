/* لوحة تحكم كاشف الدرر — لوحة مستقلة عن أذكاري، بتكلم مشروع Firebase بتاع التطبيق (Auth + Firestore)
   عن طريق REST. الإشعارات وأرقام جوجل بلاي بتعدّي على /api/athkari-push و /api/athkari-play-stats
   بـ {app: 'kashef'}، لأن خطة Vercel المجانية مليانة (12 function)، والكود بتاعهم في api/_lib/kashef-*.ts.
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
  const C = KashefCalc;

  // أسماء المميزات زي ما بتظهر في التطبيق (lib/features.dart + lib/l10n/strings.dart)
  const FEATURES: Record<string, string> = {
    quran_audio: '📖 القرآن الكريم', prayer: '🕌 مواقيت الصلاة', morning: '☀️ أذكار الصباح', evening: '🌙 أذكار المساء',
    hisn: '🛡️ حصن المسلم', fadail: '✨ فضائل الأعمال', nawawi: '📚 الأربعون النووية', islam: '🕋 الدين الإسلامي',
    library: '📕 مكتبة الكتب', calculator: '🧮 الحاسبة الشرعية', tasbeeh: '📿 السبحة المليونية', radio: '📻 إذاعة القرآن',
  };
  const DHIKR: Record<string, string> = {
    subhan: 'سبحان الله', hamd: 'الحمد لله', takbir: 'الله أكبر', tahlil: 'لا إله إلا الله', istighfar: 'أستغفر الله',
    subhan_bihamdih: 'سبحان الله وبحمده', salat: 'الصلاة على النبي ﷺ', hawqala: 'لا حول ولا قوة إلا بالله',
  };

  let CFG: { apiKey: string; projectId: string } | null = null;
  const docsUrl = () => `https://firestore.googleapis.com/v1/projects/${CFG!.projectId}/databases/(default)/documents`;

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
    store.set('kashef_refresh', d.refreshToken);
    store.set('kashef_email', d.email);
  }

  async function refresh(): Promise<boolean> {
    const rt = session?.refreshToken || store.get('kashef_refresh');
    if (!rt) return false;
    const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${CFG!.apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(rt)}`,
    });
    if (!r.ok) { store.set('kashef_refresh', null); return false; }
    const d = await r.json();
    session = { idToken: d.id_token, refreshToken: d.refresh_token, exp: Date.now() + (+d.expires_in - 60) * 1000, email: store.get('kashef_email') || '' };
    store.set('kashef_refresh', d.refresh_token);
    return true;
  }

  async function token(): Promise<string> {
    if (!session || Date.now() > session.exp) {
      if (!(await refresh())) { showLogin(); throw new Error('انتهت الجلسة، سجّل الدخول تاني'); }
    }
    return session!.idToken;
  }

  // ───────── Firestore REST ─────────
  type FsValue = Json;
  function enc(v: unknown): FsValue {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
    if (typeof v === 'object') return { mapValue: { fields: toFields(v as Json) } };
    return { stringValue: String(v) };
  }
  const toFields = (o: Json) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));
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
    ({ id: d.name.split('/').pop() as string, ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, dec(v)])) }) as Json & { id: string };

  async function fs(path: string, opts: RequestInit = {}) {
    const r = await fetch(docsUrl() + path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}`, ...(opts.headers || {}) },
    });
    if (r.status === 404) return null;
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error?.message || `Firestore ${r.status}`);
    return d;
  }

  async function getDoc(path: string) {
    const d = await fs('/' + path);
    return d ? fromDoc(d) : null;
  }

  /** بيكتب الحقول المذكورة بس (updateMask) من غير ما يمسح الباقي */
  async function patchDoc(path: string, data: Json) {
    const mask = Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
    await fs(`/${path}?${mask}`, { method: 'PATCH', body: JSON.stringify({ fields: toFields(data) }) });
  }

  async function usageSince(from: string) {
    const out: (Json & { id: string })[] = [];
    const r = await fs(':runQuery', { method: 'POST', body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'usage' }],
      where: { fieldFilter: { field: { fieldPath: 'd' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: from } } },
    } }) });
    for (const row of (r || []) as { document?: { name: string; fields?: Record<string, Json> } }[]) {
      if (row.document) out.push(fromDoc(row.document));
    }
    return out;
  }

  // ───────── واجهة ─────────
  const TITLES: Record<string, string> = {
    overview: 'نظرة عامة', usage: 'استخدام المميزات', crashes: 'الأعطال', notify: 'الإشعارات',
    update: 'رسالة التحديث', tasbeeh: 'السبحة المليونية', radio: 'الإذاعات', play: 'جوجل بلاي', content: 'المحتوى',
  };
  let period = 7;
  let cache: { from: string; docs: (Json & { id: string })[] } | null = null;

  function toast(msg: string, bad = false) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast show' + (bad ? ' bad' : '');
    setTimeout(() => { t.className = 'toast'; }, 3500);
  }

  const today = () => new Date().toISOString().slice(0, 10);

  async function loadUsage(force = false) {
    const from = C.addDays(today(), -period);
    if (!force && cache && cache.from === from) return cache.docs;
    cache = { from, docs: await usageSince(from) };
    return cache.docs;
  }

  function bars(list: [string, number][], names: Record<string, string> = {}) {
    if (!list.length) return '<p class="muted">لسه مفيش بيانات في الفترة دي.</p>';
    const max = list[0][1] || 1;
    return '<div class="bars">' + list.map(([k, n]) => `
      <div class="bar"><span class="label">${esc(names[k] || k)}</span>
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
    const [docs, tb] = await Promise.all([loadUsage(), getDoc('tasbeeh/global')]);
    const s = C.summarize(docs as never);
    const cf = C.crashFreeRate(s);
    el.innerHTML = `
      <div class="stats">
        ${card('موبايلات استخدمت التطبيق', C.fmt(s.devices), `آخر ${period} يوم`)}
        ${card('فتح المميزات', C.fmt(Object.values(s.feat).reduce((a, b) => a + b, 0)))}
        ${card('من غير أعطال', cf == null ? '—' : (cf * 100).toFixed(1) + '%', `${C.fmt(s.devicesWithErr)} موبايل حصل فيه عطل`)}
        ${card('تسبيحات الناس كلها', C.fmt((tb?.total as number) ?? 0), `الهدف ${C.fmt((tb?.goal as number) ?? 1000000)}`)}
      </div>
      <h3>أكتر المميزات استخدامًا</h3>${bars(C.top(s.featDevices, 6), FEATURES)}
      <h3>الموبايلات في كل يوم</h3>${bars(Object.entries(s.days).sort((a, b) => b[0].localeCompare(a[0])))}`;
  }

  async function renderUsage(el: HTMLElement) {
    const s = C.summarize((await loadUsage()) as never);
    el.innerHTML = `
      <p class="muted">كل الأرقام مجهولة: عدد مرات بس، من غير أي بيانات عن الشخص.</p>
      <h3>عدد الموبايلات اللي فتحت كل ميزة</h3>${bars(C.top(s.featDevices, 20), FEATURES)}
      <h3>عدد مرات الفتح</h3>${bars(C.top(s.feat, 20), FEATURES)}
      <h3>أفعال جوه المميزات</h3>${bars(C.top(s.act, 30))}
      <h3>النسخ المستخدمة</h3>${bars(C.top(s.versions, 10))}`;
  }

  async function renderCrashes(el: HTMLElement) {
    const s = C.summarize((await loadUsage()) as never);
    el.innerHTML = `
      <p class="muted">نوع الخطأ + الملف والسطر في كود التطبيق. التفاصيل الكاملة في Play Console ← Android vitals.</p>
      <h3>عدد الموبايلات لكل عطل</h3>${bars(C.top(s.errDevices, 30))}
      <h3>عدد مرات كل عطل</h3>${bars(C.top(s.err, 30))}`;
  }

  async function renderNotify(el: HTMLElement) {
    el.innerHTML = `
      <form id="pushForm" class="form">
        <label for="pTitle">العنوان</label><input id="pTitle" maxlength="80" required>
        <label for="pBody">الرسالة</label><textarea id="pBody" maxlength="400" rows="4"></textarea>
        <button class="btn btn-green" type="submit">ابعت لكل المستخدمين</button>
      </form>
      <h3>آخر الإشعارات</h3><div id="pushList" class="muted">…</div>`;
    $('pushForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = $<HTMLInputElement>('pTitle').value.trim();
      const body = $<HTMLTextAreaElement>('pBody').value.trim();
      if (!title || !confirm(`هيوصل الإشعار ده لكل مستخدمين كاشف الدرر:\n\n${title}\n${body}\n\nتبعت؟`)) return;
      const r = await fetch('/api/athkari-push', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: 'kashef', idToken: await token(), title, body }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return toast(d.error === 'not_configured' ? 'مفتاح Firebase مش متسجّل في Vercel (KASHEF_SERVICE_ACCOUNT)' : 'الإرسال فشل: ' + (d.error || r.status), true);
      await fs('/pushes', { method: 'POST', body: JSON.stringify({ fields: toFields({ title, body, at: Date.now() }) }) }).catch(() => null);
      toast('اتبعت ✓');
      ($('pushForm') as HTMLFormElement).reset();
      loadPushes();
    });
    loadPushes();
  }

  async function loadPushes() {
    const r = await fs('/pushes?pageSize=50').catch(() => null);
    const list = ((r?.documents || []) as { name: string; fields?: Record<string, Json> }[]).map(fromDoc)
      .sort((a, b) => (b.at as number) - (a.at as number)).slice(0, 20);
    $('pushList').innerHTML = list.length ? list.map((p) => `<div class="item"><b>${esc(p.title)}</b><p>${esc(p.body)}</p>
      <small>${new Date(p.at as number).toLocaleString('ar-EG')}</small></div>`).join('') : 'لسه مابعتّش إشعارات.';
  }

  async function renderUpdate(el: HTMLElement) {
    const s = (await getDoc('settings/app')) || ({} as Json);
    el.innerHTML = `
      <div class="note">التحديث <b>اختياري دايمًا</b>: المستخدم بيشوف الرسالة مرة واحدة ومعاها زرار «بعدين»، والتطبيق عمره ما يقف.</div>
      <form id="updForm" class="form">
        <label for="uBuild">رقم البناء الجديد (من GitHub Releases، الرقم بعد b)</label>
        <input id="uBuild" type="number" min="0" value="${esc(s.latestBuild ?? 0)}" dir="ltr">
        <label for="uAr">الرسالة بالعربي (اختياري)</label><textarea id="uAr" rows="3" maxlength="300">${esc(s.updateMessageAr)}</textarea>
        <label for="uEn">الرسالة بالإنجليزي (اختياري)</label><textarea id="uEn" rows="3" maxlength="300" dir="ltr">${esc(s.updateMessageEn)}</textarea>
        <button class="btn btn-green" type="submit">حفظ</button>
        <p class="muted">0 = مفيش رسالة تحديث.</p>
      </form>`;
    $('updForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await patchDoc('settings/app', {
        latestBuild: Math.max(0, Math.floor(+$<HTMLInputElement>('uBuild').value || 0)),
        updateMessageAr: $<HTMLTextAreaElement>('uAr').value.trim(),
        updateMessageEn: $<HTMLTextAreaElement>('uEn').value.trim(),
      });
      toast('اتحفظ ✓');
    });
  }

  async function renderTasbeeh(el: HTMLElement) {
    const tb = (await getDoc('tasbeeh/global')) || ({} as Json);
    const by = (tb.by || {}) as Record<string, number>;
    const total = (tb.total as number) || 0;
    const goal = (tb.goal as number) || 1000000;
    el.innerHTML = `
      <div class="stats">
        ${card('الإجمالي', C.fmt(total))}
        ${card('الهدف', C.fmt(goal), `اتختم ${C.fmt(Math.floor(total / goal))} مرة`)}
        ${card('التقدّم في الدورة الحالية', ((total % goal) / goal * 100).toFixed(1) + '%')}
      </div>
      <h3>كل ذكر</h3>${bars(C.top(by, 20), DHIKR)}
      <form id="goalForm" class="form inline">
        <label for="gVal">هدف الدورة</label><input id="gVal" type="number" min="1000" step="1000" value="${goal}" dir="ltr">
        <button class="btn btn-green" type="submit">حفظ الهدف</button>
      </form>`;
    $('goalForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const g = Math.floor(+$<HTMLInputElement>('gVal').value || 0);
      if (g < 1000) return toast('الهدف لازم يبقى 1,000 أو أكتر', true);
      await patchDoc('tasbeeh/global', { goal: g });
      toast('اتحفظ ✓');
      await renderTasbeeh(el);
      applyWidths(el);
    });
  }

  async function renderRadio(el: HTMLElement) {
    const s = (await getDoc('settings/app')) || ({} as Json);
    let stations = (Array.isArray(s.stations) ? s.stations : []) as { id: string; ar: string; en: string; url: string }[];
    if (!stations.length) stations = [{ id: 'cairo', ar: 'إذاعة القرآن الكريم من القاهرة', en: 'Quran Radio Cairo', url: 'https://stream.radiojar.com/8s5u5tpdtwzuv' }];
    const draw = () => {
      el.innerHTML = `
        <p class="muted">الإذاعات اللي بتظهر في التطبيق بالترتيب. الرابط لازم يبدأ بـ https://. لو القائمة فاضية التطبيق بيعرض إذاعة القاهرة.</p>
        <div id="stList">${stations.map((st, i) => `
          <div class="item st" data-i="${i}">
            <input class="sAr" value="${esc(st.ar)}" placeholder="الاسم بالعربي" aria-label="الاسم بالعربي">
            <input class="sEn" value="${esc(st.en)}" placeholder="English name" dir="ltr" aria-label="English name">
            <input class="sUrl" value="${esc(st.url)}" placeholder="https://…" dir="ltr" aria-label="رابط البث">
            <div class="row"><button type="button" class="btn up">⬆️</button><button type="button" class="btn del">🗑️ حذف</button></div>
          </div>`).join('')}</div>
        <div class="row"><button type="button" class="btn" id="stAdd">➕ إذاعة جديدة</button>
        <button type="button" class="btn btn-green" id="stSave">حفظ</button></div>`;
      const read = () => {
        el.querySelectorAll<HTMLElement>('.st').forEach((row) => {
          const i = +row.dataset.i!;
          stations[i] = { id: stations[i].id || 'st' + Date.now() + i,
            ar: (row.querySelector('.sAr') as HTMLInputElement).value.trim(),
            en: (row.querySelector('.sEn') as HTMLInputElement).value.trim(),
            url: (row.querySelector('.sUrl') as HTMLInputElement).value.trim() };
        });
      };
      el.querySelectorAll<HTMLElement>('.st').forEach((row) => {
        const i = +row.dataset.i!;
        row.querySelector('.del')!.addEventListener('click', () => { read(); stations.splice(i, 1); draw(); });
        row.querySelector('.up')!.addEventListener('click', () => { read(); if (i > 0) [stations[i - 1], stations[i]] = [stations[i], stations[i - 1]]; draw(); });
      });
      $('stAdd').addEventListener('click', () => { read(); stations.push({ id: 'st' + Date.now(), ar: '', en: '', url: '' }); draw(); });
      $('stSave').addEventListener('click', async () => {
        read();
        const bad = stations.find((st) => !st.ar || !C.validStreamUrl(st.url));
        if (bad) return toast('كل إذاعة محتاجة اسم ورابط يبدأ بـ https://', true);
        await patchDoc('settings/app', { stations });
        toast('اتحفظ ✓');
      });
    };
    draw();
  }

  async function renderPlay(el: HTMLElement) {
    el.innerHTML = '<p class="muted">بيحمّل أرقام جوجل بلاي…</p>';
    const r = await fetch('/api/athkari-play-stats', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app: 'kashef', idToken: await token() }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      el.innerHTML = `<div class="note">${d.error === 'no_access'
        ? `حساب الخدمة <code dir="ltr">${esc(d.account)}</code> محتاج صلاحية «View app information and download bulk reports» في Play Console ← Users and permissions.`
        : d.error === 'not_configured' ? 'مفتاح Firebase مش متسجّل في Vercel (KASHEF_SERVICE_ACCOUNT).'
          : 'معرفناش نجيب الأرقام دلوقتي. لو التطبيق لسه مانزلش على جوجل بلاي ده طبيعي.'}</div>`;
      return;
    }
    const t = d.totals || {};
    const days = (d.days || []) as { date: string; installs: number | null }[];
    el.innerHTML = `
      <div class="stats">
        ${card('إجمالي المستخدمين', C.fmt(t.totalUsers))}
        ${card('الأجهزة النشطة', C.fmt(t.active))}
        ${card('التقييم', t.rating ? (+t.rating).toFixed(2) + ' ⭐' : '—')}
        ${card('تثبيت آخر 7 أيام', C.fmt(t.installs7), `28 يوم: ${C.fmt(t.installs28)}`)}
        ${card('أعطال آخر 7 أيام', C.fmt(t.crashes7), `ANR: ${C.fmt(t.anrs7)}`)}
      </div>
      <p class="muted">آخر تقرير: ${esc(t.lastDate || '—')} (جوجل بتنزّل التقارير متأخر يوم أو اتنين)</p>
      <h3>التثبيت اليومي</h3>${bars(days.slice(-30).reverse().map((x) => [x.date, x.installs ?? 0] as [string, number]))}`;
  }

  // ───────── المحتوى: الأذكار وحصن المسلم والأربعون النووية ─────────
  // اللوحة بتحفظ الملف كله في content/<file> (حقل data = نفس شكل assets/data/<file>.json في التطبيق)،
  // وبتكتب وقت الحفظ في settings/app.contentVersions. التطبيق بيجيب الملف لما الرقم يتغير
  // (lib/content/content_remote.dart). رقم 0 = التطبيق يرجع للنسخة اللي جواه.
  const BOOKS: [string, string][] = [['adhkar', '☀️ أذكار الصباح والمساء'], ['hisn', '🛡️ حصن المسلم'], ['nawawi', '📚 الأربعون النووية']];
  const RAW = 'https://raw.githubusercontent.com/waledoweida/kashef-aldurar';
  interface ContentState {
    file: string; book: EditableBook; saved: string; origin: 'panel' | 'app'; savedAt: number;
    sec: number; editing: string | null; query: string; secQuery: string; readErr: string;
  }
  // للبحث: من غير تشكيل، وأشكال الألف والياء والتاء المربوطة واحدة (زي normalizeArabic في التطبيق)
  const plain = (t: string) => t.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
  let cs: ContentState | null = null;
  const dirty = () => !!cs && JSON.stringify(C.fileFromBook(cs.book)) !== cs.saved;
  window.addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

  /** النسخة اللي جوه التطبيق: من main الأول، ولو لسه فاضية هناك من dev */
  async function appCopy(file: string): Promise<Json | null> {
    for (const branch of ['main', 'dev']) {
      try {
        const r = await fetch(`${RAW}/${branch}/assets/data/${file}.json`, { cache: 'no-store' });
        if (!r.ok) continue;
        const j = (await r.json()) as Json;
        if (C.contentProblems(C.bookFromFile(file, j)).length === 0) return j;
      } catch { /* نجرب الفرع اللي بعده */ }
    }
    return null;
  }

  async function loadBook(file: string) {
    let d: (Json & { id: string }) | null = null;
    let readErr = '';
    try { d = await getDoc('content/' + file); } catch (e) { readErr = (e as Error).message; }
    let json: Json | null = null;
    let origin: 'panel' | 'app' = 'app';
    if (d && typeof d.data === 'string') {
      try { json = JSON.parse(d.data as string) as Json; origin = 'panel'; } catch { json = null; }
    }
    if (!json) json = await appCopy(file);
    const book = C.bookFromFile(file, json);
    cs = { file, book, saved: JSON.stringify(C.fileFromBook(book)), origin,
      savedAt: origin === 'panel' ? Number(d!.v) || 0 : 0,
      sec: 0, editing: null, query: '', secQuery: '', readErr };
  }

  async function publishVersion(file: string, v: number) {
    const s = (await getDoc('settings/app')) || ({} as Json);
    const old = (s.contentVersions || {}) as Record<string, number>;
    const versions: Record<string, number> = {};
    for (const f of C.CONTENT_FILES) versions[f] = Number(old[f]) || 0;
    versions[file] = v;
    await patchDoc('settings/app', { contentVersions: versions });
  }

  async function renderContent(el: HTMLElement) {
    if (!cs) await loadBook('adhkar');
    drawContent(el);
  }

  function itemForm(it: ContentItemJ, isNew: boolean) {
    const f = (k: string, label: string, v: string, rows = 2, hint = '') => `
      <label>${label}${hint ? ` <span class="hint">${hint}</span>` : ''}
        <textarea data-k="${k}" rows="${rows}">${esc(v)}</textarea></label>`;
    return `<form class="itemForm" data-id="${esc(it.id)}">
      ${f('text', 'النص', it.text, 5, 'انقله بالحرف والتشكيل من مصدر موثوق')}
      <div class="grid2">
        <label>عدد التكرار <input data-k="count" type="number" min="1" max="10000" value="${it.count || 1}" dir="ltr"></label>
        <label>عنوان <span class="hint">اختياري</span><input data-k="title" value="${esc(it.title || '')}"></label>
      </div>
      ${f('source', 'التخريج', it.source || '', 2, 'زي «رواه مسلم»')}
      ${f('virtue', 'الفضل', it.virtue || '', 2, 'اختياري')}
      ${f('explanation', 'الشرح', it.explanation || '', 2, 'اختياري')}
      <div class="row"><button type="submit" class="btn btn-green small">${isNew ? '➕ إضافة' : '✓ تم'}</button>
        <button type="button" class="btn small cancel">إلغاء</button></div>
    </form>`;
  }

  function drawContent(el: HTMLElement) {
    const s = cs!;
    const book = s.book;
    s.sec = Math.max(0, Math.min(s.sec, book.sections.length - 1));
    const sec = book.sections[s.sec];
    const q = plain(s.query);
    const sq = plain(s.secQuery);
    const changed = dirty();
    const when = s.savedAt ? new Date(s.savedAt).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const secList = book.sections.map((x, i) => ({ x, i })).filter(({ x }) => !sq || plain(x.title).includes(sq));
    const items = sec ? sec.items.map((it, i) => ({ it, i })).filter(({ it }) => !q || plain(`${it.title || ''} ${it.text} ${it.source || ''}`).includes(q)) : [];
    const other = book.fixed && sec ? book.sections.find((x) => x !== sec) : null;

    el.innerHTML = `
      <div class="seg" role="tablist">${BOOKS.map(([f, name]) => `
        <button type="button" role="tab" class="${f === s.file ? 'on' : ''}" data-book="${f}" aria-selected="${f === s.file}">${name}</button>`).join('')}</div>
      <div class="note ${s.origin === 'panel' ? '' : 'soft'}">${s.origin === 'panel'
        ? `التطبيق بيعرض النسخة المعدّلة من اللوحة. آخر حفظ: ${esc(when)}.`
        : 'دي نفس النسخة اللي جوه التطبيق. أول ما تحفظ تعديل، الموبايلات هتاخده أول ما تفتح التطبيق وفيها نت.'}</div>
      ${s.readErr ? `<div class="note bad">اللوحة مش قادرة تقرا تعديلات المحتوى من Firestore (${esc(s.readErr)}). غالبًا قواعد Firestore الجديدة لسه ما اتنشرتش: انسخ ملف firestore.rules من مستودع التطبيق في Firebase Console ← Firestore ← Rules واضغط Publish.</div>` : ''}

      <div class="cgrid${book.fixed ? ' fixed' : ''}">
        <div class="secs">
          ${book.fixed ? '' : `<input class="search" id="secQ" placeholder="🔎 دوّر في الأبواب" value="${esc(s.secQuery)}">`}
          <ol class="seclist">${secList.map(({ x, i }) => `
            <li class="${i === s.sec ? 'on' : ''}" data-sec="${i}" ${book.fixed ? '' : 'draggable="true"'}>
              <button type="button" class="pick" data-sec="${i}">${esc(x.title || 'باب من غير اسم')}<small>${x.items.length}</small></button>
            </li>`).join('')}</ol>
          ${book.fixed ? '' : '<button type="button" class="btn small wide" id="secAdd">➕ باب جديد</button>'}
        </div>

        <div class="items">
          ${sec ? `
          <div class="sechead">
            ${book.fixed ? `<h3>${esc(sec.title)}</h3>` : `<input id="secTitle" class="sectitle" value="${esc(sec.title)}" aria-label="اسم الباب" placeholder="اسم الباب">
            <div class="row tight">
              <button type="button" class="btn small" id="secUp" ${s.sec === 0 ? 'disabled' : ''} aria-label="الباب لفوق">⬆️</button>
              <button type="button" class="btn small" id="secDown" ${s.sec === book.sections.length - 1 ? 'disabled' : ''} aria-label="الباب لتحت">⬇️</button>
              <button type="button" class="btn small danger" id="secDel">🗑️ حذف الباب</button></div>`}
          </div>
          <input class="search" id="itemQ" placeholder="🔎 دوّر في الأذكار" value="${esc(s.query)}">
          <ol class="ilist">${items.map(({ it, i }) => s.editing === it.id ? `<li class="ic editing">${itemForm(it, false)}</li>` : `
            <li class="ic" data-i="${i}" ${q ? '' : 'draggable="true"'}>
              <span class="handle" aria-hidden="true" title="اسحب لإعادة الترتيب">⋮⋮</span>
              <span class="num">${i + 1}</span>
              <div class="body">
                ${it.title ? `<b>${esc(it.title)}</b>` : ''}
                <p>${esc(it.text.length > 220 ? it.text.slice(0, 220) + '…' : it.text)}</p>
                <div class="meta">${(it.count || 1) > 1 ? `<span class="badge">× ${it.count}</span>` : ''}
                  ${it.source ? `<small>${esc(it.source.length > 90 ? it.source.slice(0, 90) + '…' : it.source)}</small>` : '<small class="warn">من غير تخريج</small>'}</div>
              </div>
              <div class="acts">
                <button type="button" class="btn small edit" data-i="${i}">✏️ تعديل</button>
                <button type="button" class="btn small up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="لفوق">⬆️</button>
                <button type="button" class="btn small down" data-i="${i}" ${i === sec.items.length - 1 ? 'disabled' : ''} aria-label="لتحت">⬇️</button>
                ${other ? `<button type="button" class="btn small copy" data-i="${i}">نسخ لـ${esc(other.title.replace(/^\S+\s/, ''))}</button>` : ''}
                <button type="button" class="btn small danger del" data-i="${i}">🗑️</button>
              </div>
            </li>`).join('')}
            ${s.editing === '__new' ? `<li class="ic editing">${itemForm({ id: '__new', text: '' }, true)}</li>` : ''}
          </ol>
          ${q && !items.length ? '<p class="muted">مفيش نتايج.</p>' : ''}
          ${s.editing === '__new' ? '' : '<button type="button" class="btn wide" id="itemAdd">➕ ذكر جديد في الباب ده</button>'}` : '<p class="muted">الكتاب فاضي. ابدأ بباب جديد.</p>'}
        </div>
      </div>

      <div class="savebar${changed ? ' on' : ''}">
        <span>${changed ? '● عندك تعديلات لسه ماتحفظتش' : 'كل التعديلات محفوظة'}</span>
        <div class="row tight">
          ${s.origin === 'panel' ? '<button type="button" class="btn small ghost" id="cReset">↩️ رجّع نسخة التطبيق</button>' : ''}
          <button type="button" class="btn small" id="cUndo" ${changed ? '' : 'disabled'}>تراجع</button>
          <button type="button" class="btn btn-green" id="cSave" ${changed ? '' : 'disabled'}>💾 حفظ ونشر للتطبيق</button>
        </div>
      </div>`;

    const redraw = () => drawContent(el);
    /** بيحدّث شريط الحفظ من غير ما يرسم الصفحة كلها (عشان الكتابة في خانة ماتقطعش) */
    const markBar = () => {
      const on = dirty();
      el.querySelector('.savebar')?.classList.toggle('on', on);
      const label = el.querySelector('.savebar > span');
      if (label) label.textContent = on ? '● عندك تعديلات لسه ماتحفظتش' : 'كل التعديلات محفوظة';
      ($('cSave') as HTMLButtonElement).disabled = !on;
      ($('cUndo') as HTMLButtonElement).disabled = !on;
    };
    const setItems = (list: ContentItemJ[]) => { sec.items = list; redraw(); };

    el.querySelectorAll<HTMLButtonElement>('[data-book]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.book === s.file) return;
      if (dirty() && !confirm('عندك تعديلات ماتحفظتش في الكتاب ده. تسيبها؟')) return;
      el.innerHTML = '<p class="muted">بيحمّل…</p>';
      try { await loadBook(b.dataset.book!); } catch (e) { toast((e as Error).message, true); }
      redraw();
    }));
    el.querySelectorAll<HTMLButtonElement>('.pick').forEach((b) => b.addEventListener('click', () => {
      s.sec = +b.dataset.sec!; s.editing = null; s.query = ''; redraw();
    }));

    // السحب لإعادة الترتيب (الأذكار جوه الباب، والأبواب في القايمة)
    const dragSort = (selector: string, attr: string, apply: (from: number, to: number) => void) => {
      let from = -1;
      el.querySelectorAll<HTMLElement>(selector).forEach((row) => {
        row.addEventListener('dragstart', (e) => { from = +row.getAttribute(attr)!; row.classList.add('dragging'); e.dataTransfer?.setData('text/plain', String(from)); });
        row.addEventListener('dragend', () => row.classList.remove('dragging'));
        row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('over'); });
        row.addEventListener('dragleave', () => row.classList.remove('over'));
        row.addEventListener('drop', (e) => { e.preventDefault(); const to = +row.getAttribute(attr)!; if (from >= 0 && from !== to) apply(from, to); });
      });
    };
    if (!book.fixed) dragSort('.seclist li[draggable]', 'data-sec', (a, b) => {
      const cur = book.sections[s.sec];
      book.sections = C.move(book.sections, a, b);
      s.sec = book.sections.indexOf(cur);
      redraw();
    });
    if (!sec) {
      $('secAdd')?.addEventListener('click', addSection);
    } else {
      dragSort('.ilist li[draggable]', 'data-i', (a, b) => setItems(C.move(sec.items, a, b)));
      el.querySelectorAll<HTMLButtonElement>('.up').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.i!; setItems(C.move(sec.items, i, i - 1)); }));
      el.querySelectorAll<HTMLButtonElement>('.down').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.i!; setItems(C.move(sec.items, i, i + 1)); }));
      el.querySelectorAll<HTMLButtonElement>('.edit').forEach((b) => b.addEventListener('click', () => { s.editing = sec.items[+b.dataset.i!].id; redraw(); }));
      el.querySelectorAll<HTMLButtonElement>('.del').forEach((b) => b.addEventListener('click', () => {
        const it = sec.items[+b.dataset.i!];
        if (!confirm(`تحذف الذكر رقم ${+b.dataset.i! + 1}؟\n\n${it.text.slice(0, 120)}`)) return;
        setItems(sec.items.filter((x) => x !== it));
      }));
      el.querySelectorAll<HTMLButtonElement>('.copy').forEach((b) => b.addEventListener('click', () => {
        const it = sec.items[+b.dataset.i!];
        const taken = book.sections.flatMap((x) => x.items.map((y) => y.id));
        other!.items.push({ ...it, id: C.newId('', taken) });
        toast(`اتنسخ لآخر ${other!.title}`);
        redraw();
      }));
      $('itemAdd')?.addEventListener('click', () => { s.editing = '__new'; s.query = ''; redraw(); el.querySelector<HTMLTextAreaElement>('.itemForm textarea')?.focus(); });
      el.querySelectorAll<HTMLFormElement>('.itemForm').forEach((form) => {
        form.querySelector('.cancel')!.addEventListener('click', () => { s.editing = null; redraw(); });
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const raw: Record<string, unknown> = {};
          form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-k]').forEach((x) => { raw[x.dataset.k!] = x.value; });
          if (!String(raw.text).trim()) return toast('اكتب نص الذكر', true);
          const id = form.dataset.id!;
          if (id === '__new') {
            const taken = book.sections.flatMap((x) => x.items.map((y) => y.id));
            sec.items.push(C.cleanItem({ ...raw, id: C.newId(book.fixed ? '' : sec.id + '.', taken) }, ''));
          } else {
            const i = sec.items.findIndex((x) => x.id === id);
            sec.items[i] = C.cleanItem({ ...raw, id }, id);
          }
          s.editing = null;
          redraw();
        });
      });
      if (!book.fixed) {
        const t = $<HTMLInputElement>('secTitle');
        t.addEventListener('input', () => {
          sec.title = t.value;
          const label = el.querySelector('.seclist li.on .pick');
          if (label?.firstChild) label.firstChild.textContent = t.value || 'باب من غير اسم';
          markBar();
        });
        $('secUp').addEventListener('click', () => { book.sections = C.move(book.sections, s.sec, s.sec - 1); s.sec--; redraw(); });
        $('secDown').addEventListener('click', () => { book.sections = C.move(book.sections, s.sec, s.sec + 1); s.sec++; redraw(); });
        $('secDel').addEventListener('click', () => {
          if (!confirm(`تحذف باب «${sec.title}» بكل أذكاره (${sec.items.length})؟`)) return;
          book.sections.splice(s.sec, 1); redraw();
        });
        $('secAdd').addEventListener('click', addSection);
      }
    }
    function addSection() {
      const title = (prompt('اسم الباب الجديد') || '').trim();
      if (!title) return;
      book.sections.push({ id: C.newId('s', book.sections.map((x) => x.id)), title, items: [] });
      s.sec = book.sections.length - 1; s.secQuery = '';
      redraw();
    }
    const search = (id: string, key: 'query' | 'secQuery') => {
      const box = document.getElementById(id) as HTMLInputElement | null;
      box?.addEventListener('input', () => {
        s[key] = box.value; const pos = box.selectionStart; redraw();
        const again = document.getElementById(id) as HTMLInputElement | null;
        again?.focus(); again?.setSelectionRange(pos, pos);
      });
    };
    search('itemQ', 'query');
    search('secQ', 'secQuery');

    $('cUndo').addEventListener('click', () => {
      if (!confirm('ترجع لآخر نسخة محفوظة وتلغي تعديلاتك؟')) return;
      s.book = C.bookFromFile(s.file, JSON.parse(s.saved)); s.editing = null; redraw();
    });
    $('cSave').addEventListener('click', async () => {
      if (s.editing) return toast('خلّص الذكر اللي بتعدّله الأول (تم أو إلغاء)', true);
      const problems = C.contentProblems(book);
      if (problems.length) return toast(problems.slice(0, 2).join(' · '), true);
      const data = JSON.stringify(C.fileFromBook(book));
      const v = Date.now();
      const btn = $<HTMLButtonElement>('cSave'); btn.disabled = true; btn.textContent = 'بيحفظ…';
      try {
        await fs(`/content/${s.file}`, { method: 'PATCH', body: JSON.stringify({ fields: toFields({ data, v }) }) });
        await publishVersion(s.file, v);
        Object.assign(s, { saved: data, origin: 'panel', savedAt: v, readErr: '' });
        toast('اتحفظ ✓ والتطبيق هياخده أول ما يتفتح');
      } catch (e) {
        toast('ماتحفظش: ' + (e as Error).message, true);
      }
      redraw();
    });
    $('cReset')?.addEventListener('click', async () => {
      if (!confirm('ترجّع التطبيق للنسخة اللي جواه وتمسح كل تعديلات اللوحة على الكتاب ده؟')) return;
      try {
        await fs(`/content/${s.file}`, { method: 'DELETE' });
        await publishVersion(s.file, 0);
        await loadBook(s.file);
        toast('رجعت نسخة التطبيق ✓');
      } catch (e) {
        toast((e as Error).message, true);
      }
      redraw();
    });
  }

  const RENDER: Record<string, (el: HTMLElement) => Promise<void>> = {
    overview: renderOverview, usage: renderUsage, crashes: renderCrashes, notify: renderNotify,
    update: renderUpdate, tasbeeh: renderTasbeeh, radio: renderRadio, play: renderPlay, content: renderContent,
  };
  let current = 'overview';

  async function show(tab: string) {
    if (current === 'content' && tab !== 'content' && dirty() && !confirm('عندك تعديلات في المحتوى ماتحفظتش. تسيبها؟')) return;
    if (tab !== 'content') cs = null;
    current = RENDER[tab] ? tab : 'overview';
    document.querySelectorAll<HTMLButtonElement>('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === current));
    $('title').textContent = TITLES[current];
    $('periodBox').hidden = !['overview', 'usage', 'crashes'].includes(current);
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
    $('who').textContent = session?.email || store.get('kashef_email') || '';
    show(current);
  }

  async function start() {
    if (!KASHEF_FIREBASE.projectId || !KASHEF_FIREBASE.apiKey) {
      $('setupView').hidden = false;
      return;
    }
    CFG = { ...KASHEF_FIREBASE };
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
    $('logout').addEventListener('click', () => { session = null; store.set('kashef_refresh', null); showLogin(); });
    $('refreshBtn').addEventListener('click', async () => {
      if (current === 'content') { if (dirty() && !confirm('عندك تعديلات ماتحفظتش. تسيبها؟')) return; cs = null; }
      cache = null; show(current);
    });
    $<HTMLSelectElement>('period').addEventListener('change', (e) => {
      period = +(e.target as HTMLSelectElement).value || 7;
      cache = null;
      show(current);
    });
    if (await refresh()) showApp(); else showLogin();
  }

  start();
})();
