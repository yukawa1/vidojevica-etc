/**
 * Publication-grade interactive SVG chart renderer for AS Vidojevica ETC.
 * Supports linear and logarithmic axes, multi-series hover crosshairs,
 * reference guides, horizontal filter comparisons, and 2x retina PNG export.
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

function niceLinearTicks(min, max, count = 6) {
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
  else if (residual <= 5.2) step = 5 * mag;
  else step = 10 * mag;

  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = niceMin; v <= niceMax + step * 0.001; v += step) {
    // Fix floating point drift
    ticks.push(Number(v.toPrecision(10)));
  }
  return { min: niceMin, max: niceMax, ticks };
}

function niceLogTicks(minVal, maxVal) {
  const safeMin = Math.max(1e-6, minVal);
  const safeMax = Math.max(safeMin * 10, maxVal);
  const expMin = Math.floor(Math.log10(safeMin));
  const expMax = Math.ceil(Math.log10(safeMax));
  const span = expMax - expMin;

  const majorTicks = [];
  const minorTicks = [];
  const multipliers = span <= 3 ? [1, 2, 5] : span <= 5 ? [1, 3] : [1];

  for (let e = expMin; e <= expMax; e++) {
    const base = Math.pow(10, e);
    for (let m = 1; m <= 9; m++) {
      const val = m * base;
      if (val < Math.pow(10, expMin) * 0.999 || val > Math.pow(10, expMax) * 1.001) continue;
      if (multipliers.includes(m)) {
        majorTicks.push(Number(val.toPrecision(6)));
      } else {
        minorTicks.push(Number(val.toPrecision(6)));
      }
    }
  }
  return {
    min: Math.pow(10, expMin),
    max: Math.pow(10, expMax),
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
 * Render an interactive multi-series line chart inside `container`.
 *
 * config: {
 *   width, height,
 *   series: [{ id, label, color, dashed, width, points: [{x, y}] }],
 *   xLabel, yLabel,
 *   yLog: boolean,
 *   xMin, xMax, yMin, yMax (optional),
 *   xFormat: (x) => string,
 *   yFormat: (y) => string,
 *   vLines: [{ x, label, color, dashed }],
 *   hLines: [{ y, label, color, dashed }],
 *   markers: [{ x, y, label, color }],
 *   subtitle: string (optional top-right note inside SVG for clean PNG export),
 *   title: string (optional top-left title inside SVG for clean PNG export)
 * }
 */
