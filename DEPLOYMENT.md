# Deployment and secret checklist

Use this list before every production release, and on the first release after
this remediation.

## Before you push

- [ ] `git status` shows no `apps-script/`, `Scrapling/`, `mori_assets/`,
      `.cloud-attachments/` or `.freebuff/` files staged (they are ignored).
- [ ] Search the whole site for secrets:
      `grep -rInE "mori-2027|ADMIN_KEY|msk_|AKfycb|private_key|client_secret" --include="*.html" --include="*.js" --include="*.css" --include="*.json" .`
      The only allowed hits are the old-key cleanup in `assets/js/auth.js`
      and the key name inside `apps-script/Code.gs` (which is not pushed).
- [ ] No Google API keys, spreadsheet IDs meant to be private, or tokens in
      any file. The site only knows the public Apps Script `/exec` URL in
      `assets/js/config.js`.
- [ ] Run the checks:
      `python scripts/fingerprint.py` (after any CSS or JS edit),
      `python tests/budget.py` and `python tests/frontend_test.py`.
- [ ] Run the Apps Script tests: `node apps-script/tests/api.test.js`.
- [ ] Generated photo sizes exist (`python scripts/optimize_images.py` after
      adding originals to `assets/photos/`).

## Deploy order

1. **Apps Script first** when the frontend depends on new API behaviour
   (this release does: `login` session tokens, `idem`, `hp`, `elapsed`,
   `ops`, `saveContent` via POST, public `/content` GET).
2. In the Apps Script editor, run `generateAdminKey` (rotates the key), copy
   the new `msk_...` value, then **Deploy → Manage deployments → Edit → New
   version → Deploy**. After that, the desk key can also be changed from the
   admin desk: **Security → Change the desk key** (8 to 128 characters; this
   ends every old session).
3. Make `runDailyMaintenance` daily trigger and run `authorize` once if Drive
   permission is missing.
4. Test the production endpoint with a safe request:
   `?action=health` and `?action=availability&from=YYYY-MM-DD&to=YYYY-MM-DD`.
   Check that no name, email, phone or note appears in the answer.
5. Test one real booking on a staging sheet or a day far in the future, then
   cancel it on the desk.
6. Push the site to `main`. Netlify deploys with no build command and publish
   directory `.`.
7. Check the Netlify deploy log for leaked environment values.
8. Open `https://moristudiodemo.netlify.app/studio-admin.html` in a fresh
   tab: only the sign-in box must show, and the network tab must show no
   `bookings`, `content` or `ops` request until sign-in.
9. Open the homepage and archive on a phone-sized window: the booking form
   works, the archive shows 12 photos and **show more**.

## Secrets that must be rotated or retired

- [ ] **Old desk key `mori-2027-desk-8f3k`** was hard-coded in the earlier
      version of the script and in the repo history. It is now dead: the
      script reads only the `ADMIN_KEY` Script Property. Make sure the live
      deployment runs the new `Code.gs` and that `ADMIN_KEY` holds a fresh
      `msk_...` key.
- [ ] **Google Sheet sharing**: set to *Restricted*; remove "anyone with the
      link" access. Share only with studio admins.
- [ ] If any other key was ever pasted in chat, a commit or a screenshot,
      rotate it the same way.

## Staging and production

- Keep two spreadsheets: `Mori Studio — Bookings` (production) and
  `Mori Studio — Bookings (staging)`.
- Keep two Apps Script projects (one bound to each sheet) if you want to test
  script changes safely. A staging copy of `assets/js/config.js` is enough
  to point a local page at the staging `/exec` URL; never commit that URL
  over the production one.
- Confirm `assets/js/config.js` on `main` points at the production `/exec`.

## After deploy

- [ ] `robots.txt` and `sitemap.xml` load and list only the homepage and the
      archive.
- [ ] `studio-admin.html`, `analytics.html` and `featured.html` return
      `noindex` and are not in the sitemap.
- [ ] `_headers` is active: assets return long-lived cache headers, HTML
      returns `max-age=0, must-revalidate` (check with the browser network
      tab).
- [ ] Netlify usage page shows the month's bandwidth and deploys; write it in
      your notes (see `BUDGETS.md`).
