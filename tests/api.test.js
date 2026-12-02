// API tests: run with `npm test` (compiles api/ to .build/ first).
// Storage is an in-memory stand-in for the Upstash REST API, so no Redis server is needed.
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.KV_REST_API_URL = 'https://redis.test';
process.env.KV_REST_API_TOKEN = 'tok';
process.env.ADMIN_KEY = 'correct horse battery staple';

const store = new Map();
global.fetch = async (url, opt) => {
  assert.equal(url, 'https://redis.test/pipeline');
  const out = JSON.parse(opt.body).map(([cmd, key, ...a]) => {
    switch (cmd) {
      case 'RPUSH': { const l = store.get(key) || []; l.push(a[0]); store.set(key, l); return l.length; }
      case 'LRANGE': return store.get(key) || [];
      case 'INCR': { const n = (Number(store.get(key)) || 0) + 1; store.set(key, n); return n; }
      case 'GET': return store.has(key) ? String(store.get(key)) : null;
      case 'LTRIM': { const l = store.get(key) || []; const n = l.length, s = Number(a[0]), e = Number(a[1]); store.set(key, l.slice(s < 0 ? Math.max(n + s, 0) : s, (e < 0 ? n + e : e) + 1)); return 'OK'; }
      case 'EXPIRE': return 1;
      case 'DEL': return store.delete(key) ? 1 : 0;
      default: throw new Error('unexpected ' + cmd);
    }
  });
  return { ok: true, json: async () => out.map((result) => ({ result })) };
};

const load = (p) => require('../.build/' + p).default;
const track = load('track.js'), stats = load('stats.js'), login = load('login.js');

function call(handler, { method = 'GET', headers = {}, body, query = {} } = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(b) { resolve({ status: this.statusCode, headers: this.headers, body: b ? JSON.parse(b) : null }); },
    };
    handler({ method, headers: { host: 'waledoweida.com', 'user-agent': 'Mozilla/5.0', ...headers }, body, query }, res);
  });
}

const view = (o = {}) => ({ type: 'view', vid: 'abc123def', sid: 'sess12345', path: '/', ref: 'www.google.com', device: 'mobile', lang: 'ar', ...o });

test('track stores a valid event with country and city', async () => {
  const r = await call(track, { method: 'POST', body: JSON.stringify(view()), headers: { 'x-vercel-ip-country': 'KW', 'x-vercel-ip-city': encodeURIComponent('حولي'), 'x-forwarded-for': '1.1.1.1' } });
  assert.equal(r.status, 204);
  const day = [...store.keys()].find((k) => k.startsWith('ev:'));
  const ev = JSON.parse(store.get(day)[0]);
  assert.equal(ev.country, 'KW');
  assert.equal(ev.city, 'حولي');
});

test('track rejects bad input, bots and wrong methods', async () => {
  assert.equal((await call(track, { method: 'GET' })).status, 405);
  assert.equal((await call(track, { method: 'POST', body: 'not json' })).status, 400);
  assert.equal((await call(track, { method: 'POST', body: view({ type: 'evil' }) })).status, 400);
  assert.equal((await call(track, { method: 'POST', body: view({ vid: '<script>' }) })).status, 400);
  assert.equal((await call(track, { method: 'POST', body: view(), headers: { 'user-agent': 'Googlebot' } })).status, 204);
});

