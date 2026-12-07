import {
  FILTERS,
  FILTER_ORDER,
  TELESCOPE_PRESETS,
  SCENARIO_PRESETS,
  createDefaultParams,
  computeETC,
  formatDuration,
  formatSignificant,
  getSNRQualityKey,
} from './physics.js';
import { createTranslator } from './i18n.js';
import { renderLineChart, renderFilterBarChart, exportSvgToPng } from './charts.js';

const state = {
  lang: 'en',
  activeTab: 'calculator',
  calcChartMode: 'snr_time',
  timeUnit: 's',
  useNSigma: false,
  params: createDefaultParams(),
  explorer: {
    mode: 'snr',
    magMin: 14,
    magMax: 23,
    yLog: true,
    unit: 'min',
    showSat: true,
  },
  evolution: {
    recoatEnabled: true,
    recoatYear: 2025,
    lightPollRate: 0.6,
    deepBand: 'L',
    deepSB: 29.0,
    deepSigma: 3,
  },
  lastCalcSvg: null,
  lastExplorerSvg: null,
  lastExplorerSvgL: null,
  lastExplorerSvgV: null,
  lastExplorerCsv: '',
  lastEvoDeepSvg: null,
};

let t = createTranslator(state.lang);

const $ = (id) => document.getElementById(id);

/* ==========================================================================
   URL Permalink Encoding / Decoding
   ========================================================================== */

function loadFromURL() {
  const sp = new URLSearchParams(window.location.search);
  if (sp.size === 0) return;

  const p = state.params;
  if (sp.has('band') && FILTERS[sp.get('band')]) p.band = sp.get('band');
  if (sp.has('ext')) p.extendedSource = sp.get('ext') === '1';
  if (sp.has('mag')) p.mag = clampNum(parseFloat(sp.get('mag')), 4, 34, p.mag);
  if (sp.has('circ')) p.circularAperture = sp.get('circ') === '1';
  if (sp.has('ap')) p.apertureArcsec = clampNum(parseFloat(sp.get('ap')), 0.2, 120, p.apertureArcsec);
  if (sp.has('snr')) p.snrGoal = clampNum(parseFloat(sp.get('snr')), 0.5, 2000, p.snrGoal);
  if (sp.has('t')) p.exposureTotalSec = clampNum(parseFloat(sp.get('t')), 0.1, 1e6, p.exposureTotalSec);
  if (sp.has('t1')) p.singleFrameSec = clampNum(parseFloat(sp.get('t1')), 0.01, 7200, p.singleFrameSec);
  if (sp.has('bin')) p.binning = sp.get('bin') === '2' ? 2 : 1;
  if (sp.has('alt')) p.altDeg = clampNum(parseFloat(sp.get('alt')), 10, 90, p.altDeg);
  if (sp.has('fwhm')) p.fwhmArcsec = clampNum(parseFloat(sp.get('fwhm')), 0.4, 8, p.fwhmArcsec);
  if (sp.has('yr')) p.year = clampNum(parseFloat(sp.get('yr')), 2019, 2045, p.year);
  if (sp.has('rec')) p.yearRecoating = clampNum(parseFloat(sp.get('rec')), 2015, 2045, p.yearRecoating);
  if (sp.has('lang') && (sp.get('lang') === 'en' || sp.get('lang') === 'sr')) {
    state.lang = sp.get('lang');
    t = createTranslator(state.lang);
  }
  if (sp.has('tab') && ['calculator', 'explorer', 'evolution', 'physics'].includes(sp.get('tab'))) {
    state.activeTab = sp.get('tab');
  }
  if (
    sp.has('expMode') &&
    ['snr', 'filters', 'saturation', 'deep_lv', 'sky', 'aperture'].includes(sp.get('expMode'))
  ) {
    applyExplorerModeDefaults(sp.get('expMode'), false);
  }
}

function buildShareURL() {
  const p = state.params;
  const sp = new URLSearchParams({
    band: p.band,
    ext: p.extendedSource ? '1' : '0',
    mag: String(p.mag),
    circ: p.circularAperture ? '1' : '0',
    ap: String(p.apertureArcsec),
    snr: String(p.snrGoal),
    t: String(p.exposureTotalSec),
    t1: String(p.singleFrameSec),
    bin: String(p.binning),
    alt: String(p.altDeg),
    fwhm: String(p.fwhmArcsec),
    yr: String(p.year),
    rec: String(p.yearRecoating),
    lang: state.lang,
  });
  return `${window.location.origin}${window.location.pathname}?${sp.toString()}`;
}

function clampNum(val, min, max, fallback) {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

/* ==========================================================================
   Initialization & DOM Builders
   ========================================================================== */

function buildFilterStrip() {
  const strip = $('filter-strip');
  strip.innerHTML = '';
  for (const id of FILTER_ORDER) {
    const f = FILTERS[id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'filter-btn';
    btn.dataset.filter = id;
    btn.style.setProperty('--filter-color', f.color);
    btn.title = `${f.name} (${f.clambdaNm} nm, Δλ ${f.dlambdaNm} nm)`;
    btn.innerHTML = `<span class="filter-swatch"></span><span>${f.label}</span>`;
    btn.addEventListener('click', () => {
      state.params.band = id;
      $('scenario-select').value = 'custom';
      syncControlsFromState();
      renderAll();
    });
    strip.appendChild(btn);
  }
}

function buildPhysicsFilterTable() {
  const tbody = $('phys-filter-tbody');
  if (!tbody) return;
  tbody.innerHTML = FILTER_ORDER.map((id) => {
    const f = FILTERS[id];
    const status = f.calibrated ? 'Measured (2024)' : 'Estimated';
    return `<tr>
      <td><span class="legend-dot" style="background:${f.color}"></span><strong>${f.label}</strong> (${f.name})</td>
      <td class="num">${f.clambdaNm}</td>
      <td class="num">${f.dlambdaNm}</td>
      <td class="num">${f.cc2024}</td>
      <td class="num">${f.skySB2024.toFixed(1)}</td>
      <td class="${f.calibrated ? '' : 'muted'}">${status}</td>
    </tr>`;
  }).join('');
}

function applyTranslations() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    const translated = t(key);
    if (translated) node.textContent = translated;
  });

  // Update dynamic labels that depend on source geometry
  const labelMag = $('label-mag');
  const unitMag = $('unit-mag');
  if (state.params.extendedSource) {
    labelMag.textContent = t('targetSB');
    unitMag.textContent = 'mag/arcsec²';
  } else {
    labelMag.textContent = t('targetMag');
    unitMag.textContent = 'mag';
  }

  const labelSnr = $('label-snr');
  labelSnr.textContent = state.useNSigma && state.params.extendedSource ? t('desiredNSigma') : t('desiredSNR');
}

