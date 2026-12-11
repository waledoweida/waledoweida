// POST /api/athkari-play-stats {app: 'kashef', idToken} — Google Play numbers of Kashef Al-Durar for the control panel.
// Same daily CSV reports as Athkari (same developer account bucket), read with the Kashef service account,
// which needs "View app information and download bulk reports" in Play Console.
// Lives in _lib and is reached through api/athkari-play-stats.ts (the Hobby plan's 12 functions are all taken).
import type { ApiRequest as VercelRequest, ApiResponse as VercelResponse } from './types';
import { jsonBody, limitKey, sendJson } from './http';
import { hit } from './ratelimit';
import { accessToken } from '../athkari-push';
import { BUCKET, decode, mergeDays, months, parseCsv, totals } from '../athkari-play-stats';
import { KASHEF_ADMIN_EMAIL, KASHEF_PACKAGE, kashefConfig, kashefServiceAccount, kashefTokenEmail } from './kashef';

const SCOPE = 'https://www.googleapis.com/auth/devstorage.read_only';

/** The report object name for one kind (installs, ratings, crashes) and month (YYYYMM). */
export function reportName(kind: string, month: string): string {
  return `stats/${kind}/${kind}_${KASHEF_PACKAGE}_${month}_overview.csv`;
}

async function readReport(token: string, kind: string, month: string): Promise<Record<string, string>[] | 'denied'> {
  const r = await fetch(`https://storage.googleapis.com/storage/v1/b/${BUCKET}/o/${encodeURIComponent(reportName(kind, month))}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (r.status === 404) return []; // no report yet (app not published that month)
  if (r.status === 401 || r.status === 403) return 'denied';
  if (!r.ok) throw new Error('gcs ' + r.status);
  return parseCsv(decode(new Uint8Array(await r.arrayBuffer())));
}

export async function kashefPlayHandler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return sendJson(res, 405, { ok: false }); }
  const cfg = kashefConfig();
  const sa = kashefServiceAccount();
  if (!cfg || !sa) return sendJson(res, 503, { ok: false, error: 'not_configured' });
  if (!(await hit('kashef-play:' + limitKey(req), 60, 3600))) return sendJson(res, 429, { ok: false, error: 'too_many' });

  const body = jsonBody(req);
  const idToken = typeof body?.idToken === 'string' ? body.idToken : '';
  if (!idToken) return sendJson(res, 400, { ok: false, error: 'bad_request' });
  let email: string | null;
  try { email = await kashefTokenEmail(cfg, idToken); } catch { return sendJson(res, 502, { ok: false, error: 'auth_unreachable' }); }
  if (email !== KASHEF_ADMIN_EMAIL) return sendJson(res, 401, { ok: false, error: 'not_admin' });

  try {
    const token = await accessToken(sa, SCOPE);
    const ms = months(new Date(), 12).reverse();
    const read = async (kind: string) => {
      const all: Record<string, string>[] = [];
      for (const m of ms) {
        const rows = await readReport(token, kind, m);
        if (rows === 'denied') return 'denied' as const;
        all.push(...rows);
      }
      return all;
    };
    const [inst, rate, crash] = await Promise.all([read('installs'), read('ratings'), read('crashes')]);
    if (inst === 'denied' || rate === 'denied' || crash === 'denied') {
      return sendJson(res, 403, { ok: false, error: 'no_access', account: sa.client_email });
    }
    const all = mergeDays(inst, rate, crash);
    return sendJson(res, 200, { ok: true, days: all.slice(-90), totals: totals(all) });
  } catch {
    return sendJson(res, 502, { ok: false, error: 'read_failed' });
  }
}
