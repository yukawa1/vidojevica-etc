/**
 * Exposure Time Calculator (ETC) physics engine for
 * Astronomical Station Vidojevica (1.4 m Milankovic Telescope + Andor iKon-L 936).
 *
 * Faithful JavaScript port of Michal Bilek's empirically calibrated ETC (27/09/2024).
 * All internal radiative transfer calculations use CGS units.
 */

export const C_LIGHT = 2.99792458e10; // cm/s
export const H_PLANCK = 6.62607015e-27; // erg * s
export const YEAR_CALIBRATION = 2024;

export const FILTERS = {
  B: {
    id: 'B',
    label: 'B',
    name: 'Johnson-Cousins B',
    dlambdaNm: 76,
    clambdaNm: 430,
    cc2024: 0.11,
    skySB2024: 20.4,
    color: '#2563EB',
    calibrated: true,
    category: 'Broadband',
  },
  V: {
    id: 'V',
    label: 'V',
    name: 'Johnson-Cousins V',
    dlambdaNm: 96,
    clambdaNm: 530,
    cc2024: 0.36,
    skySB2024: 20.4,
    color: '#0D9488',
    calibrated: true,
    category: 'Broadband',
  },
  R: {
    id: 'R',
    label: 'R',
    name: 'Johnson-Cousins R',
    dlambdaNm: 103,
    clambdaNm: 650,
    cc2024: 0.42,
    skySB2024: 20.0,
    color: '#DC2626',
    calibrated: true,
    category: 'Broadband',
  },
  I: {
    id: 'I',
    label: 'I',
    name: 'Johnson-Cousins I',
    dlambdaNm: 283,
    clambdaNm: 900,
    cc2024: 0.096,
    skySB2024: 19.2,
    color: '#9A3412',
    calibrated: true,
    category: 'Broadband',
  },
  L: {
    id: 'L',
    label: 'L',
    name: 'Luminance (L)',
    dlambdaNm: 277,
    clambdaNm: 550,
    cc2024: 0.40,
    skySB2024: 20.7,
    color: '#1E293B',
    calibrated: true,
    category: 'Broadband',
  },
  Halpha: {
    id: 'Halpha',
    label: 'Hα',
    name: 'Narrowband Hα (656.3 nm)',
    dlambdaNm: 6.5,
    clambdaNm: 656.28,
    cc2024: 0.42,
    skySB2024: 24.0,
    color: '#E11D48',
    calibrated: false,
    category: 'Narrowband',
  },
  Hcont: {
    id: 'Hcont',
    label: 'Hcont',
    name: 'Hα Continuum (540 nm)',
    dlambdaNm: 9.0,
    clambdaNm: 540,
    cc2024: 0.36,
    skySB2024: 20.4,
    color: '#4F46E5',
    calibrated: false,
    category: 'Narrowband',
  },
  SII: {
    id: 'SII',
    label: 'S II',
    name: 'Narrowband [S II] (672 nm)',
    dlambdaNm: 6.5,
    clambdaNm: 672,
    cc2024: 0.42,
    skySB2024: 24.0,
    color: '#9333EA',
    calibrated: false,
    category: 'Narrowband',
  },
};

export const FILTER_ORDER = ['B', 'V', 'R', 'I', 'L', 'Halpha', 'Hcont', 'SII'];

