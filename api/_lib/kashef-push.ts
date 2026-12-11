// POST /api/athkari-push {app: 'kashef', idToken, title, body} — a push notification to every Kashef Al-Durar user
// (Firebase Cloud Messaging topic "all"). Only the panel's admin account may send.
// Lives in _lib and is reached through api/athkari-push.ts: the Hobby plan allows 12 functions and all 12 are taken.
import type { ApiRequest as VercelRequest, ApiResponse as VercelResponse } from './types';
import { clean, jsonBody, limitKey, sameOrigin, sendJson } from './http';
import { hit } from './ratelimit';
import { accessToken } from '../athkari-push';
import { KASHEF_ADMIN_EMAIL, kashefConfig, kashefServiceAccount, kashefTokenEmail } from './kashef';

/** The FCM v1 message: the app's notification icon and general channel (tool/android_kotlin/KashefNative.kt). */
export function pushMessage(title: string, body: string) {
  return {
    message: {
      topic: 'all',
      notification: { title, body },
      android: {
        priority: 'HIGH',
        notification: { channel_id: 'kashef_general', icon: 'ic_stat_kashef', color: '#1B5E3B', sound: 'default' },
      },
    },
  };
}

export async function kashefPushHandler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return sendJson(res, 405, { ok: false }); }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' });
  const cfg = kashefConfig();
  const sa = kashefServiceAccount();
  if (!cfg || !sa) return sendJson(res, 503, { ok: false, error: 'not_configured' });
  if (!(await hit('kashef-push:' + limitKey(req), 30, 3600))) return sendJson(res, 429, { ok: false, error: 'too_many' });

  const body = jsonBody(req);
  const idToken = typeof body?.idToken === 'string' ? body.idToken : '';
  const title = clean(body?.title, 80).trim();
  const text = clean(body?.body, 400).trim();
  if (!idToken || !title) return sendJson(res, 400, { ok: false, error: 'bad_request' });

  let email: string | null;
  try { email = await kashefTokenEmail(cfg, idToken); } catch { return sendJson(res, 502, { ok: false, error: 'auth_unreachable' }); }
  if (email !== KASHEF_ADMIN_EMAIL) return sendJson(res, 401, { ok: false, error: 'not_admin' });

  try {
    const token = await accessToken(sa);
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${cfg.projectId}/messages:send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(pushMessage(title, text)),
    });
    const d = (await r.json().catch(() => ({}))) as { name?: string };
    if (!r.ok) return sendJson(res, 502, { ok: false, error: 'fcm', status: r.status });
    return sendJson(res, 200, { ok: true, id: d.name ?? '' });
  } catch {
    return sendJson(res, 502, { ok: false, error: 'send_failed' });
  }
}
