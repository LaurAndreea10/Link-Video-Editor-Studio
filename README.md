# 🎬 Link Video Editor Studio

A GitHub-native static studio that turns any public product URL into a **filmable silent demo plan**: pre-roll, shot list, deck, descriptions, voice-over, report exports and an Automation Pack for local Playwright + FFmpeg capture.

## Live demo
- GitHub Pages app: `https://laurandreea10.github.io/Link-Video-Editor-Studio/`

## Montage workspace

Open **Video montage** from Studio, or choose **Open plan in montage** to carry the
selected Studio shot list into the capture checklist. Add local video, images and
audio, then put the visual sources on the timeline. Media stays in the active
browser session. After reopening a project or importing its JSON backup, relink
the media files by selecting them again.

Each variant has its own cuts, crop, titles, audio settings, subtitles and review
notes. Timeline positions are montage time. Segment start and end fields are
source time. The 15 s and 30 s commands create copies capped at those durations.

Export runs in real time using the browser's recorder. Keep the tab visible and
use **Cancel export** if needed. The ZIP contains the available MP4 or WebM, a PNG
cover, text metadata and SRT for each edited caption language. Studio's separate
Automation Pack remains available for local FFmpeg renders of its original Shorts
plans. The montage workspace also supports SRT/VTT import, on-device transcription
and translation on browsers that provide the required language models, and manual
caption editing on other browsers. Verify the timing of automatically generated
captions before publishing. Screen capture prompts the user to select a surface.

## Creative direction / Regie creativă

Tab **🎬 Regie creativă** (`assets/creative-director-addon.js` + `assets/creative-director.css`):

- **Sugestii de îmbunătățire** — analiză reală în browser a cadrelor (luminozitate, contrast, saturație, claritate, mișcare, tăieturi de scenă) și a sunetului (liniște, vârfuri, volum) pentru videoul atașat, plus reguli de ritm/poveste/format. Scor de calitate, corecții aplicabile dintr-un click și comandă FFmpeg combinată. În modul *AI real*, „Rafinează cu Claude” adaugă sugestii, accente și prompturi.
- **Generare cadre** — cadre inteligente (cel mai clar cadru după fiecare tăietură), cadre grafice (hook, personaj, callout, CTA, thumbnail, storyboard) în 16:9 / 9:16 / 1:1, prompturi pentru generatoare de imagini, trimitere în Keyframes, ZIP.
- **Accente pe personaje și situații** — distribuție cu culori și roluri, 8 situații (hook, dezvăluire, conflict, acțiune, emoție, detaliu, payoff, CTA), 7 efecte (zoom, spotlight, slow-mo, freeze, etichetă, inel, color pop), punct de focus pe cadru, previzualizare, accente automate, `accents.sh` pentru FFmpeg.
- **Muzică free** — generator local de muzică originală (WAV, fără drepturi) potrivit pe durata clipului, detecție tempo/vârf pentru piese proprii, aliniere tăieturi pe beat, credit CC BY și linkuri către biblioteci gratuite.

Pachetul de regie (ZIP) conține `creative-direction.json`, `grade.sh`, `accents.sh`, cadrele, muzica generată și `CREDITS.txt`.

## What works today
- Static app deployable on GitHub Pages
- Preset library loaded from JSON
- Custom clip generation from URL + title + objective
- Readiness score with contextual hints
- Timeline, slides, descriptions, summary, voice-over
- Exports: JSON, HTML, PPTX
- Automation Pack ZIP for local Playwright + FFmpeg capture
- Local autosave via `localStorage`
- Shareable URLs via query params
- PWA manifest + basic offline cache for local assets
- GitHub Actions for validation, Pages deploy, manual render and releases

## What does **not** happen in Pages
GitHub Pages serves static assets only. The app does **not** record MP4 directly in the browser.
Real capture happens through:
1. the generated Automation Pack run locally, or
2. the `Render Video` GitHub Actions workflow.

## Visual proof
![Overview mock showing the static planning studio layout](./docs/screenshots/overview.svg)
![Timeline mock showing readable shot pacing and hold moments](./docs/screenshots/timeline.svg)
![Export mock showing JSON, PPTX and automation-pack outputs](./docs/screenshots/export.svg)

