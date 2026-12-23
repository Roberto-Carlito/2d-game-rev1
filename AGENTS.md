# `faced-dice-rpg` — Lean Builder & Engineering Contract (`AGENTS.md`)

## Workflow Rules
1. Always explain the plan in 5 short bullet points of plain English and wait for my approval before editing any files.
2. Work on only one small feature or bug fix per chat. Never rewrite unrelated files.
3. If a fix fails twice in a row, stop immediately, explain what went wrong in plain English, and wait for me instead of guessing again.
4. After edits, verify the app builds cleanly with no errors and tell me exactly how to test it on screen.
5. When I confirm it works and ask to save to Git, push the change and give me a 5-line plain-English "Current Status" summary I can paste into my Game Notes doc.

Read this file first in any new agent chat. This repo uses a **1-Builder-per-Milestone** workflow (with art generated externally on Gemini Web) to minimize token burn and eliminate blind cross-chat QA round-trips.

## Non-Negotiable Engineering Guardrails
- **Zero version blending:** Do not invent unapproved mechanics or pull in parked systems unless the active milestone explicitly unlocks them (see `v0.2-ROADMAP.md` and `DESIGN-SPECS-v0.2.md`).
- **Pure simulation discipline:** `src/simulation/*` has zero React, zero DOM, zero `setTimeout`, and zero direct `Math.random()` (always accept `rng: () => number`).
- **Data-driven effects:** Use `OP_HANDLERS` and `STATUS_META` schema flags—never hardcode card or unit IDs inside combat resolution.
- **NEVER read or print `src/presentation/assets.ts`:** It contains large base64 WebP data URIs (~900 KB) that waste context tokens. Only regenerate it via `scripts/pack_assets.py`.
- **Play mode priority:** Solo-friendly first (one player commands all 3 heroes), keeping `PlayerIntent` clean and co-op ready.
- **Mobile-first 16:9 UI:** Keep `src/styles/tokens.css` imported and ensure both desktop (`1280×720`) and mobile landscape (`844×390`) keep the combat stage visible, legible, and touch-friendly.

## Lean Milestone Workflow (1 Builder Chat per Milestone)
- **One fresh chat per milestone:** Use a single Builder chat (with `npm` and browser preview enabled) to handle **spec → engine/tests → UI → self-QA** for one milestone, then start a fresh chat for the next milestone to avoid context bloat.
- **One branch per milestone:** Repo `Roberto-Carlito/2d-game-rev1` (`main` is the clean baseline). Branch from `main` as `feat/<milestone-topic>` (e.g., `feat/v02-retainers`) and merge back to `main` once verified.
- **Recommended order inside a milestone:**
  1. **Compact spec:** Lock a 15–20 line spec table in `DESIGN-SPECS-v0.2.md` / `v0.2-ROADMAP.md` before coding.
  2. **Simulation & tests:** Update `src/shared/contracts.ts`, `src/simulation/*`, and `src/simulation/__tests__/*` (add failing tests first for bugs).
  3. **UI & feel:** Update `src/styles/tokens.css`, `src/presentation/styles.css`, `src/presentation/App.tsx`, `src/presentation/ComicIcons.tsx`, and `src/presentation/sfx.ts`.
  4. **Self-verify & merge:** Run the verification checklist below, then merge to `main`.

## Art & Assets Pipeline (Gemini Web + `pack_assets.py`)
- **Do NOT generate sprites or backdrops inside coding chats.** Generate and iterate art externally on **Gemini Web** (pure white background for character standees; 16:9 for backdrops).
- Drop finished PNGs into a temporary folder and pack them into `src/presentation/assets.ts` with one command (zero LLM tokens spent on base64):
  ```bash
  python3 scripts/pack_assets.py \
    --mumei <mumei.png> --gm <gm.png> --lili <lili.png> --foreman <foreman.png> \
    --backdrop <backdrop.png> --out-ts src/presentation/assets.ts
  ```
- Optional: pass `--preview-out /tmp/stage_preview.png` to inspect the composite before running the app.

## Cheap, Targeted Verification
- **During coding:** Run `npm run typecheck && npm test` only.
- **At milestone end (before merging to `main`):**
  1. Run `npm run typecheck && npm test && npm run build` (must pass with 0 errors).
  2. If UI/layout or art changed, run **one targeted browser check at `844×390` (mobile landscape)** to verify 0 console errors, non-collapsing combat stage, clean HUD spacing, and interactive controls.