function syncControlsFromState() {
  const p = state.params;

  // Source geometry segmented buttons
  document.querySelectorAll('[data-source]').forEach((btn) => {
    const isExt = btn.dataset.source === 'extended';
    btn.classList.toggle('is-active', isExt === p.extendedSource);
  });

  // Filter buttons + spectrum bar
  document.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.filter === p.band);
  });
  const f = FILTERS[p.band];
  $('filter-spec-readout').textContent = `λ ${f.clambdaNm} nm · Δλ ${f.dlambdaNm} nm`;
  updateSpectrumWindow(f);

  // Magnitude slider bounds adjust smoothly for point vs extended
  const rangeMag = $('range-mag');
  if (p.extendedSource) {
    rangeMag.min = '16';
    rangeMag.max = '31';
  } else {
    rangeMag.min = '8';
    rangeMag.max = '26';
  }
  rangeMag.value = String(clampNum(p.mag, Number(rangeMag.min), Number(rangeMag.max), p.mag));
  $('input-mag').value = String(p.mag);

  // Aperture controls
  document.querySelectorAll('[data-aperture]').forEach((btn) => {
    const isCirc = btn.dataset.aperture === 'circular';
    btn.classList.toggle('is-active', isCirc === p.circularAperture);
  });
  $('range-aperture').value = String(clampNum(p.apertureArcsec, 0.5, 20, p.apertureArcsec));
  $('input-aperture').value = String(p.apertureArcsec);

  // Extended n-sigma helper visibility
  const nsigmaRow = $('nsigma-row');
  nsigmaRow.hidden = !p.extendedSource;
  if (!p.extendedSource) state.useNSigma = false;
  $('check-nsigma').checked = state.useNSigma;

  // SNR display value
  const displaySnr = state.useNSigma && p.extendedSource ? Number((p.snrGoal / Math.SQRT2).toFixed(2)) : p.snrGoal;
  $('range-snr').value = String(clampNum(displaySnr, 1, 200, displaySnr));
  $('input-snr').value = String(displaySnr);

  // Total time display in active unit
  const unitMult = state.timeUnit === 'h' ? 3600 : state.timeUnit === 'min' ? 60 : 1;
  $('input-time').value = String(Number((p.exposureTotalSec / unitMult).toPrecision(4)));
  $('select-time-unit').value = state.timeUnit;

  // Single frame exposure
  $('range-t1').value = String(clampNum(p.singleFrameSec, 1, 600, p.singleFrameSec));
  $('input-t1').value = String(p.singleFrameSec);

  // Site conditions
  $('input-alt').value = String(p.altDeg);
  $('input-fwhm').value = String(p.fwhmArcsec);
  $('input-year').value = String(p.year);
  if ($('exp-year')) $('exp-year').value = String(p.year);
  if ($('exp-mag-min')) $('exp-mag-min').value = String(state.explorer.magMin);
  if ($('exp-mag-max')) $('exp-mag-max').value = String(state.explorer.magMax);
  if ($('exp-unit')) $('exp-unit').value = state.explorer.unit;
  $('input-recoating').value = String(p.yearRecoating);

  document.querySelectorAll('[data-binning]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.binning) === p.binning);
  });

  // Sky condition selector
  let skyMode = 'dark';
  if (p.manualSkyEnabled) skyMode = 'manual';
  else if (p.skyMoonOffsetMag === -1) skyMode = 'grey';
  else if (p.skyMoonOffsetMag === -2) skyMode = 'bright';
  $('select-sky-mode').value = skyMode;
  $('manual-sky-row').hidden = !p.manualSkyEnabled;
  $('input-manual-sky').value = String(p.manualSkySB);

  // Advanced hardware fields
  $('select-telescope').value = p.telescopePreset;
  $('adv-d').value = String(p.diameterM);
  $('adv-fl').value = String(p.focalLengthMm);
  $('adv-fr').value = String(p.focalReduction);
  $('adv-obs').value = String(p.obstructPct);
  $('adv-pix').value = String(p.pixSizeUm);
  $('adv-qe').value = String(p.qe);
  $('adv-gain').value = String(p.gain);
  $('adv-dark').value = String(p.darkCurrent);
  $('adv-ron').value = String(p.readoutNoise);
  $('adv-ext').value = String(p.cExt);
  $('adv-bias').value = String(p.biasLevel);
  $('adv-sat').value = String(p.saturationLevel);

  applyTranslations();
}

function updateSpectrumWindow(filter) {
  const minNm = 380;
  const maxNm = 1000;
  const span = maxNm - minNm;
  const start = Math.max(minNm, filter.clambdaNm - filter.dlambdaNm / 2);
  const end = Math.min(maxNm, filter.clambdaNm + filter.dlambdaNm / 2);
  const leftPct = ((start - minNm) / span) * 100;
  const widthPct = Math.max(1.6, ((end - start) / span) * 100);
  const win = $('spectrum-window');
  win.style.left = `${leftPct.toFixed(2)}%`;
  win.style.width = `${widthPct.toFixed(2)}%`;
  win.style.backgroundColor = filter.color;
}

/* ==========================================================================
   View 1: Calculator Rendering
   ========================================================================== */

function renderCalculator() {
  const p = state.params;
  const res = computeETC(p);

  // Live inline readouts in left rail
  $('aperture-px-readout').textContent = `${res.aperturePx.toFixed(1)} px · ${Math.round(res.areaAperturePx).toLocaleString('en-US')} px²`;
  $('snr-goal-err').textContent = `±${res.magErrorGoal.toFixed(3)} mag`;
  $('airmass-readout').textContent = `X = ${res.airmass.toFixed(2)}`;
  $('fwhm-px-readout').textContent = `${res.fwhmPx.toFixed(1)} px`;

  const ps1 = ((206265 * p.pixSizeUm * 1e-4) / (p.focalLengthMm * 0.1 * p.focalReduction)).toFixed(2);
  const ps2 = (Number(ps1) * 2).toFixed(2);
  $('bin1-scale').textContent = `(${ps1}″/px)`;
  $('bin2-scale').textContent = `(${ps2}″/px)`;

  // 1. Time Needed Ledger Cell
  const targetLabel =
    state.useNSigma && p.extendedSource
      ? `${t('outTimeTitle')} (${(p.snrGoal / Math.SQRT2).toFixed(1)}σ · S/N ${p.snrGoal.toFixed(2)})`
      : `${t('outTimeTitle')} (S/N = ${formatSignificant(p.snrGoal, 3)})`;
  $('res-time-label').textContent = targetLabel;
  $('res-time-primary').textContent = formatDuration(res.tNeededSec);
  $('res-time-conversions').textContent = `${formatSignificant(res.tNeededSec, 3)} s · ${formatSignificant(
    res.tNeededSec / 60,
    3
  )} min · ${formatSignificant(res.tNeededSec / 3600, 3)} h`;

  const framesNeeded = Math.max(1, Math.ceil(res.nFramesNeeded));
  const frameWord = framesNeeded === 1 ? t('frameSingular') : t('stackedFrames');
  $('res-time-frames').textContent = `${framesNeeded.toLocaleString('en-US')} ${frameWord} (t₁ = ${p.singleFrameSec} s)`;

  // 2. SNR Reached Ledger Cell
  $('res-snr-label').textContent = `${t('outSnrTitle')} (${formatDuration(p.exposureTotalSec)})`;
  $('res-snr-primary').textContent = formatSignificant(res.snrReached, 3);
  const pctErr = res.snrReached > 0 ? (100 / res.snrReached).toFixed(res.snrReached >= 50 ? 2 : 1) : '∞';
  $('res-snr-error').textContent = `${t('photError')}: ±${res.magErrorReached.toFixed(3)} mag (${pctErr}%)`;
  $('res-snr-quality').textContent = t(`q_${getSNRQualityKey(res.snrReached)}`);

  // 3. Saturation Time & Well Depth Gauge
  $('res-sat-primary').textContent = formatDuration(res.tSaturationSec);
  const fillClamped = Math.max(1, Math.min(100, res.wellFillPct));
  const fillBar = $('well-fill-bar');
  fillBar.style.width = `${fillClamped.toFixed(1)}%`;
  fillBar.classList.remove('is-caution', 'is-danger');

  const satStatus = $('res-sat-status');
  satStatus.classList.remove('is-caution', 'is-danger');

  $('res-sat-peak').textContent = `${t('peakAtT1')}: ${Math.round(res.peakAduInT1).toLocaleString('en-US')} ADU (${res.wellFillPct.toFixed(1)}%)`;

  if (res.warnings.saturatesInT1) {
    fillBar.classList.add('is-danger');
    satStatus.classList.add('is-danger');
    satStatus.textContent = `${t('wellSaturated')} · ${t('suggestSubExp')} ${formatDuration(res.tSaturationSec * 0.7)}`;
  } else if (res.warnings.nearSaturationInT1) {
    fillBar.classList.add('is-caution');
    satStatus.classList.add('is-caution');
    satStatus.textContent = t('wellCaution');
  } else {
    satStatus.textContent = t('wellSafe');
  }

  // Contextual Advisories
  const advisories = [];
  if (res.warnings.saturatesInT1) {
    advisories.push({ level: 'danger', text: t('warnSaturates') });
  }
  if (res.warnings.framesLessThanOneGiven) {
    advisories.push({ level: 'warn', text: t('warnFramesGiven') });
  }
  if (res.warnings.uncalibratedFilter) {
    advisories.push({ level: 'info', text: t('warnUncalibratedFilter') });
  }
  if (res.warnings.uncalibratedTelescope) {
    advisories.push({ level: 'info', text: t('warnUncalibratedTel') });
  }

  const advBox = $('advisories-box');
  if (advisories.length) {
    advBox.hidden = false;
    advBox.innerHTML = advisories
      .map((a) => `<div class="advisory-item is-${a.level}">${a.text}</div>`)
      .join('');
  } else {
    advBox.hidden = true;
    advBox.innerHTML = '';
  }

  // Noise Variance Budget
  $('noise-regime-note').textContent = `${t('regimePrefix')} ${t(`regime_${res.dominantNoise}`)}`;
  $('nb-source').style.width = `${res.noiseShares.source.toFixed(2)}%`;
  $('nb-sky').style.width = `${res.noiseShares.sky.toFixed(2)}%`;
  $('nb-dark').style.width = `${res.noiseShares.dark.toFixed(2)}%`;
  $('nb-read').style.width = `${res.noiseShares.read.toFixed(2)}%`;

  $('tbl-e-source').textContent = `${formatSignificant(res.nSource, 3)} e⁻`;
  $('tbl-e-sky').textContent = `${formatSignificant(res.nSky, 3)} e⁻`;
  $('tbl-e-dark').textContent = `${formatSignificant(res.nDark, 3)} e⁻`;
  $('tbl-e-read').textContent = `${formatSignificant(res.nReadVar, 3)} e⁻²`;

  $('tbl-pct-source').textContent = `${res.noiseShares.source.toFixed(1)}%`;
  $('tbl-pct-sky').textContent = `${res.noiseShares.sky.toFixed(1)}%`;
  $('tbl-pct-dark').textContent = `${res.noiseShares.dark.toFixed(1)}%`;
  $('tbl-pct-read').textContent = `${res.noiseShares.read.toFixed(1)}%`;

  // Effective Optics & Site Summary
  $('opt-efl').textContent = `${Math.round(res.eflMm).toLocaleString('en-US')} mm (f/${res.fRatio.toFixed(1)})`;
  $('opt-plate').textContent = `${res.plateScale.toFixed(3)}″/px`;
  $('opt-area').textContent = `${res.areaApertureArcsec.toFixed(1)} arcsec² (${Math.round(res.areaAperturePx).toLocaleString('en-US')} px²)`;
  $('opt-airmass').textContent = res.airmass.toFixed(3);
  $('opt-atm').textContent = `${(res.phiAtm * 100).toFixed(1)}%`;
  $('opt-cc').textContent = res.cc.toFixed(3);
  $('opt-sky').textContent = `${res.skySB.toFixed(2)} mag/arcsec²`;
  $('opt-mirror').textContent = `${(res.throughputRelToFresh * 100).toFixed(1)}% (${res.yearsSinceRecoating.toFixed(1)} yr)`;

  // Primary Interactive Chart
  renderCalculatorChart(res);
}

