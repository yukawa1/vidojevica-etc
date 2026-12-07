/**
 * Publication-grade interactive SVG chart renderer for AS Vidojevica ETC.
 * Features:
 * - Linear and logarithmic Y-axes with dynamic zoom-aware ticks
 * - Interactive zoom-in / zoom-out buttons, mouse-wheel zoom, drag-to-box-zoom,
 *   Shift+drag pan, and double-click / button reset
 * - Exact 1:1 square plot area option for direct visual comparison with Bilek plots
 * - Multi-series hover crosshair + floating tooltip
 * - 2x retina PNG export (exports exact current zoomed state)
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

function niceLinearTicks(min, max, count = 6, exactBounds = false) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return { min: 0, max: 1, ticks: [0, 0.5, 1] };
  }
  const range = max - min;
  const roughStep = range / Math.max(2, count);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const residual = roughStep / mag;
  let step;
  if (residual <= 1.2) step = 1 * mag;
  else if (residual <= 2.2) step = 2 * mag;
  else if (residual <= 3.5) step = 2.5 * mag;
  else if (residual <= 5.5) step = 5 * mag;
  else step = 10 * mag;

  const niceMin = exactBounds ? min : Math.floor(min / step) * step;
  const niceMax = exactBounds ? max : Math.ceil(max / step) * step;
  const firstTick = Math.ceil((niceMin - step * 1e-9) / step) * step;
  const ticks = [];
  for (let v = firstTick; v <= niceMax + step * 1e-6; v += step) {
    const clean = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(10));
    if (clean >= niceMin - step * 1e-6 && clean <= niceMax + step * 1e-6) {
      ticks.push(clean);
    }
  }
  return { min: niceMin, max: niceMax, ticks };
}

function niceLogTicks(minVal, maxVal, exactBounds = false) {
  const safeMin = Math.max(1e-7, minVal);
  const safeMax = Math.max(safeMin * 1.05, maxVal);
  const logMin = Math.log10(safeMin);
  const logMax = Math.log10(safeMax);
  const span = logMax - logMin;

  // If zoomed tightly into less than ~0.75 decade, linear nice ticks look much cleaner
  if (exactBounds && span < 0.75) {
    const lin = niceLinearTicks(safeMin, safeMax, 6, true);
    return {
      min: safeMin,
      max: safeMax,
      ticks: lin.ticks.filter((v) => v > 0),
      minorTicks: [],
    };
  }

  const expMin = Math.floor(logMin);
  const expMax = Math.ceil(logMax);

  const boundMin = exactBounds ? safeMin : safeMin * 0.85;
  const boundMax = exactBounds ? safeMax : safeMax * 1.18;

  const majorTicks = [];
  const minorTicks = [];

  // Match Bilek's readable log ticks: [1, 2, 3, 5] for 1..4 decades
  let multipliers;
  if (span <= 1.6) multipliers = [1, 1.5, 2, 3, 4, 5, 7];
  else if (span <= 3.8) multipliers = [1, 2, 3, 5];
  else if (span <= 6.2) multipliers = [1, 3];
  else multipliers = [1];

  for (let e = expMin - 1; e <= expMax + 1; e++) {
    const base = Math.pow(10, e);
    const candidates = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, ...multipliers]);
    const sorted = [...candidates].sort((a, b) => a - b);
    for (const m of sorted) {
      const val = Number((m * base).toPrecision(6));
      if (val < boundMin * 0.999 || val > boundMax * 1.001) continue;
      if (multipliers.includes(m)) {
        majorTicks.push(val);
      } else {
        minorTicks.push(val);
      }
    }
  }

  return {
    min: boundMin,
    max: boundMax,
    ticks: majorTicks,
    minorTicks,
  };
}

function formatTickValue(v) {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e5 || (abs > 0 && abs < 1e-3)) {
    const exp = Math.floor(Math.log10(abs));
    const coeff = v / Math.pow(10, exp);
    if (Math.abs(coeff - 1) < 0.01) return `10^${exp}`;
    return `${coeff.toFixed(0)}e${exp}`;
  }
  if (abs >= 100) return Math.round(v).toLocaleString('en-US');
  if (abs >= 10) return Number(v.toFixed(1)).toString();
  if (abs >= 1) return Number(v.toFixed(2)).toString();
  return Number(v.toPrecision(2)).toString();
}

/**
 * Render an interactive, zoomable multi-series line chart inside `container`.
 *
 * Returns the live <svg> element (mutated in-place during zoom/pan so PNG export
 * always reflects the currently zoomed viewport).
 */
