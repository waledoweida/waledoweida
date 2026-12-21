# waledoweida.com

Static personal/business site for وليد أحمد علي أبوعويضة, hosted on Vercel (DNS at GoDaddy).

## RED LINE — the wedding invitation is off-limits

**Never modify, move, rename, reformat, "fix", optimize or delete anything under:**

- `wedding/` (the invitation page and all its assets)
- `فرح/` (the shortcut that redirects to `/wedding/`)

This applies to every kind of change and to every request, now or later: content, design,
security hardening, accessibility, validation fixes, dependency updates, link checks, bulk
find-and-replace, formatting, build scripts. Site-wide changes must exclude these paths.
The owner has decided the page stays exactly as it is. Do not touch it as a side effect of
any other request. The only exception is a request from the owner that explicitly names the
wedding page and asks to change it — and even then, confirm with them before doing anything.

A CI check (`.github/workflows/protect-wedding.yml`) fails any pull request or push that
changes these paths.

> خط أحمر: دعوة الفرح (`wedding/` و `فرح/`) ممنوع أي تعديل أو تحديث عليها نهائيًا.

## Layout

- `index.html` — Arabic home (RTL), `en/index.html` — English home (LTR)
- `style.css`, `main.js` — shared by both home pages (bump the `?v=` query when changed). The WhatsApp number in `main.js` (`var WA`) is written by the build from `content/site.json`: change it there, not in `main.js`.
- Scripts: edit the readable sources in `src/` (`src/main.js`, `src/admin/*.js`; kept off the site by `.vercelignore`).
  `tools/build_js.py` (part of `build_all.py`, needs `npm ci` for terser) writes the minified `main.js` and `admin/*.js`
  with no comments, so the browser's F12 shows nothing of how the site works. Never edit the minified files.
- Services counter: `content/site.json` `counter` (base + start). The build writes `api/_lib/counter-start.ts`;
  `api/counter.ts` works out the live number on the server (`api/_lib/counter.ts`) and the page only fetches the result.
- `404.html`, `robots.txt`, `sitemap.xml`, `app-ads.txt` (AdMob seller line for the Ostora game; Google Play lists this site as its developer website), icons, `og.png`, `profile.jpg`, `avatar.jpg`
- Photos: `python3 tools/make_photos.py PHOTO --hero X1,Y1,X2,Y2 --face X1,Y1,X2,Y2` makes the hero photo, the avatar,
  the round photo in `og.png` and all the icons from one portrait; then bump the `?v=` of `og.png` and the icons.
- Home pages carry a Content-Security-Policy meta; keep styles out of inline `style=""` attributes.
- `.vercelignore` keeps repo-only files (`CLAUDE.md`, `tools/`, `tests/`, …) off the published site.
- **Content lives in `content/*.json`** (`site`, `home`, `countries`, `articles`, `icons`); the generated pages are committed.
  `python3 tools/build_all.py` rebuilds everything from it: the content sections of the home pages (`tools/build_home.py`
  fills the sections in place; head/header/scripts stay hand-written in the HTML), the country pages
  (`tools/build_countries.py`, also keeps their `vercel.json` header rules in sync and deletes pages of removed countries),
  the blog (`tools/build_blog.py`; article bodies use the simple text format in `tools/content.py`), `sitemap.xml` and the
  review page, plus the FAQ page (`tools/build_faq.py`: `faq/`, `en/faq/` from `home.json` faq; the home page has no FAQ
  section, the menu and footer link to it). Edit the JSON (or use `/admin/`), run `npm ci` once, then `build_all.py` (Python 3.11+), commit both.
- Years of experience: `content/site.json` `experience_since` (2017). In any content text `{years}` becomes the count and
  `{years_unit}` the word (سنين/سنة, years); `build-pages.yml` also runs every 1 January so the number goes up by itself.
- Page writes and deletes go through `build_blog.write()` / `safe_path()` / `remove_page()`, which refuse paths outside the repo or under `wedding/` / `فرح/`; `sync_vercel()` rewrites only `vercel.json`.

## Hosting (Vercel) and visitor stats

