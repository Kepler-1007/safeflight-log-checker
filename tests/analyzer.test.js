'use strict';
/**
 * Tests for the exact analyzer module shipped to the browser.
 * Run:  node --test "tests/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../js/analyzer.js');

const HEADER = 'timestamp,altitude_m,battery_pct,gps_satellites,signal_pct,motor_temp_c,speed_mps,mode';
const csv = (rows) => [HEADER, ...rows].join('\n');
const base = (over = {}) => Object.assign({
  timestamp: 0, altitude_m: 50, battery_pct: 90, gps_satellites: 14,
  signal_pct: 90, motor_temp_c: 60, speed_mps: 5, mode: 'GPS'
}, over);
const toCsv = (objs) => csv(objs.map((o) =>
  [o.timestamp, o.altitude_m, o.battery_pct, o.gps_satellites,
   o.signal_pct, o.motor_temp_c, o.speed_mps, o.mode].join(',')));
const rulesOf = (result) => result.findings.map((f) => f.rule);

// ---- Parsing -------------------------------------------------------------

test('parses CSV with documented headers', () => {
  const r = A.parseLog(toCsv([base(), base({ timestamp: 10 })]));
  assert.equal(r.format, 'csv');
  assert.equal(r.points.length, 2);
  assert.equal(r.points[1].tSec, 10);
  assert.equal(r.badRows, 0);
});

test('parses JSON array logs and ISO timestamps', () => {
  const text = JSON.stringify([
    base({ timestamp: '2026-12-10T09:00:00Z' }),
    base({ timestamp: '2026-12-10T09:01:00Z', battery_pct: 86 })
  ]);
  const r = A.parseLog(text);
  assert.equal(r.format, 'json');
  assert.equal(r.points[1].tSec, 60);
});

test('accepts header aliases (altitude, battery, gps, signal, speed)', () => {
  const text = 'time,altitude,battery,gps,signal,speed\n0,40,95,13,88,4\n10,45,94,13,87,5';
  const r = A.parseLog(text);
  assert.equal(r.points[0].altitude_m, 40);
  assert.ok(r.missingFields.includes('motor_temp_c'));
});

test('skips and counts malformed rows instead of crashing', () => {
  const text = csv([
    '0,50,90,14,90,60,5,GPS',
    'broken,row',
    '20,,,,,,,',               // no usable measurements
    '30,55,88,14,89,61,5,GPS'
  ]);
  const r = A.parseLog(text);
  assert.equal(r.points.length, 2);
  assert.equal(r.badRows, 2);
  assert.ok(r.parseWarnings.some((w) => w.includes('malformed')));
});

test('missing fields degrade: related rule skipped, warning reported', () => {
  const text = 'timestamp,altitude_m,battery_pct\n0,50,90\n60,55,85';
  const r = A.analyzeLog(text);
  assert.ok(r.missingFields.includes('gps_satellites'));
  assert.ok(!rulesOf(r).includes('gps_satellites_low'));
  assert.ok(r.parseWarnings.some((w) => w.includes('not assumed safe')));
});

test('empty / unrecognised input throws a clear error', () => {
  assert.throws(() => A.parseLog(''), /empty/);
  assert.throws(() => A.parseLog('foo,bar\n1,2'), /No recognised columns/);
  assert.throws(() => A.parseLog('{not json'), /Invalid JSON/);
});

// ---- Rules (one test per rule) -------------------------------------------

test('rule: battery drain rate flags a sudden sag with evidence', () => {
  const r = A.analyzeLog(toCsv([
    base({ timestamp: 0, battery_pct: 80 }),
    base({ timestamp: 60, battery_pct: 76 }),   // 4 %/min — healthy
    base({ timestamp: 120, battery_pct: 60 })   // 16 %/min — critical
  ]));
  const f = r.findings.find((x) => x.rule === 'battery_drop_rate');
  assert.ok(f, 'expected battery_drop_rate finding');
  assert.equal(f.severity, 'critical');
  assert.equal(f.evidence.maxDropPctPerMin, 16);
  assert.match(f.recommendation, /battery pack/i);
});

test('rule: low GPS satellites', () => {
  const r = A.analyzeLog(toCsv([base(), base({ timestamp: 10, gps_satellites: 5 })]));
  const f = r.findings.find((x) => x.rule === 'gps_satellites_low');
  assert.equal(f.severity, 'critical');
  assert.equal(f.evidence.minSatellites, 5);
});

test('rule: low signal strength', () => {
  const r = A.analyzeLog(toCsv([base(), base({ timestamp: 10, signal_pct: 20 })]));
  const f = r.findings.find((x) => x.rule === 'signal_low');
  assert.equal(f.severity, 'high');
  assert.equal(f.evidence.minSignalPct, 20);
});

test('rule: altitude above 120 m ceiling', () => {
  const r = A.analyzeLog(toCsv([base(), base({ timestamp: 10, altitude_m: 145 })]));
  const f = r.findings.find((x) => x.rule === 'altitude_above_limit');
  assert.equal(f.severity, 'high');
  assert.equal(f.evidence.maxAltitudeM, 145);
  assert.match(f.evidenceText, /120 m/);
});

test('rule: motor temperature too high', () => {
  const r = A.analyzeLog(toCsv([base(), base({ timestamp: 10, motor_temp_c: 104 })]));
  const f = r.findings.find((x) => x.rule === 'motor_temp_high');
  assert.equal(f.severity, 'critical');
  assert.equal(f.evidence.maxMotorTempC, 104);
});

test('rule: high speed combined with low battery', () => {
  const r = A.analyzeLog(toCsv([
    base(),
    base({ timestamp: 10, speed_mps: 16, battery_pct: 18 })
  ]));
  const f = r.findings.find((x) => x.rule === 'high_speed_low_battery');
  assert.equal(f.severity, 'critical');
  assert.equal(f.evidence.speedMps, 16);
  // Fast on a full battery alone must NOT trigger the combo rule.
  const ok = A.analyzeLog(toCsv([base({ speed_mps: 16, battery_pct: 95 })]));
  assert.ok(!rulesOf(ok).includes('high_speed_low_battery'));
});

test('rule: battery critically low while airborne', () => {
  const r = A.analyzeLog(toCsv([base(), base({ timestamp: 10, battery_pct: 8, altitude_m: 40 })]));
  assert.ok(rulesOf(r).includes('battery_critical_in_flight'));
});

// ---- Scoring, ordering, report -------------------------------------------

test('healthy flight scores 100 / A with no findings', () => {
  const rows = Array.from({ length: 13 }, (_, i) =>
    base({ timestamp: i * 30, battery_pct: 98 - i * 2 })); // 4 %/min
  const r = A.analyzeLog(toCsv(rows));
  assert.equal(r.findings.length, 0);
  assert.equal(r.score, 100);
  assert.equal(r.grade, 'A');
});

test('findings are sorted critical-first and score drops accordingly', () => {
  const r = A.analyzeLog(toCsv([
    base(),
    base({ timestamp: 10, motor_temp_c: 90 }),        // medium
    base({ timestamp: 20, gps_satellites: 4 })        // critical
  ]));
  assert.equal(r.findings[0].severity, 'critical');
  assert.equal(r.score, 100 - 18 - 7);
  assert.equal(r.checklist.length, r.findings.length);
});

test('score is floored at 0, never negative', () => {
  const many = Array.from({ length: 10 }, () => ({ severity: 'critical' }));
  assert.equal(A.scoreFindings(many).score, 0);
  assert.equal(A.scoreFindings(many).grade, 'F');
});

test('markdown report contains score, evidence and checklist', () => {
  const r = A.analyzeLog(toCsv([base(), base({ timestamp: 10, altitude_m: 150 })]));
  const md = A.generateMarkdownReport(r, 'demo.csv');
  assert.match(md, /# SafeFlight Log Checker/);
  assert.match(md, /Safety score:/);
  assert.match(md, /150 m/);
  assert.match(md, /- \[ \] \(high\)/);
  assert.match(md, /never uploaded/);
});

// ---- Shipped samples ------------------------------------------------------

test('built-in risky sample triggers every rule; normal sample is clean', () => {
  const dir = path.join(__dirname, '..', 'samples');
  const risky = A.analyzeLog(fs.readFileSync(path.join(dir, 'sample-risky.csv'), 'utf8'));
  assert.deepEqual(new Set(rulesOf(risky)), new Set([
    'battery_drop_rate', 'gps_satellites_low', 'signal_low',
    'altitude_above_limit', 'motor_temp_high',
    'high_speed_low_battery', 'battery_critical_in_flight'
  ]));
  assert.equal(risky.grade, 'F');

  const normal = A.analyzeLog(fs.readFileSync(path.join(dir, 'sample-normal.csv'), 'utf8'));
  assert.equal(normal.findings.length, 0);
  assert.equal(normal.score, 100);
});
