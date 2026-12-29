# 🎺 Toot Toot Revolution — Product & Technical Requirements

## 1. Objective & Core Concept
Build **Toot Toot Revolution** (*The Tabletop Whistle Rhythm Showdown*), a mobile-first, tabletop DDR-style rhythm game web app designed to sit flat in the middle of a table.

- **How it is played:** 2 to 8 players sit around a phone lying flat on the table. Each player holds one or more single-note physical whistles tuned to an **8-note C Major scale**.
- **Core loop:** Color-coded notes fly radially outward from a center hub toward 8 outer target rings. When each player blows their whistle as a note hits their ring, the group plays a recognizable melody together.
- **Input:** Live microphone pitch detection grades every whistle in real time, with **multi-touch tap-to-play** on the outer receptor rings as an instant fallback.

---

## 2. Tabletop Layout & Locked 8-Note Seating (Mandatory)
- **Always keep 8 fixed positions:** Arrange the 8 notes permanently in clockwise order every 45° starting at 12 o'clock:
  1. `1 • C` (12:00)
  2. `2 • D` (1:30)
  3. `3 • E` (3:00)
  4. `4 • F` (4:30)
  5. `5 • G` (6:00)
  6. `6 • A` (7:30)
  7. `7 • B` (9:00)
  8. `8 • C↑` (10:30)
- **No seat/whistle swapping:** Selecting fewer than 8 players must **never** remove or reorder the 8 lanes.
- **Player count selector (2–8 players):** When 2–7 players are selected, draw color-coded outer-rim grouping brackets (`P1`, `P2`, …) spanning adjacent lanes so players holding multiple whistles know which lanes are theirs.
- **360° outward orientation:** All outer lane labels, streak badges, and hit-judgment popups must be rotated outward so every player around the table reads their lane right-side-up.
- **Interactive setup seat wheel:**
  - Tapping any wedge on the setup screen plays its reference whistle pitch.
  - When the microphone is active, blowing a whistle highlights the matching wedge in real time.

---

