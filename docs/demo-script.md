# Demo Video Script — SafeFlight Log Checker (< 3 minutes)

**Target length:** ~2:30. **Format:** screen recording with English voiceover.
**Requirement check:** the narration verbally mentions the hackathon name
("AWS Amplify Your Ideas hackathon") in the opening line — do not cut it.

**Before recording:** open the deployed Amplify URL (or `python3 -m http.server`
locally), browser at 100% zoom, window maximised. The page auto-loads the
risky sample, so the dashboard is already on screen. Have
`samples/sample-normal.csv` on the desktop for the drag-and-drop shot, and a
text editor ready to show the exported Markdown report.

---

## Scene 1 — Hook (0:00–0:25)

**On screen:** The SafeFlight Log Checker dashboard, already showing the
built-in risky sample: red gauge, score 0, grade F, "Critical risk".
Slowly scroll from the gauge to the findings.

**Voiceover:**

> "Hi, I'm [your name], and this is SafeFlight Log Checker, built for the
> **AWS Amplify Your Ideas hackathon**, in the Social Good track. Big drone
> operators have safety officers who review every flight log. Training
> schools and small fleets don't — so the warning signs in their logs get
> missed until a crash. This flight you're looking at is a synthetic
> worst case, and the checker scored it zero out of one hundred. Let me show
> you why."

## Scene 2 — Findings with evidence (0:25–1:05)

**On screen:** Scroll through the findings list. Pause briefly on the battery
drain finding, then the GPS and altitude findings. Hover/point at the
timeline charts with their dashed red threshold lines.

**Voiceover:**

> "A seven-rule engine checks the log for the patterns that precede
> accidents: battery draining abnormally fast, GPS satellites dropping out,
> weak control signal, flying above the one-hundred-twenty-metre ceiling,
> motors overheating, high speed on a low battery, and a critical battery
> while still airborne. Every finding shows its evidence — not just
> 'battery problem', but 'fifty-eight to forty-nine percent in ten seconds,
> a drain rate of fifty-four percent per minute, versus a healthy three to
> five' — plus a concrete fix. The timeline charts draw the safety
> thresholds right into the flight, so an instructor can point at the exact
> moment things went wrong."

## Scene 3 — Privacy + your own log (1:05–1:40)

**On screen:** Scroll to the top. Point at the green privacy badge. Drag
`sample-normal.csv` from the desktop onto the dropzone. The dashboard flips
to score 100, grade A, "All clear".

**Voiceover:**

> "Here's the part that matters for small teams: the log is analysed one
> hundred percent inside this browser tab. Nothing is uploaded — no server,
> no account — so student and client flight data never leaves the device.
> That privacy is also why the app is a pure static site on AWS Amplify:
> no backend to pay for, so running it costs effectively zero dollars.
> And when a flight is flown well, like this healthy training sortie I just
> dropped in, the checker says so: one hundred points, grade A, all clear."

## Scene 4 — Checklist + report export (1:40–2:10)

**On screen:** Click "Try the risky sample flight" again, scroll to the
corrective-action checklist, tick two boxes (progress counter updates), then
click "Export Markdown report" and open the downloaded file briefly.

**Voiceover:**

> "Back on the risky flight, every finding becomes a corrective-action
> checklist the team ticks off before the next sortie — ground this battery
> pack, set a hard altitude limit, brief a manual-mode recovery. One click
> exports the whole report as Markdown for the school's training records,
> evidence, checklist and all."

## Scene 5 — Close (2:10–2:30)

**On screen:** Back to the top of the page; end on the title and privacy
badge. Optionally show the GitHub repo in a second tab for two seconds.

**Voiceover:**

> "SafeFlight Log Checker turns post-flight safety review into a
> thirty-second habit any small drone team can afford — because it's free,
> private, and runs anywhere with a browser. The code is open source and
> linked below. Thanks for watching, and fly safe."

---

## Recording checklist

- [ ] Narration mentions "AWS Amplify Your Ideas hackathon" (Scene 1).
- [ ] Total runtime under 3:00 (script is ~2:30 at a natural pace; ~340 words).
- [ ] Show: score gauge, ≥2 findings with evidence, timeline thresholds,
      privacy badge, drag-and-drop of a real file, checklist ticking,
      Markdown export.
- [ ] Record at 1080p if possible; hide bookmarks bar and notifications.
- [ ] Upload (YouTube/Vimeo, public or unlisted per rules) and paste the link
      into the README, article draft, and submission form placeholders.
