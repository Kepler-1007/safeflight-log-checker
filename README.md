# SafeFlight Log Checker

**Post-flight safety review for drone training schools and small fleets — no safety officer required.**

Drop a flight log (CSV or JSON) into the page and get, in under a second:

- a **safety score** (0–100, grade A–F) with a plain-language risk level,
- **evidence-backed findings**, worst first — what happened, when, and how bad, with the actual numbers,
- **timeline charts** for altitude, battery, GPS, signal, motor temperature and speed, with safety thresholds drawn in,
- a **corrective-action checklist** your team can tick off before the next flight,
- a one-click **Markdown report** export for training records.

> **Privacy by design:** parsing and analysis run 100% in the visitor's browser.
> Flight logs — which contain student, client and location-adjacent data — are
> never uploaded to any server. There is no backend, no account, and no tracking.

![Screenshot placeholder: safety dashboard showing the built-in risky sample — score gauge (0/F, Critical risk), flight summary, six timeline charts with threshold lines, and seven severity-sorted findings. Replace this line with `docs/screenshot.png` after deployment.](docs/screenshot.png)

## The problem

Large drone operators employ safety officers who review every flight log.
Training schools and small work fleets usually don't. Their logs sit unexamined
until a crash — even though the warning signs were already in the data: a
battery pack starting to sag, GPS dropping out over the training field, a
trainee drifting above the 120 m ceiling, motors running hot sortie after
sortie. Post-flight review is exactly the kind of unglamorous, high-leverage
safety habit that small teams skip because enterprise fleet software is
expensive, account-gated, and asks them to upload sensitive flight data.

SafeFlight Log Checker makes that review a 30-second habit: export, drop,
read, fix, file the report. It is free, works on any device with a browser,
and keeps the data on the device.

## How it works

```
flight log (.csv / .json)
        │  drag & drop (FileReader, in-browser only)
        ▼
js/analyzer.js ── tolerant parser ──► 7-rule safety engine ──► score + findings
        │                                                        │
        └──────────── same module runs under Node for tests ─────┘
        ▼
dashboard (gauge · summary · SVG timelines · findings · checklist) + Markdown export
```

The core logic lives in a single dependency-free module, `js/analyzer.js`,
which runs identically in the browser (`window.SafeFlightAnalyzer`) and in
Node (`module.exports`). That means the exact code deployed to AWS Amplify is
the code covered by the test suite — no build step, no bundler, no CDN, no
framework. The whole site is plain HTML/CSS/JS static files.

### The 7 safety rules

| Rule | Trigger | Why it matters |
|---|---|---|
| Battery drain rate | > 8 %/min (critical > 15 %/min) | A healthy pack drains ~3–5 %/min; a sagging pack precedes power-loss crashes |
| GPS satellites low | < 8 (critical < 6) | Position hold and return-to-home become unreliable |
| Signal low | < 30% (critical < 15%) | Failsafe / flyaway was close |
| Altitude above ceiling | > 120 m (critical > 200 m) | Common VLOS legal ceiling; manned-aircraft conflict risk |
| Motor temperature high | > 85 °C (critical > 100 °C) | Overheating precedes in-flight motor/ESC failure |
| High speed + low battery | > 12 m/s below 30% battery | Voltage sag under load can cut power far from home |
| Critical battery airborne | < 10% while still in the air | Forced-landing / crash risk |

Every finding carries its evidence (peak value, sample counts, timestamp) and
a concrete corrective action. Score = 100 − deductions
(critical −18, high −12, medium −7, low −3), floored at 0.

## Log format

CSV with a header row, or a JSON array of objects with the same keys:

```csv
timestamp,altitude_m,battery_pct,gps_satellites,signal_pct,motor_temp_c,speed_mps,mode
0,0,96,13,88,62,0,GPS
10,18,95,13,88,63,6.0,GPS
20,36,93,13,88,64,6.0,GPS
```

| Field | Unit / format | Notes |
|---|---|---|
| `timestamp` | ISO string, epoch s/ms, or seconds from takeoff | Optional; row order is used if absent |
| `altitude_m` | metres above takeoff | |
| `battery_pct` | 0–100 | |
| `gps_satellites` | count | |
| `signal_pct` | 0–100 | Control-link quality |
| `motor_temp_c` | °C | Hottest motor, if several |
| `speed_mps` | m/s | Ground speed |
| `mode` | text | e.g. `GPS`, `ATTI`, `RTH` |

The parser is deliberately tolerant, because real exports are messy:

- common header aliases are recognised (`altitude`, `battery`, `gps`, `signal`, `speed`, `time`, …),
- missing columns degrade gracefully — the related check is **skipped and flagged**, never silently assumed safe,
- malformed rows are skipped and counted in the report,
- quoted CSV cells are handled.

Built-in samples live in [`samples/`](samples/): a healthy training flight
(scores 100/A) and a synthetic "everything went wrong" flight that triggers
all seven rules — also available as one-click buttons in the UI.

## Run locally

No build step and no dependencies:

```bash
git clone <this-repo-url>
cd safeflight-log-checker
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` directly from disk also works; the samples are embedded.)

Run the tests (Node ≥ 18, built-in test runner, zero dependencies):

```bash
node --test "tests/*.test.js"
# 18 tests: parsing, tolerance, every rule, scoring, report export, shipped samples
```

## Deploy to AWS Amplify (free tier)

This is a static site, so Amplify Hosting serves it directly — no build
command, no server, effectively $0 at hackathon/demo traffic levels.

1. Push this repository to GitHub (public).
2. In the AWS Console, open **AWS Amplify → Create new app → Host web app**.
3. Choose **GitHub**, authorise Amplify, and select this repository and the `main` branch.
4. Amplify auto-detects a static site. If it asks for build settings, use:
   - Build command: *(leave empty)*
   - Output / base directory: `/` (repository root)
   - The included [`amplify.yml`](amplify.yml) already encodes this.
5. Click **Save and deploy**. Amplify builds (a no-op copy) and publishes to a
   public `https://<branch>.<app-id>.amplifyapp.com` URL with HTTPS.
6. Every later `git push` to `main` redeploys automatically.

Because analysis is client-side, the free tier only serves a few small static
files — there is no compute, database, or per-request cost to scale.

## Project structure

```
index.html            Page markup (upload, dashboard, format/rule reference)
css/style.css         All styling (no framework)
js/analyzer.js        Core: tolerant parser + 7-rule engine + scoring + Markdown report
js/app.js             UI rendering (gauge, SVG timelines, findings, checklist, export)
js/sample-data.js     Built-in sample logs for one-click demo
samples/              Sample CSV/JSON logs (healthy + risky)
tests/analyzer.test.js  Node test suite for the shipped analyzer module
docs/article-draft.md   AWS Builder Center article draft
docs/demo-script.md     <3-minute demo video script
amplify.yml           Amplify Hosting build spec (static, no build)
```

## Roadmap

- Importers for common vendor log exports (DJI / ArduPilot / PX4 field mapping).
- Configurable thresholds per fleet, aircraft, and local regulation profile.
- Multi-flight trend view: spot a battery pack or motor degrading across weeks.
- Instructor mode: batch-check a whole class's sorties and rank by risk.
- Optional, opt-in anonymous aggregate stats (never raw logs) to benchmark
  training-fleet safety.

## Disclaimer

Thresholds are training-fleet defaults for post-flight review and education.
They are not a substitute for your local aviation regulations, your aircraft
manual, or a qualified safety assessment.

## License

MIT — see [LICENSE](LICENSE).
