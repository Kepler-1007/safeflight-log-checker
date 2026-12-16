/* SafeFlight Log Checker — UI layer. All analysis is delegated to
   js/analyzer.js (window.SafeFlightAnalyzer); this file only renders.
   No network calls are made anywhere in this app. */
(function () {
  'use strict';
  var A = window.SafeFlightAnalyzer;
  var $ = function (id) { return document.getElementById(id); };

  var current = null;       // last analysis result
  var currentName = '';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function showError(msg) {
    var el = $('error');
    el.textContent = msg;
    el.hidden = !msg;
  }

  function analyze(text, name) {
    try {
      current = A.analyzeLog(text);
      currentName = name;
      showError('');
      render(current, name);
    } catch (e) {
      showError('Could not analyse "' + name + '": ' + e.message);
    }
  }

  // ---- Rendering ---------------------------------------------------------

  function scoreColor(score) {
    return score >= 90 ? '#16a34a' : score >= 75 ? '#65a30d'
      : score >= 60 ? '#d97706' : score >= 40 ? '#ea580c' : '#dc2626';
  }

  function renderGauge(result) {
    var r = 80, cx = 100, cy = 100, circumference = 2 * Math.PI * r;
    var frac = result.score / 100;
    var color = scoreColor(result.score);
    $('gauge').innerHTML =
      '<svg viewBox="0 0 200 200" width="200" height="200" role="img" aria-label="Safety score ' +
        result.score + ' out of 100, grade ' + result.grade + '">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#e5ebf5" stroke-width="16"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="16" ' +
        'stroke-linecap="round" stroke-dasharray="' + (circumference * frac).toFixed(1) + ' ' + circumference.toFixed(1) + '" ' +
        'transform="rotate(-90 ' + cx + ' ' + cy + ')"/>' +
      '<text x="100" y="102" text-anchor="middle" class="gauge-num" fill="' + color + '">' + result.score + '</text>' +
      '<text x="100" y="128" text-anchor="middle" class="gauge-grade">Grade ' + result.grade + ' / 100</text>' +
      '</svg>';
    var rl = $('risk-level');
    rl.textContent = result.riskLevel;
    rl.style.color = color;
  }

  function stat(label, value, isBad) {
    return '<div><dt>' + esc(label) + '</dt><dd' + (isBad ? ' class="bad"' : '') + '>' +
      esc(value == null ? 'n/a' : value) + '</dd></div>';
  }

  function renderSummary(result) {
    var s = result.summary;
    $('summary').innerHTML =
      stat('Duration', A.fmtTime(s.durationSec) + ' (' + s.samples + ' samples)') +
      stat('Max altitude', s.maxAltitudeM == null ? null : s.maxAltitudeM + ' m', s.maxAltitudeM > 120) +
      stat('Battery start → min',
        s.startBatteryPct == null ? null : s.startBatteryPct + '% → ' + s.minBatteryPct + '%',
        s.minBatteryPct < 20) +
      stat('Min GPS sats', s.minGpsSatellites, s.minGpsSatellites != null && s.minGpsSatellites < 8) +
      stat('Min signal', s.minSignalPct == null ? null : s.minSignalPct + '%',
        s.minSignalPct != null && s.minSignalPct < 30) +
      stat('Max motor temp', s.maxMotorTempC == null ? null : s.maxMotorTempC + ' °C',
        s.maxMotorTempC > 85) +
      stat('Max speed', s.maxSpeedMps == null ? null : s.maxSpeedMps + ' m/s', false) +
      stat('Modes', s.modes.length ? s.modes.join(', ') : null, false);
  }

  /** One small-multiple SVG timeline chart with an optional threshold line. */
  function chart(points, field, title, unit, color, threshold, thresholdLabel) {
    var pts = points.filter(function (p) { return p[field] !== null; });
    if (pts.length < 2) {
      return '<div class="chart"><h4>' + esc(title) + '</h4><p class="muted small">No data in this log.</p></div>';
    }
    var W = 460, H = 150, padL = 38, padR = 8, padT = 10, padB = 22;
    var xs = pts.map(function (p) { return p.tSec; });
    var ys = pts.map(function (p) { return p[field]; });
    var xMin = Math.min.apply(null, xs), xMax = Math.max.apply(null, xs);
    var yMin = Math.min.apply(null, ys), yMax = Math.max.apply(null, ys);
    if (threshold != null) { yMin = Math.min(yMin, threshold); yMax = Math.max(yMax, threshold); }
    if (yMax === yMin) { yMax += 1; yMin -= 1; }
    var yPad = (yMax - yMin) * 0.08; yMax += yPad; yMin -= yPad;
    var X = function (v) { return padL + (v - xMin) / Math.max(1, xMax - xMin) * (W - padL - padR); };
    var Y = function (v) { return padT + (yMax - v) / (yMax - yMin) * (H - padT - padB); };
    var line = pts.map(function (p) { return X(p.tSec).toFixed(1) + ',' + Y(p[field]).toFixed(1); }).join(' ');
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(title) + ' timeline">';
    svg += '<line x1="' + padL + '" y1="' + (H - padB) + '" x2="' + (W - padR) + '" y2="' + (H - padB) + '" stroke="#dbe3ef"/>';
    if (threshold != null) {
      svg += '<line x1="' + padL + '" y1="' + Y(threshold) + '" x2="' + (W - padR) + '" y2="' + Y(threshold) +
        '" stroke="#dc2626" stroke-dasharray="5 4" stroke-width="1.2"/>' +
        '<text x="' + (W - padR) + '" y="' + (Y(threshold) - 4) + '" text-anchor="end" class="axis" fill="#dc2626">' +
        esc(thresholdLabel) + '</text>';
    }
    svg += '<polyline points="' + line + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round"/>';
    svg += '<text x="2" y="' + (padT + 8) + '" class="axis">' + Math.round(yMax) + unit + '</text>';
    svg += '<text x="2" y="' + (H - padB) + '" class="axis">' + Math.round(yMin) + unit + '</text>';
    svg += '<text x="' + padL + '" y="' + (H - 6) + '" class="axis">T+0:00</text>';
    svg += '<text x="' + (W - padR) + '" y="' + (H - 6) + '" text-anchor="end" class="axis">T+' + A.fmtTime(xMax) + '</text>';
    svg += '</svg>';
    return '<div class="chart"><h4>' + esc(title) + '</h4>' + svg + '</div>';
  }

  function renderCharts(result) {
    var p = result.points;
    $('charts').innerHTML =
      chart(p, 'altitude_m', 'Altitude (m)', 'm', '#2563eb', 120, '120 m ceiling') +
      chart(p, 'battery_pct', 'Battery (%)', '%', '#16a34a', 20, '20% land-by') +
      chart(p, 'gps_satellites', 'GPS satellites', '', '#7c3aed', 8, 'min 8') +
      chart(p, 'signal_pct', 'Signal (%)', '%', '#0891b2', 30, 'min 30%') +
      chart(p, 'motor_temp_c', 'Motor temperature (°C)', '°', '#ea580c', 85, 'max 85 °C') +
      chart(p, 'speed_mps', 'Speed (m/s)', '', '#475569', 12, '12 m/s fast');
  }

  function renderFindings(result) {
    $('findings-title').textContent = 'Findings (' + result.findings.length + ', worst first)';
    if (!result.findings.length) {
      $('findings').innerHTML = '<p class="all-clear"><strong>All clear.</strong> ' +
        'No risk patterns detected by the 7-rule engine on this flight. Keep flying the checklist.</p>';
      return;
    }
    $('findings').innerHTML = result.findings.map(function (f) {
      return '<article class="finding ' + f.severity + '">' +
        '<h4><span class="sev ' + f.severity + '">' + f.severity.toUpperCase() + '</span>' + esc(f.title) + '</h4>' +
        '<p>' + esc(f.evidenceText) + '</p>' +
        '<p class="fix"><strong>Fix:</strong> ' + esc(f.recommendation) + '</p></article>';
    }).join('');
  }

  function renderChecklist(result) {
    var box = $('checklist');
    if (!result.checklist.length) {
      box.innerHTML = '<p class="all-clear">No corrective actions required from this flight.</p>';
      $('checklist-progress').textContent = '';
      return;
    }
    box.innerHTML = result.checklist.map(function (c, i) {
      return '<label class="check-item"><input type="checkbox" data-idx="' + i + '">' +
        '<span><span class="sev ' + c.severity + '">' + c.severity.toUpperCase() + '</span> ' +
        esc(c.action) + '</span></label>';
    }).join('');
    var update = function () {
      var boxes = box.querySelectorAll('input[type=checkbox]');
      var done = 0;
      boxes.forEach(function (b) {
        b.closest('.check-item').classList.toggle('done', b.checked);
        if (b.checked) done++;
      });
      $('checklist-progress').textContent =
        done + ' of ' + boxes.length + ' actions completed' +
        (done === boxes.length ? ' — ready for the next flight.' : ' before the next flight.');
    };
    box.querySelectorAll('input[type=checkbox]').forEach(function (b) {
      b.addEventListener('change', update);
    });
    update();
  }

  function render(result, name) {
    $('results').hidden = false;
    $('results-title').textContent = 'Safety report — ' + name;
    var warn = $('parse-warnings');
    if (result.parseWarnings.length) {
      warn.textContent = 'Parse notes: ' + result.parseWarnings.join(' ');
      warn.hidden = false;
    } else { warn.hidden = true; }
    renderGauge(result);
    renderSummary(result);
    renderCharts(result);
    renderFindings(result);
    renderChecklist(result);
  }

  // ---- Input wiring --------------------------------------------------------

  var dropzone = $('dropzone');
  var fileInput = $('file-input');

  function handleFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { analyze(String(reader.result), file.name); };
    reader.onerror = function () { showError('Could not read "' + file.name + '".'); };
    reader.readAsText(file);
  }

  dropzone.addEventListener('click', function () { fileInput.click(); });
  dropzone.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener('change', function () {
    handleFile(fileInput.files[0]);
    fileInput.value = '';
  });
  ['dragenter', 'dragover'].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) {
      e.preventDefault(); dropzone.classList.add('dragging');
    });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) {
      e.preventDefault(); dropzone.classList.remove('dragging');
    });
  });
  dropzone.addEventListener('drop', function (e) {
    handleFile(e.dataTransfer.files && e.dataTransfer.files[0]);
  });

  $('btn-sample-risky').addEventListener('click', function () {
    var s = window.SafeFlightSamples.risky;
    analyze(s.text, s.name + ' (built-in sample)');
  });
  $('btn-sample-normal').addEventListener('click', function () {
    var s = window.SafeFlightSamples.normal;
    analyze(s.text, s.name + ' (built-in sample)');
  });

  $('btn-export').addEventListener('click', function () {
    if (!current) return;
    var md = A.generateMarkdownReport(current, currentName);
    var blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'safeflight-report.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  $('btn-copy').addEventListener('click', function () {
    if (!current) return;
    var btn = $('btn-copy');
    var done = function () {
      btn.textContent = 'Copied!';
      setTimeout(function () { btn.textContent = 'Copy report'; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(A.generateMarkdownReport(current, currentName)).then(done, done);
    }
  });

  // Show the risky sample immediately so first-time visitors (and judges)
  // see a full report without needing a log file of their own.
  var s = window.SafeFlightSamples.risky;
  analyze(s.text, s.name + ' (built-in sample — drop your own log above)');
})();