export function renderLineChart(container, config) {
  container.innerHTML = '';
  container.classList.add('chart-host');

  const W = config.width || Math.max(320, container.clientWidth || 720);
  const H = config.height || 360;
  const margin = {
    top: config.title ? 44 : 20,
    right: 24,
    bottom: 50,
    left: 68,
  };
  const plotW = W - margin.left - margin.right;
  const plotH = H - margin.top - margin.bottom;

  const series = (config.series || []).filter((s) => s.points && s.points.length > 0);
  if (!series.length) {
    container.innerHTML = '<div class="chart-empty">No valid data points in this range.</div>';
    return null;
  }

  // Compute data bounds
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

  const xTicksInfo =
    config.xMin !== undefined && config.xMax !== undefined
      ? {
          min: config.xMin,
          max: config.xMax,
          ticks: niceLinearTicks(config.xMin, config.xMax, 7).ticks.filter(
            (t) => t >= config.xMin - 1e-9 && t <= config.xMax + 1e-9
          ),
        }
      : niceLinearTicks(rawXMin, rawXMax, 7);

  let yTicksInfo;
  if (config.yLog) {
    const lo = config.yMin !== undefined ? config.yMin : rawYMin;
    const hi = config.yMax !== undefined ? config.yMax : rawYMax;
    yTicksInfo = niceLogTicks(lo, hi);
  } else {
    const lo = config.yMin !== undefined ? config.yMin : Math.min(0, rawYMin);
    const hi = config.yMax !== undefined ? config.yMax : rawYMax * 1.06;
    yTicksInfo = niceLinearTicks(lo, hi, 6);
  }

  const xScale = (x) =>
    margin.left + ((x - xTicksInfo.min) / (xTicksInfo.max - xTicksInfo.min || 1)) * plotW;

  const yScale = (y) => {
    if (config.yLog) {
      const ly = Math.log10(Math.max(yTicksInfo.min * 0.5, y));
      const lMin = Math.log10(yTicksInfo.min);
      const lMax = Math.log10(yTicksInfo.max);
      return margin.top + plotH - ((ly - lMin) / (lMax - lMin || 1)) * plotH;
    }
    return margin.top + plotH - ((y - yTicksInfo.min) / (yTicksInfo.max - yTicksInfo.min || 1)) * plotH;
  };

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    width: '100%',
    height: 'auto',
    class: 'etc-svg-chart',
    role: 'img',
    'aria-label': config.title || `${config.yLabel} vs ${config.xLabel}`,
  });

  // White background rect (important for clean PNG export)
  svg.appendChild(el('rect', { x: 0, y: 0, width: W, height: H, fill: '#FFFFFF' }));

  // Clip path for plot area
  const clipId = `clip-${Math.random().toString(36).slice(2, 8)}`;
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

  // Optional title inside SVG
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

  // Minor Y gridlines for log axis
  const gridGroup = el('g', { class: 'chart-grid' });
  if (config.yLog && yTicksInfo.minorTicks) {
    for (const ty of yTicksInfo.minorTicks) {
      const py = yScale(ty);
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

  // Major Y gridlines + labels
  for (const ty of yTicksInfo.ticks) {
    const py = yScale(ty);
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
  }

  // Major X gridlines + labels
  for (const tx of xTicksInfo.ticks) {
    const px = xScale(tx);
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

  // Reference lines (horizontal & vertical)
  for (const hl of config.hLines || []) {
    if (!Number.isFinite(hl.y)) continue;
    if (config.yLog && hl.y <= 0) continue;
    const py = yScale(hl.y);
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
    const px = xScale(vl.x);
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

  // Render series paths
  for (const s of series) {
    let d = '';
    let started = false;
    for (const pt of s.points) {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || (config.yLog && pt.y <= 0)) {
        started = false;
        continue;
      }
      const px = xScale(pt.x);
      const py = yScale(pt.y);
      d += `${started ? 'L' : 'M'}${px.toFixed(2)},${py.toFixed(2)} `;
      started = true;
    }
    if (!d) continue;

    // Optional soft area fill for single-series primary curve
    if (s.fillArea && !config.yLog) {
      const validPts = s.points.filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y));
      if (validPts.length > 1) {
        const firstX = xScale(validPts[0].x).toFixed(2);
        const lastX = xScale(validPts[validPts.length - 1].x).toFixed(2);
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

  // Highlighted point markers
  for (const m of config.markers || []) {
    if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) continue;
    if (config.yLog && m.y <= 0) continue;
    const px = xScale(m.x);
    const py = yScale(m.y);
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

  // Interactive hover overlay
  const hoverGroup = el('g', { style: 'display:none; pointer-events:none;' });
  const hoverLine = el('line', {
    x1: 0,
    x2: 0,
    y1: margin.top,
    y2: margin.top + plotH,
    stroke: '#94A3B8',
    'stroke-width': 1,
    'stroke-dasharray': '3 3',
  });
  hoverGroup.appendChild(hoverLine);

  const hoverDots = series.map((s) => {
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

  // Transparent interaction hit rect
  const hitRect = el('rect', {
    x: margin.left,
    y: margin.top,
    width: plotW,
    height: plotH,
    fill: 'transparent',
    style: 'cursor: crosshair;',
  });
  svg.appendChild(hitRect);

  // Tooltip element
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

  // Mouse & touch interaction
  function handlePointer(evt) {
    const rect = svg.getBoundingClientRect();
    const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const clampedX = Math.max(margin.left, Math.min(margin.left + plotW, svgX));
    const dataX =
      xTicksInfo.min + ((clampedX - margin.left) / plotW) * (xTicksInfo.max - xTicksInfo.min);

    hoverGroup.style.display = '';
    hoverLine.setAttribute('x1', clampedX.toFixed(1));
    hoverLine.setAttribute('x2', clampedX.toFixed(1));

    const rows = [];
    series.forEach((s, idx) => {
      // Binary/nearest lookup along sorted x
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
        const py = yScale(best.y);
        if (py >= margin.top && py <= margin.top + plotH) {
          hoverDots[idx].style.display = '';
          hoverDots[idx].setAttribute('cx', xScale(best.x).toFixed(1));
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

    // Position tooltip cleanly inside container
    const hostRect = container.getBoundingClientRect();
    const relX = clientX - hostRect.left;
    const tipW = tooltip.offsetWidth || 180;
    const leftPos = relX + 16 + tipW > hostRect.width ? Math.max(8, relX - tipW - 16) : relX + 16;
    tooltip.style.left = `${leftPos}px`;
    tooltip.style.top = `${margin.top + 8}px`;
  }

  function hidePointer() {
    hoverGroup.style.display = 'none';
    tooltip.style.display = 'none';
  }

  hitRect.addEventListener('mousemove', handlePointer);
  hitRect.addEventListener('touchmove', handlePointer, { passive: true });
  hitRect.addEventListener('mouseleave', hidePointer);
  hitRect.addEventListener('touchend', hidePointer);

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

  // Use log scale if dynamic range > 15x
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

    // Filter label + wavelength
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

    // Track bar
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

    // Value bar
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

    // Right value label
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