function renderCalculatorChart(res) {
  const p = state.params;
  const container = $('calc-chart-container');
  const f = FILTERS[p.band];
  const srcDesc = p.extendedSource ? `${p.mag} mag/″²` : `${p.mag} mag`;
  const sub = `${f.label} · ${srcDesc} · ${p.year}`;

  if (state.calcChartMode === 'snr_time') {
    const tMax = Math.max(res.tNeededSec * 2, p.exposureTotalSec * 1.35, 10);
    // Choose clean display time unit for X axis
    let unitDiv = 1;
    let unitName = 's';
    if (tMax >= 7200) {
      unitDiv = 3600;
      unitName = 'h';
    } else if (tMax >= 180) {
      unitDiv = 60;
      unitName = 'min';
    }

    const steps = 110;
    const pts = [];
    for (let i = 1; i <= steps; i++) {
      const tSec = (tMax * i) / steps;
      const r = computeETC(p, { exposureTotalSec: tSec });
      pts.push({ x: tSec / unitDiv, y: r.snrReached });
    }

    const vLines = [
      {
        x: res.tNeededSec / unitDiv,
        label: `t_goal = ${formatDuration(res.tNeededSec)}`,
        color: '#1D4ED8',
      },
    ];
    if (res.tSaturationSec < tMax) {
      vLines.push({
        x: res.tSaturationSec / unitDiv,
        label: `Sat = ${formatDuration(res.tSaturationSec)}`,
        color: '#B91C1C',
      });
    }

    state.lastCalcSvg = renderLineChart(container, {
      height: 350,
      title: `${t('chartSnrTime')} (${f.name})`,
      subtitle: sub,
      zoomHint: t('zoomHint'),
      xLabel: `${t('axisTime')} [${unitName}]`,
      yLabel: t('axisSnr'),
      yLog: false,
      xMin: 0,
      xMax: tMax / unitDiv,
      xFormat: (x) => `${formatDuration(x * unitDiv)}`,
      yFormat: (y) => `S/N = ${formatSignificant(y, 3)}`,
      vLines,
      hLines: [{ y: p.snrGoal, label: `Target S/N = ${formatSignificant(p.snrGoal, 3)}`, color: '#1D4ED8', align: 'right' }],
      markers: [
        { x: res.tNeededSec / unitDiv, y: p.snrGoal, color: '#1D4ED8' },
        { x: p.exposureTotalSec / unitDiv, y: res.snrReached, color: '#0F766E' },
      ],
      series: [
        {
          id: 'snr',
          label: `${f.label} band S/N`,
          color: f.color,
          width: 2.5,
          fillArea: true,
          points: pts,
        },
      ],
    });
  } else if (state.calcChartMode === 'time_mag') {
    const mMin = Math.max(6, Math.floor(p.mag - 3.5));
    const mMax = Math.min(32, Math.ceil(p.mag + 3.5));
    const ptsTime = [];
    const ptsSat = [];
    const steps = 80;

    for (let i = 0; i <= steps; i++) {
      const m = mMin + ((mMax - mMin) * i) / steps;
      const r = computeETC(p, { mag: m });
      ptsTime.push({ x: m, y: r.tNeededSec });
      ptsSat.push({ x: m, y: r.tSaturationSec });
    }

    state.lastCalcSvg = renderLineChart(container, {
      height: 350,
      title: `${t('chartTimeMag')} (S/N = ${formatSignificant(p.snrGoal, 3)})`,
      subtitle: sub,
      zoomHint: t('zoomHint'),
      xLabel: p.extendedSource ? t('axisSB') : t('axisMag'),
      yLabel: `${t('axisTime')} [s]`,
      yLog: true,
      xMin: mMin,
      xMax: mMax,
      xFormat: (m) => `${m.toFixed(2)} ${p.extendedSource ? 'mag/″²' : 'mag'}`,
      yFormat: (y) => formatDuration(y),
      vLines: [{ x: p.mag, label: `Target = ${p.mag}`, color: '#475569' }],
      markers: [{ x: p.mag, y: res.tNeededSec, color: f.color }],
      alwaysShowLegend: true,
      series: [
        {
          id: 'needed',
          label: `Time for S/N = ${formatSignificant(p.snrGoal, 3)} (${f.label})`,
          color: f.color,
          width: 2.5,
          points: ptsTime,
        },
        {
          id: 'sat',
          label: 'Single-frame saturation limit',
          color: '#B91C1C',
          dashed: true,
          width: 1.8,
          points: ptsSat,
        },
      ],
    });
  } else {
    // All-filter comparison bar chart
    const items = FILTER_ORDER.map((bandId) => {
      const bf = FILTERS[bandId];
      const r = computeETC(p, { band: bandId });
      return {
        id: bandId,
        label: bf.label,
        subLabel: `${bf.clambdaNm} nm`,
        color: bf.color,
        value: r.tNeededSec,
        formattedValue: formatDuration(r.tNeededSec),
        active: bandId === p.band,
      };
    });

    state.lastCalcSvg = renderFilterBarChart(container, items, {
      title: `${t('chartAllFilters')} (S/N = ${formatSignificant(p.snrGoal, 3)})`,
      subtitle: `${srcDesc} · ${p.year}`,
    });
  }
}