export function renderLineChart(container, config) {
  container.innerHTML = '';
  container.classList.add('chart-host');

  const series = (config.series || []).filter((s) => s.points && s.points.length > 0);
  if (!series.length) {
    container.innerHTML = '<div class="chart-empty">No valid data points in this range.</div>';
    return null;
  }

  const margin = {
    top: config.title ? 42 : 20,
    right: 22,
    bottom: 48,
    left: 68,
  };

  let W;
  let H;
  if (config.square) {
    const plotSide = config.plotSide || 420;
    W = plotSide + margin.left + margin.right;
    H = plotSide + margin.top + margin.bottom;
  } else {
    W = config.width || Math.max(320, container.clientWidth || 720);
    H = config.height || 360;
  }

  const plotW = W - margin.left - margin.right;
  const plotH = H - margin.top - margin.bottom;

  // Compute full data bounds
  let rawXMin = Infinity;
  let rawXMax = -Infinity;
  let rawYMin = Infinity;
  let rawYMax = -Infinity;

  for (const s of series) {
    for (const pt of s.points) {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
      if (config.yLog && pt.y <= 0) continue;
      if (pt.x < rawXMin) rawXMin = pt.x;
      if (pt.x > rawXMax) rawXMax = pt.x;
      if (pt.y < rawYMin) rawYMin = pt.y;
      if (pt.y > rawYMax) rawYMax = pt.y;
    }
  }

  if (!Number.isFinite(rawYMin) || !Number.isFinite(rawYMax)) {
    container.innerHTML = '<div class="chart-empty">Values out of range for current scale.</div>';
    return null;
  }

  const initX =
    config.xMin !== undefined && config.xMax !== undefined
      ? { min: config.xMin, max: config.xMax }
      : niceLinearTicks(rawXMin, rawXMax, 7);

  let initY;
  if (config.yLog) {
    const lo = config.yMin !== undefined ? config.yMin : rawYMin;
    const hi = config.yMax !== undefined ? config.yMax : rawYMax;
    initY = niceLogTicks(lo, hi, config.yMin !== undefined && config.yMax !== undefined);
  } else {
    const lo = config.yMin !== undefined ? config.yMin : Math.min(0, rawYMin);
    const hi = config.yMax !== undefined ? config.yMax : rawYMax * 1.06;
    initY = niceLinearTicks(lo, hi, 6, config.yMin !== undefined && config.yMax !== undefined);
  }

  const baseBounds = {
    xMin: initX.min,
    xMax: initX.max,
    yMin: initY.min,
    yMax: initY.max,
  };

  let view = { ...baseBounds };
  let isZoomed = false;

  // Build interactive zoom control bar above SVG
  const zoomBar = document.createElement('div');
  zoomBar.className = 'chart-zoom-bar';
  const hintText = config.zoomHint || 'Drag to zoom · Scroll · Shift+drag pan · Double-click reset';
  zoomBar.innerHTML = `
    <span class="zoom-hint">${hintText}</span>
    <div class="zoom-controls" role="group" aria-label="Chart zoom controls">
      <button type="button" class="zoom-btn" data-zoom="in" title="Zoom in">+</button>
      <button type="button" class="zoom-btn" data-zoom="out" title="Zoom out">−</button>
      <button type="button" class="zoom-btn zoom-btn-reset" data-zoom="reset" title="Reset zoom" disabled>Reset</button>
    </div>
  `;
  container.appendChild(zoomBar);

  const btnIn = zoomBar.querySelector('[data-zoom="in"]');
  const btnOut = zoomBar.querySelector('[data-zoom="out"]');
  const btnReset = zoomBar.querySelector('[data-zoom="reset"]');

  // Create persistent SVG element & tooltip
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    width: '100%',
    height: 'auto',
    class: 'etc-svg-chart',
    role: 'img',
    'aria-label': config.title || `${config.yLabel} vs ${config.xLabel}`,
  });

  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip';
  tooltip.style.display = 'none';

  container.appendChild(svg);
  container.appendChild(tooltip);

  // Legend below chart if multiple series
  if (series.length > 1 || config.alwaysShowLegend) {
    const legend = document.createElement('div');
    legend.className = 'chart-legend';
    for (const s of series) {
      const item = document.createElement('span');
      item.className = 'chart-legend-item';
      const swatch = document.createElement('span');
      swatch.className = 'chart-legend-swatch' + (s.dashed ? ' is-dashed' : '');
      swatch.style.setProperty('--swatch-color', s.color || '#1D4ED8');
      item.appendChild(swatch);
      item.appendChild(document.createTextNode(s.label));
      legend.appendChild(item);
    }
    container.appendChild(legend);
  }

  // Coordinate transforms for current `view`
  const xToPx = (x) => margin.left + ((x - view.xMin) / (view.xMax - view.xMin || 1)) * plotW;
  const pxToX = (px) => view.xMin + ((px - margin.left) / plotW) * (view.xMax - view.xMin);

  const yToPx = (y) => {
    if (config.yLog) {
      const ly = Math.log10(Math.max(1e-12, y));
      const lMin = Math.log10(Math.max(1e-12, view.yMin));
      const lMax = Math.log10(Math.max(1e-11, view.yMax));
      return margin.top + plotH - ((ly - lMin) / (lMax - lMin || 1)) * plotH;
    }
    return margin.top + plotH - ((y - view.yMin) / (view.yMax - view.yMin || 1)) * plotH;
  };

  const pxToY = (py) => {
    const frac = (margin.top + plotH - py) / plotH;
    if (config.yLog) {
      const lMin = Math.log10(Math.max(1e-12, view.yMin));
      const lMax = Math.log10(Math.max(1e-11, view.yMax));
      return Math.pow(10, lMin + frac * (lMax - lMin));
    }
    return view.yMin + frac * (view.yMax - view.yMin);
  };

  function updateZoomFlag() {
    const epsX = (baseBounds.xMax - baseBounds.xMin) * 1e-4;
    const epsY = (baseBounds.yMax - baseBounds.yMin) * 1e-4;
    isZoomed =
      Math.abs(view.xMin - baseBounds.xMin) > epsX ||
      Math.abs(view.xMax - baseBounds.xMax) > epsX ||
      Math.abs(view.yMin - baseBounds.yMin) > epsY ||
      Math.abs(view.yMax - baseBounds.yMax) > epsY;
    btnReset.disabled = !isZoomed;
  }

  function applyZoomAround(factor, centerX, centerY) {
    const newXSpan = (view.xMax - view.xMin) * factor;
    const baseXSpan = baseBounds.xMax - baseBounds.xMin;
    if (newXSpan < baseXSpan * 0.01) return;

    const fracX = (centerX - view.xMin) / (view.xMax - view.xMin || 1);
    let nxMin = centerX - fracX * newXSpan;
    let nxMax = nxMin + newXSpan;

    let nyMin;
    let nyMax;
    if (config.yLog) {
      const lMin = Math.log10(view.yMin);
      const lMax = Math.log10(view.yMax);
      const lCenter = Math.log10(Math.max(1e-12, centerY));
      const newLSpan = (lMax - lMin) * factor;
      if (newLSpan < 0.05) return;
      const fracY = (lCenter - lMin) / (lMax - lMin || 1);
      const nlMin = lCenter - fracY * newLSpan;
      const nlMax = nlMin + newLSpan;
      nyMin = Math.pow(10, nlMin);
      nyMax = Math.pow(10, nlMax);
    } else {
      const newYSpan = (view.yMax - view.yMin) * factor;
      const baseYSpan = baseBounds.yMax - baseBounds.yMin;
      if (newYSpan < baseYSpan * 0.01) return;
      const fracY = (centerY - view.yMin) / (view.yMax - view.yMin || 1);
      nyMin = centerY - fracY * newYSpan;
      nyMax = nyMin + newYSpan;
    }

    // If zooming out past base bounds, clamp cleanly back to base
    if (factor > 1 && newXSpan >= baseXSpan * 0.98) {
      view = { ...baseBounds };
    } else {
      view = { xMin: nxMin, xMax: nxMax, yMin: nyMin, yMax: nyMax };
    }
    updateZoomFlag();
    draw();
  }

  function resetZoom() {
    view = { ...baseBounds };
    updateZoomFlag();
    draw();
  }

  // Drag / pan / hover state
  let dragMode = null; // 'box' | 'pan' | null
  let dragStartSvg = null;
  let panStartView = null;
  let hoverGroup = null;
  let hoverLine = null;
  let hoverDots = [];
  let selectRect = null;

  const clipId = `clip-${Math.random().toString(36).slice(2, 9)}`;

  function draw() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    // White background rect (clean PNG export)
    svg.appendChild(el('rect', { x: 0, y: 0, width: W, height: H, fill: '#FFFFFF' }));

    const defs = el('defs');
    const clipPath = el('clipPath', { id: clipId });
    clipPath.appendChild(el('rect', { x: margin.left, y: margin.top, width: plotW, height: plotH }));
    defs.appendChild(clipPath);
    svg.appendChild(defs);

    // Subtle plot backdrop
    svg.appendChild(
      el('rect', {
        x: margin.left,
        y: margin.top,
        width: plotW,
        height: plotH,
        fill: '#FAFCFF',
      })
    );

    // Titles inside SVG
    if (config.title) {
      svg.appendChild(
        el(
          'text',
          {
            x: margin.left,
            y: 22,
            fill: '#0F172A',
            'font-family': '"Space Grotesk", system-ui, sans-serif',
            'font-size': '14',
            'font-weight': '600',
          },
          config.title
        )
      );
    }
    if (config.subtitle) {
      svg.appendChild(
        el(
          'text',
          {
            x: W - margin.right,
            y: 22,
            'text-anchor': 'end',
            fill: '#52637A',
            'font-family': '"Inter", system-ui, sans-serif',
            'font-size': '12',
          },
          config.subtitle
        )
      );
    }

    // Optional bold panel corner label (like Bilek's "L" / "V" inside top-center of square panels)
    const xTicksInfo = niceLinearTicks(view.xMin, view.xMax, config.square ? 5 : 7, true);
    const yTicksInfo = config.yLog
      ? niceLogTicks(view.yMin, view.yMax, true)
      : niceLinearTicks(view.yMin, view.yMax, 6, true);

    const gridGroup = el('g', { class: 'chart-grid' });

    // Minor Y gridlines for log axis
    if (config.yLog && yTicksInfo.minorTicks) {
      for (const ty of yTicksInfo.minorTicks) {
        const py = yToPx(ty);
        if (py < margin.top || py > margin.top + plotH) continue;
        gridGroup.appendChild(
          el('line', {
            x1: margin.left,
            x2: margin.left + plotW,
            y1: py,
            y2: py,
            stroke: '#EDF2F8',
            'stroke-width': 1,
          })
        );
      }
    }

    // Major Y gridlines + labels (prevent label collisions when ticks are dense)
    let lastLabelY = Infinity;
    for (const ty of yTicksInfo.ticks) {
      const py = yToPx(ty);
      if (py < margin.top - 1 || py > margin.top + plotH + 1) continue;
      gridGroup.appendChild(
        el('line', {
          x1: margin.left,
          x2: margin.left + plotW,
          y1: py,
          y2: py,
          stroke: '#E2E8F0',
          'stroke-width': 1,
        })
      );
      if (Math.abs(lastLabelY - py) >= 14) {
        gridGroup.appendChild(
          el(
            'text',
            {
              x: margin.left - 10,
              y: py + 4,
              'text-anchor': 'end',
              fill: '#475569',
              'font-family': '"Inter", system-ui, sans-serif',
              'font-size': '12',
              'font-variant-numeric': 'tabular-nums',
            },
            config.yTickFormat ? config.yTickFormat(ty) : formatTickValue(ty)
          )
        );
        lastLabelY = py;
      }
    }

    // Major X gridlines + labels
    let lastLabelX = -Infinity;
    for (const tx of xTicksInfo.ticks) {
      const px = xToPx(tx);
      if (px < margin.left - 1 || px > margin.left + plotW + 1) continue;
      gridGroup.appendChild(
        el('line', {
          x1: px,
          x2: px,
          y1: margin.top,
          y2: margin.top + plotH,
          stroke: '#E2E8F0',
          'stroke-width': 1,
        })
      );
      if (px - lastLabelX >= 36) {
        gridGroup.appendChild(
          el(
            'text',
            {
              x: px,
              y: margin.top + plotH + 20,
              'text-anchor': 'middle',
              fill: '#475569',
              'font-family': '"Inter", system-ui, sans-serif',
              'font-size': '12',
              'font-variant-numeric': 'tabular-nums',
            },
            config.xTickFormat ? config.xTickFormat(tx) : formatTickValue(tx)
          )
        );
        lastLabelX = px;
      }
    }
    svg.appendChild(gridGroup);

    // Plot frame border
    svg.appendChild(
      el('rect', {
        x: margin.left,
        y: margin.top,
        width: plotW,
        height: plotH,
        fill: 'none',
        stroke: '#CBD5E1',
        'stroke-width': 1,
      })
    );

    // Axis labels
    if (config.xLabel) {
      svg.appendChild(
        el(
          'text',
          {
            x: margin.left + plotW / 2,
            y: H - 10,
            'text-anchor': 'middle',
            fill: '#334155',
            'font-family': '"Inter", system-ui, sans-serif',
            'font-size': '13',
            'font-weight': '500',
          },
          config.xLabel
        )
      );
    }
    if (config.yLabel) {
      const cy = margin.top + plotH / 2;
      svg.appendChild(
        el(
          'text',
          {
            x: 18,
            y: cy,
            'text-anchor': 'middle',
            transform: `rotate(-90 18 ${cy})`,
            fill: '#334155',
            'font-family': '"Inter", system-ui, sans-serif',
            'font-size': '13',
            'font-weight': '500',
          },
          config.yLabel
        )
      );
    }

    // Clipped data layer
    const dataGroup = el('g', { 'clip-path': `url(#${clipId})` });

    // Optional bold panel label (e.g. "L" or "V" centered at top of square panel)
    if (config.panelTag) {
      dataGroup.appendChild(
        el(
          'text',
          {
            x: margin.left + plotW / 2,
            y: margin.top + 32,
            'text-anchor': 'middle',
            fill: '#0F172A',
            'font-family': '"Space Grotesk", system-ui, sans-serif',
            'font-size': '24',
            'font-weight': '700',
          },
          config.panelTag
        )
      );
    }

    // Reference lines
    for (const hl of config.hLines || []) {
      if (!Number.isFinite(hl.y) || (config.yLog && hl.y <= 0)) continue;
      const py = yToPx(hl.y);
      if (py < margin.top || py > margin.top + plotH) continue;
      dataGroup.appendChild(
        el('line', {
          x1: margin.left,
          x2: margin.left + plotW,
          y1: py,
          y2: py,
          stroke: hl.color || '#64748B',
          'stroke-width': 1.25,
          'stroke-dasharray': hl.dashed === false ? null : '5 4',
        })
      );
      if (hl.label) {
        const rightAlign = hl.align === 'right';
        dataGroup.appendChild(
          el(
            'text',
            {
              x: rightAlign ? margin.left + plotW - 8 : margin.left + 8,
              y: py - 6,
              'text-anchor': rightAlign ? 'end' : 'start',
              fill: hl.color || '#475569',
              'font-family': '"Inter", system-ui, sans-serif',
              'font-size': '11.5',
              'font-weight': '600',
            },
            hl.label
          )
        );
      }
    }

    for (const vl of config.vLines || []) {
      if (!Number.isFinite(vl.x)) continue;
      const px = xToPx(vl.x);
      if (px < margin.left || px > margin.left + plotW) continue;
      dataGroup.appendChild(
        el('line', {
          x1: px,
          x2: px,
          y1: margin.top,
          y2: margin.top + plotH,
          stroke: vl.color || '#64748B',
          'stroke-width': 1.25,
          'stroke-dasharray': vl.dashed === false ? null : '5 4',
        })
      );
      if (vl.label) {
        const alignRight = px > margin.left + plotW * 0.72;
        dataGroup.appendChild(
          el(
            'text',
            {
              x: alignRight ? px - 6 : px + 6,
              y: margin.top + 16,
              'text-anchor': alignRight ? 'end' : 'start',
              fill: vl.color || '#475569',
              'font-family': '"Inter", system-ui, sans-serif',
              'font-size': '11.5',
              'font-weight': '600',
            },
            vl.label
          )
        );
      }
    }

    // Series paths
    for (const s of series) {
      let d = '';
      let started = false;
      for (const pt of s.points) {
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || (config.yLog && pt.y <= 0)) {
          started = false;
          continue;
        }
        const px = xToPx(pt.x);
        const py = yToPx(pt.y);
        d += `${started ? 'L' : 'M'}${px.toFixed(2)},${py.toFixed(2)} `;
        started = true;
      }
      if (!d) continue;

      if (s.fillArea && !config.yLog) {
        const validPts = s.points.filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y));
        if (validPts.length > 1) {
          const firstX = xToPx(validPts[0].x).toFixed(2);
          const lastX = xToPx(validPts[validPts.length - 1].x).toFixed(2);
          const baseY = (margin.top + plotH).toFixed(2);
          dataGroup.appendChild(
            el('path', {
              d: `${d}L${lastX},${baseY} L${firstX},${baseY} Z`,
              fill: s.color || '#1D4ED8',
              'fill-opacity': '0.07',
            })
          );
        }
      }

      dataGroup.appendChild(
        el('path', {
          d,
          fill: 'none',
          stroke: s.color || '#1D4ED8',
          'stroke-width': s.width || 2.25,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          'stroke-dasharray': s.dashed ? '6 4' : null,
        })
      );
    }

    // Highlighted markers
    for (const m of config.markers || []) {
      if (!Number.isFinite(m.x) || !Number.isFinite(m.y) || (config.yLog && m.y <= 0)) continue;
      const px = xToPx(m.x);
      const py = yToPx(m.y);
      if (px < margin.left || px > margin.left + plotW || py < margin.top || py > margin.top + plotH) {
        continue;
      }
      dataGroup.appendChild(
        el('circle', {
          cx: px,
          cy: py,
          r: 5,
          fill: '#FFFFFF',
          stroke: m.color || '#1D4ED8',
          'stroke-width': 2.5,
        })
      );
    }

    svg.appendChild(dataGroup);

    // Interactive hover crosshair
    hoverGroup = el('g', { style: 'display:none; pointer-events:none;' });
    hoverLine = el('line', {
      x1: 0,
      x2: 0,
      y1: margin.top,
      y2: margin.top + plotH,
      stroke: '#94A3B8',
      'stroke-width': 1,
      'stroke-dasharray': '3 3',
    });
    hoverGroup.appendChild(hoverLine);

    hoverDots = series.map((s) => {
      const dot = el('circle', {
        cx: 0,
        cy: 0,
        r: 4,
        fill: s.color || '#1D4ED8',
        stroke: '#FFFFFF',
        'stroke-width': 1.75,
      });
      hoverGroup.appendChild(dot);
      return dot;
    });
    svg.appendChild(hoverGroup);

    // Drag-to-zoom selection rectangle
    selectRect = el('rect', {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      fill: '#1D4ED8',
      'fill-opacity': '0.12',
      stroke: '#1D4ED8',
      'stroke-width': '1.25',
      'stroke-dasharray': '4 3',
      style: 'display:none; pointer-events:none;',
    });
    svg.appendChild(selectRect);

    // Transparent interaction layer
    const hitRect = el('rect', {
      x: margin.left,
      y: margin.top,
      width: plotW,
      height: plotH,
      fill: 'transparent',
      style: 'cursor: crosshair;',
    });
    svg.appendChild(hitRect);

    attachHitListeners(hitRect);
  }

  function clientToSvg(evt) {
    const rect = svg.getBoundingClientRect();
    const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
    const clientY = evt.touches ? evt.touches[0].clientY : evt.clientY;
    const sx = ((clientX - rect.left) / rect.width) * W;
    const sy = ((clientY - rect.top) / rect.height) * H;
    return {
      sx: Math.max(margin.left, Math.min(margin.left + plotW, sx)),
      sy: Math.max(margin.top, Math.min(margin.top + plotH, sy)),
      clientX,
      clientY,
    };
  }

  function updateHover(evt) {
    if (dragMode) return;
    const { sx, clientX } = clientToSvg(evt);
    const dataX = pxToX(sx);

    hoverGroup.style.display = '';
    hoverLine.setAttribute('x1', sx.toFixed(1));
    hoverLine.setAttribute('x2', sx.toFixed(1));

    const rows = [];
    series.forEach((s, idx) => {
      const pts = s.points;
      let best = null;
      let bestDist = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const d = Math.abs(pts[i].x - dataX);
        if (d < bestDist) {
          bestDist = d;
          best = pts[i];
        }
      }
      if (best && Number.isFinite(best.y) && (!config.yLog || best.y > 0)) {
        const px = xToPx(best.x);
        const py = yToPx(best.y);
        if (px >= margin.left && px <= margin.left + plotW && py >= margin.top && py <= margin.top + plotH) {
          hoverDots[idx].style.display = '';
          hoverDots[idx].setAttribute('cx', px.toFixed(1));
          hoverDots[idx].setAttribute('cy', py.toFixed(1));
        } else {
          hoverDots[idx].style.display = 'none';
        }
        rows.push({
          label: s.label,
          color: s.color || '#1D4ED8',
          val: config.yFormat ? config.yFormat(best.y) : formatTickValue(best.y),
        });
      } else {
        hoverDots[idx].style.display = 'none';
      }
    });

    const xText = config.xFormat ? config.xFormat(dataX) : formatTickValue(dataX);
    tooltip.innerHTML =
      `<div class="tt-head">${xText}</div>` +
      rows
        .map(
          (r) =>
            `<div class="tt-row"><span class="tt-dot" style="background:${r.color}"></span><span class="tt-name">${r.label}</span><span class="tt-val">${r.val}</span></div>`
        )
        .join('');
    tooltip.style.display = 'block';

    const hostRect = container.getBoundingClientRect();
    const relX = clientX - hostRect.left;
    const tipW = tooltip.offsetWidth || 180;
    const leftPos = relX + 16 + tipW > hostRect.width ? Math.max(8, relX - tipW - 16) : relX + 16;
    tooltip.style.left = `${leftPos}px`;
    tooltip.style.top = `${margin.top + 38}px`;
  }

  function hideHover() {
    if (hoverGroup) hoverGroup.style.display = 'none';
    tooltip.style.display = 'none';
  }

  function attachHitListeners(hitRect) {
    hitRect.addEventListener('mousemove', (evt) => {
      if (!dragMode) {
        updateHover(evt);
        return;
      }
      const cur = clientToSvg(evt);
      if (dragMode === 'box') {
        const x = Math.min(dragStartSvg.sx, cur.sx);
        const y = Math.min(dragStartSvg.sy, cur.sy);
        const w = Math.abs(cur.sx - dragStartSvg.sx);
        const h = Math.abs(cur.sy - dragStartSvg.sy);
        selectRect.setAttribute('x', x.toFixed(1));
        selectRect.setAttribute('y', y.toFixed(1));
        selectRect.setAttribute('width', w.toFixed(1));
        selectRect.setAttribute('height', h.toFixed(1));
        selectRect.style.display = '';
      } else if (dragMode === 'pan') {
        const dxFrac = (cur.sx - dragStartSvg.sx) / plotW;
        const dyFrac = (cur.sy - dragStartSvg.sy) / plotH;
        const xSpan = panStartView.xMax - panStartView.xMin;
        const nxMin = panStartView.xMin - dxFrac * xSpan;
        const nxMax = panStartView.xMax - dxFrac * xSpan;
        let nyMin;
        let nyMax;
        if (config.yLog) {
          const lMin = Math.log10(panStartView.yMin);
          const lMax = Math.log10(panStartView.yMax);
          const lSpan = lMax - lMin;
          nyMin = Math.pow(10, lMin + dyFrac * lSpan);
          nyMax = Math.pow(10, lMax + dyFrac * lSpan);
        } else {
          const ySpan = panStartView.yMax - panStartView.yMin;
          nyMin = panStartView.yMin + dyFrac * ySpan;
          nyMax = panStartView.yMax + dyFrac * ySpan;
        }
        view = { xMin: nxMin, xMax: nxMax, yMin: nyMin, yMax: nyMax };
        updateZoomFlag();
        draw();
      }
    });

    hitRect.addEventListener('mousedown', (evt) => {
      if (evt.button !== 0) return;
      evt.preventDefault();
      hideHover();
      dragStartSvg = clientToSvg(evt);
      if (evt.shiftKey) {
        dragMode = 'pan';
        panStartView = { ...view };
      } else {
        dragMode = 'box';
      }
    });

    const finishDrag = (evt) => {
      if (!dragMode) return;
      const mode = dragMode;
      dragMode = null;
      if (selectRect) selectRect.style.display = 'none';

      if (mode === 'box' && dragStartSvg) {
        const cur = clientToSvg(evt);
        const dx = Math.abs(cur.sx - dragStartSvg.sx);
        const dy = Math.abs(cur.sy - dragStartSvg.sy);
        if (dx >= 12 && dy >= 12) {
          const x1 = pxToX(Math.min(dragStartSvg.sx, cur.sx));
          const x2 = pxToX(Math.max(dragStartSvg.sx, cur.sx));
          const yHigh = pxToY(Math.min(dragStartSvg.sy, cur.sy));
          const yLow = pxToY(Math.max(dragStartSvg.sy, cur.sy));
          if (x2 > x1 && yHigh > yLow) {
            view = { xMin: x1, xMax: x2, yMin: yLow, yMax: yHigh };
            updateZoomFlag();
            draw();
          }
        }
      }
      dragStartSvg = null;
      panStartView = null;
    };

    hitRect.addEventListener('mouseup', finishDrag);
    hitRect.addEventListener('mouseleave', (evt) => {
      if (dragMode) finishDrag(evt);
      hideHover();
    });

    hitRect.addEventListener('dblclick', (evt) => {
      evt.preventDefault();
      resetZoom();
    });

    hitRect.addEventListener(
      'wheel',
      (evt) => {
        evt.preventDefault();
        const { sx, sy } = clientToSvg(evt);
        const factor = evt.deltaY > 0 ? 1.24 : 1 / 1.24;
        applyZoomAround(factor, pxToX(sx), pxToY(sy));
      },
      { passive: false }
    );

    hitRect.addEventListener('touchmove', updateHover, { passive: true });
    hitRect.addEventListener('touchend', hideHover);
  }

  // Toolbar button handlers
  btnIn.addEventListener('click', () => {
    const cx = (view.xMin + view.xMax) / 2;
    const cy = config.yLog
      ? Math.sqrt(view.yMin * view.yMax)
      : (view.yMin + view.yMax) / 2;
    applyZoomAround(0.7, cx, cy);
  });

  btnOut.addEventListener('click', () => {
    const cx = (view.xMin + view.xMax) / 2;
    const cy = config.yLog
      ? Math.sqrt(view.yMin * view.yMax)
      : (view.yMin + view.yMax) / 2;
    applyZoomAround(1 / 0.7, cx, cy);
  });

  btnReset.addEventListener('click', resetZoom);

  draw();
  return svg;
}

