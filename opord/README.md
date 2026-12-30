# Det 250 SPMT OPORD Generator

Builds the weekly **AFROTC Detachment 250 Standard Practical Military Training Operations Order (SPMT OPORD)** as a ready-to-route Word document, in your browser.

- **Zero AI, zero backend, zero accounts.** It is a static site (HTML + CSS + JavaScript) that edits a copy of the OPORD template's Word XML locally and hands you a `.docx`. Nothing you type or upload leaves the page.
- **Works offline** once loaded (JSZip is vendored; the template is bundled). It even works by double-clicking `index.html`.
- **Same document, filled in.** The output keeps the template's exact tables, borders, shading, fonts, both logos, page-number footer and the Risk Assessment Matrix. Filled fields lose their yellow highlight; fields you leave blank keep a `[placeholder]` **and** the highlight so nothing is missed.

## Using it

1. **Overview & Dates** - enter the Training Week number and the Monday date. Event dates, the CAO date and the OPORD date follow (CAO = Tuesday before the week, OPORD dated the Wednesday before; both can be overridden). Turn off any event that is not happening.
2. **Weather** (Overview tab) - three ways to fill Mon-Thu:
   - **Open AccuWeather (Ames, IA)** opens the 10-day page; copy it, paste it into **Paste from AccuWeather**, click **Fill from pasted AccuWeather**. High/low, precip, winds and conditions land in the right events and the OPORD keeps "Source: AccuWeather".
   - **Auto-Fill Live Ames Forecast** fetches the free, public **National Weather Service** forecast for Ames (42.0308, -93.6319) straight from your browser, falling back to **Open-Meteo**. It also fills each event's start-hour temperature, wind, and feels-like from the hourly forecast (Open-Meteo apparent temperature, or NWS hourly with the wind-chill formula). The OPORD's source label switches to NWS / Open-Meteo so it stays truthful. Pasted AccuWeather text is a daily forecast, so enter feels-like at start by hand when the hourly value is missing.
   - Or type the values by hand.
   - *Why not live AccuWeather?* AccuWeather blocks direct browser fetches without a paid API key. The link + paste box gets you the same numbers in seconds.
3. **Mon PT / Tue LLAB / Wed PT / Thu BC LLAB / Thu BCL LLAB** - mission details, Execution rows (add, duplicate, reorder, delete, or paste rows copied from Excel/Word), objectives, weather and Risk Management. Risk assessment is calculated from Severity x Probability with the DAFI 90-802 matrix. Each event starts with the standard PT or LLAB rows plus the single "Cold or freezing weather" row. You can still add, edit, or delete rows. Cold weather gear is decided only from the feels-like temperature at that event's start hour. Strictly below 20°F adds the fleece, hat, and gloves treatment. Strictly below 0°F replaces that with the parka or approved coat treatment. The daily high and low are not used.
4. **Weekly Hours & Routing** - hours are calculated from each event's start/stop (or its timed Execution rows). Thursday counts the longer of BC / BCL LLAB because a cadet attends one. Over 6.0 hours needs a Det/CC justification; over 8.0 is blocked.
5. **Download OPORD (.docx)** - file name `S27_TW#_SPMT_OPORD.docx`.

**Drafts:** the page autosaves to this browser. **Save Draft (.json)** / **Load Draft** move a week between computers. **Load Sample Week (Demo)** fills a synthetic week (placeholder names only) so you can try everything.

## Weekly CONOPS and PT Plan importers

Upload several CONOPS and PT Plan `.docx` files for one week, either together or one after another. Each file is read in the browser and assigned from its weekday and type. A single LLAB on a day becomes one combined event such as Thursday LLAB; separate BC and BCL files become two events on that day; Wednesday or Saturday LLABs get their own dated events. LLAB events with no imported file are turned off, and you can turn them back on. Descriptions, materials, and contingency plans are shown in the app as reference and are not copied into the OPORD. If the Monday date is stale, imported CONOPS dates move the week; PT-only imports use the Spring 2027 week calendar, including the spring-break gap between TW 8 and TW 9. You can reassign or remove a file; adding a file does not wipe earlier imports. Unfilled template placeholders and instructional boilerplate are skipped and flagged. Excel `.xlsx` files can still be opened, but field mapping uses Word documents.

`js/importers.js` parses the files. `js/source-import.js` extracts CONOPS / PT fields and registers the built-in importers. Extra importers can still be added with `OPORD.importers.registerImporter({ id, kind: 'conops' | 'ptplan', detect(parsed), map(parsed, week) })`.

## Deploy to GitHub Pages (standalone)

1. Create a new repository and push this folder to `main`.
2. In **Settings -> Pages**, set **Source** to **GitHub Actions**.
3. The included workflow (`.github/workflows/pages.yml`) runs the tests and publishes `index.html`, `css/`, `js/`, `assets/`.

## Tests

```
npm test        # node --test tests/*.test.js
```

Needs Node 20+. The python-docx cross-check (`pip install python-docx lxml`) and the UI smoke test (`npm i --no-save jsdom`) skip themselves if those tools are missing.

The privacy test also checks for real names. To enable that locally, put a private list (one name per line) at `../private/forbidden-names.txt` or point `OPORD_FORBIDDEN_NAMES_FILE` at one; it is deliberately not part of this repo.

## Template and privacy

`assets/opord-template.docx` is a **sanitized** copy of the Det 250 SPMT OPORD template: every week-specific field (names, dates, topics) is a generic `[placeholder]`; the tables, logos, footer and risk matrix are untouched. `tools/sanitize-template.js` recreates it from a filled-in OPORD, and `tools/embed-template.js` refreshes the offline copy in `js/template-embedded.js`. If the OPORD template changes, re-run both and `npm test`.

## Files

| Path | Purpose |
| --- | --- |
| `js/opord-model.js` | Week data model, dates / CAO, SPMT hours, risk matrix + presets, validation, drafts |
| `js/docx-builder.js` | Fills the template (25 tables), clones/removes rows, clears highlights, writes the .docx |
| `js/weather.js` | AccuWeather paste parser, NWS + Open-Meteo formatters and fetcher |
| `js/importers.js` | CONOPS / PT Plan upload slots, docx/xlsx readers, importer registry, JSON drafts, autosave |
| `js/source-import.js` | CONOPS and PT Plan field extraction, event assignment, and multi-file apply |
| `js/cold-weather.js` | Start-hour feels-like cold weather gear treatment |
| `js/preview.js` | Live preview of the generated OPORD `.docx` |
| `js/vendor/docx-preview.min.js` | Vendored docx-preview 0.3.7 (Apache-2.0) |
| `js/app.js`, `index.html`, `css/styles.css` | The UI |
| `js/vendor/jszip.min.js` | JSZip 3.10.2 (MIT / GPLv3 dual license), vendored - no CDN |
