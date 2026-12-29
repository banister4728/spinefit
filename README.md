# SpineFit

A spine-friendly daily mobility, gym strength training, and Zone 2 run-walk companion — available both as an **installable Android APK** (built via Capacitor + GitHub Actions) and an **offline-first PWA** on GitHub Pages.

## Install on Android (Pixel 9a)
### Option A: Native Android APK (recommended)
Download the latest `SpineFit-v*.apk` from [GitHub Releases](https://github.com/banister4728/spinefit/releases/latest) and open it on your phone. The Android build includes native **Text-to-Speech** voice cues, **haptic vibration**, and **Keep Screen On**.

### Option B: Web App / PWA
1. Open [https://banister4728.github.io/spinefit/](https://banister4728.github.io/spinefit/) in Chrome.
2. Tap **⋮ → Add to Home screen / Install app**.

## Features
- **Today Dashboard** — Weekly schedule, completion counters, one-tap launch
- **Daily Mobility, Desk Reset & Home Warm-Up** — Position-ordered flow with rep-paced voice cues, spoken countdowns, and live total time remaining
- **Gym Strength Tracker** — Alternating Full Body A/B logging, expandable spine-friendly cues, auto rest timer dock, timed hold modal, double-progression hints, **persistent pinned notes**, **per-workout comments**, and **exercise history**
- **MoveKit Exercise Library (697 exercises)** — Searchable offline database with muscle/equipment filters, spine-caution badges, and one-tap **+ Add to Day A/B**
- **Zone 2 Cardio Timer** — Progressive 16-week plan (run-walk intervals building to a 10K), low-impact walk swap, and heart-rate zone estimator
- **Offline & Private** — All workout logs, weights, and notes stay locally on your device (`localStorage`) with JSON export/import backup

## Attribution
- Exercise metadata by [MoveKit](https://movekit.com), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). *(Watermarked MoveKit preview media URLs are intentionally excluded; demo links open on MoveKit directly.)*
- Embedded exercise photos and step-by-step instructions by [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Public Domain / Unlicense), matched via MoveKit's `crosswalk-free-exercise-db.json`.