test('track is rate limited per address (IPv6: per /64 network)', async () => {
  let last;
  for (let i = 0; i < 61; i++) last = await call(track, { method: 'POST', body: view(), headers: { 'x-forwarded-for': '9.9.9.9' } });
  assert.equal(last.status, 429);
  for (let i = 0; i < 61; i++) last = await call(track, { method: 'POST', body: view(), headers: { 'x-forwarded-for': '2001:db8:1:2::' + i.toString(16) } });
  assert.equal(last.status, 429);
  const { limitKey } = require('../.build/_lib/http.js');
  const k = (ip) => limitKey({ headers: { 'x-forwarded-for': ip } });
  assert.equal(k('1.2.3.4'), '1.2.3.4');
  assert.equal(k('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64');
  assert.equal(k('2001:0db8:0001:0002::1'), '2001:db8:1:2::/64');
  assert.equal(k('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(k('::1'), '0:0:0:0::/64');
});

test('track refuses odd paths and keeps at most DAY_CAP events a day', async () => {
  assert.equal((await call(track, { method: 'POST', body: view({ path: 'no-slash' }), headers: { 'x-forwarded-for': '10.0.0.1' } })).status, 400);
  assert.equal((await call(track, { method: 'POST', body: view({ path: '/<img src=x>' }), headers: { 'x-forwarded-for': '10.0.0.1' } })).status, 400);
  assert.equal((await call(track, { method: 'POST', body: view({ path: '/%E0%A4%A' }), headers: { 'x-forwarded-for': '10.0.0.1' } })).status, 400);
  const { DAY_CAP } = require('../.build/_lib/stats.js');
  const day = [...store.keys()].find((k) => k.startsWith('ev:'));
  const saved = store.get(day);
  store.set(day, Array(DAY_CAP).fill(saved[0]));
  assert.equal((await call(track, { method: 'POST', body: view({ path: '/newest' }), headers: { 'x-forwarded-for': '10.0.0.2' } })).status, 204);
  assert.equal(store.get(day).length, DAY_CAP);
  assert.equal(JSON.parse(store.get(day)[DAY_CAP - 1]).path, '/newest'); // the newest events stay
  store.set(day, saved);
});

test('stats ignore unknown click kinds (no fake keys like toString)', () => {
  const { summarize } = require('../.build/_lib/stats.js');
  const ts = new Date().toISOString();
  const s = summarize([{ ...view(), ts }, { ...view(), ts, type: 'click', value: 'toString:x' }, { ...view(), ts, type: 'click', value: 'whatsapp:hero' }], 1, Date.now());
  assert.equal(JSON.stringify(s).includes('toString'), false);
  assert.equal(s.clicks.whatsapp, 1);
});

test('stats requires a session', async () => {
  assert.equal((await call(stats, { query: { days: '7' } })).status, 401);
});

test('login: wrong password, lockout after 5 failures, cross-site refused', async () => {
  const ip = { 'x-forwarded-for': '2.2.2.2' };
  assert.equal((await call(login, { method: 'POST', body: { password: 'nope' }, headers: ip })).status, 401);
  for (let i = 0; i < 4; i++) await call(login, { method: 'POST', body: { password: 'nope' }, headers: ip });
  const locked = await call(login, { method: 'POST', body: { password: process.env.ADMIN_KEY }, headers: ip });
  assert.equal(locked.status, 429);
  const cross = await call(login, { method: 'POST', body: { password: process.env.ADMIN_KEY }, headers: { origin: 'https://evil.example', 'x-forwarded-for': '3.3.3.3' } });
  assert.equal(cross.status, 403);
});

test('login sets a secure HttpOnly cookie that unlocks stats; tampering is refused', async () => {
  const r = await call(login, { method: 'POST', body: { password: process.env.ADMIN_KEY }, headers: { 'x-forwarded-for': '4.4.4.4', origin: 'https://waledoweida.com' } });
  assert.equal(r.status, 200);
  const cookie = r.headers['set-cookie'];
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /Secure/); assert.match(cookie, /SameSite=Strict/);
  const value = cookie.split(';')[0];
  const s = await call(stats, { query: { days: '7' }, headers: { cookie: value } });
  assert.equal(s.status, 200);
  assert.equal(s.body.visitors, 1);
  assert.equal(s.body.countries[0].name, 'الكويت');
  const forged = value.slice(0, -2) + (value.endsWith('A') ? 'BB' : 'AA');
  assert.equal((await call(stats, { headers: { cookie: forged } })).status, 401);
  const out = await call(login, { method: 'POST', query: { logout: '1' }, headers: { origin: 'https://waledoweida.com' } });
  assert.match(out.headers['set-cookie'], /Max-Age=0/);
});

test('login limit holds against a burst of parallel guesses', async () => {
  const ip = { 'x-forwarded-for': '8.8.8.8' };
  const burst = await Promise.all(Array.from({ length: 50 }, () => call(login, { method: 'POST', body: { password: 'nope' }, headers: ip })));
  assert.equal(burst.filter((r) => r.status === 401).length, 5);
  assert.equal((await call(login, { method: 'POST', body: { password: process.env.ADMIN_KEY }, headers: ip })).status, 429);
});

test('changing ADMIN_KEY invalidates existing sessions', async () => {
  const r = await call(login, { method: 'POST', body: { password: process.env.ADMIN_KEY }, headers: { 'x-forwarded-for': '5.5.5.5' } });
  const value = r.headers['set-cookie'].split(';')[0];
  process.env.ADMIN_KEY = 'a new password';
  assert.equal((await call(stats, { headers: { cookie: value } })).status, 401);
});

// ---------- /api/content (admin editor) with a stand-in for the GitHub contents API ----------
const fs = require('node:fs');
const path = require('node:path');
const repoFiles = new Map();
// git blob ids, like GitHub's file "sha"
const blob = (text) => { const b = Buffer.from(text); return require('node:crypto').createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); };
for (const f of ['site', 'home', 'countries', 'articles', 'icons']) {
  const text = fs.readFileSync(path.join(__dirname, '..', 'content', f + '.json'), 'utf8');
  repoFiles.set(`content/${f}.json`, { text, sha: blob(text) });
}
const commits = [];
const redisFetch = global.fetch;
global.fetch = async (url, opt = {}) => {
  if (!String(url).startsWith('https://api.github.com/')) return redisFetch(url, opt);
  assert.equal(opt.headers.Authorization, 'Bearer gh-test-token');
  const u = new URL(url);
  const m = u.pathname.match(/^\/repos\/waledoweida\/waledoweida\/contents\/(.+)$/);
  const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
  if (m && (!opt.method || opt.method === 'GET')) {
    const f = repoFiles.get(m[1]);
    return f ? json(200, { content: Buffer.from(f.text).toString('base64'), sha: f.sha }) : json(404, {});
  }
  if (m && opt.method === 'PUT') {
    const b = JSON.parse(opt.body), f = repoFiles.get(m[1]);
    if (!f) return json(404, {});
    if (b.sha !== f.sha) return json(409, {});
    const text = Buffer.from(b.content, 'base64').toString('utf8'), sha = blob(text);
    repoFiles.set(m[1], { text, sha });
    commits.push(b.message);
    return json(200, { content: { sha } });
  }
  if (u.pathname === '/repos/waledoweida/waledoweida/commits' && u.searchParams.get('sha') === 'main') {
    const log = ['Rebuild pages from content', 'Merge pull request #1', ...commits].reverse();
    return json(200, log.map((message) => ({ commit: { message, committer: { date: '2026-10-10T10:00:00Z' } } })));
  }
  return json(404, {});
};
const content = load('content.js');

async function session() {
  const r = await call(login, { method: 'POST', body: { password: process.env.ADMIN_KEY }, headers: { 'x-forwarded-for': '6.6.6.6' } });
  return { cookie: r.headers['set-cookie'].split(';')[0] };
}

test('content: needs a session and the GitHub token', async () => {
  assert.equal((await call(content)).status, 401);
  const h = await session();
  delete process.env.GITHUB_TOKEN;
  assert.equal((await call(content, { headers: h })).body.error, 'no_github_token');
  process.env.GITHUB_TOKEN = 'gh-test-token';
});

test('content: GET returns every file, the schema and the publish status', async () => {
  const h = await session();
  const r = await call(content, { headers: h });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body.files).sort(), ['articles', 'countries', 'home', 'site']);
  assert.equal(r.body.files.site.data.whatsapp, '201025926261');
  assert.ok(r.body.schema.home && r.body.icons.ads);
  assert.equal(r.body.status.state, 'live');
});