## 3. Song Library, Categories & Mystery Mode
- **Library size:** At least **24 pre-programmed songs** evenly distributed across 4 categories (plus an **All** filter):
  - **🎄 Christmas** (e.g., *Joy to the World*, *We Wish You a Merry Christmas*, *Deck the Halls*, *Silent Night*, *Hark! The Herald Angels Sing*, *Jingle Bell Rock*)
  - **🧸 Nursery & Folk** (e.g., *Row Your Boat*, *Old MacDonald*, *Itsy Bitsy Spider*, *I'm a Little Teapot*, *On Top of Old Smoky*, *Scarborough Fair*)
  - **🎻 Classic** (e.g., *Ode to Joy*, *Pachelbel's Canon*, *Spring (Four Seasons)*, *Happy Birthday*, *Amazing Grace*, *Auld Lang Syne*)
  - **🎬 Pop & Movie** (e.g., *Star Wars Main Theme*, *Over the Rainbow*, *Do-Re-Mi*, *Chariots of Fire*, *Super Mario Theme*, *Take Me Out to the Ball Game*)
- **Note range constraint:** Every song must use **only scale degrees `1`–`8`** and include **7 or 8 unique whistles** (display a `7 notes` or `8 notes` badge on each song card).
- **Visible titles + Random Mystery mode:**
  - Browsing the song grid shows real song titles.
  - A prominent **🎲 Pick Random Mystery Song** button selects a random song from the active category, hides its title during setup/pause/gameplay, and keeps it hidden behind a **🔓 Reveal Song Title** button on the end screen (preserving the hidden state across difficulty retries until revealed).
- **Audio playback:** Include a **🔊 Hear How It Sounds** button on the end screen that plays back the song using a built-in Web Audio whistle synthesizer.

---

## 4. Difficulty Engine, Tempo & Metronome
- **Difficulty selector (`Easy` / `Medium` / `Hard`):** Changing difficulty must keep the **same song** selected and dynamically transform its note chart:
  - **Easy:** Simplifies rapid subdivisions onto steadier beats with slightly wider hit windows.
  - **Medium:** Plays the authentic melody and rhythm.
  - **Hard:** Subdivides long held notes and introduces simultaneous **2-whistle harmony chords** connected visually by glowing golden arcs.
- **Level-up progression:** On the end screen:
  - Clearing Easy shows **⬆️ Try Again on Medium!**
  - Clearing Medium shows **🔥 Try Again on Hard (Chords!)**
  - Clearing Hard shows a **🏆 Hard Mode Cleared!** celebration badge.
- **Tempo & Metronome:**
  - Speed selector: `0.75×`, `1.0×`, `1.25×`.
  - Toggleable **Woodblock Metronome** (plus a 4-beat countdown before each song). The woodblock synth must stay low-frequency/short (`< 210 Hz`) so it never false-triggers whistle pitch detection.

---

## 5. Microphone Pitch Detection & Whistle Calibration
- **Pitch detection engine:**
  - Use Web Audio `AnalyserNode` (`fftSize: 8192`) with parabolic FFT peak interpolation and local spectral prominence filtering (`220–4400 Hz`) to isolate pure whistle tones from talking or room noise.
  - Support **multi-peak detection** so simultaneous Hard-mode 2-whistle chords are graded accurately.
  - Include a **Mic Gate (dB)** slider and **Pitch Tolerance** selector (`Strict ±40¢`, `Normal ±65–68¢`, `Forgiving ±90–95¢`).
- **Live Mic Diagnostic Strip (Setup Screen):**
  - Enable/Mute mic toggle, status badge (`OFF`, `LISTENING`, `BLOCKED`), live input level meter with a visible gate threshold marker, and live `Hz + Note` readout.
  - Clear, friendly error guidance if microphone permissions are blocked or if the page is not served over HTTPS.
- **Tuning Presets:**
  - `C4–C5`, `C5–C6` (default for physical whistles), `C6–C7`, and `★ Saved Default`. Switching factory presets must not overwrite the saved custom calibration.
- **Guided Whistle Calibration Modal:**
  - Mobile-friendly layout with a **sticky non-scrolling header** (title + `✕` close button) and scrollable body so it never clips on small screens.
  - 4×2 interactive whistle grid (`1 C` through `8 C↑`) showing current Hz and green `✓` badges for calibrated whistles.
  - Central circular SVG lock-in progress ring that fills over `~550 ms` of steady blowing, plays a confirmation chime (with brief mic mute cooldown), warns if a locked frequency is within `25¢` of another whistle, and auto-advances to the next whistle.
  - Manual controls: `🔊 Reference` (mutes mic for ~800 ms), `-5 Hz` / `+5 Hz` fine-tune, `← Prev` / `↺ Redo` / `Skip →`, `✨ Auto-fill 2–8 from #1 (Major Scale)`, and `🗑 Reset Saved Default`.
- **Save once as default:** Any calibrated whistle, gate change, or tolerance change saves automatically to `localStorage` and loads as the active default on every future visit.

---

## 6. Gameplay Canvas, Visual Flourishes & Group Fever
- **60fps full-screen radial canvas** (`100dvh`, `touch-action: none`):
  - Center hub displays the 4-beat countdown, live score/combo, and acts as a tap-to-pause button.
  - Approaching notes include **hold-note tails** for longer durations.
  - Whenever the microphone detects a whistle, its outer receptor ring lights up with a **live white halo**.
- **Per-note grading & hit flourishes:**
  - Grade every note as `PERFECT! ✨`, `GREAT!`, `GOOD`, or `MISS` with outward-rotated popups.
  - `PERFECT!` triggers dual expanding shockwave rings, a radial hub-to-rim laser beam flash, and a 24-spark starburst.
- **Escalating per-lane streak visuals:**
  - **2–4× Streak:** Glowing lane rails + rotating dashed halo around the receptor + outward streak pill (`2×`, `3×`, `4×`).
  - **5–7× Streak (`🔥 ON FIRE!` — 2× points):** 60fps additive-blended orange/gold fire particle emitter + blazing lane aura.
  - **8+× Streak (`⚡ BLUE INFERNO!` — 3× points):** Cyan/magenta plasma flames, crackling lane lightning bolts, and twin orbiting plasma orbs.
  - **Miss:** Extinguishes active flames with a puff of smoke particles.
- **Group Overdrive ("Everyone Doing Well"):**
  - A **Group Hype** progress ring around the center hub fills as the group hits notes.
  - **10+ Group Combo (`🌈 TEAM FEVER` — 1.5× bonus):** Rotating rainbow disco spotlights, dancing outer rainbow equalizer bars, and floating `♪ ♫ ★ ✨` musical confetti.
  - **20+ Group Combo (`🚀 LEGENDARY SYMPHONY` — 1.75× bonus):** Periodic rim fireworks and sub-180 Hz bass celebration booms (safe from mic interference).

---

## 7. Per-Whistle Grading, Podium Rankings & Session Leaderboard
- **End-screen team summary:** Overall letter grade (`S+`, `S`, `A`, `B`, `C`, `D`, `F`), total score, team accuracy %, max group combo, and Perfect/Great/Good/Miss totals.
- **Per-whistle grading & funny titles:**
  - Track and grade each of the 8 whistles individually (points, accuracy %, letter grade, P/Gr/Gd/M breakdown, best streak).
  - Award fun contextual titles such as `👑 Supreme Tooter`, `⚡ Plasma Legend`, `🔥 Pyro Prodigy`, `🎯 Laser Pitch`, `🎺 Groove Whistler`, `💨 Air Bender`, `🦆 Chaotic Kazoo`, and `🛋️ Benchwarmer` (for unused notes in 7-note songs).
- **Top-3 Podium & full ranking:** Display a `🥇 / 🥈 / 🥉` podium followed by a full 1–8 ranked list.
- **Persistent Session Leaderboard:**
  - Accumulate per-whistle scores, hits, misses, and best streaks in `localStorage` across multiple songs.
  - Provide a tab toggle on the end screen (**🎯 This Song** | **👑 Session**) plus a **🏆 Scores** button on the setup screen to view or reset session totals.

---

## 8. Technical & Deployment Notes for the Target Platform
- **Microphone permissions:** If building in Google AI Studio or a web-app wrapper, declare `"microphone"` in `requestFramePermissions` (`metadata.json`) and deploy over **HTTPS** (or `localhost`) so mobile Chrome/Safari allow `getUserMedia`.
- **Performance:** Keep the gameplay loop at 60fps using `requestAnimationFrame` on an HTML5 `<canvas>` with `devicePixelRatio` scaling, avoiding React state re-renders on every animation frame.
- **Audio reliability:** Initialize/resume `AudioContext` on the first user gesture so iOS Safari and Android Chrome play synth tones and metronome clicks reliably.