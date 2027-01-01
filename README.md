# Det 250 LLAB Hub (A5 Hub)

Landing page for **AFROTC Detachment 250**. Standalone planning tools and live Spring 2027 reference workbooks. Everything runs client-side in the browser; no servers, no accounts, no AI.

| Path | What it is |
| --- | --- |
| `/` | The A5 Hub landing page (`index.html`, `css/hub.css`, `js/hub.js`) |
| `/opord/` | **SPMT OPORD Generator** - builds the weekly Det 250 SPMT OPORD `.docx` in the browser (Ames weather, DAFI 90-802 risk presets, weekly hours checks). See [opord/README.md](opord/README.md) |
| `/sheets/` | **Digital Objective Sheet** - iPad page where trainers load the week's digital packet exported from the Objective Tracker, pick their name, mark proficiencies (Ka/Kb/P1/P2/P3, A, NCG) and submit. Submit sends the submission to the A5 Google Drive submissions folder through a Google Apps Script web app. |
| `/sheets/collector/` | **Objective Sheet Collector** - combines trainer submission `.json` files (downloaded from the Drive folder) and returned PDF/image sheets into one Excel workbook laid out like the Master Sheet. Runs in the browser. |
| Objective Tracker | Linked from the hub: <https://dylan1806.github.io/ObjectiveTracker/> (separate repo, has a `← A5 Hub` link back here) |
| `/weekly-conops/` | **Weekly CONOPS** - features the current or next training week from `data/conops.json`, lists the other weeks, and links the full SharePoint folder. |
| `/pocic/` | **POCIC Information** - submission process status and downloadable POCIC templates. |
| Quick links | LLAB Schedule, Weekly CONOPS, S27 Objective Guide, and POCIC Information at the top of the homepage. The S27 Objective Tracker workbook on SharePoint is in the A5 Director folder. |

## Editing homepage links

Edit `HUB_LINKS` at the top of `js/hub.js`. Set a link's `url` to a full http(s) URL or a relative path starting with `./`. An empty `url` displays **Link coming soon**. The homepage reads all of its links from this object.

## Editing POCIC Information

Edit `POCIC_CONFIG` at the top of `js/pocic.js`. Set `submissionProcessUrl` to a full https:// link when the submission process is ready; leave it as `''` to keep **Coming soon**. Template `shareUrl` values are the original SharePoint sharing links. The page adds `download=1` so each click saves a personal copy. Keep the matching download links in `pocic/index.html` in the same order if you change a template URL.

## Editing Weekly CONOPS

Edit `data/conops.json`. It is a JSON array of training weeks. Each object needs:

- `week`: training-week number
- `title`: short label, such as `TW 1 CONOPS`
- `start` / `end`: LLAB dates as `YYYY-MM-DD`
- `llabs`: LLAB names, each starting with the day (`Tue: …`)
- `url`: SharePoint folder for that week

```json
{
  "week": 1,
  "title": "TW 1 CONOPS",
  "start": "2027-01-19",
  "end": "2027-01-21",
  "llabs": ["Tue: Example LLAB", "Thu: Example LLAB"],
  "url": "https://example.com/week-1"
}
```

The page picks the featured week from today's date in America/Chicago: the first week whose `end` is today or later. After the last week ends, it keeps that last week. The featured card says **This week: TW n** during that Monday–Sunday week, otherwise **Up next: TW n**. Add `?date=YYYY-MM-DD` to the homepage or `/weekly-conops/` to preview another day.

## Privacy

This is a public repository. It must never contain cadet or cadre names. The Spring 2027 LLAB schedule in `data/conops.json` is the public Weekly CONOPS list. The OPORD template is sanitized and `opord/tests/sanitization.test.js` guards against leaks (it also checks a local, uncommitted list of forbidden names when `OPORD_FORBIDDEN_NAMES_FILE` points to one).

## Develop

```bash
node --test opord/tests/*.test.js tests/*.test.js   # Node 18+
python3 -m http.server 8080                        # then open http://localhost:8080/
```

## Cache busting

Local stylesheets, scripts, and data fetches use the query string `?v=__ASSET_VERSION__`. That placeholder is the single version value for the site. The Pages workflow replaces `__ASSET_VERSION__` with the commit SHA on each deploy, so browsers load fresh CSS, JS, and `data/conops.json` after an update. HTML pages also send `<meta http-equiv="Cache-Control" content="no-cache">`.

If you publish without that workflow, replace every `__ASSET_VERSION__` with a new value on each update.

## Deploy

`.github/workflows/pages.yml` runs the tests and publishes the site to GitHub Pages on every push to `main`. One-time setup: **Settings → Pages → Source: GitHub Actions**. The site publishes at <https://dylan1806.github.io/A5Hub/>.