export const TELESCOPE_PRESETS = {
  milankovic_reducer: {
    id: 'milankovic_reducer',
    name: 'Milanković 1.4 m + 0.65× Reducer (Andor iKon-L 936)',
    shortName: 'Milanković 1.4 m · 0.65×',
    calibrated: true,
    diameterM: 1.4,
    focalLengthMm: 11200,
    focalReduction: 0.65,
    obstructPct: 14,
    phiTel: 0.8,
    pixSizeUm: 13.5,
    qe: 0.9,
    gain: 0.95,
    darkCurrent: 0.0075,
    readoutNoise: 2.9,
    biasLevel: 886.7,
    saturationLevel: 62000,
  },
  milankovic_native: {
    id: 'milankovic_native',
    name: 'Milanković 1.4 m Native f/8 (Andor iKon-L 936)',
    shortName: 'Milanković 1.4 m · Native',
    calibrated: false,
    diameterM: 1.4,
    focalLengthMm: 11200,
    focalReduction: 1.0,
    obstructPct: 14,
    phiTel: 0.8,
    pixSizeUm: 13.5,
    qe: 0.9,
    gain: 0.95,
    darkCurrent: 0.0075,
    readoutNoise: 2.9,
    biasLevel: 886.7,
    saturationLevel: 62000,
  },
  nedeljkovic_60cm: {
    id: 'nedeljkovic_60cm',
    name: 'Nedeljković 60 cm Cassegrain f/10 (Andor iKon-L)',
    shortName: 'Nedeljković 60 cm · f/10',
    calibrated: false,
    diameterM: 0.6,
    focalLengthMm: 6000,
    focalReduction: 1.0,
    obstructPct: 20,
    phiTel: 0.8,
    pixSizeUm: 13.5,
    qe: 0.9,
    gain: 0.95,
    darkCurrent: 0.0075,
    readoutNoise: 2.9,
    biasLevel: 886.7,
    saturationLevel: 62000,
  },
  custom: {
    id: 'custom',
    name: 'Custom Telescope / Detector',
    shortName: 'Custom',
    calibrated: false,
    diameterM: 1.4,
    focalLengthMm: 11200,
    focalReduction: 0.65,
    obstructPct: 14,
    phiTel: 0.8,
    pixSizeUm: 13.5,
    qe: 0.9,
    gain: 0.95,
    darkCurrent: 0.0075,
    readoutNoise: 2.9,
    biasLevel: 886.7,
    saturationLevel: 62000,
  },
};

export const SCENARIO_PRESETS = {
  variable_star: {
    id: 'variable_star',
    extendedSource: false,
    band: 'V',
    mag: 14.0,
    circularAperture: true,
    apertureArcsec: 3.0,
    snrGoal: 100,
    exposureTotalSec: 60,
    singleFrameSec: 30,
    binning: 1,
    altDeg: 60,
    fwhmArcsec: 1.5,
    year: 2026,
    yearRecoating: 2019,
  },
  faint_star: {
    id: 'faint_star',
    extendedSource: false,
    band: 'R',
    mag: 21.0,
    circularAperture: true,
    apertureArcsec: 2.5,
    snrGoal: 15,
    exposureTotalSec: 1200,
    singleFrameSec: 120,
    binning: 1,
    altDeg: 60,
    fwhmArcsec: 1.5,
    year: 2026,
    yearRecoating: 2019,
  },
  deep_galaxy: {
    id: 'deep_galaxy',
    extendedSource: true,
    band: 'L',
    mag: 29.0,
    circularAperture: false,
    apertureArcsec: 10.0,
    snrGoal: Number((3 * Math.SQRT2).toFixed(3)),
    exposureTotalSec: 18000,
    singleFrameSec: 300,
    binning: 2,
    altDeg: 65,
    fwhmArcsec: 1.8,
    year: 2026,
    yearRecoating: 2019,
  },
  halpha_nebula: {
    id: 'halpha_nebula',
    extendedSource: true,
    band: 'Halpha',
    mag: 22.5,
    circularAperture: true,
    apertureArcsec: 5.0,
    snrGoal: 10,
    exposureTotalSec: 3600,
    singleFrameSec: 300,
    binning: 2,
    altDeg: 60,
    fwhmArcsec: 1.6,
    year: 2026,
    yearRecoating: 2019,
  },
  bilek_2024_default: {
    id: 'bilek_2024_default',
    extendedSource: false,
    band: 'V',
    mag: 14.0,
    circularAperture: true,
    apertureArcsec: 3.0,
    snrGoal: 5,
    exposureTotalSec: 60,
    singleFrameSec: 100,
    binning: 1,
    altDeg: 60,
    fwhmArcsec: 1.5,
    year: 2024,
    yearRecoating: 2019,
  },
};

export function createDefaultParams() {
  const tel = TELESCOPE_PRESETS.milankovic_reducer;
  return {
    telescopePreset: tel.id,
    extendedSource: false,
    band: 'V',
    mag: 18.0,
    circularAperture: true,
    apertureArcsec: 3.0,
    snrGoal: 25,
    exposureTotalSec: 300,
    singleFrameSec: 100,
    binning: 1,
    altDeg: 60,
    fwhmArcsec: 1.5,
    year: 2026,
    yearRecoating: 2019,
    // Site degradation parameters (Michal Bilek 2024 defaults)
    mirrorLossMagPer5Yr: 1.0,
    skyBrighteningMagPer5Yr: 0.6,
    // Optional sky brightness override
    manualSkyEnabled: false,
    manualSkySB: 20.4,
    skyMoonOffsetMag: 0.0, // 0 = Dark, -1.0 = Grey, -2.0 = Bright
    // Hardware & legacy calibration constants
    diameterM: tel.diameterM,
    focalLengthMm: tel.focalLengthMm,
    focalReduction: tel.focalReduction,
    obstructPct: tel.obstructPct,
    phiTel: tel.phiTel,
    pixSizeUm: tel.pixSizeUm,
    qe: tel.qe,
    gain: tel.gain,
    darkCurrent: tel.darkCurrent,
    readoutNoise: tel.readoutNoise,
    biasLevel: tel.biasLevel,
    saturationLevel: tel.saturationLevel,
    cExt: 0.15,
    phiFilt: 1.0,
  };
}