### Visual gallery
- [Overview mock](./docs/screenshots/overview.svg)
- [Timeline mock](./docs/screenshots/timeline.svg)
- [Export mock](./docs/screenshots/export.svg)

## Quick start
### Run locally
```bash
npx serve .
```
Then open `http://localhost:3000` or the URL printed by `serve`.

### Use on GitHub Pages
1. Push to `main`
2. In **Settings → Pages**, set **Source = GitHub Actions**
3. Let `.github/workflows/pages.yml` deploy the site

## Project structure
```text
Link-Video-Editor-Studio/
├── index.html
├── manifest.webmanifest
├── service-worker.js
├── README.md
├── CONTRIBUTING.md
├── LICENSE
├── assets/
│   ├── app.css
│   ├── app.js
│   └── presets.json
├── docs/
│   ├── PLANNING.md
│   └── screenshots/
├── examples/
│   ├── sample-plan.json
│   ├── sample-report.html
│   └── sample-voiceover.txt
└── .github/
    ├── ISSUE_TEMPLATE/
    └── workflows/
```

## Product modes
### Mock mode
- deterministic
- free
- instant
- ideal for GitHub Pages and portfolio use

### Automation mode
- export a local Playwright + FFmpeg starter pack
- reproducible capture path
- safer than pretending a static site can record video directly

## Why this project matters
This repo is designed as a **bridge** between product design, storytelling and actual video production. It helps turn “here is my app” into “here is a demo plan someone can actually film, review and ship.”

## Technical tradeoffs
- **Static-first** architecture keeps GitHub Pages viable
- Real capture is intentionally moved out of the browser
- JSON presets make maintenance easier than hardcoding every clip in HTML
- Workflow-based validation prevents broken Pages deploys
- Example outputs reduce ambiguity for visitors and recruiters

## GitHub workflows
### `validate.yml`
Checks:
- required files exist
- preset JSON parses
- JavaScript file loads as module syntax

### `pages.yml`
Deploys the static site to GitHub Pages.

### `render-video.yml`
Manual GitHub Actions workflow that:
- accepts a URL and title
- installs Playwright + Chromium + FFmpeg
- records a short run
- uploads the result as an artifact
- attaches the MP4 to the chosen release tag

### `release.yml`
Publishes release assets for tagged versions.

## Sample outputs
- [Sample plan JSON](./examples/sample-plan.json)
- [Sample report HTML](./examples/sample-report.html)
- [Sample voice-over](./examples/sample-voiceover.txt)

## Active planning issues
- [#16 — Polish app shell and expand in-browser planning UX](https://github.com/LaurAndreea10/Link-Video-Editor-Studio/issues/16)
- [#17 — Complete visual proof assets and demo screenshots](https://github.com/LaurAndreea10/Link-Video-Editor-Studio/issues/17)
- [#18 — Clean up and consolidate GitHub workflows](https://github.com/LaurAndreea10/Link-Video-Editor-Studio/issues/18)
- [#19 — Bootstrap repo governance: labels, milestones and planning docs](https://github.com/LaurAndreea10/Link-Video-Editor-Studio/issues/19)

## Planning and governance
See [docs/PLANNING.md](./docs/PLANNING.md) for:
- label taxonomy
- milestone buckets
- decision rules
- definition of done
- recommended next execution order

## Security note
If you later add direct browser AI integrations, treat them as **development / user-owned-key flows**, not as secure production secret handling.

## Roadmap
### Milestone 1 — Stable MVP
- [x] static GitHub Pages app
- [x] preset JSON loading
- [x] exports
- [x] automation pack
- [x] validation + pages deploy

### Milestone 2 — Better planning UX
- [ ] shot editing
- [ ] saved project library UI
- [ ] compare plans side by side
- [ ] richer empty states

### Milestone 3 — Smarter analysis
- [ ] heading extraction
- [ ] CTA detection
- [ ] improved product-type classification
- [ ] optional AI-assisted generation

### Milestone 4 — Polish
- [ ] full keyboard accessibility pass
- [ ] English UI toggle
- [ ] mobile-first compact mode
- [ ] more export formats

## Contributing
See [CONTRIBUTING.md](./CONTRIBUTING.md).

## License
MIT — see [LICENSE](./LICENSE).