- The site is served by Vercel from `main` (static files + the functions in `api/`); every merge to `main` deploys automatically, except commits that change only `content/` (`ignoreCommand` in `vercel.json`; their rebuilt pages follow in the next commit).
- `api/` is TypeScript (`npm run typecheck`, `npm test`). `track.ts` stores anonymous events (views, contact clicks, visible time; country/city from Vercel's IP headers) in Redis; `login.ts` checks `ADMIN_KEY` (5 wrong tries per 15 min per address) and sets a signed HttpOnly session cookie; `stats.ts` needs that session.
- Security headers live in `vercel.json` as an explicit list of the site's paths. `wedding/` and `فرح/` are intentionally not listed so their responses stay untouched.
- Vercel env vars: `REDIS_URL` (set by Vercel's Redis integration; or `KV_REST_API_URL` + `KV_REST_API_TOKEN` for Upstash REST), `ADMIN_KEY` and `GITHUB_TOKEN`. Never commit their values. `package.json` holds the `redis` client plus dev-only TypeScript tooling.
- The tracker lives at the top of `src/main.js` (`TRACK_URL`); `/admin/` is noindex (deliberately not named in `robots.txt`).
- `/admin/` is the owner's control panel: stats plus a content editor (`admin/editor.js`) drawn from the schema in
  `api/_lib/schema.ts`. `api/content.ts` (session required) validates a save against that schema and commits
  `content/<file>.json` through the GitHub contents API using the `GITHUB_TOKEN` env var (fine-grained, this repo only,
  Contents: read and write). `.github/workflows/build-pages.yml` then runs `build_all.py` and commits
  "Rebuild pages from content"; `vercel.json`'s `ignoreCommand` skips the deploy for the content-only commit.
  The panel shows "building" while the latest commit on `main` is an `Admin: …` save.
- Change the schema and `content/*.json` together; the API rejects files that don't match it.

## Kashef Al-Durar control panel (`/kashef-admin/`)

- A separate panel for the Kashef Al-Durar Android app (repo `waledoweida/kashef-aldurar`), not part of Athkari's.
  Own Firebase project; signs in with Firebase Auth (email/password) and reads/writes Firestore over REST.
- Written in TypeScript: `src/kashef-admin/*.ts` (`config.ts` = the project's public id + web key, `calc.ts` = pure
  numbers, tested in `tests/kashef-admin.test.js`, `admin.ts` = the page). `tsconfig.kashef-admin.json` compiles them
  to `.build/kashef-admin/`, and `tools/build_js.py` minifies them into `kashef-admin/*.js`. Never edit those by hand.
- Server parts have **no functions of their own**: the Hobby plan's 12 functions are all taken. Push and Google Play
  numbers go through `api/athkari-push.ts` / `api/athkari-play-stats.ts` with `{app: 'kashef'}`, which hand off to
  `api/_lib/kashef-push.ts` / `api/_lib/kashef-play.ts`. Athkari's behaviour is unchanged without that field.
- Vercel env vars: `KASHEF_FIREBASE_PROJECT`, `KASHEF_FIREBASE_WEB_KEY` (public, must match `config.ts`) and
  `KASHEF_SERVICE_ACCOUNT` (secret). Without them the panel shows its setup screen and the APIs answer `not_configured`.
- Update messages are always optional: the panel has no "force update" setting, by design.

## Video downloader (`/download/`)

- `download/index.html` (hand-written page, own `dl.css` / `dl.js`; not generated, not in the sitemap build) and
  `api/download.ts`, which forwards the request to a Cobalt instance and returns the download link.
- Vercel env vars: `COBALT_API_URL`, `COBALT_API_KEY`. Without them the API answers `not_configured`.
  Running the Cobalt server: `tools/cobalt/README.md`. Tests: `tests/download.test.js`.
- `download/dl.js` is written compact and comment-free by hand (not part of `build_js.py`).

## Windows video downloader (`desktop/video-downloader/`)

- WPF app on .NET Framework 4.8 (runs on every Windows 10/11, nothing to install). It drives yt-dlp, ffmpeg and deno,
  which it downloads on first run into `%LOCALAPPDATA%\WaledVideoDownloader\tools` and keeps updated (`yt-dlp -U`).
- `.github/workflows/video-downloader.yml` builds it on `windows-latest`, renders screenshots (`--shot`; RTL renders
  mirrored in RenderTargetBitmap, flip to view), runs real downloads (`--engine-test`; YouTube usually blocks GitHub's
  servers, other sites prove the path) and, on `main`, publishes `VideoDownloader.zip` as release
  `video-downloader-v<Version>` marked latest. Bump `<Version>` in the csproj for a new release.
- Its page `apps/video-downloader/` is hand-written (not in `content/apps.json`); `build_apps.HAND_WRITTEN` keeps it from being pruned.
- `apps/ostora/privacy/` is the hand-written privacy policy of the Ostoret Almalaeb game (needed by Google Play); `HAND_WRITTEN` keeps it too.
- `apps/kashef/privacy/` is the hand-written privacy policy of the Kashef Al-Durar app (needed by Google Play); `HAND_WRITTEN` keeps it too.
- `apps/halba/privacy/` is the hand-written privacy policy of the Halbat Al-Abtal fighting game (needed by Google Play); `HAND_WRITTEN` keeps it too.
- `apps/lumen/privacy/` is the hand-written privacy policy of the Lumen Wars AR game (needed by Google Play); `HAND_WRITTEN` keeps it too.

## Checks

- `npm run check` = types + API tests + HTML validation (`html-validate`, wedding excluded via `.htmlvalidateignore`).
- `.github/workflows/quality.yml` runs the same plus `npm audit` and verifies the generated pages match `content/` (runs `build_all.py`). Keep it green.