test('content: PUT validates, cleans and commits; then reports building', async () => {
  const h = await session();
  const g = await call(content, { headers: h });
  const home = g.body.files.home.data;
  home.ar.faq.items.push({ q: '  سؤال جديد؟  ', a: 'إجابة <script>alert(1)</script>\r\nسطر تاني' });
  const r = await call(content, { method: 'PUT', headers: { ...h, origin: 'https://waledoweida.com' }, body: { file: 'home', sha: g.body.files.home.sha, data: home } });
  assert.equal(r.status, 200);
  const savedFaq = JSON.parse(repoFiles.get('content/home.json').text).ar.faq.items.at(-1);
  assert.equal(savedFaq.q, 'سؤال جديد؟');                       // trimmed
  assert.equal(savedFaq.a, 'إجابة <script>alert(1)</script>\nسطر تاني');   // stored as text; the build escapes it
  assert.equal(commits.at(-1), 'Admin: update home page');
  const st = await call(content, { headers: h, query: { status: '1' } });
  assert.equal(st.body.status.state, 'building');
  commits.push('Merge pull request #2');                 // a merge after the save: still waiting for the rebuild
  assert.equal((await call(content, { headers: h, query: { status: '1' } })).body.status.state, 'building');
  commits.push('Rebuild pages from content');
  assert.equal((await call(content, { headers: h, query: { status: '1' } })).body.status.state, 'live');
  // a save based on an old version is refused instead of overwriting
  const stale = await call(content, { method: 'PUT', headers: h, body: { file: 'home', sha: g.body.files.home.sha, data: home } });
  assert.equal(stale.status, 409);
});