/**
 * Pickering (2002) airmass formula for altitude in degrees.
 */
export function calcAirmass(altDeg) {
  const clampedAlt = Math.max(5, Math.min(90, altDeg));
  const argDeg = clampedAlt + 244 / (165 + 47 * Math.pow(clampedAlt, 1.1));
  return 1 / Math.sin((argDeg * Math.PI) / 180);
}

/**
 * Resolve effective calibration coefficient cc and sky surface brightness
 * for a given filter, observation year, and recoating year.
 */
export function resolveSiteAndFilter(params, bandOverride = null) {
  const bandId = bandOverride || params.band;
  const f = FILTERS[bandId] || FILTERS.V;

  const attPerYear = Math.pow(Math.pow(10, -params.mirrorLossMagPer5Yr / 2.5), 1 / 5);
  const yearsSinceRecoating = params.year - params.yearRecoating;
  const cc = f.cc2024 * Math.pow(attPerYear, -5 + yearsSinceRecoating);

  const skyIncrementPerYr = params.skyBrighteningMagPer5Yr / 5;
  const skyCorr = (params.year - YEAR_CALIBRATION) * skyIncrementPerYr;
  const modelSkySB = f.skySB2024 - skyCorr + (params.skyMoonOffsetMag || 0);
  const skySB = params.manualSkyEnabled ? params.manualSkySB : modelSkySB;

  return {
    filter: f,
    dlambdaCm: f.dlambdaNm * 1e-7,
    clambdaCm: f.clambdaNm * 1e-7,
    cc,
    skySB,
    modelSkySB,
    yearsSinceRecoating,
    throughputRelToFresh: Math.pow(attPerYear, yearsSinceRecoating),
  };
}

/**
 * Electrons collected from a point source of AB magnitude `mag` in time `t` (seconds).
 */
export function pointMagToElectrons({
  mag,
  altDeg,
  cExt,
  diameterCm,
  obstructPct,
  phiTel,
  qe,
  dlambdaCm,
  clambdaCm,
  phiFilt,
  cc,
  t,
}) {
  const A = Math.PI * Math.pow(diameterCm / 2, 2) * (1 - obstructPct / 100);
  const X = calcAirmass(altDeg);
  const phiAtm = Math.pow(10, (cExt * X) / -2.5);

  const cnu = C_LIGHT / clambdaCm;
  const fNu = Math.pow(10, (mag + 48.6) / -2.5);
  const fLambda = (C_LIGHT / (clambdaCm * clambdaCm)) * fNu;

  const EIn = fLambda * A * t * dlambdaCm * phiAtm * phiTel * phiFilt * cc;
  const E1 = cnu * H_PLANCK;
  const nF = EIn / E1;
  return nF * qe;
}

/**
 * Electrons collected from a uniform extended source (or sky background)
 * of surface brightness `sbMag` (mag/arcsec^2) over the specified aperture.
 */
export function sbMagToElectrons({
  circularAperture,
  sizeArcsec,
  sbMag,
  altDeg,
  cExt,
  diameterCm,
  obstructPct,
  phiTel,
  qe,
  dlambdaCm,
  clambdaCm,
  phiFilt,
  cc,
  t,
}) {
  const areaArcsec = circularAperture
    ? Math.PI * sizeArcsec * sizeArcsec
    : sizeArcsec * sizeArcsec;
  const magEquivalent = sbMag - 2.5 * Math.log10(areaArcsec);
  return pointMagToElectrons({
    mag: magEquivalent,
    altDeg,
    cExt,
    diameterCm,
    obstructPct,
    phiTel,
    qe,
    dlambdaCm,
    clambdaCm,
    phiFilt,
    cc,
    t,
  });
}

/**
 * Compute full ETC diagnostics for the given parameter object.
 */
