/* لوحة تحكم أسطورة الملاعب — بتكلم مشروع Firebase بتاع اللعبة (Auth + Firestore) عن طريق REST.
   اللعبة (نسخة Unity) بتقرا config/game (الحقل json) أول ما تفتح وبتحفظه للأوفلاين.
   النشر بيكتب config/game ونسخة في configHistory. قواعد Firestore بتسمح بالكتابة لإيميل الأدمن بس. */
(function () {
  'use strict';
  const DEF = JSON.parse(JSON.stringify(window.OSTORA_DEF));
  const PROJECT = window.OSTORA_PROJECT;
  const LS_DRAFT = 'ostora_admin_draft', LS_KEY = 'ostora_admin_webkey', LS_RT = 'ostora_admin_refresh', LS_EMAIL = 'ostora_admin_email', LS_EST = 'ostora_admin_est';
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const h = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s, r) => (r || document).querySelector(s);
  const ls = {
    get(k, d) { try { const t = localStorage.getItem(k); return t == null ? d : JSON.parse(t); } catch (e) { return d; } },
    set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* تصفح خاص */ } },
  };
  function toast(t, bad) { const d = document.createElement('div'); d.className = 'toast' + (bad ? ' bad' : ''); d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 3200); }
  function fill(o, def) { for (const k in def) { if (o[k] === undefined) o[k] = clone(def[k]); else if (def[k] && typeof def[k] === 'object' && !Array.isArray(def[k]) && o[k] && typeof o[k] === 'object') fill(o[k], def[k]); } return o; }

  // ───────── الدخول (Firebase Auth بالإيميل والباسورد) ─────────
  let apiKey = ls.get(LS_KEY, '');
  let session = null; // {idToken, refreshToken, exp, email, verified}
  const AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts:';
  const ERR = {
    EMAIL_NOT_FOUND: 'الإيميل ده مالوش حساب لسه', INVALID_PASSWORD: 'الباسورد غلط', INVALID_LOGIN_CREDENTIALS: 'الإيميل أو الباسورد غلط',
    USER_DISABLED: 'الحساب ده متوقف', TOO_MANY_ATTEMPTS_TRY_LATER: 'محاولات كتير، استنى شوية وجرّب', EMAIL_EXISTS: 'الإيميل ده عليه حساب بالفعل',
    WEAK_PASSWORD: 'الباسورد ضعيف، خليه 8 حروف أو أكتر', INVALID_EMAIL: 'الإيميل مكتوب غلط', 'API key not valid. Please pass a valid API key.': 'مفتاح الويب غلط، راجعه من شاشة الربط',
    PERMISSION_DENIED: 'الإيميل ده مش هو إيميل الأدمن في قواعد Firestore، أو لسه متأكدش',
  };
  const msg = (e) => { const m = String(e && e.message || e || ''); const k = m.split(' : ')[0].trim(); return ERR[k] || ERR[m] || m; };

  async function authCall(method, body) {
    const r = await fetch(AUTH + method + '?key=' + encodeURIComponent(apiKey), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((d.error && d.error.message) || 'auth failed');
    return d;
  }
  async function lookup() {
    const d = await authCall('lookup', { idToken: session.idToken });
    const u = (d.users || [])[0] || {};
    session.verified = !!u.emailVerified;
  }
  function keep(d) {
    session = { idToken: d.idToken || d.id_token, refreshToken: d.refreshToken || d.refresh_token, exp: Date.now() + ((+(d.expiresIn || d.expires_in) || 3600) - 60) * 1000, email: d.email || ls.get(LS_EMAIL, ''), verified: session ? session.verified : false };
    ls.set(LS_RT, session.refreshToken); ls.set(LS_EMAIL, session.email);
  }
  async function signIn(email, password) { keep(await authCall('signInWithPassword', { email, password, returnSecureToken: true })); await lookup(); }
  async function signUp(email, password) { keep(await authCall('signUp', { email, password, returnSecureToken: true })); await authCall('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: session.idToken }); await lookup(); }
  async function refresh() {
    const rt = (session && session.refreshToken) || ls.get(LS_RT, '');
    if (!rt || !apiKey) return false;
    const r = await fetch('https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(apiKey), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(rt) });
    if (!r.ok) { ls.set(LS_RT, null); return false; }
    keep(await r.json());
    try { await lookup(); } catch (e) { /* مش مهم */ }
    return true;
  }
  async function token() {
    if (!session || Date.now() > session.exp) { if (!(await refresh())) { showLogin(); throw new Error('انتهت الجلسة، ادخل تاني'); } }
    return session.idToken;
  }
  function logout() { session = null; ls.set(LS_RT, null); showLogin(); }

  // ───────── Firestore REST ─────────
  const DOCS = () => 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
  function enc(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
    if (typeof v === 'object') return { mapValue: { fields: fields(v) } };
    return { stringValue: String(v) };
  }
  const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));
  function dec(f) {
    if (!f) return null;
    if (f.integerValue !== undefined) return +f.integerValue;
    if (f.doubleValue !== undefined) return f.doubleValue;
    if (f.booleanValue !== undefined) return f.booleanValue;
    if (f.timestampValue !== undefined) return Date.parse(f.timestampValue);
    if (f.mapValue !== undefined) return Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, dec(v)]));
    if (f.arrayValue !== undefined) return (f.arrayValue.values || []).map(dec);
    if (f.nullValue !== undefined) return null;
    return f.stringValue !== undefined ? f.stringValue : '';
  }
  const docObj = (d) => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, dec(v)]));
  async function fsFetch(url, opt, auth) {
    opt = opt || {};
    opt.headers = Object.assign({ 'Content-Type': 'application/json' }, opt.headers || {});
    if (auth) opt.headers.Authorization = 'Bearer ' + (await token());
    const sep = url.includes('?') ? '&' : '?';
    const r = await fetch(url + (apiKey ? sep + 'key=' + encodeURIComponent(apiKey) : ''), opt);
    const d = await r.json().catch(() => ({}));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error((d.error && (d.error.status === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : d.error.message)) || ('HTTP ' + r.status));
    return d;
  }
  async function runQuery(sq, auth) { return (await fsFetch(DOCS() + ':runQuery', { method: 'POST', body: JSON.stringify({ structuredQuery: sq }) }, auth)) || []; }

  // ───────── الإعدادات: المنشورة على السيرفر والمسودة ─────────
  let server = null;     // {json, updatedAt, by}
  let published = fill({}, DEF);
  let cfg = clone(published);
  let page = location.hash.slice(1) || 'home';

  async function loadServer() {
    const d = await fsFetch(DOCS() + '/config/game', {}, false);
    server = d ? docObj(d) : null;
    let pub = clone(DEF);
    if (server && server.json) { try { pub = JSON.parse(server.json); } catch (e) { /* ملف بايظ: نرجع للأصل */ } }
    published = fill(pub, DEF);
    const draft = ls.get(LS_DRAFT, null);
    cfg = draft && draft.base === (published.version || 1) ? fill(draft.cfg, DEF) : clone(published);
  }

  const PAGES = [
    ['home', '📊', 'نظرة عامة'], ['players', '👥', 'اللاعبين والساحة'], ['ads', '🎬', 'الإعلانات'], ['store', '🛒', 'المتجر والأسعار'], ['gold', '🪙', 'حاجات الدهب'],
    ['rewards', '🎁', 'الجوايز اليومية والمهام'], ['career', '⚽', 'توازن المسيرة'], ['events', '🎉', 'العروض والأحداث'], ['broadcast', '📢', 'رسائل وهدايا'],
    ['boards', '🏟', 'يافطات الملعب'], ['arena', '🏆', 'الساحة الأسبوعية'], ['versus', '⚔', 'العب مع صاحبك'],
    'sep', ['publish', '🚀', 'النشر والسجل'], ['setup', '🔧', 'الحساب والربط'],
  ];

  function dirty() { return JSON.stringify(cfg) !== JSON.stringify(published); }
  function touch() {
    ls.set(LS_DRAFT, dirty() ? { base: published.version || 1, cfg } : null);
    const st = $('#state');
    if (dirty()) { st.className = 'pill dirty'; st.textContent = 'فيه تغييرات لسه متنشرتش'; } else { st.className = 'pill ok'; st.textContent = 'كله منشور'; }
  }

  // ───────── عناصر الإدخال (مربوطة بمسار جوا الإعدادات) ─────────
  const get = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), cfg);
  const set = (path, v) => { const ks = path.split('.'); let o = cfg; for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null) o[ks[i]] = {}; o = o[ks[i]]; } o[ks[ks.length - 1]] = v; touch(); };
  const num = (path, label, hint, o) => `<div class="f"><label>${label}</label><input type="number" data-p="${path}" data-t="num" value="${h(get(path))}" ${o && o.min != null ? `min="${o.min}"` : ''} ${o && o.max != null ? `max="${o.max}"` : ''} step="${(o && o.step) || 1}">${hint ? `<small>${hint}</small>` : ''}</div>`;
  const txt = (path, label, hint, ltr) => `<div class="f"><label>${label}</label><input type="text" data-p="${path}" value="${h(get(path))}"${ltr ? ' dir="ltr"' : ''}>${hint ? `<small>${hint}</small>` : ''}</div>`;
  const tog = (path, label, hint) => `<div class="f"><label class="sw"><input type="checkbox" data-p="${path}" data-t="bool" data-live="1" ${get(path) !== false ? 'checked' : ''}><span></span>${label}</label>${hint ? `<small>${hint}</small>` : ''}</div>`;
  const rng = (path, label, hint, min, max, step) => `<div class="f"><label>${label}</label><div class="range"><input type="range" data-p="${path}" data-t="num" min="${min}" max="${max}" step="${step}" value="${get(path)}"><b>×${get(path)}</b></div>${hint ? `<small>${hint}</small>` : ''}</div>`;
  const warnBox = () => `<div id="warns">${warnings().map((x) => `<div class="warn">⚠ ${h(x)}</div>`).join('')}</div>`;

  function bind(root) {
    root.querySelectorAll('[data-p]').forEach((el) => {
      const ev = el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'color' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        let v;
        if (el.dataset.t === 'bool') v = el.checked;
        else if (el.dataset.t === 'num') { v = el.value === '' ? 0 : +el.value; if (el.min !== '' && v < +el.min) v = +el.min; if (el.max !== '' && v > +el.max) v = +el.max; }
        else if (el.dataset.t === 'date') v = el.value ? new Date(el.value).toISOString() : '';
        else v = el.value;
        set(el.dataset.p, v);
        if (el.type === 'range') el.nextElementSibling.textContent = '×' + v;
        if (el.dataset.live) render();
        else { const w = $('#warns'); if (w) w.innerHTML = warnings().map((x) => `<div class="warn">⚠ ${h(x)}</div>`).join(''); }
      });
    });
    root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => ACT[b.dataset.act](b)));
    // ألوان المعاينة (من غير style في الـ HTML عشان سياسة الأمان)
    root.querySelectorAll('[data-fg],[data-bg]').forEach((el) => {
      const ok = (c) => /^#[0-9a-fA-F]{3,8}$/.test(c || '');
      if (ok(el.dataset.fg)) el.style.color = el.dataset.fg;
      if (ok(el.dataset.bg)) el.style.background = el.dataset.bg;
    });
    root.querySelectorAll('img[data-src]').forEach((im) => { const u = im.dataset.src; if (/^https:\/\//.test(u)) im.src = u; else im.remove(); });
  }

  // ───────── تحذيرات ذكية ─────────
  function warnings() {
    const w = [], a = cfg.ads;
    const sumL = Object.values(a.limits || {}).reduce((x, y) => x + (+y || 0), 0);
    if (a.dailyCap < 3) w.push('حد الإعلانات اليومي قليل أوي، اللاعب اللي مش بيشتري هيلاقي حاجات أقل يكسبها');
    if (a.dailyCap > 20) w.push('أكتر من 20 إعلان في اليوم بيضايق اللاعبين وبيقلل التقييم في المتجر');
    if (sumL < a.dailyCap) w.push(`مجموع حدود الأنواع (${sumL}) أقل من الحد اليومي (${a.dailyCap})، فالحد اليومي مش هيتوصله`);
    if (a.interstitialEvery > 0 && a.interstitialEvery < 2) w.push('إعلان بين كل ماتش والتاني كتير. الألعاب الناجحة بتعمله كل 3 ماتشات أو أكتر');
    if (a.energyGain > 60) w.push('طاقة كبيرة من إعلان واحد بتقلل قيمة الدهب');
    const ids = {};
    for (const p of cfg.products) { if (!p.id) w.push('فيه منتج من غير كود'); else if (ids[p.id]) w.push('كود المنتج "' + p.id + '" متكرر'); ids[p.id] = 1; }
    for (const g of cfg.goldItems) if (!(g.cost > 0)) w.push('"' + g.name + '" سعره صفر دهب');
    const c = cfg.career;
    if (c.xpMult > 2) w.push('سرعة التطور عالية، اللاعب هيوصل لأعلى مستوى بدري والمتعة هتقل');
    if (c.energyRegen < 30) w.push('استرجاع الطاقة قليل، اللاعب المجاني هيقعد كتير على الدكة');
    for (const e of cfg.events) if (e.start && e.end && Date.parse(e.end) < Date.parse(e.start)) w.push('العرض "' + (e.name || '') + '" بيخلص قبل ما يبدأ');
    for (const b of cfg.boards || []) if (b.image && !/^https:\/\//.test(b.image)) w.push('صورة اليافطة "' + (b.text || '') + '" لازم رابطها يبدأ بـ https://');
    const gids = {};
    for (const g of cfg.gifts || []) { if ((+g.gold || 0) > 500) w.push('الهدية "' + (g.title || '') + '" فيها دهب كتير، ممكن تأثر على المبيعات'); if (gids[g.id]) w.push('كود الهدية "' + g.id + '" متكرر، اللاعبين مش هياخدوها تاني'); gids[g.id] = 1; }
    return w;
  }

  // ───────── الصفحات ─────────
  const V = {};
  const when = (base, i) => `<div class="f"><label>يبدأ</label><input type="datetime-local" data-p="${base}.${i}.start" data-t="date" data-live="1" value="${dt(get(base + '.' + i + '.start'))}"><small>فاضي = من دلوقتي</small></div>
      <div class="f"><label>يخلص</label><input type="datetime-local" data-p="${base}.${i}.end" data-t="date" data-live="1" value="${dt(get(base + '.' + i + '.end'))}"><small>فاضي = مالوش نهاية</small></div>`;
  const dt = (iso) => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const isLive = (e) => { const n = Date.now(); return e.enabled !== false && (!e.start || Date.parse(e.start) <= n) && (!e.end || Date.parse(e.end) >= n); };
  const fmt = (t) => (t ? new Date(t).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '-');

  V.home = () => {
    const ev = (cfg.events || []).filter(isLive);
    const golds = cfg.products.filter((p) => p.grant && p.grant.gold);
    const freeGoldWeek = cfg.daily.reduce((x, r) => x + (r.gold || 0), 0) + cfg.missions.reduce((x, m) => x + (m.gold || 0), 0) * 7 * 0.45;
    return `<div class="card"><h2>اللي شغال عند اللاعبين دلوقتي</h2>
        <div class="kpis">
          <div class="kpi"><small>نسخة الإعدادات المنشورة</small><b>${published.version || 1}</b></div>
          <div class="kpi"><small>آخر نشر</small><b class="sm">${server && server.updatedAt ? h(fmt(server.updatedAt)) : 'لسه'}</b></div>
          <div class="kpi"><small>عروض شغالة</small><b class="${ev.length ? 'g' : ''}">${ev.length}</b></div>
          <div class="kpi"><small>رسائل ظاهرة</small><b>${(cfg.broadcast || []).filter(isLive).length}</b></div>
          <div class="kpi"><small>هدايا متاحة</small><b>${(cfg.gifts || []).filter(isLive).length}</b></div>
        </div></div>
      <div class="kpis">
        <div class="kpi"><small>إعلانات بمكافأة في اليوم</small><b>${cfg.ads.enabled && cfg.ads.rewarded ? cfg.ads.dailyCap : 0}</b></div>
        <div class="kpi"><small>دهب مجاني تقريبي في الأسبوع</small><b class="y">${Math.round(freeGoldWeek)}</b></div>
        <div class="kpi"><small>أرخص كيس دهب</small><b>${golds.length ? h(golds.slice().sort((a, b) => parseFloat(a.price) - parseFloat(b.price))[0].price) : '-'}</b></div>
        <div class="kpi"><small>يافطات الملعب</small><b>${(cfg.boards || []).filter((b) => b.enabled !== false).length}</b></div>
      </div>
      <div class="mt">${warnings().map((x) => `<div class="warn">⚠ ${h(x)}</div>`).join('') || '<div class="good">✓ الإعدادات متوازنة</div>'}</div>
      ${estimator()}`;
  };

  function estimator() {
    const e = Object.assign({ dau: 1000, adsPerUser: 3, ecpm: 4, payPct: 1.5, arppu: 3 }, ls.get(LS_EST, {}));
    const ads = e.dau * e.adsPerUser * e.ecpm / 1000, iap = e.dau * e.payPct / 100 * e.arppu * 0.85;
    return `<div class="card"><h2>حاسبة الدخل التقريبي</h2><p class="d">أرقام تقديرية تساعدك تقارن الاختيارات. جوجل بتاخد 15% من المشتريات في أول مليون دولار في السنة.</p>
      <div class="grid">
        <div class="f"><label>لاعبين في اليوم</label><input type="number" data-est="dau" value="${e.dau}"></div>
        <div class="f"><label>إعلانات لكل لاعب في اليوم</label><input type="number" step="0.5" data-est="adsPerUser" value="${e.adsPerUser}"></div>
        <div class="f"><label>سعر الألف مشاهدة ($)</label><input type="number" step="0.5" data-est="ecpm" value="${e.ecpm}"><small>في مصر والعالم العربي غالبًا بين 1 و6 دولار</small></div>
        <div class="f"><label>نسبة اللي بيشتروا (%)</label><input type="number" step="0.1" data-est="payPct" value="${e.payPct}"></div>
        <div class="f"><label>متوسط الشراء في اليوم لكل مشتري ($)</label><input type="number" step="0.5" data-est="arppu" value="${e.arppu}"></div>
      </div>
      <div class="kpis mt"><div class="kpi"><small>من الإعلانات في اليوم</small><b class="g">$${ads.toFixed(0)}</b></div><div class="kpi"><small>من المشتريات في اليوم</small><b class="g">$${iap.toFixed(0)}</b></div><div class="kpi"><small>تقريبًا في الشهر</small><b class="y">$${((ads + iap) * 30).toFixed(0)}</b></div></div></div>`;
  }

  // اللاعبين: ترتيب الساحة العام من Firestore (pl)
  const DIVS = ['برونز', 'فضة', 'دهب', 'ماس', 'أسطورة'];
  let players = null, playersErr = '', playersCount = null;
  async function loadPlayers() {
    playersErr = '';
    try {
      const rows = await runQuery({ from: [{ collectionId: 'pl' }], orderBy: [{ field: { fieldPath: 'p' }, direction: 'DESCENDING' }], limit: 100 }, false);
      players = rows.filter((r) => r.document).map((r) => Object.assign({ id: r.document.name.split('/').pop() }, docObj(r.document)));
      try {
        const c = await fsFetch(DOCS() + ':runAggregationQuery', { method: 'POST', body: JSON.stringify({ structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: 'pl' }] }, aggregations: [{ alias: 'n', count: {} }] } }) }, false);
        playersCount = +(((c || [])[0] || {}).result || {}).aggregateFields.n.integerValue;
      } catch (e) { playersCount = null; }
    } catch (e) { playersErr = msg(e); players = []; }
    if (page === 'players') render();
  }
  V.players = () => {
    if (players == null) { loadPlayers(); return '<div class="card"><div class="skel"></div></div>'; }
    const wins = players.reduce((x, p) => x + (+p.w || 0), 0);
    return `<div class="kpis">
        <div class="kpi"><small>لاعبين في الساحة</small><b class="g">${playersCount != null && !isNaN(playersCount) ? playersCount : players.length}</b></div>
        <div class="kpi"><small>أعلى نقط</small><b class="y">${players[0] ? players[0].p : 0}</b></div>
        <div class="kpi"><small>مكسب أونلاين (أول 100)</small><b>${wins}</b></div>
      </div>
      <div class="card mt"><h2>الترتيب العام</h2><p class="d">أعلى 100 لاعب بالنقط. البيانات بتيجي من اللعبة نفسها، ومحدش يقدر يزوّد نقطه أكتر من 150 في المرة.</p>
      ${playersErr ? `<div class="warn">⚠ ${h(playersErr)}</div>` : ''}
      ${players.length ? `<div class="scroll"><table><tr><th>#</th><th>اللاعب</th><th>النادي</th><th>التقييم</th><th>الدرجة</th><th>النقط</th><th>مكسب</th><th>آخر ظهور</th></tr>
      ${players.map((p, i) => `<tr><td>${i + 1}</td><td><b>${h(p.n)}</b><small class="mu"> ${h(p.c)}</small></td><td>${h(p.cl)}</td><td>${h(p.o)}</td><td>${h(DIVS[p.dv] || '-')}</td><td><b>${h(p.p)}</b></td><td>${h(p.w)}</td><td>${h(fmt(p.u))}</td></tr>`).join('')}</table></div>` : '<p class="d">لسه مفيش لاعبين في الساحة.</p>'}
      <div class="row"><button class="btn" data-act="reloadPlayers">↻ تحديث</button></div></div>`;
  };

  V.ads = () => `<div class="card"><h2>الإعلانات</h2><p class="d">الإعلانات بمكافأة اللاعب بيختارها بنفسه عشان ياخد حاجة. الإعلان بين الماتشات بيظهر لوحده، ومش بيظهر للي اشترى إلغاء الإعلانات.</p>
      <div class="grid">${tog('ads.enabled', 'الإعلانات شغالة')}${tog('ads.rewarded', 'إعلانات بمكافأة')}${tog('ads.interstitial', 'إعلان بين الماتشات')}</div></div>
    <div class="card"><h2>AdMob</h2>
      <div class="grid">${tog('ads.test', 'وضع الاختبار', 'وهو شغال اللعبة بتعرض إعلانات جوجل التجريبية ومفيش أرباح. اقفله أول ما اللعبة تنزل على جوجل بلاي وحساب AdMob يتفعّل')}</div>
      ${get('ads.test') === false ? '<div class="warn">⚠ الإعلانات الحقيقية شغالة. ما تضغطش على إعلانات لعبتك بنفسك، لأن جوجل ممكن توقف الحساب.</div>' : ''}
      <div class="grid">${txt('ads.unitRewarded', 'وحدة الإعلان بمكافأة', '', true)}${txt('ads.unitInterstitial', 'وحدة الإعلان بين الماتشات', '', true)}</div></div>
    <div class="card"><h2>الحدود</h2><div class="grid">
      ${num('ads.dailyCap', 'أقصى عدد إعلانات بمكافأة في اليوم', 'الألعاب الناجحة بين 8 و15', { min: 0, max: 50 })}
      ${num('ads.interstitialEvery', 'إعلان بين الماتشات كل كام ماتش', '0 يعني مفيش', { min: 0, max: 20 })}
      ${num('ads.energyGain', 'الطاقة من إعلان واحد', 'من 100', { min: 5, max: 100 })}
    </div></div>
    <div class="card"><h2>كل نوع في اليوم</h2><div class="grid">
      ${num('ads.limits.energy', '⚡ طاقة', '', { min: 0, max: 20 })}${num('ads.limits.heal', '🩹 تقصير الإصابة', '', { min: 0, max: 10 })}
      ${num('ads.limits.lucky', '🎁 صندوق الحظ', '', { min: 0, max: 10 })}${num('ads.limits.double', '💵 مضاعفة مكافأة الماتش', '', { min: 0, max: 20 })}
      ${num('ads.limits.retry', '🔁 إعادة التمرين', '', { min: 0, max: 10 })}
    </div>${warnBox()}</div>`;

  V.versus = () => `<div class="card"><h2>العب مع صاحبك</h2><p class="d">ماتش بين اتنين: على نفس الموبايل، أو قريب على نفس الواي فاي، أو أونلاين بكود أوضة.</p>
      <div class="grid">${tog('versus.enabled', 'القسم ظاهر في اللعبة')}${tog('versus.online', 'الأونلاين بكود شغال')}</div></div>
    <div class="card"><h2>سيرفر الأونلاين</h2><p class="d">الأونلاين بيوصّل الموبايلين ببعض مباشرة، والسيرفر بيعرّفهم على بعض أول ما يدخلوا بالكود (Firestore بتاع اللعبة).</p>
      <div class="info">من غير سيرفر TURN، بعض شبكات الموبايل ممكن ما توصلش ببعض أونلاين. لو اللاعيبة اشتكوا، ضيف سيرفر TURN هنا.</div>
      <div class="grid">${txt('net.signalUrl', 'رابط Realtime Database (اختياري)', '', true)}${txt('net.turnUrl', 'سيرفر TURN (اختياري)', 'زي turn:turn.example.com:3478', true)}${txt('net.turnUser', 'اسم المستخدم', '', true)}${txt('net.turnPass', 'كلمة سر TURN', '', true)}</div></div>`;

  V.boards = () => `<div class="card"><h2>يافطات الملعب</h2><p class="d">شريط الإعلانات المنوّر اللي بيلف حوالين الملعب في كل ماتش. اكتب كلام أو حط رابط صورة (https، أقل من 2 ميجا، وأحسن مقاس عرضه 4 أضعاف طوله). الصورة بتتحمل مرة وتتحفظ على الموبايل، فبتظهر من الماتش اللي بعده.</p>
      <div class="grid">${rng('boardSpeed', 'سرعة حركة الشريط', '0 = واقف', 0, 3, 0.1)}</div></div>
    ${(cfg.boards || []).map((b, i) => `<div class="ev"><div class="ev-h"><label class="sw"><input type="checkbox" data-p="boards.${i}.enabled" data-t="bool" ${b.enabled !== false ? 'checked' : ''}><span></span></label>
        <input type="text" data-p="boards.${i}.text" data-live="1" value="${h(b.text || '')}" placeholder="كلام اليافطة">
        <button class="btn sm" data-act="up" data-k="boards" data-i="${i}" aria-label="لفوق">↑</button>
        <button class="btn sm danger" data-act="del" data-k="boards" data-i="${i}">حذف</button></div>
        <div class="board" data-bg="${h(b.bg || '#0b1f4d')}" data-fg="${h(b.color || '#ffffff')}">${b.image ? `<img alt="" data-src="${h(b.image)}">` : h(b.text || '')}</div>
        <div class="grid">${txt('boards.' + i + '.color', 'لون الكلام', 'زي #ffd84a', true)}${txt('boards.' + i + '.bg', 'لون الخلفية', 'فاضي = لون تلقائي', true)}${txt('boards.' + i + '.image', 'رابط صورة (اختياري)', 'لو فيه صورة بتظهر بدل الكلام', true)}</div></div>`).join('')}
    <button class="btn" data-act="add" data-k="boards">+ يافطة</button>${warnBox()}`;

  const CHALS = [['', 'بالدور كل أسبوع'], ['goals', 'أكتر أهداف'], ['dribbles', 'أكتر مراوغات'], ['wins', 'أكتر ماتشات مكسوبة'], ['assists', 'أكتر أسيستات'], ['motm', 'أفضل لاعب في الماتش'], ['keyPasses', 'أكتر تمريرات حاسمة'], ['rating8', 'ماتشات بتقييم 8+'], ['defense', 'أكتر كور مقطوعة']];
  V.arena = () => `<div class="card"><h2>الساحة الأسبوعية</h2><p class="d">ترتيب كل أسبوع في 5 درجات (برونز، فضة، دهب، ماس، أسطورة). أول 20% بيطلعوا وآخر 20% بينزلوا، وفيه تحدي أسبوع ومنافس وأصحاب بالكود.</p>
      <div class="grid">${tog('arena.enabled', 'الساحة شغالة في اللعبة')}
      <div class="f"><label>تحدي الأسبوع</label><select data-p="arena.challenge">${CHALS.map((c) => `<option value="${c[0]}" ${(get('arena.challenge') || '') === c[0] ? 'selected' : ''}>${c[1]}</option>`).join('')}</select><small>بالدور = اللعبة بتغيّره لوحدها كل أسبوع</small></div></div>
      <div class="info">عايز أسبوع نقط مضاعفة؟ من «العروض والأحداث» اعمل عرض وحط «مضاعف نقط الساحة» 2.</div></div>`;

  const GRANTS = [['gold', 'دهب'], ['money', 'فلوس']];
  V.store = () => `<div class="card"><h2>المتجر</h2><div class="grid">${tog('store.enabled', 'عروض الدهب بفلوس حقيقية ظاهرة')}</div>
      <div class="info">الأسعار الحقيقية والعملة المحلية بتتحدد في جوجل بلاي بنفس كود المنتج. السعر هنا للعرض وكاحتياطي.</div></div>
    <div class="card"><h2>المنتجات</h2><div class="scroll">
      <table><tr><th>الكود</th><th>الاسم</th><th>الوصف</th><th>السعر</th><th>دهب</th><th>فلوس</th><th>شريط</th><th>مرة واحدة</th><th></th></tr>
      ${cfg.products.map((p, i) => `<tr>
        <td><input type="text" class="w90" dir="ltr" data-p="products.${i}.id" value="${h(p.id)}"></td>
        <td><input type="text" data-p="products.${i}.name" data-live="1" value="${h(p.name)}"></td>
        <td><input type="text" data-p="products.${i}.desc" data-live="1" value="${h(p.desc)}"></td>
        <td><input type="text" class="w80" dir="ltr" data-p="products.${i}.price" data-live="1" value="${h(p.price)}"></td>
        ${GRANTS.map(([k]) => `<td><input type="number" class="w90" data-p="products.${i}.grant.${k}" data-t="num" min="0" value="${h((p.grant || {})[k] || 0)}"></td>`).join('')}
        <td><input type="text" class="w100" data-p="products.${i}.tag" data-live="1" value="${h(p.tag || '')}"></td>
        <td class="c"><label class="sw"><input type="checkbox" data-p="products.${i}.once" data-t="bool" ${p.once ? 'checked' : ''}><span></span></label></td>
        <td class="c"><button class="btn sm danger" data-act="delProduct" data-i="${i}">حذف</button></td></tr>`).join('')}
      </table></div><div class="row"><button class="btn" data-act="addProduct">+ منتج دهب</button></div>
      <p class="d mt">شكلها في اللعبة:</p>
      <div class="preview">${cfg.products.map((pr) => `<div class="sitem">${pr.tag ? `<i class="ribbon">${h(pr.tag)}</i>` : ''}<span>${pr.id === 'noads' ? '🚫' : pr.id === 'pass' ? '👑' : pr.id === 'starter' ? '🎒' : '🪙'}</span><b>${h(pr.name)}</b><small>${h(pr.desc)}</small><em>${h(pr.price)}</em></div>`).join('')}</div>
      ${warnBox()}</div>`;

  V.gold = () => `<div class="card"><h2>حاجات بتتشتري بالدهب</h2><p class="d">الدهب بيتكسب من اللعب والمهام والدخول اليومي، أو بيتشتري. خلي الأسعار معقولة عشان اللاعب المجاني يقدر يوصلها.</p>
      <div class="scroll"><table><tr><th></th><th>الاسم</th><th>الوصف</th><th>السعر بالدهب</th></tr>
      ${cfg.goldItems.map((g, i) => `<tr><td class="c big">${h(g.icon)}</td><td><input type="text" data-p="goldItems.${i}.name" value="${h(g.name)}"></td><td><input type="text" data-p="goldItems.${i}.desc" value="${h(g.desc)}"></td><td><input type="number" class="w100" data-p="goldItems.${i}.cost" data-t="num" min="0" value="${g.cost}"></td></tr>`).join('')}</table></div></div>
    <div class="card"><h2>الجزم</h2><div class="scroll"><table><tr><th>اللون</th><th>الاسم</th><th>السعر بالدهب</th></tr>
      ${cfg.boots.map((b, i) => `<tr><td class="c"><input type="color" data-p="boots.${i}.color" value="${h(b.color)}"></td><td><input type="text" data-p="boots.${i}.name" value="${h(b.name)}"></td><td><input type="number" class="w100" data-p="boots.${i}.cost" data-t="num" min="0" value="${b.cost}"></td></tr>`).join('')}</table></div></div>
    <div class="card"><h2>الاحتفالات</h2><div class="scroll"><table><tr><th>الاسم</th><th>السعر بالدهب</th></tr>
      ${cfg.celebs.map((b, i) => `<tr><td><input type="text" data-p="celebs.${i}.name" value="${h(b.name)}"></td><td><input type="number" class="w100" data-p="celebs.${i}.cost" data-t="num" min="0" value="${b.cost}"></td></tr>`).join('')}</table></div></div>`;

  V.rewards = () => `<div class="card"><h2>مكافأة الدخول اليومي</h2><p class="d">7 أيام ورا بعض، وبعدها بتبدأ من الأول.</p>
      <div class="scroll"><table><tr><th>اليوم</th><th>دهب</th><th>فلوس</th><th>طاقة كاملة</th></tr>
      ${cfg.daily.map((r, i) => `<tr><td>يوم ${i + 1}</td><td><input type="number" data-p="daily.${i}.gold" data-t="num" min="0" value="${r.gold || 0}"></td><td><input type="number" data-p="daily.${i}.money" data-t="num" min="0" value="${r.money || 0}"></td><td class="c"><label class="sw"><input type="checkbox" data-p="daily.${i}.energy" data-t="bool" ${r.energy ? 'checked' : ''}><span></span></label></td></tr>`).join('')}</table></div></div>
    <div class="card"><h2>المهام اليومية</h2><p class="d">كل يوم بيظهر للاعب 3 مهام منهم.</p>
      <div class="scroll"><table><tr><th>المهمة</th><th>العدد المطلوب</th><th>الجايزة دهب</th></tr>
      ${cfg.missions.map((m, i) => `<tr><td><input type="text" data-p="missions.${i}.text" value="${h(m.text)}"></td><td><input type="number" class="w90" data-p="missions.${i}.need" data-t="num" min="1" value="${m.need}"></td><td><input type="number" class="w90" data-p="missions.${i}.gold" data-t="num" min="0" value="${m.gold}"></td></tr>`).join('')}</table></div></div>`;

  V.career = () => `<div class="card"><h2>توازن المسيرة</h2><p class="d">1 يعني الطبيعي. التغيير بيوصل لكل اللاعبين من غير تحديث للعبة.</p>
    <div class="grid">
      ${rng('career.xpMult', 'سرعة تطور المهارات', 'أعلى = اللاعب يتطور أسرع', 0.5, 3, 0.1)}
      ${rng('career.wageMult', 'المرتبات والمكافآت', '', 0.5, 3, 0.1)}
      ${rng('career.fameMult', 'سرعة الشهرة', '', 0.5, 3, 0.1)}
      ${rng('career.offerMult', 'كتر عروض الأندية', '', 0.3, 3, 0.1)}
      ${rng('career.injuryMult', 'نسبة الإصابات', 'أقل = إصابات أقل', 0, 2, 0.1)}
      ${rng('career.coachStrictness', 'شدة المدرب', 'أعلى = بيزعل أكتر لما متنفذش تعليماته', 0.3, 2, 0.1)}
      ${num('career.energyRegen', 'الطاقة اللي بترجع كل أسبوع', 'الطبيعي 48 من 100', { min: 10, max: 100 })}
    </div>${warnBox()}
    <div class="row"><button class="btn" data-act="resetCareer">رجّع الأرقام الأصلية</button></div></div>`;

  V.events = () => `<div class="card"><h2>العروض والأحداث</h2><p class="d">مضاعفات بتشتغل لوقت محدد، زي ويك إند دهب مضاعف. اللاعبين بيشوفوا شريط العرض في الشاشة الرئيسية. المشتريات بفلوس مش بتتضاعف.</p>
      <div class="row"><b>قوالب جاهزة:</b>
        <button class="btn sm" data-act="tpl" data-k="gold">🪙 ويك إند دهب ×2</button>
        <button class="btn sm" data-act="tpl" data-k="xp">🚀 أسبوع التطور ×2</button>
        <button class="btn sm" data-act="tpl" data-k="money">💵 فلوس ×1.5</button>
        <button class="btn sm" data-act="tpl" data-k="ramadan">🌙 عرض رمضان</button>
        <button class="btn sm" data-act="tpl" data-k="arena">🏆 أسبوع الساحة ×2</button>
      </div></div>
    ${(cfg.events || []).map((e, i) => `<div class="ev ${isLive(e) ? 'live' : ''}"><div class="ev-h"><label class="sw"><input type="checkbox" data-p="events.${i}.enabled" data-t="bool" data-live="1" ${e.enabled !== false ? 'checked' : ''}><span></span></label>
        <input type="text" data-p="events.${i}.name" value="${h(e.name || '')}" placeholder="اسم العرض">
        <span class="pill ${isLive(e) ? 'ok' : ''}">${isLive(e) ? 'شغال دلوقتي' : e.enabled === false ? 'متوقف' : (e.start && Date.parse(e.start) > Date.now()) ? 'مستني ميعاده' : 'خلص'}</span>
        <button class="btn sm danger" data-act="del" data-k="events" data-i="${i}">حذف</button></div>
        <div class="grid">${txt('events.' + i + '.banner', 'كلام الشريط')}${when('events', i)}
          ${num('events.' + i + '.goldMult', 'مضاعف الدهب', '1 = عادي', { min: 1, max: 5, step: 0.5 })}
          ${num('events.' + i + '.moneyMult', 'مضاعف الفلوس', '', { min: 1, max: 5, step: 0.5 })}
          ${num('events.' + i + '.xpMult', 'مضاعف الخبرة', '', { min: 1, max: 5, step: 0.5 })}
          ${num('events.' + i + '.arenaMult', 'مضاعف نقط الساحة', '', { min: 1, max: 5, step: 0.5 })}</div></div>`).join('')}
    <button class="btn" data-act="add" data-k="events">+ عرض جديد</button>${warnBox()}`;

  V.broadcast = () => `<div class="card"><h2>رسائل لكل اللاعبين</h2><p class="d">بتظهر كشريط في الشاشة الرئيسية، زي «فيه تحديث جديد» أو «صيانة الساعة 3».</p>
      ${(cfg.broadcast || []).map((b, i) => `<div class="ev ${isLive(b) ? 'live' : ''}"><div class="ev-h"><label class="sw"><input type="checkbox" data-p="broadcast.${i}.enabled" data-t="bool" data-live="1" ${b.enabled !== false ? 'checked' : ''}><span></span></label>
        <input type="text" data-p="broadcast.${i}.text" value="${h(b.text || '')}" placeholder="نص الرسالة"><button class="btn sm danger" data-act="del" data-k="broadcast" data-i="${i}">حذف</button></div>
        <div class="grid">${when('broadcast', i)}</div></div>`).join('')}
      <button class="btn" data-act="add" data-k="broadcast">+ رسالة</button></div>
    <div class="card"><h2>هدايا لكل اللاعبين</h2><p class="d">كل لاعب بياخد الهدية مرة واحدة لما يفتح اللعبة في الوقت ده. مفيدة كتعويض بعد مشكلة أو في المناسبات.</p>
      ${(cfg.gifts || []).map((g, i) => `<div class="ev ${isLive(g) ? 'live' : ''}"><div class="ev-h"><label class="sw"><input type="checkbox" data-p="gifts.${i}.enabled" data-t="bool" data-live="1" ${g.enabled !== false ? 'checked' : ''}><span></span></label>
        <input type="text" data-p="gifts.${i}.title" value="${h(g.title || '')}" placeholder="عنوان الهدية"><button class="btn sm danger" data-act="del" data-k="gifts" data-i="${i}">حذف</button></div>
        <div class="grid">${txt('gifts.' + i + '.text', 'رسالة مع الهدية')}${num('gifts.' + i + '.gold', 'دهب', '', { min: 0 })}${num('gifts.' + i + '.money', 'فلوس', '', { min: 0 })}${tog('gifts.' + i + '.energy', 'طاقة كاملة')}${when('gifts', i)}</div></div>`).join('')}
      <button class="btn" data-act="add" data-k="gifts">+ هدية</button>${warnBox()}</div>`;

  function diffLines(a, b, path, out) {
    if (JSON.stringify(a) === JSON.stringify(b)) return out;
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) === !Array.isArray(b)) {
      const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const k of ks) diffLines(a[k], b[k], path ? path + '.' + k : k, out);
      return out;
    }
    if (a !== undefined) out.push(`<span class="r">- ${h(path)}: ${h(JSON.stringify(a))}</span>`);
    if (b !== undefined) out.push(`<span class="a">+ ${h(path)}: ${h(JSON.stringify(b))}</span>`);
    return out;
  }

  let history = null;
  async function loadHistory() {
    try {
      const rows = await runQuery({ from: [{ collectionId: 'configHistory' }], orderBy: [{ field: { fieldPath: '__name__' }, direction: 'DESCENDING' }], limit: 30 }, true);
      history = rows.filter((r) => r.document).map((r) => Object.assign({ id: decodeURIComponent(r.document.name.split('/').pop()) }, docObj(r.document)));
    } catch (e) { history = []; toast('السجل ما اتحملش: ' + msg(e), true); }
    if (page === 'publish') render();
  }
  V.publish = () => {
    const d = diffLines(published, cfg, '', []);
    if (history == null) loadHistory();
    return `<div class="card"><h2>التغييرات اللي هتتنشر</h2>
        ${d.length ? `<div class="diff">${d.join('\n')}</div>` : '<div class="good">مفيش تغييرات جديدة</div>'}
        ${warnings().map((x) => `<div class="warn">⚠ ${h(x)}</div>`).join('')}
        <div class="row"><button class="btn primary" data-act="publish" ${d.length ? '' : 'disabled'}>🚀 انشر للاعبين</button>
        <button class="btn" data-act="export">⬇ نزّل ملف الإعدادات</button><button class="btn" data-act="import">⬆ ارفع ملف إعدادات</button>
        <button class="btn danger" data-act="resetAll">رجّع كل حاجة للأصل</button></div>
        <p class="d mt">النشر بيوصل لكل اللاعبين أول ما يفتحوا اللعبة، ولو مفيش نت بيشتغلوا بآخر نسخة وصلتهم.</p></div>
      <div class="card"><h2>سجل النشر</h2>${history == null ? '<div class="skel"></div>' : history.length ? `<div class="scroll"><table class="hist"><tr><th>الوقت</th><th>نشرها</th><th>النسخة</th><th></th></tr>${history.map((x, i) => { let v = '-'; try { v = JSON.parse(x.json).version; } catch (e) { /* */ } return `<tr><td>${h(fmt(Date.parse(x.id)))}</td><td dir="ltr">${h(x.by || '')}</td><td>${h(v)}</td><td class="c"><button class="btn sm" data-act="restore" data-i="${i}">ارجع للنسخة دي</button></td></tr>`; }).join('')}</table></div>` : '<p class="d">لسه مفيش نشر</p>'}</div>`;
  };

  V.setup = () => `<div class="card"><h2>حسابك</h2>
      <p class="d">داخل باسم <b dir="ltr">${h(session && session.email)}</b>. ${session && session.verified ? '<span class="pill ok">الإيميل متأكد</span>' : '<span class="pill dirty">الإيميل لسه متأكدش</span>'}</p>
      ${session && !session.verified ? '<div class="warn">النشر محتاج إيميل متأكد. ابعت رابط التأكيد وافتحه من الإيميل، وبعدين اخرج وادخل تاني.</div><div class="row"><button class="btn" data-act="verify">ابعتلي رابط التأكيد</button></div>' : ''}
      <div class="row"><button class="btn danger" data-act="logout">خروج</button></div></div>
    <div class="card"><h2>الربط بمشروع اللعبة</h2>
      <p class="d">اللوحة متربطة بمشروع Firebase <b dir="ltr">${h(PROJECT)}</b>. مفتاح الويب متحفظ على المتصفح ده بس.</p>
      <div class="row"><button class="btn" data-act="changeKey">غيّر مفتاح الويب</button></div>
      <div class="info">النشر مسموح بس للإيميل اللي مكتوب في قواعد Firestore (Firestore Database ← Rules). لو النشر قال «مش هو إيميل الأدمن»، اتأكد إن الإيميل ده هو اللي في القواعد.</div></div>`;

  // ───────── الأزرار ─────────
  const TPL = {
    gold: { name: 'ويك إند الدهب', banner: 'كل الدهب اللي بتكسبه ×2', goldMult: 2, days: 3 },
    xp: { name: 'أسبوع التطور', banner: 'التدريب والماتشات بخبرة ×2', xpMult: 2, days: 7 },
    money: { name: 'أسبوع المكافآت', banner: 'مكافآت الماتشات ×1.5', moneyMult: 1.5, days: 7 },
    arena: { name: 'أسبوع الساحة', banner: 'نقط الساحة ×2 الأسبوع ده! اطلع درجة', arenaMult: 2, days: 7 },
    ramadan: { name: 'عرض رمضان', banner: 'رمضان كريم! دهب ×2 وخبرة ×1.5', goldMult: 2, xpMult: 1.5, days: 30 },
  };
  const ACT = {
    addProduct() { cfg.products.push({ id: 'gold_new' + cfg.products.length, name: 'دهب', desc: '', price: '0.99$', grant: { gold: 100 } }); touch(); render(); },
    delProduct(b) { if (!confirm('تحذف المنتج ده؟')) return; cfg.products.splice(+b.dataset.i, 1); touch(); render(); },
    add(b) {
      const k = b.dataset.k; cfg[k] = cfg[k] || [];
      cfg[k].push(k === 'gifts' ? { id: 'g' + Date.now(), title: 'هدية من الإدارة', text: '', gold: 20, money: 0, energy: false, enabled: true }
        : k === 'events' ? { name: 'عرض جديد', banner: '', enabled: true, goldMult: 1, moneyMult: 1, xpMult: 1, arenaMult: 1 }
        : k === 'boards' ? { text: 'يافطة جديدة', color: '#ffffff', bg: '', image: '', enabled: true } : { text: '', enabled: true });
      touch(); render();
    },
    del(b) { if (!confirm('تحذفه؟')) return; cfg[b.dataset.k].splice(+b.dataset.i, 1); touch(); render(); },
    up(b) { const a = cfg[b.dataset.k], i = +b.dataset.i; if (i <= 0) return; [a[i - 1], a[i]] = [a[i], a[i - 1]]; touch(); render(); },
    tpl(b) { const t = TPL[b.dataset.k]; const s = new Date(); const e = new Date(s.getTime() + t.days * 864e5); const ev = Object.assign({ enabled: true, start: s.toISOString(), end: e.toISOString(), goldMult: 1, moneyMult: 1, xpMult: 1, arenaMult: 1 }, t); delete ev.days; cfg.events.push(ev); touch(); render(); toast('اتضاف. راجع المواعيد وانشر'); },
    resetCareer() { cfg.career = clone(DEF.career); touch(); render(); },
    resetAll() { if (!confirm('كل الإعدادات هترجع زي ما كانت في اللعبة. متأكد؟')) return; cfg = clone(DEF); touch(); render(); },
    reloadPlayers() { players = null; render(); },
    async publish(b) {
      b.disabled = true;
      try {
        const remote = await loadServerVersion();
        if (remote > (published.version || 1)) { toast('فيه نسخة اتنشرت من مكان تاني. حدّث الصفحة وراجع قبل ما تنشر', true); b.disabled = false; return; }
        const next = Object.assign(clone(cfg), { version: (published.version || 1) + 1 });
        const json = JSON.stringify(next), now = new Date().toISOString(), by = session.email;
        await fsFetch(DOCS() + '/config/game', { method: 'PATCH', body: JSON.stringify({ fields: fields({ json, updatedAt: now, by }) }) }, true);
        try { await fsFetch(DOCS() + '/configHistory?documentId=' + encodeURIComponent(now), { method: 'POST', body: JSON.stringify({ fields: fields({ json, by }) }) }, true); } catch (e) { /* السجل مش أساسي */ }
        server = { json, updatedAt: now, by }; published = next; cfg = clone(next); history = null; touch();
        toast('اتنشر لكل اللاعبين ✓');
      } catch (e) { toast('النشر ماتمّش: ' + msg(e), true); }
      render();
    },
    restore(b) { const x = (history || [])[+b.dataset.i]; if (!x) return; try { cfg = fill(JSON.parse(x.json), DEF); cfg.version = published.version; } catch (e) { return; } touch(); toast('رجعت للنسخة دي. اضغط نشر عشان توصل للاعبين'); render(); },
    export() { const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ostoret-config.json'; a.click(); },
    import() { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json'; i.onchange = () => { const r = new FileReader(); r.onload = () => { try { cfg = fill(JSON.parse(r.result), DEF); touch(); render(); toast('اترفع ✓'); } catch (e) { toast('الملف ده مش ملف إعدادات', true); } }; r.readAsText(i.files[0]); }; i.click(); },
    async verify() { try { await authCall('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: await token() }); toast('اتبعت. افتح الرابط من الإيميل'); } catch (e) { toast(msg(e), true); } },
    logout() { logout(); },
    changeKey() { if (!confirm('تغيّر مفتاح الويب؟ هتخرج وتدخل تاني')) return; ls.set(LS_KEY, null); apiKey = ''; session = null; ls.set(LS_RT, null); showSetup(); },
  };
  async function loadServerVersion() {
    const d = await fsFetch(DOCS() + '/config/game', {}, false);
    if (!d) return 0;
    try { return JSON.parse(docObj(d).json).version || 0; } catch (e) { return 0; }
  }

  function render() {
    const p = PAGES.find((x) => x !== 'sep' && x[0] === page) || PAGES[0];
    page = p[0];
    $('#nav').innerHTML = PAGES.map((x) => x === 'sep' ? '<div class="sep">النشر</div>' : `<button type="button" class="${x[0] === page ? 'on' : ''}" data-page="${x[0]}"><i>${x[1]}</i>${x[2]}</button>`).join('');
    $('#title').textContent = p[2];
    $('#who').textContent = session ? session.email : '';
    const v = $('#view');
    const y = window.scrollY;
    v.innerHTML = V[page]();
    bind(v);
    v.querySelectorAll('[data-est]').forEach((el) => el.addEventListener('change', () => { const e = ls.get(LS_EST, {}); e[el.dataset.est] = +el.value; ls.set(LS_EST, e); render(); }));
    window.scrollTo(0, y);
    touch();
  }

  // ───────── الشاشات: الربط ← الدخول ← اللوحة ─────────
  function show(id) { ['setupView', 'loginView', 'appView'].forEach((x) => { $('#' + x).hidden = x !== id; }); }
  function showSetup() { show('setupView'); }
  function showLogin() { show('loginView'); const e = ls.get(LS_EMAIL, ''); if (e) $('#email').value = e; }
  async function showApp() {
    show('appView');
    $('#view').innerHTML = '<div class="card"><div class="skel"></div></div>';
    try { await loadServer(); } catch (e) { toast('الإعدادات المنشورة ما اتحملتش: ' + msg(e), true); }
    render();
  }

  $('#setupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const k = $('#webKey').value.trim();
    if (!/^[A-Za-z0-9_-]{30,60}$/.test(k)) { $('#setupErr').textContent = 'ده مش شكل مفتاح ويب. انسخه تاني من Firebase'; return; }
    apiKey = k; ls.set(LS_KEY, k); $('#webKey').value = ''; showLogin();
  });
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#loginErr'); err.textContent = '';
    try { await signIn($('#email').value.trim(), $('#password').value); $('#password').value = ''; await showApp(); } catch (x) { err.textContent = msg(x); }
  });
  $('#resetBtn').addEventListener('click', async () => {
    const err = $('#loginErr'); const email = $('#email').value.trim();
    if (!email) { err.textContent = 'اكتب إيميلك الأول'; return; }
    try { await authCall('sendOobCode', { requestType: 'PASSWORD_RESET', email }); err.textContent = ''; toast('اتبعتلك رابط على الإيميل تعمل منه الباسورد'); } catch (x) { err.textContent = msg(x); }
  });
  $('#signupBtn').addEventListener('click', async () => {
    const err = $('#loginErr'); const email = $('#email').value.trim(), pw = $('#password').value;
    if (!email || pw.length < 8) { err.textContent = 'اكتب الإيميل وباسورد 8 حروف أو أكتر'; return; }
    try { await signUp(email, pw); $('#password').value = ''; toast('الحساب اتعمل، وبعتنالك رابط تأكيد على الإيميل'); await showApp(); } catch (x) { err.textContent = msg(x); }
  });
  $('#nav').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (!b) return; page = b.dataset.page; location.hash = page; window.scrollTo(0, 0); render(); });
  $('#publishTop').addEventListener('click', () => { page = 'publish'; location.hash = page; render(); });
  $('#undo').addEventListener('click', () => { if (!dirty() || !confirm('ترجع لآخر نسخة اتنشرت؟ التعديلات اللي متنشرتش هتتمسح')) return; cfg = clone(published); touch(); render(); });
  $('#logoutTop').addEventListener('click', () => logout());
  window.addEventListener('beforeunload', (e) => { if (session && dirty()) { e.preventDefault(); e.returnValue = ''; } });

  (async () => {
    if (!apiKey) return showSetup();
    if (await refresh().catch(() => false)) return showApp();
    showLogin();
  })();
})();
