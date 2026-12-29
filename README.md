# Tootunes

Tabletop 8-whistle radial rhythm showdown for **1 to 8 players** — built as a unified **React + Vite web app** and **Android Gradle WebView APK** (`games.whistle.circle`).

Place your phone flat in the center of the table so the 8 locked C-Major lanes (`1•C` → `8•C↑`) radiate clockwise toward every player.

## Features

- **1–8 Human Players + Automatic CPU Fill**: Open seats automatically fill with a perfect-timing computer whistler that is completely excluded from scoring, combos, podiums, and session leaderboards. Tap any seat chip to customize which physical whistles around the table are Human vs. CPU.
- **Tootunes Instant-Stop Whistle Tuner**: Choose between **C Major (Ionian)** and **Original Whistles** (`986–1993 Hz`) with octave steppers (`4–7`). Custom tunings save independently for each scale and octave, clearly mark custom vs. default slots, and support one-tap per-slot or scale resets. Tapping any whistle plays a short 500ms reference sample, pauses for echo clearance, listens, and **stops recording immediately** once steady pitch locks.
- **70 Songs Across 8 Categories (4–8 Whistles)**: Pop, Movies, Disney, Rap & Hip-Hop, K-Pop, Christmas (including all 5 unique Tootunes carols), Nursery & Folk, and Classic — plus Mystery Mode and a live **Preview / Stop Preview** bar on the setup screen.
- **Continuous 60%–140% Speed Slider + Quick Presets**: Adjust tempo smoothly with live `%` and effective `BPM` readout, or jump straight to `0.75×`, `1.0×`, or `1.25×` alongside the sub-210 Hz woodblock metronome.
- **60fps Radial Tabletop Effects**: Polyphonic live FFT pitch detection, multi-touch tap fallback, Fire (`5×+`), Blue Inferno plasma (`8×+`), Team Fever spotlights, and Legendary Symphony rim fireworks.

## Web Development

```sh
npm install
npm run dev
```

Build the production web bundle:

```sh
npm run build
```

## Android APK Build (`games.whistle.circle`)

Requires JDK 17, Gradle 8.9, and Android SDK Platform 35 (`ANDROID_HOME` configured or opened in Android Studio).

```sh
# 1. Build web app and sync into app/src/main/assets/www
npm install
npm run android:sync

# 2. Build and install debug APK
gradle :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The debug application ID uses `.debug` so it can coexist alongside a signed release build (`games.whistle.circle`).

## Pushing to a New GitHub Branch

To publish this merged codebase onto a new branch in `https://github.com/bfayer/Tootunes`:

```sh
git checkout -b tootunes-unified
git add .
git commit -m "Merge Tootunes tuner, speed slider, preview, and Android wrapper with 70-song radial UI"
git push -u origin tootunes-unified
```