test('content: PUT refuses bad data, unknown files, cross-site requests', async () => {
  const h = await session();
  const g = await call(content, { headers: h });
  const put = (file, data, extra = {}) => call(content, { method: 'PUT', headers: { ...h, ...extra }, body: { file, sha: g.body.files[file] ? g.body.files[file].sha : 'a'.repeat(40), data } });
  const site = g.body.files.site.data;
  assert.equal((await put('site', { ...site, whatsapp: '+20 10' })).status, 422);
  assert.equal((await put('site', { ...site, counter: { ...site.counter, base: -5 } })).status, 422);
  const countries = g.body.files.countries.data;
  assert.equal((await put('countries', [...countries, countries[0]])).status, 422);                       // duplicate link
  assert.equal((await put('countries', [{ ...countries[0], slug: 'wedding' }, ...countries.slice(1)])).status, 422); // reserved
  assert.equal((await put('countries', [{ ...countries[0], slug: '../x' }, ...countries.slice(1)])).status, 422);
  const arts = g.body.files.articles.data;
  assert.equal((await put('articles', [{ ...arts[0], icon: '<svg onload=x>' }, ...arts.slice(1)])).status, 422);
  assert.equal((await put('icons', {})).status, 400);
  assert.equal((await put('../package', {})).status, 400);
  assert.equal((await put('site', site, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(content, { method: 'DELETE', headers: h })).status, 405);
});

test('content: more refusals (wedding-like links, repo folders, broken characters) and no-op saves', async () => {
  const h = await session();
  const g = await call(content, { headers: h });
  const put = (file, data) => call(content, { method: 'PUT', headers: h, body: { file, sha: g.body.files[file].sha, data } });
  const countries = g.body.files.countries.data;
  for (const slug of ['weddings', 'wedding-planner', 'tools', 'content', 'tests']) {
    assert.equal((await put('countries', [{ ...countries[0], slug }, ...countries.slice(1)])).status, 422, slug);
  }
  const arts = g.body.files.articles.data;
  assert.equal((await put('articles', [{ ...arts[0], date: '2026-02-30' }, ...arts.slice(1)])).status, 422);   // no such day
  assert.equal((await put('articles', [{ ...arts[0], date: '0000-05-01' }, ...arts.slice(1)])).status, 422);   // outside 2000–2099
  const site = g.body.files.site.data;
  assert.equal((await put('site', { ...site, counter: { ...site.counter, start: '1900-01-01T00:00:00Z' } })).status, 422);
  const home = JSON.parse(JSON.stringify(g.body.files.home.data));
  home.ar.faq.items[0].a = 'نص \ud83d مكسور';
  assert.equal((await put('home', home)).status, 422);
  // spaces only: cleaned back to the same file, so nothing is committed
  const before = commits.length;
  const same = JSON.parse(JSON.stringify(g.body.files.home.data));
  same.ar.faq.items[0].q += '   ';
  const r = await put('home', same);
  assert.equal(r.status, 200);
  assert.equal(r.body.unchanged, true);
  assert.equal(commits.length, before);
  // trailing spaces before line breaks are removed
  const area = JSON.parse(JSON.stringify(g.body.files.home.data));
  area.ar.faq.items[0].a = 'سطر أول   \nسطر تاني';
  const r2 = await put('home', area);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.data.ar.faq.items[0].a, 'سطر أول\nسطر تاني');
});

