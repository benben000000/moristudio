# Size and usage budgets

These are the limits the site is built to stay inside. Check them before a
release and once a month for Netlify and Apps Script usage.

## Page weight budgets

| Page | Budget (transfer, compressed) | What loads on first visit | Measured (local, uncompressed) |
| --- | --- | --- | --- |
| `index.html` | **under 1.5 MB** | HTML, CSS, JS, fonts, bird sprite, photos in view | 492 KB, 24 responses |
| `archive.html` | **under 4 MB** | HTML, CSS, JS, fonts, first 12 photos only | 673 KB, 33 responses, 18 photo URLs |
| One lightbox image | **under 500 KB** | the full-size `.webp` in `data-full` | 197 KB largest |

Measured on 18 Dec 2026 by `tests/budget.py` (local server, uncompressed, 1366×900
headless Chromium). Real Netlify transfers are smaller with compression.

Rules that keep the budgets:

- Every photo in `index.html` and `archive.html` uses `<picture>` with AVIF
  first, WebP second and the original JPEG/PNG as the last fallback, plus
  `srcset` and `sizes`.
- New photos get `-480` and `-960` AVIF/WebP sizes plus a full-size WebP.
  Run `python scripts/optimize_images.py` after adding originals to
  `assets/photos/` (needs Pillow with AVIF support).
- The archive shows 12 photos at a time. The rest are in the DOM but
  `display: none` (`loading="lazy"`) and load only after **show more**, so the
  first visit never downloads all 85 photos.
- Only the first photos on each page load eager. All others are lazy.
- CSS and JS files are cached for a year and get a `?v=<hash>` version in the
  HTML. HTML is always revalidated (`max-age=0, must-revalidate`).
- The visit counter sends small batched events to Apps Script, not to Netlify.

Run the budget check locally:

```bash
python tests/budget.py
```

It starts a small local server, loads both pages in headless Chromium and
prints the bytes transferred, request count and the largest files. It fails
if a budget is exceeded.

## Netlify monthly budget

Netlify changed its Free plan in September 2025.

- **Legacy Free plan** (accounts created before 4 September 2025):
  100 GB bandwidth per month and 300 build minutes per month.
- **Credit-based Free plan** (newer accounts): 300 credits per month shared by
  everything on the team. A production deploy costs 15 credits, bandwidth
  costs 20 credits per GB (Netlify docs), and web requests cost 2 credits per
  10,000. When credits reach zero every site on the team pauses until the
  next cycle.

Check which plan the site is on: Netlify dashboard → **Team → Billing** or
**Usage**. Read the real numbers there, not from memory.

### Working budget (credit-based plan, 300 credits)

| Item | Credits / month |
| --- | --- |
| Production deploys (up to 10) | 150 |
| Bandwidth left for visitors | 150 ≈ 7.5 GB |
| Web requests | included in the same pool |

With the homepage at about 0.6–1.2 MB per visit, 7.5 GB is roughly **6,000 to
12,000 homepage visits per month**. Archive visits cost more (about 1–2 MB
each with the 12-photo page limit), so count them at about half that.

On the legacy plan (100 GB), the same traffic is well inside the allowance.

### Monthly check (5 minutes)

1. Netlify → **Usage**: bandwidth, requests, deploys. Write the number down.
2. If bandwidth is above 70% of the budget, look at
   `tests/budget.py` output and the analytics **Pages** view for the archive.
3. Check that deploys are not being run more than needed (each production
   deploy costs credits on the credit-based plan; preview deploys are free).
4. Netlify emails usage warnings at 50%, 75% and 100%.

## Apps Script quotas (consumer Gmail account)

| Limit | Value | How the site stays under it |
| --- | --- | --- |
| Script run time | 6 min per call | all calls do one sheet read/write |
| Trigger run time | 90 min per day | one daily `runDailyMaintenance` |
| URL Fetch calls | 20,000 per day | none on the booking path |
| Email recipients | 100 per day | the desk does not send email from Apps Script |
| Properties read/write | 50,000 per day | login checks read `ADMIN_KEY`; a key change writes it once |
| Cache | 100 KB per key, 6 h max | rate-limit counters and 1 h sessions |
| Simultaneous executions | 30 per user | LockService serialises writes |

Rate limits built into `Code.gs` (per hour/day unless noted):

- Bookings: 5 per visitor, 40 total per hour.
- Analytics events: 300 per visitor per day, 4,000 total per hour.
- Availability: 80 per visitor and 1,500 total per 10 minutes.
- Visitor lookup: 30 per 10 minutes. Content: 240 per 10 minutes.
- Media: 60 per 10 minutes. Login failures: 5 per client id and 30 total per
  15 minutes.

The `Ops` tab shows alerts when bookings pass 12 in an hour or failed
sign-ins pass 10 in an hour. The `Events` tab is capped at 50,000 rows and
pruned to 400 days.

## Retention

| Data | Kept for | Removed by |
| --- | --- | --- |
| Pending / confirmed bookings | up to 1 year after the booking date | `runDailyMaintenance` (daily trigger) or admin **purgeOld** |
| Cancelled bookings | 90 days after creation | same |
| Deleted bookings (`Deleted` tab) | kept for audit; trim by hand if needed | manual |
| Ops log | last 5,000 rows | rolling cap in `Code.gs` |
| Events (analytics) | 400 days / 50,000 rows | `pruneEvents_` on each track call |
| Uploaded media | oldest archive files removed when Drive folder passes 5 GB | `pruneMedia_` |

## Privacy notice (short version)

The booking form sends name, email, mobile number, chosen day and time,
purpose, number of people and notes to the studio's private Google Sheet.
Only the Mori Studio team can open it; Google stores it for the studio. The
visit counter uses a random browser ID and never receives booking fields.
Pending and confirmed requests are kept for up to one year; cancelled
requests for 90 days. Ask for a correction or deletion at
themoristudioph@gmail.com with your reference.
