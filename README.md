# Det 250 LLAB Hub (A5 Hub)

Landing page for **AFROTC Detachment 250**. Standalone planning tools and live Spring 2027 reference workbooks. Everything runs client-side in the browser; no servers, no accounts, no AI.

| Path | What it is |
| --- | --- |
| `/` | The A5 Hub landing page (`index.html`, `css/hub.css`, `js/hub.js`) |
| `/opord/` | **SPMT OPORD Generator** - builds the weekly Det 250 SPMT OPORD `.docx` in the browser (Ames weather, DAFI 90-802 risk presets, weekly hours checks). See [opord/README.md](opord/README.md) |
| `/sheets/` | **Digital Objective Sheet** - iPad page where trainers load the week's digital packet exported from the Objective Tracker, pick their name, mark proficiencies (Ka/Kb/P1/P2/P3, A, NCG) and submit. Submit sends the submission to the A5 Google Drive submissions folder through a Google Apps Script web app. |
| `/sheets/collector/` | **Objective Sheet Collector** - combines trainer submission `.json` files (downloaded from the Drive folder) and returned PDF/image sheets into one Excel workbook laid out like the Master Sheet. Runs in the browser. |
| Objective Tracker | Linked from the hub: <https://dylan1806.github.io/ObjectiveTracker/> (separate repo, has a `← A5 Hub` link back here) |
| `/weekly-conops/` | **Weekly CONOPS** - lists posted weekly CONOPS files from `data/conops.json`, newest first, with a link to the full SharePoint folder. |
| Quick links | LLAB Schedule, Weekly CONOPS, S27 Objective Guide, and POCIC Information at the top of the homepage. The S27 Objective Tracker workbook on SharePoint is in the A5 Director folder. |

## Editing homepage links

Edit `HUB_LINKS` at the top of `js/hub.js`. Set a link's `url` to a full http(s) URL or a relative path starting with `./`. An empty `url` displays **Link coming soon**. The homepage reads all of its links from this object.

## Adding a Weekly CONOPS week

Edit `data/conops.json`. It is a JSON array. To add a week, append one object with the training-week number, a short title, and the file URL:

```json
[
  {"week": 1, "title": "TW 1 CONOPS", "url": "https://example.com/tw1"},
  {"week": 2, "title": "TW 2 CONOPS", "url": "https://example.com/tw2"}
]
```

The page sorts by `week` on its own. The highest week becomes the **This week** button; earlier weeks list below it, newest first. Leave the array empty (`[]`) until the first file is posted. The homepage Weekly CONOPS card shows the newest title when one exists.

## Privacy

This is a public repository. It must never contain cadet or cadre names, private dates, schedules, or tasks. The OPORD template is sanitized and `opord/tests/sanitization.test.js` guards against leaks (it also checks a local, uncommitted list of forbidden names when `OPORD_FORBIDDEN_NAMES_FILE` points to one).

## Develop

```bash
node --test opord/tests/*.test.js tests/*.test.js   # Node 18+
python3 -m http.server 8080                        # then open http://localhost:8080/
```

## Deploy

`.github/workflows/pages.yml` runs the tests and publishes the site to GitHub Pages on every push to `main`. One-time setup: **Settings → Pages → Source: GitHub Actions**. The site publishes at <https://dylan1806.github.io/A5Hub/>.
