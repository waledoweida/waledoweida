// Athkari optional account (api/athkari-account.ts): who owns a Google token, and the stored document.
const test = require('node:test');
const assert = require('node:assert/strict');
const acct = require('../.build/athkari-account.js');

const fakeFetch = (status, body) => async (url, opts) => {
  assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo');
  assert.equal(opts.headers.Authorization, 'Bearer tok');
  return { ok: status === 200, status, json: async () => body };
};

test('googleUser accepts a verified Google account and normalises the email', async () => {
  const u = await acct.googleUser('tok', fakeFetch(200, { sub: '1234567890', email: ' Ali@Gmail.com ', email_verified: true, name: 'علي محمد' }));
  assert.deepEqual(u, { sub: '1234567890', email: 'ali@gmail.com', name: 'علي محمد' });
});

test('googleUser rejects bad tokens, unverified emails and odd ids', async () => {
  assert.equal(await acct.googleUser('tok', fakeFetch(401, {})), null);
  assert.equal(await acct.googleUser('tok', fakeFetch(200, { sub: '1234567890', email: 'a@b.c', email_verified: false })), null);
  assert.equal(await acct.googleUser('tok', fakeFetch(200, { sub: '../x', email: 'a@b.c' })), null);
  assert.equal(await acct.googleUser('', fakeFetch(200, {})), null);
});

test('accountFields keeps the first time and updates the last', () => {
  const u = { sub: '1234567890', email: 'a@b.c', name: 'ع' };
  const now = new Date('2026-12-01T10:00:00Z');
  const f = acct.accountFields(u, 'dev1', '2.4.0', '2026-11-01T00:00:00Z', now);
  assert.equal(f.firstAt.timestampValue, '2026-11-01T00:00:00Z');
  assert.equal(f.lastAt.timestampValue, '2026-12-01T10:00:00.000Z');
  assert.equal(acct.accountFields(u, '', '', null, now).firstAt.timestampValue, '2026-12-01T10:00:00.000Z');
});
