// POST /api/athkari-account {action: 'register' | 'delete', accessToken, device?, version?}
//
// Athkari app, optional Google sign-in (used for the Drive backup). After the user signs in, the app sends
// the Google access token it already has. This server asks Google who the token belongs to (userinfo), so
// nobody can register an email that isn't theirs, then keeps the name and email in Firestore
// `accounts/<google id>`. Only this server writes there (service account); the admin panel only reads.
// Purpose (stated in the app's privacy policy): recognise a real user who contacts support, and development.
// Never shared, never used for ads or messages.
//
// 'delete' removes the document (the app's «احذف بياناتي من سيرفر أذكاري», and sign-out). Same token check.
// Uses the ATHKARI_SERVICE_ACCOUNT env var (Firestore access).
import type { ApiRequest as VercelRequest, ApiResponse as VercelResponse } from './_lib/types';
import { clean, jsonBody, limitKey, sendJson } from './_lib/http';
import { hit } from './_lib/ratelimit';
import { accessToken, PROJECT, serviceAccount } from './athkari-push';

const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/accounts`;
const SCOPE = 'https://www.googleapis.com/auth/datastore';

export interface GoogleUser { sub: string; email: string; name: string }

/** Who owns this Google access token (Google checks it), or null if it isn't valid / has no verified email. */
export async function googleUser(token: string, fetcher: typeof fetch = fetch): Promise<GoogleUser | null> {
  if (!token || token.length > 4096) return null;
  const r = await fetcher('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const d = (await r.json().catch(() => ({}))) as { sub?: unknown; email?: unknown; email_verified?: unknown; name?: unknown };
  const sub = typeof d.sub === 'string' ? d.sub : '';
  const email = typeof d.email === 'string' ? d.email.trim().toLowerCase() : '';
  if (!/^[0-9]{5,40}$/.test(sub) || !email.includes('@') || d.email_verified === false) return null;
  return { sub, email: clean(email, 200), name: clean(d.name, 120).trim() };
}

/** The Firestore document we keep for an account (first time kept from the existing one). */
export function accountFields(u: GoogleUser, device: string, version: string, firstAt: string | null, now: Date) {
  const iso = now.toISOString();
  return {
    email: { stringValue: u.email },
    name: { stringValue: u.name },
    device: { stringValue: device },
    version: { stringValue: version },
    firstAt: { timestampValue: firstAt || iso },
    lastAt: { timestampValue: iso },
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return sendJson(res, 405, { ok: false }); }
  const sa = serviceAccount();
  if (!sa) return sendJson(res, 503, { ok: false, error: 'not_configured' });
  if (!(await hit('athkari-account:' + limitKey(req), 30, 3600))) return sendJson(res, 429, { ok: false, error: 'too_many' });

  const body = jsonBody(req);
  const action = body?.action === 'delete' ? 'delete' : body?.action === 'register' ? 'register' : '';
  const token = typeof body?.accessToken === 'string' ? body.accessToken : '';
  if (!action || !token) return sendJson(res, 400, { ok: false, error: 'bad_request' });

  let user: GoogleUser | null;
  try { user = await googleUser(token); } catch { return sendJson(res, 502, { ok: false, error: 'google_unreachable' }); }
  if (!user) return sendJson(res, 401, { ok: false, error: 'bad_token' });

  try {
    const auth = { Authorization: `Bearer ${await accessToken(sa, SCOPE)}` };
    const url = `${DOCS}/${encodeURIComponent(user.sub)}`;
    if (action === 'delete') {
      const r = await fetch(url, { method: 'DELETE', headers: auth });
      if (!r.ok && r.status !== 404) throw new Error('firestore ' + r.status);
      return sendJson(res, 200, { ok: true });
    }
    const old = await fetch(url, { headers: auth });
    const prev = old.ok ? ((await old.json()) as { fields?: { firstAt?: { timestampValue?: string } } }) : null;
    const fields = accountFields(user, clean(body?.device, 40).trim(), clean(body?.version, 20).trim(),
      prev?.fields?.firstAt?.timestampValue ?? null, new Date());
    const r = await fetch(url, { method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
    if (!r.ok) throw new Error('firestore ' + r.status);
    return sendJson(res, 200, { ok: true });
  } catch {
    return sendJson(res, 502, { ok: false, error: 'storage' });
  }
}
