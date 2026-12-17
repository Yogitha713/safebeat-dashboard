(() => {
  const POLL_INTERVAL_MS = 5000;
  const GAUGE_ARC_LENGTH = 220;

  const els = {
    connectionPill: document.getElementById('connectionPill'),
    connectionText: document.getElementById('connectionText'),
    lastSyncText: document.getElementById('lastSyncText'),
    refreshBtn: document.getElementById('refreshBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    themeIconSun: document.getElementById('themeIconSun'),
    themeIconMoon: document.getElementById('themeIconMoon'),
    openGuideBtn: document.getElementById('openGuideBtn'),
    bannerGuideBtn: document.getElementById('bannerGuideBtn'),
    closeGuideBtn: document.getElementById('closeGuideBtn'),
    closeGuideFooterBtn: document.getElementById('closeGuideFooterBtn'),
    guideModal: document.getElementById('guideModal'),

    emergencyBanner: document.getElementById('emergencyBanner'),
    emergencyBannerTitle: document.getElementById('emergencyBannerTitle'),
    emergencyBannerText: document.getElementById('emergencyBannerText'),
    setupBanner: document.getElementById('setupBanner'),
    errorBanner: document.getElementById('errorBanner'),
    errorBannerText: document.getElementById('errorBannerText'),

    hrValue: document.getElementById('hrValue'),
    hrBadge: document.getElementById('hrBadge'),
    hrGaugeFill: document.getElementById('hrGaugeFill'),

    spo2Value: document.getElementById('spo2Value'),
    spo2Badge: document.getElementById('spo2Badge'),
    spo2GaugeFill: document.getElementById('spo2GaugeFill'),

    cardFall: document.getElementById('cardFall'),
    fallBadge: document.getElementById('fallBadge'),
    fallIndicator: document.getElementById('fallIndicator'),
    fallValue: document.getElementById('fallValue'),
    fallSubtext: document.getElementById('fallSubtext'),

    cardEmergency: document.getElementById('cardEmergency'),
    emergencyBadge: document.getElementById('emergencyBadge'),
    emergencyIndicator: document.getElementById('emergencyIndicator'),
    emergencyValue: document.getElementById('emergencyValue'),
    emergencySubtext: document.getElementById('emergencySubtext'),

    batteryValue: document.getElementById('batteryValue'),
    batteryBadge: document.getElementById('batteryBadge'),
    batteryFill: document.getElementById('batteryFill'),
    batteryProgress: document.getElementById('batteryProgress'),
    batteryMeta: document.getElementById('batteryMeta'),

    hrStats: document.getElementById('hrStats'),
    spo2Stats: document.getElementById('spo2Stats'),
    hrChartStage: document.getElementById('hrChartStage'),
    hrChartCanvas: document.getElementById('hrChartCanvas'),
    hrChartEmpty: document.getElementById('hrChartEmpty'),
    hrChartTooltip: document.getElementById('hrChartTooltip'),

    spo2ChartStage: document.getElementById('spo2ChartStage'),
    spo2ChartCanvas: document.getElementById('spo2ChartCanvas'),
    spo2ChartEmpty: document.getElementById('spo2ChartEmpty'),
    spo2ChartTooltip: document.getElementById('spo2ChartTooltip'),
  };

  let latestTelemetry = null;

  function setChip(el, text, variant) {
    el.textContent = text;
    el.className = `state-chip state-chip--${variant}`;
  }

  function setGauge(fillEl, value, min, max) {
    if (value === null || value === undefined) {
      fillEl.style.strokeDashoffset = String(GAUGE_ARC_LENGTH);
      return;
    }
    const clamped = Math.max(min, Math.min(max, value));
    const ratio = (clamped - min) / (max - min || 1);
    const offset = GAUGE_ARC_LENGTH * (1 - ratio);
    fillEl.style.strokeDashoffset = offset.toFixed(1);
  }

  function formatTime(isoString) {
    if (!isoString) return '--';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '--';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function updateConnectionHeader(data) {
    const pill = els.connectionPill;
    pill.className = 'status-pill';

    if (!data.configured) {
      pill.classList.add('status-pill--warn');
      els.connectionText.textContent = 'Setup Required';
      els.setupBanner.classList.remove('hidden');
    } else if (data.error) {
      pill.classList.add('status-pill--danger');
      els.connectionText.textContent = 'Sync Error';
      els.setupBanner.classList.add('hidden');
    } else if (data.deviceOnline) {
      pill.classList.add('status-pill--online');
      els.connectionText.textContent = 'Device Online';
      els.setupBanner.classList.add('hidden');
    } else {
      pill.classList.add('status-pill--warn');
      els.connectionText.textContent = 'Device Offline';
      els.setupBanner.classList.add('hidden');
    }

    if (data.error) {
      els.errorBanner.classList.remove('hidden');
      els.errorBannerText.textContent = data.error;
    } else {
      els.errorBanner.classList.add('hidden');
    }

    els.lastSyncText.textContent = `Last sync: ${formatTime(data.updatedAt)}`;
  }

  function updateVitals(pins, deviceOnline) {
    // V0: Heart Rate
    const hr = pins?.v0;
    if (hr === null || hr === undefined) {
      els.hrValue.textContent = '--';
      setChip(els.hrBadge, 'Awaiting Data', 'neutral');
      setGauge(els.hrGaugeFill, null, 0, 200);
    } else if (!deviceOnline && hr === 0) {
      els.hrValue.textContent = '0';
      setChip(els.hrBadge, 'Offline', 'neutral');
      setGauge(els.hrGaugeFill, 0, 0, 200);
    } else {
      els.hrValue.textContent = Math.round(hr);
      setGauge(els.hrGaugeFill, hr, 0, 200);
      if (hr < 50 || hr > 130) {
        setChip(els.hrBadge, 'Critical', 'danger');
      } else if (hr < 60 || hr > 100) {
        setChip(els.hrBadge, 'Elevated / Low', 'warn');
      } else {
        setChip(els.hrBadge, 'Normal', 'ok');
      }
    }

    // V1: SpO2
    const spo2 = pins?.v1;
    if (spo2 === null || spo2 === undefined) {
      els.spo2Value.textContent = '--';
      setChip(els.spo2Badge, 'Awaiting Data', 'neutral');
      setGauge(els.spo2GaugeFill, null, 70, 100);
    } else if (!deviceOnline && spo2 === 0) {
      els.spo2Value.textContent = '0';
      setChip(els.spo2Badge, 'Offline', 'neutral');
      setGauge(els.spo2GaugeFill, 70, 70, 100);
    } else {
      els.spo2Value.textContent = Math.round(spo2);
      setGauge(els.spo2GaugeFill, spo2, 70, 100);
      if (spo2 < 90) {
        setChip(els.spo2Badge, 'Critical', 'danger');
      } else if (spo2 < 95) {
        setChip(els.spo2Badge, 'Low', 'warn');
      } else {
        setChip(els.spo2Badge, 'Normal', 'ok');
      }
    }

    // V2: Fall Detection
    const fall = pins?.v2;
    els.cardFall.classList.remove('card--alert');
    if (!fall) {
      els.fallValue.textContent = '--';
      els.fallSubtext.textContent = 'Waiting for sensor state from V2';
      els.fallIndicator.className = 'status-led status-led--neutral';
      setChip(els.fallBadge, 'Awaiting Data', 'neutral');
    } else if (fall.active === true) {
      els.fallValue.textContent = 'FALL DETECTED';
      els.fallSubtext.textContent = `Raw V2 value: ${fall.raw}`;
      els.fallIndicator.className = 'status-led status-led--danger';
      els.cardFall.classList.add('card--alert');
      setChip(els.fallBadge, 'Alert', 'danger');
    } else if (fall.active === false) {
      els.fallValue.textContent = 'No Fall';
      els.fallSubtext.textContent = 'Posture and motion normal';
      els.fallIndicator.className = 'status-led status-led--ok';
      setChip(els.fallBadge, 'Safe', 'ok');
    } else {
      els.fallValue.textContent = fall.raw;
      els.fallSubtext.textContent = 'Custom status reported on V2';
      els.fallIndicator.className = 'status-led status-led--neutral';
      setChip(els.fallBadge, 'Reported', 'neutral');
    }

    // V3: Emergency Status
    const emergency = pins?.v3;
    els.cardEmergency.classList.remove('card--alert');
    if (!emergency) {
      els.emergencyValue.textContent = '--';
      els.emergencySubtext.textContent = 'Waiting for emergency flag from V3';
      els.emergencyIndicator.className = 'status-led status-led--neutral';
      setChip(els.emergencyBadge, 'Awaiting Data', 'neutral');
    } else if (emergency.active === true) {
      els.emergencyValue.textContent = 'EMERGENCY ACTIVE';
      els.emergencySubtext.textContent = `Raw V3 value: ${emergency.raw}`;
      els.emergencyIndicator.className = 'status-led status-led--danger';
      els.cardEmergency.classList.add('card--alert');
      setChip(els.emergencyBadge, 'SOS Active', 'danger');
    } else if (emergency.active === false) {
      els.emergencyValue.textContent = 'Standby';
      els.emergencySubtext.textContent = 'No active emergency alerts';
      els.emergencyIndicator.className = 'status-led status-led--ok';
      setChip(els.emergencyBadge, 'Normal', 'ok');
    } else {
      els.emergencyValue.textContent = emergency.raw;
      els.emergencySubtext.textContent = 'Custom status reported on V3';
      els.emergencyIndicator.className = 'status-led status-led--neutral';
      setChip(els.emergencyBadge, 'Reported', 'neutral');
    }

    // Top Critical Banner
    const fallTriggered = fall?.active === true;
    const emergencyTriggered = emergency?.active === true;
    if (fallTriggered || emergencyTriggered) {
      els.emergencyBanner.classList.remove('hidden');
      const parts = [];
      if (emergencyTriggered) parts.push('Emergency SOS (V3)');
      if (fallTriggered) parts.push('Fall Detected (V2)');
      els.emergencyBannerTitle.textContent = `CRITICAL ALERT: ${parts.join(' & ')}`;
      els.emergencyBannerText.textContent = 'Check on the wearer immediately. This alert comes directly from live Blynk telemetry.';
    } else {
      els.emergencyBanner.classList.add('hidden');
    }

    // V4: Battery Status
    const bat = pins?.v4;
    if (bat === null || bat === undefined) {
      els.batteryValue.textContent = '--';
      els.batteryFill.style.width = '0%';
      els.batteryProgress.setAttribute('aria-valuenow', '0');
      els.batteryMeta.textContent = 'Charge level from V4';
      setChip(els.batteryBadge, 'Awaiting Data', 'neutral');
    } else if (!deviceOnline && bat === 0) {
      els.batteryValue.textContent = '0';
      els.batteryFill.style.width = '0%';
      els.batteryProgress.setAttribute('aria-valuenow', '0');
      els.batteryMeta.textContent = 'Device offline';
      setChip(els.batteryBadge, 'Offline', 'neutral');
    } else {
      const clamped = Math.max(0, Math.min(100, Math.round(bat)));
      els.batteryValue.textContent = clamped;
      els.batteryFill.style.width = `${clamped}%`;
      els.batteryProgress.setAttribute('aria-valuenow', String(clamped));
      if (clamped <= 15) {
        els.batteryFill.style.background = 'var(--accent-danger)';
        els.batteryMeta.textContent = 'Recharge needed soon';
        setChip(els.batteryBadge, 'Critical', 'danger');
      } else if (clamped <= 30) {
        els.batteryFill.style.background = 'var(--accent-warn)';
        els.batteryMeta.textContent = 'Low battery';
        setChip(els.batteryBadge, 'Low', 'warn');
      } else {
        els.batteryFill.style.background = 'var(--accent-blynk)';
        els.batteryMeta.textContent = 'Battery healthy';
        setChip(els.batteryBadge, 'Good', 'ok');
      }
    }
  }

  function updateStatChips(container, points, unit) {
    const strongs = container.querySelectorAll('strong');
    if (!points || points.length === 0) {
      strongs[0].textContent = '--';
      strongs[1].textContent = '--';
      strongs[2].textContent = '--';
      return;
    }
    const vals = points.map((p) => p.v);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = vals.reduce((acc, n) => acc + n, 0) / vals.length;
    strongs[0].textContent = `${Math.round(min)}${unit}`;
    strongs[1].textContent = `${Math.round(avg)}${unit}`;
    strongs[2].textContent = `${Math.round(max)}${unit}`;
  }

  /**
   * Lightweight, dependency-free Canvas time-series chart with hover tooltips.
   */
  function createChart(canvas, stage, emptyEl, tooltipEl, config) {
    let currentPoints = [];
    let plottedCoords = [];

    function render(points) {
      currentPoints = Array.isArray(points) ? points : [];
      if (currentPoints.length === 0) {
        emptyEl.classList.remove('hidden');
        tooltipEl.classList.add('hidden');
      } else {
        emptyEl.classList.add('hidden');
      }

      const rect = stage.getBoundingClientRect();
      const width = Math.max(260, Math.floor(rect.width));
      const height = Math.max(180, Math.floor(rect.height));
      const dpr = window.devicePixelRatio || 1;

      canvas.width = width * dpr;
      canvas.height = height * dpr;

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const styles = getComputedStyle(document.documentElement);
      const gridColor = styles.getPropertyValue('--border').trim() || 'rgba(148,163,184,0.15)';
      const labelColor = styles.getPropertyValue('--text-dim').trim() || '#64748b';

      const pad = { top: 18, right: 16, bottom: 28, left: 42 };
      const plotW = width - pad.left - pad.right;
      const plotH = height - pad.top - pad.bottom;

      let yMin = config.defaultMin;
      let yMax = config.defaultMax;
      if (currentPoints.length > 0) {
        const vals = currentPoints.map((p) => p.v);
        yMin = Math.max(0, Math.min(config.defaultMin, Math.floor(Math.min(...vals) - 5)));
        yMax = Math.max(config.defaultMax, Math.ceil(Math.max(...vals) + 5));
        if (yMax <= yMin) yMax = yMin + 10;
      }

      // Horizontal grid lines
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const steps = 4;
      for (let i = 0; i <= steps; i++) {
        const ratio = i / steps;
        const y = pad.top + plotH - ratio * plotH;
        const val = Math.round(yMin + ratio * (yMax - yMin));
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();

        ctx.fillStyle = labelColor;
        ctx.fillText(String(val), pad.left - 8, y);
      }

      if (currentPoints.length === 0) {
        plottedCoords = [];
        return;
      }

      plottedCoords = currentPoints.map((pt, idx) => {
        const x =
          currentPoints.length === 1
            ? pad.left + plotW / 2
            : pad.left + (idx / (currentPoints.length - 1)) * plotW;
        const ratio = (pt.v - yMin) / (yMax - yMin);
        const y = pad.top + plotH - ratio * plotH;
        return { x, y, t: pt.t, v: pt.v };
      });

      // Area fill
      const gradient = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
      gradient.addColorStop(0, config.areaTop);
      gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');

      ctx.beginPath();
      plottedCoords.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.lineTo(plottedCoords[plottedCoords.length - 1].x, pad.top + plotH);
      ctx.lineTo(plottedCoords[0].x, pad.top + plotH);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      // Line stroke
      ctx.beginPath();
      plottedCoords.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = config.lineColor;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Points (if sparse) or highlight last point
      if (plottedCoords.length <= 35) {
        for (const pt of plottedCoords) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
          ctx.fillStyle = config.lineColor;
          ctx.fill();
        }
      } else {
        const last = plottedCoords[plottedCoords.length - 1];
        ctx.beginPath();
        ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = config.lineColor;
        ctx.fill();
      }

      // X-axis start/end timestamps
      ctx.fillStyle = labelColor;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillText(formatTime(plottedCoords[0].t), pad.left, pad.top + plotH + 8);
      if (plottedCoords.length > 1) {
        ctx.textAlign = 'right';
        ctx.fillText(
          formatTime(plottedCoords[plottedCoords.length - 1].t),
          pad.left + plotW,
          pad.top + plotH + 8
        );
      }
    }

    function handlePointer(clientX) {
      if (plottedCoords.length === 0) {
        tooltipEl.classList.add('hidden');
        return;
      }
      const rect = stage.getBoundingClientRect();
      const relX = clientX - rect.left;
      let nearest = plottedCoords[0];
      let bestDist = Math.abs(relX - nearest.x);
      for (let i = 1; i < plottedCoords.length; i++) {
        const d = Math.abs(relX - plottedCoords[i].x);
        if (d < bestDist) {
          bestDist = d;
          nearest = plottedCoords[i];
        }
      }
      tooltipEl.innerHTML = `<strong>${nearest.v} ${config.unit}</strong> &middot; ${formatTime(nearest.t)}`;
      tooltipEl.classList.remove('hidden');
      const tipX = Math.max(12, Math.min(rect.width - 130, nearest.x - 45));
      const tipY = Math.max(8, nearest.y - 36);
      tooltipEl.style.left = `${tipX}px`;
      tooltipEl.style.top = `${tipY}px`;
    }

    stage.addEventListener('mousemove', (e) => handlePointer(e.clientX));
    stage.addEventListener('touchmove', (e) => {
      if (e.touches[0]) handlePointer(e.touches[0].clientX);
    }, { passive: true });
    stage.addEventListener('mouseleave', () => tooltipEl.classList.add('hidden'));

    return {
      render,
      redraw: () => render(currentPoints),
    };
  }

  const hrChart = createChart(
    els.hrChartCanvas,
    els.hrChartStage,
    els.hrChartEmpty,
    els.hrChartTooltip,
    {
      unit: 'BPM',
      defaultMin: 40,
      defaultMax: 140,
      lineColor: '#f43f5e',
      areaTop: 'rgba(244, 63, 94, 0.28)',
    }
  );

  const spo2Chart = createChart(
    els.spo2ChartCanvas,
    els.spo2ChartStage,
    els.spo2ChartEmpty,
    els.spo2ChartTooltip,
    {
      unit: '%',
      defaultMin: 85,
      defaultMax: 100,
      lineColor: '#38bdf8',
      areaTop: 'rgba(56, 189, 248, 0.28)',
    }
  );

  async function fetchAndRender() {
    try {
      const response = await fetch('/api/telemetry', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }
      const data = await response.json();
      latestTelemetry = data;

      updateConnectionHeader(data);
      updateVitals(data.pins, Boolean(data.deviceOnline));

      const hrHistory = data.history?.heartRate || [];
      const spo2History = data.history?.spo2 || [];
      updateStatChips(els.hrStats, hrHistory, ' BPM');
      updateStatChips(els.spo2Stats, spo2History, '%');
      hrChart.render(hrHistory);
      spo2Chart.render(spo2History);
    } catch (err) {
      els.connectionPill.className = 'status-pill status-pill--danger';
      els.connectionText.textContent = 'Backend Unreachable';
      els.errorBanner.classList.remove('hidden');
      els.errorBannerText.textContent = err?.message || 'Could not reach /api/telemetry';
    }
  }

  // Theme handling
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('safebeat-theme', theme);
    if (theme === 'light') {
      els.themeIconSun.classList.add('hidden');
      els.themeIconMoon.classList.remove('hidden');
    } else {
      els.themeIconSun.classList.remove('hidden');
      els.themeIconMoon.classList.add('hidden');
    }
    hrChart.redraw();
    spo2Chart.redraw();
  }

  const savedTheme = localStorage.getItem('safebeat-theme') || 'dark';
  applyTheme(savedTheme);

  els.themeToggleBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  // Modal controls
  function openModal() {
    els.guideModal.classList.remove('hidden');
  }
  function closeModal() {
    els.guideModal.classList.add('hidden');
  }

  els.openGuideBtn.addEventListener('click', openModal);
  els.bannerGuideBtn.addEventListener('click', openModal);
  els.closeGuideBtn.addEventListener('click', closeModal);
  els.closeGuideFooterBtn.addEventListener('click', closeModal);
  els.guideModal.addEventListener('click', (e) => {
    if (e.target === els.guideModal) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.guideModal.classList.contains('hidden')) {
      closeModal();
    }
  });

  els.refreshBtn.addEventListener('click', fetchAndRender);
  window.addEventListener('resize', () => {
    hrChart.redraw();
    spo2Chart.redraw();
  });

  // Initial load + polling
  fetchAndRender();
  setInterval(fetchAndRender, POLL_INTERVAL_MS);
})();