/* ==========================================================================
   View 2: Multi-Curve Explorer (Liverpool Telescope & Bilek Reference Plots)
   ========================================================================== */

function applyExplorerModeDefaults(mode, updateInputs = true) {
  state.explorer.mode = mode;
  if (mode === 'saturation') {
    state.explorer.magMin = -2;
    state.explorer.magMax = 16;
    state.explorer.unit = 's';
    state.explorer.yLog = true;
  } else if (mode === 'deep_lv') {
    state.explorer.magMin = 28;
    state.explorer.magMax = 30;
    state.explorer.unit = 'h';
    state.explorer.yLog = true;
  } else if (state.explorer.magMin < 4 || state.explorer.magMin >= 27) {
    if (state.params.extendedSource) {
      state.explorer.magMin = 24;
      state.explorer.magMax = 30;
      state.explorer.unit = 'h';
    } else {
      state.explorer.magMin = 14;
      state.explorer.magMax = 23;
      state.explorer.unit = 'min';
    }
  }
  if (updateInputs) {
    $('exp-mag-min').value = String(state.explorer.magMin);
    $('exp-mag-max').value = String(state.explorer.magMax);
    $('exp-unit').value = state.explorer.unit;
    document.querySelectorAll('[data-exp-mode]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.expMode === state.explorer.mode);
    });
    document.querySelectorAll('[data-exp-scale]').forEach((b) => {
      b.classList.toggle('is-active', (b.dataset.expScale === 'log') === state.explorer.yLog);
    });
  }
}

function exportDualSvgsToPng(svgLeft, svgRight, filename) {
  if (!svgLeft || !svgRight) return;
  const parseVB = (s) => {
    const vb = s.getAttribute('viewBox')?.split(' ').map(Number);
    return vb ? { w: vb[2], h: vb[3] } : { w: 540, h: 540 };
  };
  const dimL = parseVB(svgLeft);
  const dimR = parseVB(svgRight);
  const gap = 16;
  const totalW = dimL.w + dimR.w + gap;
  const totalH = Math.max(dimL.h, dimR.h);

  const loadSvg = (svgEl, dim) =>
    new Promise((resolve) => {
      const cloned = svgEl.cloneNode(true);
      cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      cloned.setAttribute('width', String(dim.w));
      cloned.setAttribute('height', String(dim.h));
      const xml = new XMLSerializer().serializeToString(cloned);
      const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.src = url;
    });

  Promise.all([loadSvg(svgLeft, dimL), loadSvg(svgRight, dimR)]).then(([imgL, imgR]) => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = totalW * scale;
    canvas.height = totalH * scale;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(imgL, 0, 0, dimL.w, dimL.h);
    ctx.drawImage(imgR, dimL.w + gap, 0, dimR.w, dimR.h);
    const a = document.createElement('a');
    a.download = filename;
    a.href = canvas.toDataURL('image/png');
    a.click();
  });
}

