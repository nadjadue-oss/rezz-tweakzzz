# Rezz Tweaks

A Windows gaming optimiser in the style of Hone: it reads your CPU, GPU, RAM, drive and
laptop/desktop type, recommends the tweaks that actually suit your PC, and has an
**Apply All** button that applies the whole recommended set in one click.

## Run it (Windows 10/11)
1. Install Node.js LTS from https://nodejs.org
2. Double-click **Start Rezz Tweaks.bat** (it asks for Administrator, then installs Electron on first run)

Build a real installer: `npm install` then `npm run dist` (creates `dist/Rezz Tweaks Setup.exe`).

On macOS/Linux it opens in **demo mode** with a simulated Windows so you can explore the UI safely.

## What it does
- **Apply All**: applies only tweaks recommended for *your* hardware. Shows the full list first,
  offers a Windows restore point, then applies with live progress.
- **Per-tweak switches** with "what exactly changes" (registry paths/values shown).
- **Undo**: the original value of everything is saved before it is changed. Undo restores your
  real values (single tweak or Undo all). Failed tweaks roll back automatically.
- **Hardware-aware**: e.g. no Ultimate Performance plan on laptops, SysMain only turned off on SSD/NVMe,
  GPU scheduling only on supported GPUs, background-apps block only when RAM is 16 GB or less.
- **Advanced (opt-in, never in Apply All)**: fullscreen optimisations, Nagle, key repeat,
  Memory Integrity (VBS) with a security warning.

## Tweaks (20)
Gaming: Game Mode, Game DVR off, GPU scheduling, game scheduler priority, foreground priority, fullscreen opt.
Input: mouse acceleration off, sticky keys pop-ups off, USB selective suspend off, key repeat.
Power: Ultimate Performance plan, PCIe power saving off.
Network: Delivery Optimization off, Nagle off.
System: background apps, lighter visuals, telemetry service, SysMain, Memory Integrity (VBS).
Cleanup: temp files.

## Honest expectations
These are real Windows settings, not magic. Expect smoother frame pacing and lower input lag,
not double FPS. Deliberately NOT included: registry "cleaners", disabling Defender/Update, timer/bcdedit hacks.

## Tests
`npm test` runs the engine against a simulated Windows (apply, undo, rollback, restart persistence).

## Get a standalone .exe (no Node needed to run it)
**Option A, no install at all:** put this folder in a GitHub repo (branch `main`), open the
Actions tab, run "Build Rezz Tweaks", and download `Rezz-Tweaks-Windows` (setup + portable .exe).
**Option B:** on a PC with Node.js, double-click `Build Installer.bat`. The .exe files appear in `dist`.