test('login refuses (503) instead of allowing unlimited guesses when storage fails', async () => {
  const saved = global.fetch;
  global.fetch = async (url, opt) => { if (String(url).startsWith('https://redis.test')) throw new Error('down'); return saved(url, opt); };
  const r = await call(login, { method: 'POST', body: { password: 'guess' }, headers: { 'x-forwarded-for': '7.7.7.7' } });
  global.fetch = saved;
  assert.equal(r.status, 503);
});

test('the content files in the repo match the schema exactly (so the admin panel can save them)', () => {
  const { validateFile, FILES } = require('../.build/_lib/schema.js');
  const icons = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'icons.json'), 'utf8'))));
  for (const f of FILES) {
    const text = fs.readFileSync(path.join(__dirname, '..', 'content', f + '.json'), 'utf8');
    assert.equal(JSON.stringify(validateFile(f, JSON.parse(text), icons), null, 2) + '\n', text, `content/${f}.json`);
  }
});

test('the services counter is worked out on the server: same numbers as before, never goes down', async () => {
  const { liveCount } = require('../.build/_lib/counter.js');
  const start = '2026-10-11T02:36:00+03:00';
  assert.equal(liveCount(32187, start, Date.parse(start)), 32187);
  // the values the old in-browser counter showed for these moments
  assert.equal(liveCount(32187, start, Date.parse('2026-10-12T00:00:00Z')), 32231);
  assert.equal(liveCount(32187, start, Date.parse('2026-12-25T10:00:00Z')), 36027);
  assert.equal(liveCount(86745, '2026-10-09T12:00:00+03:00', Date.parse('2026-10-11T02:36:00+03:00')), 86814);
  let last = 0;
  for (let t = Date.parse(start); t < Date.parse(start) + 30 * 864e5; t += 36e5) {
    const n = liveCount(32187, start, t); assert.ok(n >= last); last = n;
  }
  const counter = load('counter.js');
  const r = await call(counter);
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.n, 'number');
  assert.ok(r.body.n >= require('../.build/_lib/counter-start.js').COUNTER.base);
  assert.equal((await call(counter, { method: 'POST' })).status, 405);
});

