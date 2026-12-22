# `faced-dice-rpg` — Multi-Agent Contract (`AGENTS.md`)

Read this file first in any new agent chat. Stay strictly inside your role's owned files to keep token usage lean and prevent conflicting edits.

## Global Rules (All Agents)
- **Zero version blending:** Do not invent unapproved mechanics or pull in parked v0.2 systems unless the task explicitly unlocks them (see `v0.2-ROADMAP.md`).
- **Pure simulation discipline:** `src/simulation/*` has zero React, zero DOM, zero `setTimeout`, and zero direct `Math.random()` (always accept `rng: () => number`).
- **Data-driven effects:** Use `OP_HANDLERS` and `STATUS_META` schema flags—never hardcode card or unit IDs inside combat resolution.
- **Skip `src/presentation/assets.ts`:** It contains large base64 data URIs. Never read or print it unless you are the **Art & Assets** agent actively replacing assets.
- **Play mode priority:** Solo-friendly first (one player commands all 3 heroes), keeping `PlayerIntent` clean and co-op ready.
- **Verify cheaply:** Run `npm run typecheck && npm test` for logic changes. Only launch the browser preview for UI/layout changes.

## Git Branching Workflow
- Repo: `Roberto-Carlito/2d-game-rev1` (`main` is the clean baseline).
- Each agent works on a short feature branch:
  - `feat/design-<topic>`
  - `feat/engine-<topic>`
  - `feat/ui-<topic>`
  - `feat/art-<topic>`
  - `chore/qa-<topic>`
- Commit cleanly and merge back to `main` only after `npm run typecheck && npm test` pass.

## Dedicated Agent Roles

### 1. Game Design & Balance Agent
- **Owns:** `v0.2-ROADMAP.md`, `NOTES.md`, design specs, card EV math, balance tables.
- **Never touches:** `src/`, `src/presentation/assets.ts`, CSS.
- **Model tip:** `Carbon / Neon` (`Medium`) for new systems; `Helium` for quick balance tuning.
- **Output format:** Compact 15–20 line spec tables ready to paste into the Engine agent.

### 2. Game Engine (Simulation) Agent
- **Owns:** `src/shared/contracts.ts`, `src/simulation/*`, `src/simulation/__tests__/*`.
- **Never touches:** `src/presentation/*`, `src/styles/*`, images.
- **Model tip:** `Carbon` (`Medium`) for new opcodes/mechanics; `Helium / Hydrogen` for card number tweaks & tests.
- **Verification:** `npm run typecheck && npm test`. Add failing tests first for bugs.

### 3. UI & Feel (Frontend) Agent
- **Owns:** `src/styles/tokens.css`, `src/presentation/styles.css`, `src/presentation/App.tsx`, `src/presentation/ComicIcons.tsx`, `src/presentation/sfx.ts`.
- **Never touches:** `src/simulation/*` combat math, raw base64 inside `src/presentation/assets.ts`.
- **Model tip:** `Helium` for layout/CSS tweaks; `Carbon` (`Medium`) for new HUD/modals/animation architecture.
- **Note:** Visual direction is slated for a full rework (see below)—avoid investing heavy polish into the old comic box layout until new style references are approved.

### 4. Art & Assets Agent
- **Owns:** Image generation, sprite cutout/export scripts, `src/presentation/assets.ts`, visual style guide.
- **Never touches:** `src/simulation/*`, `src/presentation/App.tsx`.
- **Model tip:** `Helium / Hydrogen`.
- **HARD GATE — WAIT FOR REFERENCES:** **Do NOT generate any new character, enemy, or backdrop art** until the user provides reference images/sketches and confirms the final direction:
  - Target aesthetic: **2D anime style (Hoyoverse / Epic Seven inspired)** — deciding between illustrated cel-shaded standees/busts vs. 2D anime pixel art after reviewing references.
  - Scope includes rethinking the overall **color palette, mood, card frames, and HUD**.

### 5. QA / Playtest Agent *(Milestone Checkpoints Only)*
- **Owns:** Running `npm run typecheck`, `npm test`, `npm run build`, and targeted visual playtests.
- **Never touches:** Feature implementation directly (report bugs with repro steps to the owning agent).
- **Model tip:** `Helium`.
