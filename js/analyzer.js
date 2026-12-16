/**
 * SafeFlight Log Checker — core analyzer.
 *
 * Pure, dependency-free logic that runs identically in the browser
 * (as window.SafeFlightAnalyzer) and in Node (module.exports), so the
 * exact code that ships to AWS Amplify is the code covered by tests.
 *
 * Privacy by design: this module only transforms strings/objects in
 * memory. It performs no network, storage, or file I/O.
 */
(function (global) {
  'use strict';

  var FIELDS = [
    'timestamp', 'altitude_m', 'battery_pct', 'gps_satellites',
    'signal_pct', 'motor_temp_c', 'speed_mps', 'mode'
  ];

  var NUMERIC_FIELDS = [
    'altitude_m', 'battery_pct', 'gps_satellites',
    'signal_pct', 'motor_temp_c', 'speed_mps'
  ];

  // Header aliases seen in real exports from training / fleet tools.
  var ALIASES = {
    time: 'timestamp', datetime: 'timestamp', date: 'timestamp', ts: 'timestamp',
    altitude: 'altitude_m', alt_m: 'altitude_m', height_m: 'altitude_m', height: 'altitude_m',
    battery: 'battery_pct', battery_percent: 'battery_pct', batt_pct: 'battery_pct',
    gps: 'gps_satellites', satellites: 'gps_satellites', gps_sats: 'gps_satellites', sats: 'gps_satellites',
    signal: 'signal_pct', rssi_pct: 'signal_pct', link_pct: 'signal_pct',
    motor_temp: 'motor_temp_c', temp_c: 'motor_temp_c', temperature_c: 'motor_temp_c',
    speed: 'speed_mps', velocity_mps: 'speed_mps', ground_speed_mps: 'speed_mps',
    flight_mode: 'mode'
  };

  var THRESHOLDS = {
    batteryDropWarnPerMin: 8,      // %/min — a healthy pack drains ~3–5 %/min
    batteryDropCriticalPerMin: 15,
    gpsWarnBelow: 8,
    gpsCriticalBelow: 6,
    signalWarnBelow: 30,           // %
    signalCriticalBelow: 15,
    altitudeLimitM: 120,           // common VLOS ceiling (e.g. 400 ft class rules)
    altitudeCriticalM: 200,
    motorTempWarnC: 85,
    motorTempCriticalC: 100,
    fastSpeedMps: 12,
    fastCriticalSpeedMps: 15,
    lowBatteryPct: 30,
    criticalBatteryPct: 20,
    batteryInFlightCriticalPct: 10
  };

  var SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };
  var SEVERITY_DEDUCTION = { critical: 18, high: 12, medium: 7, low: 3 };

  function normalizeHeader(h) {
    var key = String(h == null ? '' : h).trim().toLowerCase().replace(/[\s-]+/g, '_');
    return ALIASES[key] || key;
  }

  function toNumber(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = typeof v === 'number' ? v : Number(String(v).trim());
    return Number.isFinite(n) ? n : null;
  }

  /** Parse a timestamp into epoch seconds. Accepts ISO strings, epoch s/ms, or plain seconds. */
  function parseTimestamp(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(String(v).trim())) {
      var n = Number(v);
      if (!Number.isFinite(n)) return null;
      if (n > 1e12) return n / 1000;        // epoch milliseconds
      return n;                              // epoch seconds or relative seconds
    }
    var t = Date.parse(String(v).trim());
    return Number.isFinite(t) ? t / 1000 : null;
  }

  function splitCsvLine(line) {
    var cells = [], cur = '', inQuotes = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (inQuotes) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; } else { inQuotes = false; }
        } else { cur += ch; }
      } else if (ch === '"') { inQuotes = true; }
      else if (ch === ',') { cells.push(cur); cur = ''; }
      else { cur += ch; }
    }
    cells.push(cur);
    return cells.map(function (c) { return c.trim(); });
  }

  function normalizeRow(raw) {
    var row = {};
    Object.keys(raw).forEach(function (k) { row[normalizeHeader(k)] = raw[k]; });
    var point = { timestamp: parseTimestamp(row.timestamp), mode: row.mode ? String(row.mode).trim() : null };
    NUMERIC_FIELDS.forEach(function (f) { point[f] = toNumber(row[f]); });
    return point;
  }

  function isUsablePoint(p) {
    // A row is usable if it carries at least one measurement we can check.
    return NUMERIC_FIELDS.some(function (f) { return p[f] !== null; });
  }

  /**
   * Parse CSV or JSON log text.
   * Tolerant by design: missing columns degrade to nulls (rules that need
   * them are skipped and reported), malformed rows are skipped and counted.
   * Returns { points, badRows, totalRows, missingFields, format, parseWarnings }
   */
  function parseLog(text) {
    if (typeof text !== 'string' || text.trim() === '') {
      throw new Error('Log file is empty.');
    }
    var trimmed = text.trim();
    var rawRows = [], format, badRows = 0, totalRows = 0;

    if (trimmed[0] === '[' || trimmed[0] === '{') {
      format = 'json';
      var data;
      try { data = JSON.parse(trimmed); } catch (e) { throw new Error('Invalid JSON: ' + e.message); }
      if (!Array.isArray(data)) data = data.records || data.rows || data.log || [data];
      if (!Array.isArray(data)) throw new Error('JSON log must be an array of records.');
      totalRows = data.length;
      data.forEach(function (r) {
        if (r && typeof r === 'object' && !Array.isArray(r)) rawRows.push(r);
        else badRows++;
      });
    } else {
      format = 'csv';
      var lines = trimmed.split(/\r?\n/).filter(function (l) { return l.trim() !== ''; });
      if (lines.length < 2) throw new Error('CSV log needs a header row and at least one data row.');
      var headers = splitCsvLine(lines[0]).map(normalizeHeader);
      var known = headers.filter(function (h) { return FIELDS.indexOf(h) !== -1; });
      if (known.length === 0) {
        throw new Error('No recognised columns. Expected headers like: ' + FIELDS.join(', '));
      }
      for (var i = 1; i < lines.length; i++) {
        totalRows++;
        var cells = splitCsvLine(lines[i]);
        if (cells.length !== headers.length) { badRows++; continue; }
        var obj = {};
        headers.forEach(function (h, idx) { obj[h] = cells[idx]; });
        rawRows.push(obj);
      }
    }

    var points = [];
    rawRows.forEach(function (r) {
      var p = normalizeRow(r);
      if (isUsablePoint(p)) points.push(p); else badRows++;
    });
    if (points.length === 0) throw new Error('No usable data rows found in this log.');

    // Relative time axis (seconds from first timestamped point).
    var firstTs = null;
    points.forEach(function (p) { if (firstTs === null && p.timestamp !== null) firstTs = p.timestamp; });
    points.forEach(function (p, idx) {
      p.tSec = (p.timestamp !== null && firstTs !== null) ? Math.max(0, p.timestamp - firstTs) : idx;
    });
    points.sort(function (a, b) { return a.tSec - b.tSec; });

    var missingFields = NUMERIC_FIELDS.filter(function (f) {
      return points.every(function (p) { return p[f] === null; });
    });
    var parseWarnings = [];
    if (badRows > 0) parseWarnings.push(badRows + ' malformed row(s) skipped.');
    if (missingFields.length) {
      parseWarnings.push('Missing field(s): ' + missingFields.join(', ') +
        ' — related checks were skipped, not assumed safe.');
    }
    if (firstTs === null) parseWarnings.push('No timestamps found — row order used as the time axis (1 row = 1 s).');

    return {
      points: points, badRows: badRows, totalRows: totalRows,
      missingFields: missingFields, format: format, parseWarnings: parseWarnings
    };
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function round1(n) { return Math.round(n * 10) / 10; }

  function values(points, field) {
    return points.filter(function (p) { return p[field] !== null; });
  }

  // ---- Rules -------------------------------------------------------------
  // Each rule returns a finding or null. Findings always carry evidence
  // numbers (never just an opinion) plus a concrete corrective action.

  function ruleBatteryDrop(points) {
    var pts = values(points, 'battery_pct');
    var worst = null;
    for (var i = 1; i < pts.length; i++) {
      var dt = pts[i].tSec - pts[i - 1].tSec;
      if (dt <= 0 || dt > 300) continue; // ignore gaps / duplicate stamps
      var drop = pts[i - 1].battery_pct - pts[i].battery_pct;
      if (drop <= 0) continue;
      var rate = drop / dt * 60;
      if (!worst || rate > worst.rate) {
        worst = { rate: rate, from: pts[i - 1].battery_pct, to: pts[i].battery_pct, atSec: pts[i].tSec, windowSec: dt };
      }
    }
    if (!worst || worst.rate < THRESHOLDS.batteryDropWarnPerMin) return null;
    var critical = worst.rate >= THRESHOLDS.batteryDropCriticalPerMin;
    return {
      rule: 'battery_drop_rate', severity: critical ? 'critical' : 'high',
      title: 'Battery draining abnormally fast',
      evidence: { maxDropPctPerMin: round1(worst.rate), fromPct: worst.from, toPct: worst.to, atSec: worst.atSec },
      evidenceText: 'Battery fell ' + worst.from + '% → ' + worst.to + '% around T+' + fmtTime(worst.atSec) +
        ' — a drain rate of ' + round1(worst.rate) + ' %/min (healthy packs: ~3–5 %/min).',
      recommendation: 'Ground this battery pack. Check for a swollen/aged cell, high internal resistance, ' +
        'or a motor/propeller dragging. Re-test with a known-good pack before the next flight.'
    };
  }

  function thresholdRule(points, field, opts) {
    var pts = values(points, field);
    if (!pts.length) return null;
    var bad = pts.filter(opts.isBad);
    if (!bad.length) return null;
    var worst = bad.reduce(function (a, b) { return opts.worse(a, b) ? a : b; });
    return { bad: bad, worst: worst, total: pts.length };
  }

  function ruleGpsLow(points) {
    var r = thresholdRule(points, 'gps_satellites', {
      isBad: function (p) { return p.gps_satellites < THRESHOLDS.gpsWarnBelow; },
      worse: function (a, b) { return a.gps_satellites < b.gps_satellites; }
    });
    if (!r) return null;
    var critical = r.worst.gps_satellites < THRESHOLDS.gpsCriticalBelow;
    return {
      rule: 'gps_satellites_low', severity: critical ? 'critical' : 'high',
      title: 'GPS satellite count too low',
      evidence: { minSatellites: r.worst.gps_satellites, samplesBelow8: r.bad.length, totalSamples: r.total, atSec: r.worst.tSec },
      evidenceText: 'GPS dropped to ' + r.worst.gps_satellites + ' satellites at T+' + fmtTime(r.worst.tSec) +
        ' (' + r.bad.length + ' of ' + r.total + ' samples below 8). Position hold and return-to-home may be unreliable.',
      recommendation: 'Wait for ≥10 satellites and a solid 3D fix before takeoff. Fly away from tall ' +
        'buildings/metal structures, check the GPS antenna mount, and brief a manual-mode recovery.'
    };
  }

  function ruleSignalLow(points) {
    var r = thresholdRule(points, 'signal_pct', {
      isBad: function (p) { return p.signal_pct < THRESHOLDS.signalWarnBelow; },
      worse: function (a, b) { return a.signal_pct < b.signal_pct; }
    });
    if (!r) return null;
    var critical = r.worst.signal_pct < THRESHOLDS.signalCriticalBelow;
    return {
      rule: 'signal_low', severity: critical ? 'critical' : 'high',
      title: 'Control-link signal too weak',
      evidence: { minSignalPct: r.worst.signal_pct, samplesBelow30: r.bad.length, totalSamples: r.total, atSec: r.worst.tSec },
      evidenceText: 'Signal fell to ' + r.worst.signal_pct + '% at T+' + fmtTime(r.worst.tSec) +
        ' (' + r.bad.length + ' of ' + r.total + ' samples below 30%). A failsafe / flyaway was close.',
      recommendation: 'Check antenna orientation and damage, shorten the operating radius, avoid flying ' +
        'behind obstacles or near interference sources, and verify failsafe (RTH) settings on the bench.'
    };
  }

  function ruleAltitudeHigh(points) {
    var r = thresholdRule(points, 'altitude_m', {
      isBad: function (p) { return p.altitude_m > THRESHOLDS.altitudeLimitM; },
      worse: function (a, b) { return a.altitude_m > b.altitude_m; }
    });
    if (!r) return null;
    var critical = r.worst.altitude_m > THRESHOLDS.altitudeCriticalM;
    return {
      rule: 'altitude_above_limit', severity: critical ? 'critical' : 'high',
      title: 'Flew above the 120 m ceiling',
      evidence: { maxAltitudeM: r.worst.altitude_m, samplesAbove120: r.bad.length, totalSamples: r.total, atSec: r.worst.tSec },
      evidenceText: 'Peak altitude ' + r.worst.altitude_m + ' m at T+' + fmtTime(r.worst.tSec) +
        ' — above the 120 m ceiling used by many VLOS rules (' + r.bad.length + ' samples over). ' +
        'Regulatory and manned-aircraft conflict risk.',
      recommendation: 'Set a hard altitude limit of 120 m (or your local legal ceiling) in the flight ' +
        'controller / app, and add a pre-flight check that the limit is active for every trainee flight.'
    };
  }

  function ruleMotorTempHigh(points) {
    var r = thresholdRule(points, 'motor_temp_c', {
      isBad: function (p) { return p.motor_temp_c > THRESHOLDS.motorTempWarnC; },
      worse: function (a, b) { return a.motor_temp_c > b.motor_temp_c; }
    });
    if (!r) return null;
    var critical = r.worst.motor_temp_c > THRESHOLDS.motorTempCriticalC;
    return {
      rule: 'motor_temp_high', severity: critical ? 'critical' : 'medium',
      title: 'Motor temperature too high',
      evidence: { maxMotorTempC: r.worst.motor_temp_c, samplesAbove85: r.bad.length, totalSamples: r.total, atSec: r.worst.tSec },
      evidenceText: 'Motor temperature peaked at ' + r.worst.motor_temp_c + ' °C at T+' + fmtTime(r.worst.tSec) +
        ' (' + r.bad.length + ' samples above 85 °C). Overheating precedes in-flight motor/ESC failure.',
      recommendation: 'Inspect props for damage/imbalance, check motor bearings spin freely, reduce ' +
        'payload or aggressive manoeuvres in heat, and allow cool-down between training sorties.'
    };
  }

  function ruleFastLowBattery(points) {
    var pts = points.filter(function (p) { return p.speed_mps !== null && p.battery_pct !== null; });
    var bad = pts.filter(function (p) {
      return p.speed_mps > THRESHOLDS.fastSpeedMps && p.battery_pct < THRESHOLDS.lowBatteryPct;
    });
    if (!bad.length) return null;
    var worst = bad.reduce(function (a, b) {
      return (a.speed_mps - a.battery_pct) > (b.speed_mps - b.battery_pct) ? a : b;
    });
    var critical = worst.speed_mps > THRESHOLDS.fastCriticalSpeedMps &&
      worst.battery_pct < THRESHOLDS.criticalBatteryPct;
    return {
      rule: 'high_speed_low_battery', severity: critical ? 'critical' : 'high',
      title: 'High speed on a low battery',
      evidence: { speedMps: worst.speed_mps, batteryPct: worst.battery_pct, samples: bad.length, atSec: worst.tSec },
      evidenceText: 'Flying at ' + worst.speed_mps + ' m/s with only ' + worst.battery_pct + '% battery at T+' +
        fmtTime(worst.tSec) + ' (' + bad.length + ' samples). Voltage sag under load can trigger a sudden power loss far from home.',
      recommendation: 'Adopt a hard rule: below 30% battery, slow down and head home; below 20%, land. ' +
        'Enable low-battery RTH and brief it in every training sortie.'
    };
  }

  function ruleBatteryCriticalInFlight(points) {
    var pts = points.filter(function (p) { return p.battery_pct !== null; });
    var bad = pts.filter(function (p) {
      return p.battery_pct < THRESHOLDS.batteryInFlightCriticalPct &&
        (p.altitude_m === null || p.altitude_m > 5);
    });
    if (!bad.length) return null;
    var worst = bad.reduce(function (a, b) { return a.battery_pct < b.battery_pct ? a : b; });
    return {
      rule: 'battery_critical_in_flight', severity: 'critical',
      title: 'Battery critically low while airborne',
      evidence: { minBatteryPct: worst.battery_pct, altitudeM: worst.altitude_m, atSec: worst.tSec },
      evidenceText: 'Battery reached ' + worst.battery_pct + '%' +
        (worst.altitude_m !== null ? ' at ' + worst.altitude_m + ' m altitude' : '') +
        ' (T+' + fmtTime(worst.tSec) + '). Forced-landing / crash risk.',
      recommendation: 'Land by 20% at the latest. Review why the low-battery warning was missed or ' +
        'ignored, and add a spotter call-out at 30% / 20% to your checklist.'
    };
  }

  var RULES = [
    ruleBatteryDrop, ruleGpsLow, ruleSignalLow, ruleAltitudeHigh,
    ruleMotorTempHigh, ruleFastLowBattery, ruleBatteryCriticalInFlight
  ];

  function summarize(points) {
    function agg(field, fn) {
      var pts = values(points, field);
      if (!pts.length) return null;
      return pts.reduce(function (acc, p) { return fn(acc, p[field]); }, pts[0][field]);
    }
    return {
      samples: points.length,
      durationSec: points.length ? Math.round(points[points.length - 1].tSec - points[0].tSec) : 0,
      maxAltitudeM: agg('altitude_m', Math.max),
      minBatteryPct: agg('battery_pct', Math.min),
      startBatteryPct: (values(points, 'battery_pct')[0] || {}).battery_pct != null
        ? values(points, 'battery_pct')[0].battery_pct : null,
      minGpsSatellites: agg('gps_satellites', Math.min),
      minSignalPct: agg('signal_pct', Math.min),
      maxMotorTempC: agg('motor_temp_c', Math.max),
      maxSpeedMps: agg('speed_mps', Math.max),
      modes: Array.from(new Set(points.map(function (p) { return p.mode; }).filter(Boolean)))
    };
  }

  function scoreFindings(findings) {
    var deduction = findings.reduce(function (sum, f) {
      return sum + (SEVERITY_DEDUCTION[f.severity] || 0);
    }, 0);
    var score = Math.max(0, 100 - deduction);
    var grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
    var riskLevel = score >= 90 ? 'Low risk' : score >= 75 ? 'Moderate risk'
      : score >= 60 ? 'Elevated risk' : score >= 40 ? 'High risk' : 'Critical risk';
    return { score: score, grade: grade, riskLevel: riskLevel };
  }

  /** Full pipeline: parse -> rules -> score. Accepts raw text. */
  function analyzeLog(text) {
    var parsed = parseLog(text);
    var findings = RULES
      .map(function (rule) { return rule(parsed.points); })
      .filter(Boolean)
      .sort(function (a, b) {
        return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
          (a.evidence.atSec || 0) - (b.evidence.atSec || 0);
      });
    var scored = scoreFindings(findings);
    return {
      format: parsed.format, points: parsed.points,
      badRows: parsed.badRows, totalRows: parsed.totalRows,
      missingFields: parsed.missingFields, parseWarnings: parsed.parseWarnings,
      summary: summarize(parsed.points), findings: findings,
      score: scored.score, grade: scored.grade, riskLevel: scored.riskLevel,
      checklist: findings.map(function (f) {
        return { rule: f.rule, severity: f.severity, action: f.recommendation };
      })
    };
  }

  function generateMarkdownReport(result, sourceName) {
    var s = result.summary;
    var lines = [
      '# SafeFlight Log Checker — Flight Safety Report',
      '',
      '- **Source:** ' + (sourceName || 'uploaded log') + ' (' + result.format.toUpperCase() + ')',
      '- **Safety score:** ' + result.score + '/100 (Grade ' + result.grade + ' — ' + result.riskLevel + ')',
      '- **Samples analysed:** ' + s.samples + ' over ' + fmtTime(s.durationSec) +
        (result.badRows ? ' (' + result.badRows + ' malformed rows skipped)' : ''),
      '- **Privacy:** analysed locally in the browser; the log was never uploaded.',
      '',
      '## Flight summary',
      '',
      '| Metric | Value |', '|---|---|',
      '| Max altitude | ' + (s.maxAltitudeM == null ? 'n/a' : s.maxAltitudeM + ' m') + ' |',
      '| Battery (start → min) | ' + (s.startBatteryPct == null ? 'n/a' : s.startBatteryPct + '% → ' + s.minBatteryPct + '%') + ' |',
      '| Min GPS satellites | ' + (s.minGpsSatellites == null ? 'n/a' : s.minGpsSatellites) + ' |',
      '| Min signal | ' + (s.minSignalPct == null ? 'n/a' : s.minSignalPct + '%') + ' |',
      '| Max motor temperature | ' + (s.maxMotorTempC == null ? 'n/a' : s.maxMotorTempC + ' °C') + ' |',
      '| Max speed | ' + (s.maxSpeedMps == null ? 'n/a' : s.maxSpeedMps + ' m/s') + ' |',
      ''
    ];
    if (result.parseWarnings.length) {
      lines.push('> Parse notes: ' + result.parseWarnings.join(' '), '');
    }
    lines.push('## Findings (' + result.findings.length + ')', '');
    if (!result.findings.length) {
      lines.push('No risk patterns detected by the current rule set. Keep flying the checklist.', '');
    }
    result.findings.forEach(function (f, i) {
      lines.push('### ' + (i + 1) + '. [' + f.severity.toUpperCase() + '] ' + f.title, '',
        f.evidenceText, '', '**Corrective action:** ' + f.recommendation, '');
    });
    lines.push('## Corrective-action checklist', '');
    if (!result.checklist.length) lines.push('- [x] No actions required from this flight.');
    result.checklist.forEach(function (c) {
      lines.push('- [ ] (' + c.severity + ') ' + c.action);
    });
    lines.push('', '---',
      'Generated by SafeFlight Log Checker. Thresholds are training-fleet defaults, ' +
      'not a substitute for your local aviation regulations or the aircraft manual.');
    return lines.join('\n');
  }

  var api = {
    FIELDS: FIELDS, THRESHOLDS: THRESHOLDS, RULES: RULES,
    parseLog: parseLog, analyzeLog: analyzeLog,
    scoreFindings: scoreFindings, generateMarkdownReport: generateMarkdownReport,
    fmtTime: fmtTime
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SafeFlightAnalyzer = api;
})(typeof window !== 'undefined' ? window : globalThis);