function renderExplorer() {
  const p = state.params;
  const ex = state.explorer;
  const unitDiv = ex.unit === 'h' ? 3600 : ex.unit === 'min' ? 60 : 1;
  const unitLabel = ex.unit === 'h' ? 'h' : ex.unit === 'min' ? 'min' : 's';

  $('exp-year').value = String(p.year);
  document.querySelectorAll('[data-exp-mode]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.expMode === ex.mode);
  });
  document.querySelectorAll('[data-exp-scale]').forEach((b) => {
    b.classList.toggle('is-active', (b.dataset.expScale === 'log') === ex.yLog);
  });

  const mMin = Math.min(ex.magMin, ex.magMax - 0.5);
  const mMax = Math.max(ex.magMax, ex.magMin + 0.5);
  const steps = 80;
  const mags = [];
  for (let i = 0; i <= steps; i++) {
    mags.push(mMin + ((mMax - mMin) * i) / steps);
  }

  const singleWrap = $('explorer-single-wrap');
  const dualWrap = $('explorer-dual-wrap');
  const satToggleWrap = $('exp-sat-toggle-wrap');

  // --- Special Mode: Side-by-side square L & V 10"x10" Deep Surface Brightness (Bilek Plot 2) ---
  if (ex.mode === 'deep_lv') {
    singleWrap.hidden = true;
    dualWrap.hidden = false;
    satToggleWrap.hidden = true;

    const sigmas = [
      { label: '1-σ', mult: 1, color: '#1D4ED8' },
      { label: '2-σ', mult: 2, color: '#EA580C' },
      { label: '3-σ', mult: 3, color: '#15803D' },
      { label: '5-σ', mult: 5, color: '#DC2626' },
    ];

    const buildDeepSeries = (bandId) =>
      sigmas.map((sg) => ({
        id: `${bandId}-${sg.mult}s`,
        label: sg.label,
        color: sg.color,
        width: 2.3,
        points: mags.map((m) => ({
          x: m,
          y:
            computeETC(p, {
              extendedSource: true,
              band: bandId,
              mag: m,
              circularAperture: false,
              apertureArcsec: 10.0,
              snrGoal: sg.mult * Math.SQRT2,
            }).tNeededSec / unitDiv,
        })),
      }));

    const seriesL = buildDeepSeries('L');
    const seriesV = buildDeepSeries('V');

    $('exp-sync-summary').textContent = `${
      TELESCOPE_PRESETS[p.telescopePreset].shortName
    } · 10″×10″ square box · n·√2 detection limits · bin ${p.binning}×${p.binning} · t₁ = ${
      p.singleFrameSec
    } s · alt ${p.altDeg}° · ${p.year} (recoated ${p.yearRecoating})`;

    state.lastExplorerSvgL = renderLineChart($('explorer-chart-l'), {
      square: true,
      plotSide: 410,
      title: `Deep SB limit · 10″×10″ box`,
      subtitle: `${p.year} · bin ${p.binning}×${p.binning}`,
      panelTag: 'L',
      zoomHint: t('zoomHint'),
      xLabel: t('axisSB'),
      yLabel: `${t('axisTime')} [${unitLabel}]`,
      yLog: ex.yLog,
      xMin: mMin,
      xMax: mMax,
      xFormat: (m) => `${m.toFixed(2)} mag/″²`,
      yFormat: (y) => `${formatSignificant(y, 3)} ${unitLabel}`,
      alwaysShowLegend: true,
      series: seriesL,
    });

    state.lastExplorerSvgV = renderLineChart($('explorer-chart-v'), {
      square: true,
      plotSide: 410,
      title: `Deep SB limit · 10″×10″ box`,
      subtitle: `${p.year} · bin ${p.binning}×${p.binning}`,
      panelTag: 'V',
      zoomHint: t('zoomHint'),
      xLabel: t('axisSB'),
      yLabel: `${t('axisTime')} [${unitLabel}]`,
      yLog: ex.yLog,
      xMin: mMin,
      xMax: mMax,
      xFormat: (m) => `${m.toFixed(2)} mag/″²`,
      yFormat: (y) => `${formatSignificant(y, 3)} ${unitLabel}`,
      alwaysShowLegend: true,
      series: seriesV,
    });

    // Companion table with L and V columns
    const tableMags = [];
    const stepMag = mMax - mMin <= 3 ? 0.5 : 1.0;
    for (let m = Math.ceil(mMin / stepMag) * stepMag; m <= mMax + 1e-9; m += stepMag) {
      tableMags.push(Number(m.toFixed(2)));
    }

    const allCols = [
      ...seriesL.map((s) => ({ head: `L ${s.label}`, points: s.points })),
      ...seriesV.map((s) => ({ head: `V ${s.label}`, points: s.points })),
    ];

    const headers = ['SB (mag/″²)', ...allCols.map((c) => c.head)];
    const rows = tableMags.map((m) => ({
      m,
      vals: allCols.map((c) => {
        let best = c.points[0];
        let bestD = Infinity;
        for (const pt of c.points) {
          const d = Math.abs(pt.x - m);
          if (d < bestD) {
            bestD = d;
            best = pt;
          }
        }
        return best ? best.y : NaN;
      }),
    }));

    const tbl = $('explorer-table');
    tbl.innerHTML =
      `<thead><tr>${headers
        .map((h, i) => `<th class="${i === 0 ? '' : 'num'}">${h}</th>`)
        .join('')}</tr></thead>` +
      `<tbody>${rows
        .map(
          (r) =>
            `<tr><td><strong>${r.m.toFixed(1)}</strong></td>${r.vals
              .map((v) => `<td class="num">${formatDuration(v * unitDiv)}</td>`)
              .join('')}</tr>`
        )
        .join('')}</tbody>`;

    state.lastExplorerCsv = [
      headers.map((h) => `"${h}${h.includes('SB') ? '' : ` (${unitLabel})`}"`).join(','),
      ...rows.map((r) => [r.m.toFixed(2), ...r.vals.map((v) => (Number.isFinite(v) ? v.toPrecision(5) : ''))].join(',')),
    ].join('\n');
    return;
  }

  // --- Single Square Plot Modes ---
  singleWrap.hidden = false;
  dualWrap.hidden = true;
  satToggleWrap.hidden = ex.mode === 'saturation';

  const series = [];
  const palette = ['#1D4ED8', '#0D9488', '#D97706', '#DC2626', '#7C3AED'];
  const isPointSatMode = ex.mode === 'saturation';

  if (ex.mode === 'snr') {
    const targets = p.extendedSource
      ? [
          { label: '1-σ (S/N 1.41)', snr: 1 * Math.SQRT2 },
          { label: '2-σ (S/N 2.83)', snr: 2 * Math.SQRT2 },
          { label: '3-σ (S/N 4.24)', snr: 3 * Math.SQRT2 },
          { label: '5-σ (S/N 7.07)', snr: 5 * Math.SQRT2 },
        ]
      : [
          { label: 'S/N = 5', snr: 5 },
          { label: 'S/N = 10', snr: 10 },
          { label: 'S/N = 25', snr: 25 },
          { label: 'S/N = 50', snr: 50 },
          { label: 'S/N = 100', snr: 100 },
        ];
    targets.forEach((tg, idx) => {
      series.push({
        id: `snr-${idx}`,
        label: tg.label,
        color: palette[idx % palette.length],
        points: mags.map((m) => ({
          x: m,
          y: computeETC(p, { mag: m, snrGoal: tg.snr }).tNeededSec / unitDiv,
        })),
      });
    });
  } else if (ex.mode === 'filters') {
    for (const bandId of FILTER_ORDER) {
      const bf = FILTERS[bandId];
      series.push({
        id: bandId,
        label: `${bf.label} (${bf.clambdaNm} nm)`,
        color: bf.color,
        dashed: bandId === 'R' || bandId === 'SII',
        points: mags.map((m) => ({
          x: m,
          y: computeETC(p, { band: bandId, mag: m }).tNeededSec / unitDiv,
        })),
      });
    }
  } else if (ex.mode === 'saturation') {
    // Exact reproduction of Bilek's star_saturation_time.png (all 8 filters; R & SII dashed)
    const satColors = {
      B: '#1D4ED8',
      V: '#EA580C',
      R: '#16A34A',
      I: '#DC2626',
      L: '#7C3AED',
      Halpha: '#78350F',
      Hcont: '#DB2777',
      SII: '#64748B',
    };
    for (const bandId of FILTER_ORDER) {
      const bf = FILTERS[bandId];
      series.push({
        id: `sat-${bandId}`,
        label: bf.label,
        color: satColors[bandId] || bf.color,
        dashed: bandId === 'R' || bandId === 'SII',
        width: bandId === 'R' || bandId === 'SII' ? 2.6 : 2.2,
        points: mags.map((m) => ({
          x: m,
          y:
            computeETC(p, {
              extendedSource: false,
              band: bandId,
              mag: m,
            }).tSaturationSec / unitDiv,
        })),
      });
    }
  } else if (ex.mode === 'sky') {
    const offsets = [
      { label: 'Dark sky (model)', off: 0, color: '#1D4ED8' },
      { label: 'Grey (+1.0 mag)', off: -1.0, color: '#0D9488' },
      { label: 'Half moon (+2.0 mag)', off: -2.0, color: '#D97706' },
      { label: 'Bright moon (+3.0 mag)', off: -3.0, color: '#DC2626' },
    ];
    offsets.forEach((o, idx) => {
      series.push({
        id: `sky-${idx}`,
        label: o.label,
        color: o.color,
        points: mags.map((m) => ({
          x: m,
          y:
            computeETC(p, { mag: m, manualSkyEnabled: false, skyMoonOffsetMag: o.off }).tNeededSec /
            unitDiv,
        })),
      });
    });
  } else if (ex.mode === 'aperture') {
    const sizes = p.extendedSource ? [2, 5, 10, 15] : [1.0, 1.5, 2.5, 3.5, 5.0];
    sizes.forEach((sz, idx) => {
      series.push({
        id: `ap-${sz}`,
        label: `${p.circularAperture ? 'r' : 'side'} = ${sz}″`,
        color: palette[idx % palette.length],
        points: mags.map((m) => ({
          x: m,
          y: computeETC(p, { mag: m, apertureArcsec: sz }).tNeededSec / unitDiv,
        })),
      });
    });
  }

  if (ex.showSat && !isPointSatMode) {
    series.push({
      id: 'saturation',
      label: `Saturation (${FILTERS[p.band].label})`,
      color: '#B91C1C',
      dashed: true,
      width: 1.8,
      points: mags.map((m) => ({
        x: m,
        y: computeETC(p, { mag: m }).tSaturationSec / unitDiv,
      })),
    });
  }

  const f = FILTERS[p.band];
  const useExtendedAxis = !isPointSatMode && p.extendedSource;
  const syncText = isPointSatMode
    ? `${TELESCOPE_PRESETS[p.telescopePreset].shortName} · Point source saturation (62,000 ADU) · FWHM ${
        p.fwhmArcsec
      }″ · bin ${p.binning}×${p.binning} · alt ${p.altDeg}° · ${p.year} (recoated ${p.yearRecoating})`
    : `${TELESCOPE_PRESETS[p.telescopePreset].shortName} · ${
        p.extendedSource ? t('extendedSource') : t('pointSource')
      } · ${f.label} · ${p.circularAperture ? 'r' : 'box'} ${p.apertureArcsec}″ · bin ${p.binning}×${
        p.binning
      } · alt ${p.altDeg}° · ${p.year}`;
  $('exp-sync-summary').textContent = syncText;

  const chartTitle = isPointSatMode
    ? `Time needed to reach saturation`
    : `${t('expTitle')} (${ex.mode === 'filters' ? `S/N = ${p.snrGoal}` : f.name})`;

  const yBounds =
    isPointSatMode && ex.yLog && ex.unit === 's' ? { yMin: 0.001, yMax: 500 } : {};

  state.lastExplorerSvg = renderLineChart($('explorer-chart-container'), {
    square: true,
    plotSide: 440,
    title: chartTitle,
    subtitle: `${p.year} · bin ${p.binning}×${p.binning}`,
    zoomHint: t('zoomHint'),
    xLabel: useExtendedAxis ? t('axisSB') : t('axisMag'),
    yLabel: `${t('axisTime')} [${unitLabel}]`,
    yLog: ex.yLog,
    xMin: mMin,
    xMax: mMax,
    ...yBounds,
    xFormat: (m) => `${m.toFixed(2)} ${useExtendedAxis ? 'mag/″²' : 'mag'}`,
    yFormat: (y) => `${formatSignificant(y, 3)} ${unitLabel}`,
    alwaysShowLegend: true,
    series,
  });

  // Render companion reference table & build CSV export
  const tableMags = [];
  const spanM = mMax - mMin;
  const stepMag = spanM <= 5 ? 0.5 : spanM <= 12 ? 1.0 : 2.0;
  for (let m = Math.ceil(mMin / stepMag) * stepMag; m <= mMax + 1e-9; m += stepMag) {
    tableMags.push(Number(m.toFixed(2)));
  }

  const headers = [useExtendedAxis ? 'SB (mag/″²)' : 'Mag (AB)', ...series.map((s) => s.label)];
  const rows = tableMags.map((m) => {
    const vals = series.map((s) => {
      let best = s.points[0];
      let bestD = Infinity;
      for (const pt of s.points) {
        const d = Math.abs(pt.x - m);
        if (d < bestD) {
          bestD = d;
          best = pt;
        }
      }
      return best ? best.y : NaN;
    });
    return { m, vals };
  });

  const tbl = $('explorer-table');
  tbl.innerHTML =
    `<thead><tr>${headers
      .map((h, i) => `<th class="${i === 0 ? '' : 'num'}">${h}</th>`)
      .join('')}</tr></thead>` +
    `<tbody>${rows
      .map(
        (r) =>
          `<tr><td><strong>${r.m.toFixed(1)}</strong></td>${r.vals
            .map((v) => `<td class="num">${formatDuration(v * unitDiv)}</td>`)
            .join('')}</tr>`
      )
      .join('')}</tbody>`;

  const csvLines = [
    headers.map((h) => `"${h}${h.includes('Mag') || h.includes('SB') ? '' : ` (${unitLabel})`}"`).join(','),
    ...rows.map((r) => [r.m.toFixed(2), ...r.vals.map((v) => (Number.isFinite(v) ? v.toPrecision(5) : ''))].join(',')),
  ];
  state.lastExplorerCsv = csvLines.join('\n');
}