test('athkari-khatma: validates, checks Firestore, sends once to the khatma topic', async () => {
  const { generateKeyPairSync } = require('node:crypto');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  process.env.ATHKARI_SERVICE_ACCOUNT = JSON.stringify({
    client_email: 'x@athkari.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  const khatma = load('athkari-khatma.js');
  const mod = require('../.build/athkari-khatma.js');
  const part = (s, n = '', d = '') => ({ mapValue: { fields: { s: { integerValue: String(s) }, n: { stringValue: n }, d: { stringValue: d } } } });
  const parts = {};
  for (let j = 1; j <= 30; j++) parts[String(j)] = part(j <= 26 ? 2 : 0, 'سارة', 'zzzzzzzz');
  parts['5'] = part(1, 'أحمد', 'abcd1234');
  const doc = { fields: { name: { stringValue: 'الحاج محمد' }, round: { integerValue: '0' }, parts: { mapValue: { fields: parts } } } };
  const sent = [];
  const orig = global.fetch;
  global.fetch = async (url, opt) => {
    if (url.startsWith('https://redis.test')) return orig(url, opt);
    if (url.includes('firestore.googleapis.com')) return url.endsWith('/NOPE00') ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => doc };
    if (url.includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 't' }) };
    if (url.includes('fcm.googleapis.com')) { sent.push(JSON.parse(opt.body).message); return { ok: true, json: async () => ({ name: 'm' }) }; }
    throw new Error('unexpected ' + url);
  };
  try {
    const post = (b) => call(khatma, { method: 'POST', headers: { 'x-forwarded-for': '9.9.9.9' }, body: b });
    assert.equal((await call(khatma, { method: 'PUT' })).status, 405);
    assert.equal((await post({ code: 'abc', juz: 5, event: 'claim', device: 'abcd1234' })).status, 400);
    assert.equal((await post({ code: 'ABC123', juz: 31, event: 'claim', device: 'abcd1234' })).status, 400);
    assert.equal((await post({ code: 'ABC123', juz: 5, event: 'hack', device: 'abcd1234' })).status, 400);
    assert.equal((await post({ code: 'NOPE00', juz: 5, event: 'claim', device: 'abcd1234' })).status, 404);
    // the part isn't this device's, or isn't in that state: refused, nothing sent
    assert.equal((await post({ code: 'ABC123', juz: 5, event: 'claim', device: 'ffffffff' })).status, 409);
    assert.equal((await post({ code: 'ABC123', juz: 5, event: 'done', device: 'abcd1234' })).status, 409);
    assert.equal(sent.length, 0);
    const ok = await post({ code: 'ABC123', juz: 5, event: 'claim', device: 'abcd1234' });
    assert.deepEqual(ok.body, { ok: true, sent: true });
    assert.equal(sent[0].topic, 'khatma_ABC123');
    assert.equal(sent[0].data.type, 'khatma');
    assert.equal(sent[0].data.device, 'abcd1234');
    assert.match(sent[0].data.body, /أحمد حجز الجزء 5/);
    assert.equal(sent[0].notification, undefined); // data only: the app hides it from the sender
    // the same event again is not re-sent
    assert.deepEqual((await post({ code: 'ABC123', juz: 5, event: 'claim', device: 'abcd1234' })).body, { ok: true, sent: false });
    assert.equal(sent.length, 1);
    // the page on the site: names and states, never the device ids
    const g = await call(khatma, { method: 'GET', query: { c: 'ABC123' } });
    assert.equal(g.status, 200);
    assert.equal(g.body.name, 'الحاج محمد');
    assert.equal(g.body.parts.length, 30);
    assert.deepEqual(g.body.parts[4], { s: 1, n: 'أحمد' });
    assert.ok(!JSON.stringify(g.body).includes('abcd1234'));
    assert.equal((await call(khatma, { method: 'GET', query: { c: 'x' } })).status, 400);
    assert.equal((await call(khatma, { method: 'GET', query: { c: 'NOPE00' } })).status, 404);
    // texts: near the end and complete
    const k = mod.parseKhatma(doc);
    assert.equal(k.name, 'الحاج محمد');
    assert.match(mod.message(k, 3, 'done').body, /فاضل 5 أجزاء على الختم/);
    for (let j = 1; j <= 30; j++) k.parts[j].s = 2;
    assert.match(mod.message(k, 30, 'done').title, /تمت ختمة الحاج محمد/);
  } finally {
    global.fetch = orig;
    delete process.env.ATHKARI_SERVICE_ACCOUNT;
  }
});

