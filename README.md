# AS Vidojevica — Exposure Time Calculator (Milanković 1.4 m)

Interactive web Exposure Time Calculator (ETC) for the **1.4 m Milanković telescope** (0.65× focal reducer + **Andor iKon-L 936** CCD) at **Astronomical Station Vidojevica**, Astronomical Observatory of Belgrade.

Built on Michal Bílek's empirically calibrated ETC physics model (27 September 2024), with an interactive daylight interface (English / Serbian), Liverpool Telescope-style multi-curve explorer, mirror degradation & light pollution projections, and PNG/CSV export.

## Package Contents

- `index.html`, `styles.css`, `js/` — Modular static web app (zero dependencies, zero build step, no backend required). Recommended for hosting on `vidojevica.aob.rs`, any web server, or GitHub Pages.
- `vidojevica-etc-google-sites.html` — Single self-contained HTML file with all CSS and JavaScript inlined. Ready to paste directly into **Google Sites**, or open locally by double-clicking in any browser.

---

## How to Publish

### Option 1: Observatory Web Server (`vidojevica.aob.rs` / Apache / Nginx / Joomla)

1. Upload `index.html`, `styles.css`, and the `js/` folder to a directory on the web server (for example, `https://vidojevica.aob.rs/etc/`).
2. No PHP, Python, Node.js, or database is required — all calculations run client-side in the browser.
3. Optional: to embed inside a Joomla article, use an `<iframe>` pointing to that directory URL with `width="100%"` and `height="1200"`.

### Option 2: Google Sites (Quick Testing & Sharing)

1. Open [sites.google.com](https://sites.google.com) and open/create a page.
2. Click **Insert → Embed → Embed code**.
3. Copy the entire contents of `vidojevica-etc-google-sites.html` and paste it into the code box.
4. Click **Next**, then **Insert**.
5. Drag the embed box to full page width and pull the bottom edge down (~1200 px tall) so the calculator and charts display cleanly.
6. Click **Publish** and share the link.

### Option 3: GitHub Pages

1. Create a GitHub repository (e.g. `vidojevica-etc`) and upload `index.html`, `styles.css`, `js/`, and `README.md` to the repository root.
2. Go to **Settings → Pages → Build and deployment → Source: Deploy from a branch**, select `main` and `/ (root)`, and click **Save**.
3. The live ETC will be available at `https://<username>.github.io/vidojevica-etc/`.

### Option 4: Quick Local Test (No Server Needed)

- Double-click `vidojevica-etc-google-sites.html` to open it directly in Chrome, Firefox, or Safari.
- Or run a local server for the modular version:
  ```bash
  python3 -m http.server 8000
  ```
  and open `http://localhost:8000/`.

---

## Key Features

- **Calculator**: Computes exposure time for a target S/N, S/N reached in a given total time, single-frame CCD saturation time (`62,000 ADU`) with peak pixel well-fill indicator, noise variance budget (source / sky / dark / readout), and interactive charts (*S/N vs exposure time*, *Time vs magnitude*, *All-filter comparison*).
- **Point & Extended Sources**: Supports circular or square apertures (including the `n·√2` convention for `n-σ` deep-imaging surface brightness limits in `10″×10″` boxes).
- **All 8 Vidojevica Filters**: `B, V, R, I, L, Hα, Hcont, S II` with live wavelength bandpass display.
- **Multi-Curve Explorer**: Square 1:1 interactive zoomable plots (drag to box-zoom, scroll wheel, Shift+drag pan, double-click reset) comparing exposure times across multiple S/N targets, all 8 filter bands, CCD saturation across all 8 filters, side-by-side `L` & `V` `10″×10″` deep surface-brightness limits (`1σ–5σ`), sky/lunar conditions, and aperture sizes, with CSV/PNG export.
- **Site & Mirror Evolution**: Interactive zoomable projections of deep-imaging surface-brightness limits vs year under mirror coating degradation (`1 mag / 5 yr`), optional mirror recoating, and light-pollution trends (`0.6–1.0 mag / 5 yr`).
- **Bilingual (EN / SR)** and shareable URL permalinks (when hosted on a web server / GitHub Pages).

## Attribution

Physics model and empirical 2024 calibration constants for the 1.4 m Milanković telescope: **Michal Bílek** (Astronomical Observatory of Belgrade / Astronomical Station Vidojevica, 27 September 2024).
