# TC Excel Dashboard

Drop in any Excel or CSV file and get a dashboard — KPIs, charts and a data table — built automatically from whatever columns the file happens to have.

It is **one offline HTML file**. Double-click it and it opens in your browser. No server, no install, no internet. Your data never leaves the machine: the file is read and rendered entirely in the browser.

## Use it

Open `dashboard.html`. That's it.

## What it does

**Reads**
- `.xlsx`, `.csv`, `.tsv` (old `.xls` is detected and explained, not read)
- Picks the header row itself, skipping title rows above it — and you can override it
- Multiple sheets, switchable by tab

**Works out each column's type** — integer, decimal, amount, percent, date, date-time, yes/no, category or text — using both the values and the cell's number format from the workbook.

**Builds the dashboard from the data**
- KPI cards: row count, totals, averages, distinct counts
- Charts chosen to suit the columns: line for a date against a number, bar for a category, donut when a category has few values, scatter for two numbers
- Data table with search, sort, pagination and double-click to edit a cell

**Lets you change the formatting**
- Column type, name, visibility and order
- Decimals, Indian (`1,00,000`) or international (`100,000`) grouping, currency symbol
- Date patterns (`DD/MM/YYYY`, `YYYY-MM-DD` and others)
- Charts: type, columns, aggregation and colour

**Filters** by category, number range or date range — KPIs, charts and table all follow.

**Exports** to `.xlsx` (real dates and numbers, formats preserved), CSV, chart PNG, or print/PDF.

**Settings** — light/dark theme, number grouping, default currency and date format, page size — are kept in the browser, and column formats can be remembered per file.

## Build it yourself

The single HTML file is built from `src/` with esbuild.

```sh
npm install
npm run build
```

That writes `dashboard.html` with all JavaScript and CSS inlined.

## How it is put together

| Path | What it holds |
| --- | --- |
| `src/parse.js` | Reads the uploaded file into columns and records |
| `src/detect.js` | Works out column types and coerces values |
| `src/format.js` | Number, currency, percent and date formatting |
| `src/suggest.js` | Chooses the KPIs and charts for the data |
| `src/charts.js` | Line, bar, donut and scatter charts, drawn as SVG |
| `src/state.js` | State, filtering, sorting |
| `src/app.js` | Rendering and all the dialogs |
| `src/export.js` | Excel, CSV and PNG export |
| `src/style.css` | Design tokens and components, light and dark |
| `build.mjs` | Bundles the above into `dashboard.html` |

Excel is read and written by [WebToXL](https://github.com/tejas-chandivakar/WebToXL). Charts are hand-drawn SVG, so there is no charting dependency and the bundle stays around 150 KB.

## Known limits

- Beyond roughly 100,000 rows the page gets slow — parsing runs on the main thread.
- Formulas come through as their last calculated value, not as formulas.
- Merged cells and stacked headers may need the header row set by hand.
- Numbers written the European way (`1.234,56`) are not parsed.
- On `file://` some browsers restrict `localStorage`, so saved settings may not persist; serving the file over HTTP avoids that.

## Licence

MIT