test('athkari-khatma-manage: private khatma by PIN, owner controls, relink, limits', async () => {
  const { generateKeyPairSync, createHash } = require('node:crypto');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  process.env.ATHKARI_SERVICE_ACCOUNT = JSON.stringify({
    client_email: 'x@athkari.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  const manage = load('athkari-khatma-manage.js');
  const mod = require('../.build/athkari-khatma-manage.js');
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  const ownerKey = 'k'.repeat(32);

  // ذاكرة Firestore بسيطة: GET/PATCH(بشرط updateTime)/POST/DELETE
  const docs = new Map();
  let ver = 0;
  const part = (s, n = '', d = '') => ({ mapValue: { fields: { s: { integerValue: String(s) }, n: { stringValue: n }, d: { stringValue: d } } } });
  const parts = {};
  for (let j = 1; j <= 30; j++) parts[String(j)] = part(0);
  parts['3'] = part(1, 'منى', 'mmmm1111');
  const put = (code, fields) => docs.set(code, { fields, updateTime: 't' + (++ver) });
  put('PRIV01', { name: { stringValue: 'المرحوم أحمد' }, round: { integerValue: '0' }, parts: { mapValue: { fields: parts } },
    owner: { stringValue: sha(ownerKey) }, private: { booleanValue: true }, pin: { stringValue: mod.pinHash('PRIV01', '4321') } });
  put('PUBL01', { name: { stringValue: 'عامة' }, round: { integerValue: '0' }, parts: { mapValue: { fields: { ...parts } } },
    owner: { stringValue: sha(ownerKey) } });

  const orig = global.fetch;
  const setPath = (fields, path, value) => {
    const m = /^parts\.`(\d+)`$/.exec(path);
    if (m) fields.parts.mapValue.fields[m[1]] = value.parts.mapValue.fields[m[1]];
    else fields[path] = value[path];
  };
  global.fetch = async (url, opt = {}) => {
    if (url.startsWith('https://redis.test')) return orig(url, opt);
    if (url.includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 't' }) };
    const u = new URL(url);
    if (!u.host.includes('firestore')) throw new Error('unexpected ' + url);
    assert.equal(opt.headers?.Authorization, 'Bearer t'); // دايمًا بحساب الخدمة
    const id = u.pathname.split('/').pop();
    const method = opt.method || 'GET';
    if (method === 'POST') {
      const code = u.searchParams.get('documentId');
      if (docs.has(code)) return { ok: false, status: 409 };
      put(code, JSON.parse(opt.body).fields);
      return { ok: true, status: 200, json: async () => ({}) };
    }
    if (method === 'DELETE') { docs.delete(id); return { ok: true, status: 200 }; }
    const d = docs.get(id);
    if (!d) return { ok: false, status: 404 };
    if (method === 'GET') return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(d)) };
    if (method === 'PATCH') {
      if (u.searchParams.get('currentDocument.updateTime') !== d.updateTime) return { ok: false, status: 400, text: async () => 'FAILED_PRECONDITION' };
      const value = JSON.parse(opt.body).fields;
      for (const p of u.searchParams.getAll('updateMask.fieldPaths')) setPath(d.fields, p, value);
      d.updateTime = 't' + (++ver);
      return { ok: true, status: 200, json: async () => ({}) };
    }
    throw new Error('method ' + method);
  };
  let ip = 1;
  const post = (b, addr = '7.7.7.7') => call(manage, { method: 'POST', headers: { 'x-forwarded-for': addr }, body: b });
  try {
    assert.equal((await call(manage, { method: 'GET' })).status, 405);
    assert.equal((await post({ code: 'bad', action: 'view' })).status, 400);
    assert.equal((await post({ code: 'NOPE00', action: 'view', pin: '4321' })).status, 404);
    // عامة: من غير مالك ده مش شغله (التطبيق بيكلّم Firestore مباشرة)
    assert.equal((await post({ code: 'PUBL01', action: 'view' })).status, 400);

    // الرقم السري الغلط مرفوض، والصح بيرجّع الأسامي من غير أرقام الأجهزة، و«mine» لصاحب الجزء بس
    assert.equal((await post({ code: 'PRIV01', action: 'view', pin: '0000' })).status, 401);
    const v = await post({ code: 'PRIV01', action: 'view', pin: '4321', device: 'mmmm1111' });
    assert.equal(v.status, 200);
    assert.equal(v.body.name, 'المرحوم أحمد');
    assert.deepEqual(v.body.parts[2], { s: 1, n: 'منى', mine: true });
    assert.ok(!JSON.stringify(v.body).includes('mmmm1111'));
    const other = await post({ code: 'PRIV01', action: 'view', pin: '4321', device: 'oooo2222' });
    assert.equal(other.body.parts[2].mine, false);

    // حجز وإتمام وتسليم بالرقم السري؛ مايقدرش يعلّم على جزء حد تاني
    assert.equal((await post({ code: 'PRIV01', action: 'claim', pin: '4321', juz: 3, name: 'علي', device: 'oooo2222' })).status, 409);
    assert.equal((await post({ code: 'PRIV01', action: 'claim', pin: '4321', juz: 7, name: 'علي', device: 'oooo2222' })).status, 200);
    assert.equal((await post({ code: 'PRIV01', action: 'done', pin: '4321', juz: 3, done: true, device: 'oooo2222' })).status, 409);
    assert.equal((await post({ code: 'PRIV01', action: 'done', pin: '4321', juz: 7, done: true, device: 'oooo2222' })).status, 200);
    assert.equal(docs.get('PRIV01').fields.parts.mapValue.fields['7'].mapValue.fields.s.integerValue, '2');
    assert.equal((await post({ code: 'PRIV01', action: 'release', pin: '4321', juz: 3, device: 'oooo2222' })).status, 409);

    // أوامر المالك: من غير المفتاح ممنوع
    assert.equal((await post({ code: 'PRIV01', action: 'lock', locked: true, pin: '4321' })).status, 403);
    assert.equal((await post({ code: 'PRIV01', action: 'lock', locked: true, ownerKey: 'wrong' })).status, 403);
    assert.equal((await post({ code: 'PRIV01', action: 'lock', locked: true, ownerKey })).status, 200);
    assert.equal((await post({ code: 'PRIV01', action: 'claim', pin: '4321', juz: 9, name: 'علي', device: 'oooo2222' })).status, 423);
    assert.equal((await post({ code: 'PRIV01', action: 'lock', locked: false, ownerKey })).status, 200);
    assert.equal((await post({ code: 'PRIV01', action: 'free', juz: 3, ownerKey })).status, 200);
    assert.equal(docs.get('PRIV01').fields.parts.mapValue.fields['3'].mapValue.fields.s.integerValue, '0');
    assert.equal((await post({ code: 'PRIV01', action: 'rename', name: 'المرحوم الحاج أحمد', ownerKey })).status, 200);
    const ov = await post({ code: 'PRIV01', action: 'view', ownerKey });
    assert.equal(ov.body.owner, true);
    assert.equal(ov.body.name, 'المرحوم الحاج أحمد');

    // لينك جديد: الكود القديم بيقف، والجديد بنفس الأجزاء، والرقم السري متربط بالكود الجديد
    assert.equal((await post({ code: 'PRIV01', action: 'relink', ownerKey })).status, 400); // لازم الرقم السري
    const rl = await post({ code: 'PRIV01', action: 'relink', ownerKey, pin: '4321' });
    assert.equal(rl.status, 200);
    assert.match(rl.body.code, /^[A-Z0-9]{6}$/);
    assert.equal(docs.has('PRIV01'), false);
    const nv = await post({ code: rl.body.code, action: 'view', pin: '4321', device: 'oooo2222' });
    assert.equal(nv.status, 200);
    assert.equal(nv.body.parts[6].mine, true);

    // شيل الرقم السري: الختمة بقت عامة
    assert.deepEqual((await post({ code: rl.body.code, action: 'pin', pin: '', ownerKey })).body, { ok: true, private: false });
    assert.equal(docs.get(rl.body.code).fields.private.booleanValue, false);

    // تخمين الرقم السري: 5 مرات وبعدها ممنوع لمدة
    put('PRIV02', { name: { stringValue: 'س' }, round: { integerValue: '0' }, parts: { mapValue: { fields: { ...parts } } },
      owner: { stringValue: sha(ownerKey) }, private: { booleanValue: true }, pin: { stringValue: mod.pinHash('PRIV02', '1111') } });
    for (let i = 0; i < 5; i++) assert.equal((await post({ code: 'PRIV02', action: 'view', pin: String(2000 + i) }, '8.8.8.8')).status, 401);
    assert.equal((await post({ code: 'PRIV02', action: 'view', pin: '1111' }, '8.8.8.8')).status, 429);
    assert.equal((await post({ code: 'PRIV02', action: 'view', pin: '1111' }, '9.9.9.1')).status, 200);
    ip++;
  } finally {
    global.fetch = orig;
    delete process.env.ATHKARI_SERVICE_ACCOUNT;
  }
});

test('athkari-khatma: private khatmas are not shown on the site page', async () => {
  const khatma = load('athkari-khatma.js');
  const orig = global.fetch;
  global.fetch = async (url, opt) => {
    if (url.startsWith('https://redis.test')) return orig(url, opt);
    if (url.includes('firestore.googleapis.com')) return { ok: true, status: 200, json: async () => ({ fields: {
      name: { stringValue: 'خاصة' }, round: { integerValue: '0' }, private: { booleanValue: true }, parts: { mapValue: { fields: {} } } } }) };
    throw new Error('unexpected ' + url);
  };
  try {
    const g = await call(khatma, { method: 'GET', query: { c: 'PRIV03' } });
    assert.equal(g.status, 403);
    assert.ok(!JSON.stringify(g.body).includes('خاصة'));
  } finally { global.fetch = orig; }
});

test('at most 12 functions in api/ (the Hobby plan refuses the whole deployment above that)', () => {
  const fs = require('node:fs');
  const fns = fs.readdirSync(require('node:path').join(__dirname, '..', 'api')).filter((f) => f.endsWith('.ts'));
  assert.ok(fns.length <= 12, `${fns.length} functions: ${fns.join(', ')}`);
});
