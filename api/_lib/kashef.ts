// Shared settings for the Kashef Al-Durar control panel (/kashef-admin/). Its server parts (push, Play numbers)
// are reached through api/athkari-push.ts and api/athkari-play-stats.ts with {app: 'kashef'}.
// The app has its own Firebase project, separate from Athkari. Its values come from Vercel env vars,
// so connecting the project needs no code change:
//   KASHEF_FIREBASE_PROJECT   the Firebase project id
//   KASHEF_FIREBASE_WEB_KEY   the project's public web API key (not a secret; it is in every APK too)
// The panel page itself has the same two public values in src/kashef-admin/config.ts.
//   KASHEF_SERVICE_ACCOUNT    the service-account JSON key (secret): push notifications + Play reports
import { serviceAccount, type ServiceAccount } from '../athkari-push';

export const KASHEF_PACKAGE = 'com.kashefaldurar.kashef_aldurar';
export const KASHEF_ADMIN_EMAIL = 'abwwydtwlydahmd@gmail.com';

export interface KashefConfig { projectId: string; apiKey: string }

export function kashefConfig(env: NodeJS.ProcessEnv = process.env): KashefConfig | null {
  const projectId = (env.KASHEF_FIREBASE_PROJECT || '').trim();
  const apiKey = (env.KASHEF_FIREBASE_WEB_KEY || '').trim();
  if (!/^[a-z0-9-]{4,40}$/.test(projectId) || !/^[A-Za-z0-9_-]{20,60}$/.test(apiKey)) return null;
  return { projectId, apiKey };
}

export function kashefServiceAccount(env: NodeJS.ProcessEnv = process.env): ServiceAccount | null {
  // ?? '' مقصود: undefined كان هيخلي serviceAccount ياخد قيمته الافتراضية، وهي مفتاح أذكاري
  return serviceAccount(env.KASHEF_SERVICE_ACCOUNT ?? '');
}

/** The email behind a Firebase ID token of the Kashef project (Google checks it), or null. */
export async function kashefTokenEmail(cfg: KashefConfig, idToken: string): Promise<string | null> {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${cfg.apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
  });
  if (!r.ok) return null;
  const d = (await r.json().catch(() => ({}))) as { users?: { email?: string }[] };
  return d.users?.[0]?.email?.toLowerCase() ?? null;
}