export function computeETC(params, overrides = {}) {
  const p = { ...params, ...overrides };
  const site = resolveSiteAndFilter(p, p.band);

  // Convert hardware params to CGS
  const diameterCm = p.diameterM * 100;
  const focalLengthCm = p.focalLengthMm * 0.1;
  const pixSizeCm = p.pixSizeUm * 1e-4;

  const eflCm = focalLengthCm * p.focalReduction;
  const fRatio = eflCm / diameterCm;
  const plateScale = ((206265 * pixSizeCm) / eflCm) * p.binning; // arcsec / binned px
  const aperturePx = p.apertureArcsec / plateScale;
  const areaAperturePx = p.circularAperture
    ? Math.PI * aperturePx * aperturePx
    : aperturePx * aperturePx;
  const areaApertureArcsec = p.circularAperture
    ? Math.PI * p.apertureArcsec * p.apertureArcsec
    : p.apertureArcsec * p.apertureArcsec;

  const airmass = calcAirmass(p.altDeg);
  const phiAtm = Math.pow(10, (p.cExt * airmass) / -2.5);

  const common = {
    altDeg: p.altDeg,
    diameterCm,
    obstructPct: p.obstructPct,
    phiTel: p.phiTel,
    qe: p.qe,
    dlambdaCm: site.dlambdaCm,
    clambdaCm: site.clambdaCm,
    phiFilt: p.phiFilt,
    cc: site.cc,
  };

  // Per-second electron rates
  const nSource1s = p.extendedSource
    ? sbMagToElectrons({
        ...common,
        circularAperture: p.circularAperture,
        sizeArcsec: p.apertureArcsec,
        sbMag: p.mag,
        cExt: p.cExt,
        t: 1,
      })
    : pointMagToElectrons({
        ...common,
        mag: p.mag,
        cExt: p.cExt,
        t: 1,
      });

  // Sky is NOT attenuated by atmosphere (cExt = 0, matching Michal Bilek's script)
  const nSky1s = sbMagToElectrons({
    ...common,
    circularAperture: p.circularAperture,
    sizeArcsec: p.apertureArcsec,
    sbMag: site.skySB,
    cExt: 0,
    t: 1,
  });

  const nDark1s = p.darkCurrent * areaAperturePx * p.binning * p.binning;
  const t1 = Math.max(0.001, p.singleFrameSec);
  const nRead1s = (p.readoutNoise * p.readoutNoise * areaAperturePx) / t1;

  // 1. Exposure time needed to reach target SNR
  const tNeededSec =
    Math.pow(p.snrGoal / nSource1s, 2) * (nSource1s + nSky1s + nDark1s + nRead1s);
  const nFramesNeeded = tNeededSec / t1;

  // 2. SNR reached in given total integration time t
  const tTotal = Math.max(0.001, p.exposureTotalSec);
  const nFramesGiven = tTotal / t1;
  const nSource = nSource1s * tTotal;
  const nSky = nSky1s * tTotal;
  const nDark = nDark1s * tTotal;
  const nReadVar = p.readoutNoise * p.readoutNoise * areaAperturePx * nFramesGiven;
  const totalVariance = nSource + nSky + nDark + nReadVar;
  const snrReached = nSource / Math.sqrt(totalVariance);

  // 3. Single-frame saturation time (exact Michal Bilek Gaussian 1px-offset model)
  const fwhmPx = p.fwhmArcsec / plateScale;
  let nSource1s1px;
  if (!p.extendedSource) {
    const sigmaPx = fwhmPx / (2 * Math.sqrt(2 * Math.log(2)));
    const iCentral = nSource1s / (2 * Math.PI * sigmaPx * sigmaPx);
    nSource1s1px = iCentral * Math.exp(-1 / (2 * sigmaPx * sigmaPx));
  } else {
    nSource1s1px = sbMagToElectrons({
      ...common,
      circularAperture: false,
      sizeArcsec: plateScale,
      sbMag: p.mag,
      cExt: p.cExt,
      t: 1,
    });
  }

  const nSky1s1px = sbMagToElectrons({
    ...common,
    circularAperture: false,
    sizeArcsec: plateScale,
    sbMag: site.skySB,
    cExt: 0,
    t: 1,
  });

  const nDark1s1px = p.darkCurrent * p.binning * p.binning;
  const peakAduPerSec = (nSource1s1px + nSky1s1px + nDark1s1px) / p.gain;
  const tSaturationSec = (p.saturationLevel - p.biasLevel) / peakAduPerSec;
  const peakAduInT1 = p.biasLevel + t1 * peakAduPerSec;
  const wellFillPct = (peakAduInT1 / p.saturationLevel) * 100;

  // Noise budget percentages (at given time tTotal; invariant with t because all terms scale linearly with t!)
  const varTotal1s = nSource1s + nSky1s + nDark1s + nRead1s;
  const noiseShares = {
    source: (nSource1s / varTotal1s) * 100,
    sky: (nSky1s / varTotal1s) * 100,
    dark: (nDark1s / varTotal1s) * 100,
    read: (nRead1s / varTotal1s) * 100,
  };

  let dominantNoise = 'sky';
  let maxShare = noiseShares.sky;
  for (const key of ['source', 'sky', 'dark', 'read']) {
    if (noiseShares[key] > maxShare) {
      maxShare = noiseShares[key];
      dominantNoise = key;
    }
  }

  // Photometric uncertainty in magnitudes: sigma_m = 2.5 * log10(1 + 1/SNR) ≈ 1.0857 / SNR
  const magErrorReached = snrReached > 0 ? 2.5 * Math.log10(1 + 1 / snrReached) : Infinity;
  const magErrorGoal = p.snrGoal > 0 ? 2.5 * Math.log10(1 + 1 / p.snrGoal) : Infinity;

  return {
    tNeededSec,
    nFramesNeeded,
    snrReached,
    nFramesGiven,
    tSaturationSec,
    peakAduInT1,
    peakAduPerSec,
    wellFillPct,
    magErrorReached,
    magErrorGoal,
    // Electron counts during tTotal
    nSource,
    nSky,
    nDark,
    nReadVar,
    // Per-second electron rates
    nSource1s,
    nSky1s,
    nDark1s,
    nRead1s,
    noiseShares,
    dominantNoise,
    // Derived optical / site values
    eflMm: eflCm * 10,
    fRatio,
    plateScale,
    aperturePx,
    areaAperturePx,
    areaApertureArcsec,
    fwhmPx,
    airmass,
    phiAtm,
    cc: site.cc,
    skySB: site.skySB,
    yearsSinceRecoating: site.yearsSinceRecoating,
    throughputRelToFresh: site.throughputRelToFresh,
    filter: site.filter,
    warnings: {
      framesLessThanOneGiven: nFramesGiven < 1,
      framesLessThanOneNeeded: nFramesNeeded < 1,
      saturatesInT1: peakAduInT1 >= p.saturationLevel,
      nearSaturationInT1: peakAduInT1 >= p.saturationLevel * 0.75 && peakAduInT1 < p.saturationLevel,
      uncalibratedFilter: !site.filter.calibrated,
      uncalibratedTelescope: p.telescopePreset !== 'milankovic_reducer',
    },
  };
}

