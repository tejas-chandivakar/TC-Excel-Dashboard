<p align="center">
  <img src="docs/dashboard-light.jpg" alt="TC Excel Dashboard — Light Mode" width="100%">
</p>

<h1 align="center">TC Excel Dashboard</h1>

<p align="center">
  <strong>Drop any Excel or CSV file → get a full dashboard. Instantly. Offline.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License">
  <img src="https://img.shields.io/badge/size-174_KB-brightgreen.svg" alt="174 KB">
  <img src="https://img.shields.io/badge/offline-100%25-success.svg" alt="Offline">
  <img src="https://img.shields.io/badge/dependencies-zero-orange.svg" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/server-none_needed-blueviolet.svg" alt="No Server">
</p>

<p align="center">
  One self-contained HTML file. No install. No server. No internet.<br>
  Your data never leaves your machine — everything runs in the browser.
</p>

---

## Quick Start

1. **Download** [`dashboard.html`](dashboard.html)
2. **Double-click** to open in your browser
3. **Drop** your Excel/CSV file — done

---

## Screenshots

<table>
  <tr>
    <td><img src="docs/dashboard-light.jpg" alt="Light Mode" width="100%"><br><sub>Light Mode — KPIs, charts and toolbar</sub></td>
    <td><img src="docs/dashboard-dark.jpg" alt="Dark Mode" width="100%"><br><sub>Dark Mode</sub></td>
  </tr>
  <tr>
    <td><img src="docs/table-light.jpg" alt="Data Table" width="100%"><br><sub>Data table with conditional formatting</sub></td>
    <td><img src="docs/settings.jpg" alt="Settings" width="100%"><br><sub>Settings panel</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/dropzone.jpg" alt="Dropzone" width="50%"><br><sub>Drag and drop to start</sub></td>
  </tr>
</table>

---

## Features

### Auto-Detection
- Reads `.xlsx`, `.csv`, `.tsv` files
- Auto-detects header rows (skips title rows)
- Types every column: integer, decimal, currency, percent, date, datetime, boolean, category, text
- Uses workbook number formats for smarter detection

### Dashboard
- **KPI cards** — auto-suggested totals, averages, distinct counts + custom KPIs
- **Charts** — bar, line, area, donut, scatter, horizontal bar — chosen to fit the data
- **Data table** — search, sort, paginate, double-click to edit cells
- **Conditional formatting** — colour bars in numeric columns

### Interactivity
- **Cross-filtering** — click any chart segment to filter the whole dashboard
- **Drag & drop** — reorder chart cards by dragging
- **Expand / collapse** — make a chart full-width or half
- **Hide / show** — temporarily hide charts, restore from the hidden bar
- **Undo** — toasts with undo for destructive actions

### Analysis
- **Pivot table** — pick row, column and value fields, any aggregation
- **Calculated columns** — `[Price] * [Qty]` formula expressions
- **Data quality** — total blanks, type mismatches and duplicate rows at a glance

### Customisation
- **Light / dark theme**
- **Font size** — small, normal, large, larger
- **Table density** — compact, normal, comfortable
- **Number format** — Indian (`1,00,000`) or international (`100,000`)
- **Currency** — INR, USD, EUR, GBP, JPY
- **Date patterns** — DD/MM/YYYY, YYYY-MM-DD and more
- **Column format** — type, name, decimals, visibility, order
- **Chart editor** — type, axis, aggregation, colour

### Date Filters
Quick filter buttons: **7 days**, **30 days**, **90 days**, **YTD**, **All**

### Multi-Sheet
Switch between sheets in workbooks with multiple tabs.

### Export
| Format | Details |
|--------|---------|
| **Excel (.xlsx)** | Real dates and numbers, formats preserved |
| **CSV** | Comma-separated, UTF-8 |
| **Chart PNG** | Any chart, one click |
| **Print / PDF** | Browser print dialog |
| **Config (.json)** | Export/import your layout and settings |

### Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `/` | Focus search |
| `Esc` | Clear cross-filter |
| `Ctrl+O` | Open file |
| `D` | Toggle dark mode |
| `← →` | Previous / next page |
| `?` | Shortcuts help |

---

## Browser Support

| Browser | Minimum Version |
|---------|----------------|
| Chrome / Edge | 80+ |
| Firefox | 113+ |
| Safari | 16.4+ |

Requires `CompressionStream` / `DecompressionStream` for `.xlsx` files.

---

## Build from Source

```sh
npm install
npm run build
```

Writes `dashboard.html` (~174 KB) with all JS and CSS inlined via esbuild.

---

## Project Structure

| File | Purpose |
|------|---------|
| `src/app.js` | Main app — rendering, dialogs, events |
| `src/state.js` | State management, filtering, cross-filter, calculated columns |
| `src/parse.js` | File reading (xlsx/csv/tsv) |
| `src/detect.js` | Column type detection and coercion |
| `src/format.js` | Number, currency, percent and date formatting |
| `src/suggest.js` | Auto-suggest KPIs and chart types |
| `src/charts.js` | SVG chart rendering (line, bar, area, donut, scatter) |
| `src/aggregate.js` | Aggregation functions (sum, avg, count, min, max, median) |
| `src/export.js` | Excel, CSV, PNG export |
| `src/settings.js` | Settings persistence and config export/import |
| `src/dom.js` | DOM helpers and SVG icons |
| `src/ui.js` | Dialog and toast components |
| `src/style.css` | Design tokens, components, light/dark themes |
| `build.mjs` | esbuild bundler → single HTML file |

Excel reading/writing powered by [WebToXL](https://github.com/tejas-chandivakar/WebToXL).  
Charts are hand-drawn SVG — zero charting dependencies.

---

## Known Limits

- Performance degrades past ~100,000 rows (parsing runs on the main thread)
- Formulas arrive as their last calculated value, not as formulas
- Merged cells and stacked headers may need the header row set manually
- European number format (`1.234,56`) is not parsed
- On `file://` some browsers restrict `localStorage` — serve over HTTP if settings don't persist

---

## License

[MIT](LICENSE)