/**
 * Render horizontal spectral comparison bar chart across all filters.
 */
export function renderFilterBarChart(container, items, config = {}) {
  container.innerHTML = '';
  container.classList.add('chart-host');

  const W = config.width || Math.max(320, container.clientWidth || 720);
  const rowH = 38;
  const margin = { top: 38, right: 120, bottom: 26, left: 86 };
  const H = margin.top + margin.bottom + items.length * rowH;
  const plotW = W - margin.left - margin.right;

  const validVals = items.map((i) => i.value).filter((v) => Number.isFinite(v) && v > 0);
  const minVal = Math.min(...validVals, 1e-3);
  const maxVal = Math.max(...validVals, 1);

  const useLog = maxVal / Math.max(minVal, 1e-6) > 15;
  const logMin = Math.log10(Math.max(1e-4, minVal * 0.5));
  const logMax = Math.log10(maxVal * 1.3);

  const barWidth = (v) => {
    if (!Number.isFinite(v) || v <= 0) return 0;
    if (useLog) {
      return Math.max(6, ((Math.log10(v) - logMin) / (logMax - logMin || 1)) * plotW);
    }
    return Math.max(4, (v / (maxVal * 1.08)) * plotW);
  };

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    width: '100%',
    height: 'auto',
    class: 'etc-svg-chart',
    role: 'img',
    'aria-label': config.title || 'Filter comparison chart',
  });
  svg.appendChild(el('rect', { x: 0, y: 0, width: W, height: H, fill: '#FFFFFF' }));

  if (config.title) {
    svg.appendChild(
      el(
        'text',
        {
          x: margin.left,
          y: 22,
          fill: '#0F172A',
          'font-family': '"Space Grotesk", system-ui, sans-serif',
          'font-size': '14',
          'font-weight': '600',
        },
        config.title
      )
    );
  }
  if (config.subtitle) {
    svg.appendChild(
      el(
        'text',
        {
          x: W - 16,
          y: 22,
          'text-anchor': 'end',
          fill: '#52637A',
          'font-family': '"Inter", system-ui, sans-serif',
          'font-size': '12',
        },
        config.subtitle + (useLog ? ' (log scale)' : '')
      )
    );
  }

  items.forEach((item, idx) => {
    const y = margin.top + idx * rowH;
    const isActive = item.active;

    if (isActive) {
      svg.appendChild(
        el('rect', {
          x: 8,
          y: y + 2,
          width: W - 16,
          height: rowH - 4,
          rx: 6,
          fill: '#EFF4FF',
        })
      );
    }

    svg.appendChild(
      el(
        'text',
        {
          x: margin.left - 12,
          y: y + rowH / 2 - 2,
          'text-anchor': 'end',
          fill: isActive ? '#1D4ED8' : '#0F172A',
          'font-family': '"Space Grotesk", system-ui, sans-serif',
          'font-size': '13.5',
          'font-weight': isActive ? '700' : '600',
        },
        item.label
      )
    );
    svg.appendChild(
      el(
        'text',
        {
          x: margin.left - 12,
          y: y + rowH / 2 + 12,
          'text-anchor': 'end',
          fill: '#64748B',
          'font-family': '"Inter", system-ui, sans-serif',
          'font-size': '11',
          'font-variant-numeric': 'tabular-nums',
        },
        item.subLabel || ''
      )
    );

    svg.appendChild(
      el('rect', {
        x: margin.left,
        y: y + 10,
        width: plotW,
        height: 18,
        rx: 4,
        fill: '#EDF2F8',
      })
    );

    const bw = barWidth(item.value);
    svg.appendChild(
      el('rect', {
        x: margin.left,
        y: y + 10,
        width: bw,
        height: 18,
        rx: 4,
        fill: item.color || '#1D4ED8',
        'fill-opacity': isActive ? '1' : '0.82',
      })
    );

    svg.appendChild(
      el(
        'text',
        {
          x: margin.left + plotW + 10,
          y: y + 23,
          fill: '#0F172A',
          'font-family': '"Inter", system-ui, sans-serif',
          'font-size': '12.5',
          'font-weight': isActive ? '700' : '500',
          'font-variant-numeric': 'tabular-nums',
        },
        item.formattedValue
      )
    );
  });

  container.appendChild(svg);
  return svg;
}

/**
 * Serialize an SVG chart into a crisp 2x retina PNG and trigger browser download.
 */
export function exportSvgToPng(svgEl, filename = 'vidojevica-etc-chart.png') {
  if (!svgEl) return;
  const vb = svgEl.getAttribute('viewBox')?.split(' ').map(Number);
  const width = vb ? vb[2] : svgEl.clientWidth || 720;
  const height = vb ? vb[3] : svgEl.clientHeight || 360;

  const cloned = svgEl.cloneNode(true);
  cloned.setAttribute('xmlns', SVG_NS);
  cloned.setAttribute('width', String(width));
  cloned.setAttribute('height', String(height));

  const xml = new XMLSerializer().serializeToString(cloned);
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    URL.revokeObjectURL(url);

    const a = document.createElement('a');
    a.download = filename;
    a.href = canvas.toDataURL('image/png');
    a.click();
  };
  img.src = url;
}
