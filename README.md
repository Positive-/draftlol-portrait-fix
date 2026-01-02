# DraftLol Portrait Fix (Tampermonkey)

Fixes missing pick/ban portraits on DraftLol when DraftLol image requests fail (commonly due to CORS / blocked image loads). The script auto-detects when portraits are broken and only applies the fix when needed. It also includes manual overrides and a small on-page status badge.

Supported sites:
- https://draftlol.dawe.gg/*
- https://draftlol.gg/*
- https://www.draftlol.gg/*

## Install

### 1) Install a userscript manager

Pick one:
- Chrome / Chromium (Chrome, Edge, Brave): install **Tampermonkey**
- Firefox: install **Tampermonkey** (or Violentmonkey)

### 2) Install the script

Open this file and click **Install**:
- `draftlol-portrait-fix.user.js`

Direct install link (raw):
- https://raw.githubusercontent.com/Positive-/draftlol-portrait-fix/main/draftlol-portrait-fix.user.js

After installing, visit a DraftLol room and the script should run automatically.

## Usage

The script runs in **AUTO** mode by default:
- If portraits load normally: it does nothing (badge will indicate "Not needed")
- If portraits are missing/broken: it activates and fills in pick/ban portraits

A small badge appears in the top-right:
- Click the badge to minimize / expand it

### Menu commands (Tampermonkey)

Use Tampermonkey's menu for the page (the extension icon) to switch modes:
- **Set AUTO**: default behavior (detect and only fix when needed)
- **FORCE ON**: always apply the fix when picks/bans appear
- **FORCE OFF**: disable the fix

Notes:
- Manual choices persist via Tampermonkey storage.
- The script keeps a small local cache of champion splash URLs to reduce network calls.

## Troubleshooting

- Refresh the DraftLol page after installing the script.
- Confirm the script is enabled in your userscript manager.
- If the badge is minimized, click it to expand and view status.
- If portraits are still missing, try **FORCE ON** from the Tampermonkey menu.

## Privacy / Security

This script:
- Runs only on the DraftLol domains listed above
- Does not collect or transmit user data
- Fetches champion metadata and splash assets from `raw.communitydragon.org`

## Development

Repository:
- https://github.com/Positive-/draftlol-portrait-fix

Main file:
- `draftlol-portrait-fix.user.js`

## Feedback

Discord: @PingSpam

## License / Disclaimer

This project is provided **free of charge** and is **not a paid product**.

This userscript is provided **"as is"**, without warranty of any kind, express or implied.
Use it at your own risk.

- The author makes **no guarantees** regarding availability, correctness, or future compatibility.
- DraftLol updates, browser changes, or third-party services may break this script at any time.
- The author is **not responsible** for any issues, damages, or losses resulting from the use of this script.

This project is **not affiliated with, endorsed by, or associated with Riot Games, DraftLol, or dawe.gg**.

If something breaks, feel free to open an issue or submit a pull request — but there is no obligation to provide fixes or support.