/**
 * Compute B+V+R+I complete cycles per hour for a star of given magnitude and target SNR,
 * including optional per-frame overhead (readout + filter wheel change).
 */
export function calcBVRICyclesPerHour(params, starMag, snrTarget, overheadPerFilterSec = 0) {
  const bands = ['B', 'V', 'R', 'I'];
  let totalCycleSec = 0;
  for (const band of bands) {
    const res = computeETC(params, {
      extendedSource: false,
      band,
      mag: starMag,
      snrGoal: snrTarget,
      manualSkyEnabled: false,
    });
    totalCycleSec += res.tNeededSec + overheadPerFilterSec;
  }
  return totalCycleSec > 0 ? 3600 / totalCycleSec : 0;
}

/**
 * Format duration smartly for human reading while preserving scientific precision.
 */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 0.01) return `${(seconds * 1000).toFixed(2)} ms`;
  if (seconds < 10) return `${seconds.toFixed(2)} s`;
  if (seconds < 90) return `${seconds.toFixed(1)} s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(2)} min`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(2)} h`;
  const hours = seconds / 3600;
  if (hours < 1000) return `${hours.toFixed(1)} h`;
  return `${hours.toExponential(2)} h`;
}

export function formatSignificant(val, digits = 3) {
  if (!Number.isFinite(val)) return '∞';
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e5 || abs < 1e-3) return val.toExponential(digits - 1);
  const rounded = Number(val.toPrecision(digits));
  if (abs >= 1000) return rounded.toLocaleString('en-US');
  return String(rounded);
}

export function getSNRQualityKey(snr) {
  if (snr >= 100) return 'high_quality';
  if (snr >= 25) return 'quality';
  if (snr >= 15) return 'good';
  if (snr >= 7) return 'fair';
  if (snr >= 5) return 'detection';
  if (snr >= 3) return 'marginal';
  return 'below_detection';
}