/* ==========================================================================
   View 3: Site & Mirror Evolution (Michal Bilek's Plots 4 & 5)
   ========================================================================== */

function renderEvolution() {
  const ev = state.evolution;
  $('evo-lp-readout').textContent = `${ev.lightPollRate.toFixed(2)} mag / 5 yr`;

  const baseMil = {
    ...createDefaultParams(),
    skyBrighteningMagPer5Yr: ev.lightPollRate,
    manualSkyEnabled: false,
    skyMoonOffsetMag: 0,
  };

  // --- Deep Imaging surface-brightness limit evolution (Plots 4 & 5) ---
  const deepYears = [];
  for (let yr = 2019; yr <= 2032; yr += 0.2) {
    deepYears.push(Number(yr.toFixed(2)));
  }

  const snrTargetDeep = ev.deepSigma * Math.SQRT2;
  const evalDeepHours = (yr, recoatYr) => {
    const r = computeETC(baseMil, {
      extendedSource: true,
      band: ev.deepBand,
      mag: ev.deepSB,
      circularAperture: false,
      apertureArcsec: 10.0,
      snrGoal: snrTargetDeep,
      singleFrameSec: 300,
      binning: 1,
      altDeg: 60,
      year: yr,
      yearRecoating: recoatYr,
    });
    return r.tNeededSec / 3600;
  };

  const noRecoatPts = deepYears.map((yr) => ({ x: yr, y: evalDeepHours(yr, 2019) }));
  const deepSeries = [
    {
      id: 'no-recoat',
      label: t('evoNoRecoat'),
      color: '#64748B',
      dashed: ev.recoatEnabled,
      width: ev.recoatEnabled ? 1.8 : 2.5,
      points: noRecoatPts,
    },
  ];

  if (ev.recoatEnabled) {
    const recoatPts = deepYears.map((yr) => ({
      x: yr,
      y: evalDeepHours(yr, yr >= ev.recoatYear ? ev.recoatYear : 2019),
    }));
    deepSeries.push({
      id: 'with-recoat',
      label: `${t('evoWithRecoat')} ${ev.recoatYear}`,
      color: '#1D4ED8',
      width: 2.6,
      points: recoatPts,
    });
  }

  state.lastEvoDeepSvg = renderLineChart($('evo-deep-chart'), {
    height: 390,
    title: `${ev.deepBand} band · ${ev.deepSB.toFixed(1)} mag/arcsec² (${ev.deepSigma}σ, 10″×10″)`,
    subtitle: `Sky +${ev.lightPollRate.toFixed(2)} mag/5yr`,
    zoomHint: t('zoomHint'),
    xLabel: 'Year',
    yLabel: 'Integration time [h]',
    yLog: false,
    xMin: 2019,
    xMax: 2032,
    xTickFormat: (x) => String(Math.round(x)),
    xFormat: (x) => `Year ${x.toFixed(1)}`,
    yFormat: (y) => `${y.toFixed(2)} h`,
    vLines: ev.recoatEnabled
      ? [{ x: ev.recoatYear, label: `Recoat ${ev.recoatYear}`, color: '#0F766E' }]
      : [],
    alwaysShowLegend: true,
    series: deepSeries,
  });

  // --- Year-by-year Summary Table ---
  const yearsList = [2019, 2021, 2024, 2025, 2026, 2028, 2030, 2032];
  const tbl = $('evo-summary-table');
  const deepColHeader = `${ev.deepSB.toFixed(1)} mag ${ev.deepBand} (${ev.deepSigma}σ)`;
  tbl.innerHTML =
    `<thead><tr>
      <th>${t('evoColYear')}</th>
      <th class="num">${t('evoColMirror')}</th>
      <th class="num">${t('evoColSkyL')}</th>
      <th class="num">${t('evoColSkyV')}</th>
      <th class="num">${deepColHeader}</th>
    </tr></thead><tbody>` +
    yearsList
      .map((yr) => {
        const recYr = ev.recoatEnabled && yr >= ev.recoatYear ? ev.recoatYear : 2019;
        const rL = computeETC(baseMil, { band: 'L', year: yr, yearRecoating: recYr });
        const rV = computeETC(baseMil, { band: 'V', year: yr, yearRecoating: recYr });
        const deepHrs = evalDeepHours(yr, recYr);
        const isRecoatRow = ev.recoatEnabled && yr === ev.recoatYear;
        return `<tr>
          <td><strong>${yr}</strong>${isRecoatRow ? ' · Recoated' : ''}</td>
          <td class="num">${(rL.throughputRelToFresh * 100).toFixed(1)}%</td>
          <td class="num">${rL.skySB.toFixed(2)}</td>
          <td class="num">${rV.skySB.toFixed(2)}</td>
          <td class="num">${deepHrs.toFixed(2)} h</td>
        </tr>`;
      })
      .join('') +
    '</tbody>';
}

/* ==========================================================================
   Master Render & Event Wiring
   ========================================================================== */

function renderAll() {
  if (state.activeTab === 'calculator') {
    renderCalculator();
  } else if (state.activeTab === 'explorer') {
    renderExplorer();
  } else if (state.activeTab === 'evolution') {
    renderEvolution();
  }
}

function setActiveTab(tabId) {
  state.activeTab = tabId;
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.classList.toggle('is-active', panel.id === `view-${tabId}`);
  });
  renderAll();
}

function wireEvents() {
  // Sticky header shadow on scroll
  window.addEventListener(
    'scroll',
    () => {
      $('masthead').classList.toggle('is-scrolled', window.scrollY > 6);
    },
    { passive: true }
  );

  // Navigation tabs
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-tab-link]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      setActiveTab(link.dataset.tabLink);
    });
  });

  // Language switcher
  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.lang = btn.dataset.lang;
      t = createTranslator(state.lang);
      document.querySelectorAll('[data-lang]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.lang === state.lang);
      });
      applyTranslations();
      renderAll();
    });
  });

  // Share config permalink
  $('btn-share').addEventListener('click', async () => {
    const url = buildShareURL();
    window.history.replaceState({}, '', url);
    try {
      await navigator.clipboard.writeText(url);
      const span = $('btn-share').querySelector('span');
      const prev = span.textContent;
      span.textContent = t('copiedLink');
      setTimeout(() => {
        span.textContent = prev;
      }, 1800);
    } catch {
      // Clipboard blocked in non-HTTPS context; URL is still updated in address bar
    }
  });

  // Scenario presets
  $('scenario-select').addEventListener('change', (e) => {
    const key = e.target.value;
    if (key === 'custom' || !SCENARIO_PRESETS[key]) return;
    const preset = SCENARIO_PRESETS[key];
    Object.assign(state.params, {
      extendedSource: preset.extendedSource,
      band: preset.band,
      mag: preset.mag,
      circularAperture: preset.circularAperture,
      apertureArcsec: preset.apertureArcsec,
      snrGoal: preset.snrGoal,
      exposureTotalSec: preset.exposureTotalSec,
      singleFrameSec: preset.singleFrameSec,
      binning: preset.binning,
      altDeg: preset.altDeg,
      fwhmArcsec: preset.fwhmArcsec,
      year: preset.year,
      yearRecoating: preset.yearRecoating,
      manualSkyEnabled: false,
      skyMoonOffsetMag: 0,
    });
    state.useNSigma = key === 'deep_galaxy';
    state.timeUnit = preset.exposureTotalSec >= 3600 ? 'h' : preset.exposureTotalSec >= 300 ? 'min' : 's';
    syncControlsFromState();
    renderAll();
  });

  // Source geometry toggle
  document.querySelectorAll('[data-source]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wantExt = btn.dataset.source === 'extended';
      if (state.params.extendedSource !== wantExt) {
        state.params.extendedSource = wantExt;
        // Shift magnitude to a sensible default if switching modes
        if (wantExt && state.params.mag < 19) state.params.mag = 25.0;
        if (!wantExt && state.params.mag > 25) state.params.mag = 18.0;
        if (wantExt) {
          state.explorer.magMin = 24;
          state.explorer.magMax = 30;
        } else {
          state.explorer.magMin = 14;
          state.explorer.magMax = 23;
        }
        $('exp-mag-min').value = String(state.explorer.magMin);
        $('exp-mag-max').value = String(state.explorer.magMax);
        $('scenario-select').value = 'custom';
        syncControlsFromState();
        renderAll();
      }
    });
  });

  // Aperture shape toggle
  document.querySelectorAll('[data-aperture]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.circularAperture = btn.dataset.aperture === 'circular';
      $('scenario-select').value = 'custom';
      syncControlsFromState();
      renderAll();
    });
  });

  // Synchronized Range + Numeric Inputs
  const bindPair = (rangeId, numId, onChange) => {
    const r = $(rangeId);
    const n = $(numId);
    r.addEventListener('input', () => {
      const val = parseFloat(r.value);
      if (Number.isFinite(val)) {
        n.value = String(val);
        $('scenario-select').value = 'custom';
        onChange(val);
        renderAll();
      }
    });
    n.addEventListener('input', () => {
      const val = parseFloat(n.value);
      if (Number.isFinite(val) && val > 0) {
        r.value = String(clampNum(val, Number(r.min), Number(r.max), val));
        $('scenario-select').value = 'custom';
        onChange(val);
        renderAll();
      }
    });
  };

  bindPair('range-mag', 'input-mag', (v) => {
    state.params.mag = v;
  });
  bindPair('range-aperture', 'input-aperture', (v) => {
    state.params.apertureArcsec = v;
  });
  bindPair('range-snr', 'input-snr', (v) => {
    state.params.snrGoal = state.useNSigma && state.params.extendedSource ? v * Math.SQRT2 : v;
  });
  bindPair('range-t1', 'input-t1', (v) => {
    state.params.singleFrameSec = v;
  });

  // n-sigma checkbox
  $('check-nsigma').addEventListener('change', (e) => {
    state.useNSigma = e.target.checked;
    const rawVal = parseFloat($('input-snr').value) || 3;
    state.params.snrGoal = state.useNSigma ? rawVal * Math.SQRT2 : rawVal;
    applyTranslations();
    renderAll();
  });

  // Total time input + unit select
  const updateTotalTime = () => {
    const raw = parseFloat($('input-time').value);
    if (!Number.isFinite(raw) || raw <= 0) return;
    const mult = state.timeUnit === 'h' ? 3600 : state.timeUnit === 'min' ? 60 : 1;
    state.params.exposureTotalSec = raw * mult;
    $('scenario-select').value = 'custom';
    renderAll();
  };
  $('input-time').addEventListener('input', updateTotalTime);
  $('select-time-unit').addEventListener('change', (e) => {
    state.timeUnit = e.target.value;
    const mult = state.timeUnit === 'h' ? 3600 : state.timeUnit === 'min' ? 60 : 1;
    $('input-time').value = String(Number((state.params.exposureTotalSec / mult).toPrecision(4)));
  });

  // Direct numeric inputs for site
  const bindNum = (id, key, min, max) => {
    $(id).addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v) && v >= min && v <= max) {
        state.params[key] = v;
        $('scenario-select').value = 'custom';
        renderAll();
      }
    });
  };

  bindNum('input-alt', 'altDeg', 5, 90);
  bindNum('input-fwhm', 'fwhmArcsec', 0.3, 10);
  bindNum('input-year', 'year', 2015, 2060);
  bindNum('input-recoating', 'yearRecoating', 2000, 2060);

  // Binning
  document.querySelectorAll('[data-binning]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.binning = Number(btn.dataset.binning);
      $('scenario-select').value = 'custom';
      syncControlsFromState();
      renderAll();
    });
  });

  // Sky brightness condition
  $('select-sky-mode').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v === 'manual') {
      state.params.manualSkyEnabled = true;
      state.params.skyMoonOffsetMag = 0;
    } else {
      state.params.manualSkyEnabled = false;
      state.params.skyMoonOffsetMag = v === 'grey' ? -1.0 : v === 'bright' ? -2.0 : 0.0;
    }
    $('manual-sky-row').hidden = !state.params.manualSkyEnabled;
    renderAll();
  });
  bindNum('input-manual-sky', 'manualSkySB', 12, 27);

  // Advanced Telescope Presets & Overrides
  $('select-telescope').addEventListener('change', (e) => {
    const preset = TELESCOPE_PRESETS[e.target.value];
    if (!preset) return;
    state.params.telescopePreset = preset.id;
    if (preset.id !== 'custom') {
      Object.assign(state.params, {
        diameterM: preset.diameterM,
        focalLengthMm: preset.focalLengthMm,
        focalReduction: preset.focalReduction,
        obstructPct: preset.obstructPct,
        phiTel: preset.phiTel,
        pixSizeUm: preset.pixSizeUm,
        qe: preset.qe,
        gain: preset.gain,
        darkCurrent: preset.darkCurrent,
        readoutNoise: preset.readoutNoise,
        biasLevel: preset.biasLevel,
        saturationLevel: preset.saturationLevel,
      });
    }
    syncControlsFromState();
    renderAll();
  });

  const bindAdv = (id, key, min, max) => {
    $(id).addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v) && v >= min && v <= max) {
        state.params[key] = v;
        state.params.telescopePreset = 'custom';
        $('select-telescope').value = 'custom';
        renderAll();
      }
    });
  };
  bindAdv('adv-d', 'diameterM', 0.05, 30);
  bindAdv('adv-fl', 'focalLengthMm', 100, 100000);
  bindAdv('adv-fr', 'focalReduction', 0.1, 3.0);
  bindAdv('adv-obs', 'obstructPct', 0, 80);
  bindAdv('adv-pix', 'pixSizeUm', 1, 50);
  bindAdv('adv-qe', 'qe', 0.05, 1.0);
  bindAdv('adv-gain', 'gain', 0.05, 20);
  bindAdv('adv-dark', 'darkCurrent', 0, 20);
  bindAdv('adv-ron', 'readoutNoise', 0, 50);
  bindAdv('adv-ext', 'cExt', 0, 2.0);
  bindAdv('adv-bias', 'biasLevel', 0, 10000);
  bindAdv('adv-sat', 'saturationLevel', 5000, 100000);

  $('btn-reset').addEventListener('click', () => {
    state.params = createDefaultParams();
    state.useNSigma = false;
    state.timeUnit = 's';
    $('scenario-select').value = 'custom';
    syncControlsFromState();
    renderAll();
  });

  // Calculator chart mode switcher
  document.querySelectorAll('[data-calc-chart]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.calcChartMode = btn.dataset.calcChart;
      document.querySelectorAll('[data-calc-chart]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.calcChart === state.calcChartMode);
      });
      renderCalculator();
    });
  });

  // Export Calculator PNG & Copy Plain-Text Proposal Summary
  $('btn-export-calc-png').addEventListener('click', () => {
    exportSvgToPng(state.lastCalcSvg, `vidojevica-etc-${state.params.band}-${state.calcChartMode}.png`);
  });

  $('btn-copy-summary').addEventListener('click', async () => {
    const p = state.params;
    const r = computeETC(p);
    const lines = [
      `AS Vidojevica ETC Summary (${TELESCOPE_PRESETS[p.telescopePreset].shortName})`,
      `Source: ${p.extendedSource ? 'Extended' : 'Point'}, ${FILTERS[p.band].label} = ${p.mag} ${
        p.extendedSource ? 'mag/arcsec^2' : 'mag (AB)'
      }`,
      `Aperture: ${p.circularAperture ? 'Circular radius' : 'Square side'} ${p.apertureArcsec}" (${r.areaAperturePx.toFixed(1)} px^2, bin ${p.binning}x${p.binning})`,
      `Conditions: Year ${p.year} (recoated ${p.yearRecoating}), alt ${p.altDeg} deg (X=${r.airmass.toFixed(2)}), FWHM ${p.fwhmArcsec}", sky ${r.skySB.toFixed(2)} mag/arcsec^2`,
      `Time to reach S/N = ${formatSignificant(p.snrGoal, 3)}: ${formatDuration(r.tNeededSec)} (${r.tNeededSec.toFixed(2)} s, ${Math.max(1, Math.ceil(r.nFramesNeeded))} frames of t1=${p.singleFrameSec}s)`,
      `S/N in ${formatDuration(p.exposureTotalSec)}: ${formatSignificant(r.snrReached, 3)} (+/- ${r.magErrorReached.toFixed(3)} mag)`,
      `Single-frame saturation time: ${formatDuration(r.tSaturationSec)} (peak at t1: ${Math.round(r.peakAduInT1)} ADU, ${r.wellFillPct.toFixed(1)}%)`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      const btn = $('btn-copy-summary');
      const prev = btn.textContent;
      btn.textContent = t('copiedSummary');
      setTimeout(() => {
        btn.textContent = prev;
      }, 1800);
    } catch {
      window.prompt('Copy ETC summary:', lines);
    }
  });

  // Explorer controls
  document.querySelectorAll('[data-exp-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyExplorerModeDefaults(btn.dataset.expMode, true);
      renderExplorer();
    });
  });

  document.querySelectorAll('[data-exp-scale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.explorer.yLog = btn.dataset.expScale === 'log';
      document.querySelectorAll('[data-exp-scale]').forEach((b) => {
        b.classList.toggle('is-active', (b.dataset.expScale === 'log') === state.explorer.yLog);
      });
      renderExplorer();
    });
  });

  $('exp-mag-min').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.explorer.magMin = v;
      renderExplorer();
    }
  });
  $('exp-mag-max').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) {
      state.explorer.magMax = v;
      renderExplorer();
    }
  });
  $('exp-year').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v) && v >= 2015 && v <= 2060) {
      state.params.year = v;
      $('input-year').value = String(v);
      renderExplorer();
    }
  });
  $('exp-unit').addEventListener('change', (e) => {
    state.explorer.unit = e.target.value;
    renderExplorer();
  });
  $('exp-show-sat').addEventListener('change', (e) => {
    state.explorer.showSat = e.target.checked;
    renderExplorer();
  });
  $('btn-export-exp-png').addEventListener('click', () => {
    if (state.explorer.mode === 'deep_lv') {
      exportDualSvgsToPng(
        state.lastExplorerSvgL,
        state.lastExplorerSvgV,
        `vidojevica-deep-sb-LV-${state.params.year}.png`
      );
    } else {
      exportSvgToPng(state.lastExplorerSvg, `vidojevica-explorer-${state.explorer.mode}.png`);
    }
  });
  $('btn-export-exp-csv').addEventListener('click', () => {
    const blob = new Blob([state.lastExplorerCsv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vidojevica-explorer-${state.explorer.mode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Evolution controls
  $('evo-recoat-enable').addEventListener('change', (e) => {
    state.evolution.recoatEnabled = e.target.checked;
    $('evo-recoat-year').disabled = !e.target.checked;
    renderEvolution();
  });
  $('evo-recoat-year').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    if (Number.isFinite(v) && v >= 2020 && v <= 2038) {
      state.evolution.recoatYear = v;
      renderEvolution();
    }
  });
  $('evo-lp-rate').addEventListener('input', (e) => {
    state.evolution.lightPollRate = parseFloat(e.target.value);
    renderEvolution();
  });
  $('evo-deep-band').addEventListener('change', (e) => {
    state.evolution.deepBand = e.target.value;
    renderEvolution();
  });
  $('evo-deep-sb').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v) && v >= 20 && v <= 33) {
      state.evolution.deepSB = v;
      renderEvolution();
    }
  });
  $('evo-deep-sigma').addEventListener('change', (e) => {
    state.evolution.deepSigma = parseFloat(e.target.value);
    renderEvolution();
  });
  $('btn-export-evo-deep').addEventListener('click', () => {
    exportSvgToPng(state.lastEvoDeepSvg, `vidojevica-deep-imaging-${state.evolution.deepBand}.png`);
  });

  // Re-render active chart cleanly on resize
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderAll(), 140);
  });
}

/* ==========================================================================
   Boot
   ========================================================================== */

function init() {
  loadFromURL();
  buildFilterStrip();
  buildPhysicsFilterTable();
  wireEvents();
  document.querySelectorAll('[data-lang]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.lang === state.lang);
  });
  syncControlsFromState();
  setActiveTab(state.activeTab);
}

init();
