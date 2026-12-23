# `faced-dice-rpg` — v0.2 Design Specs (`DESIGN-SPECS-v0.2.md`)

> Compact Engine-ready spec tables produced by **Role 1 (Game Design & Balance Agent)**. Zero `src/` edits. Ready to paste into the **Game Engine Agent** or **UI & Feel Agent**.

---

## 1. Phase 1 Spec — Core Combat & Pacing Tuning *(Engine Handoff)*

| System | Rule / Trigger | Exact Behavior & Numbers |
|---|---|---|
| **Foreman HP** | Keep v0.1 baseline | **`140 HP`** (unchanged). |
| **Enemy Action Economy** | D&D 3-slot turn (`Action`, `Bonus`, `Reaction`) | Per round: **1 Action + 1 Bonus Action** on Enemy Turn; **1 Reaction** armed during Player Phase (resets on Enemy Turn start). |
| **Foreman: Action** | Adaptive priority (telegraphed) | 1) Exposed / `Wide Open` / (`0 BLK` & `<50% HP`) → **`Rivet Slam` (14 ST)**. 2) Rearguard unprotected / setup → **`Hook Pull`** (see Phase 2). 3) If `Haymaker` interrupted last turn → **`Rivet Slam`**. 4) Else **`Haymaker` (12 Front AoE, INT: `MRK+SCR`)**. |
| **Foreman: Bonus Action** | Conditional tempo (telegraphed) | If `<75% HP` or took `≥20 DMG` last turn (not 2x consecutively) → **`Brace the Rig` (+6 BLK)**. Else → **`Stoke Furnace` (+2 DMG to next Attack)**. |
| **Foreman: Reaction** | Visible `[RXN READY]` badge (1/round) | **`Quarry Counter`**: Fires on the **3rd direct attack hit** taken in one Player Phase → **`4 DMG`** to attacker + **`+4 BLK`** to Foreman. |
| **Wonky Day/Night Cycle** | Dungeon anomaly track (`Dawn / Peak / Dusk / Night`) | Fixed per-dungeon anomalous loop (Quarry Rig 6-turn loop: `Dawn → Peak → Night → Night → Peak → Dusk`). |
| **Decipherable Forecast** | Player deduces Peak | Show **Current Phase** + **Turn History Log** + **Next Turn Clue** (`Brightening` / `Dimming` / `Anomalous`) — never raw next-phase spoiler until player maps the loop. |
| **`CRUEL SUN` (Mumei)** | Peak-only lore burst | Castable **ONLY during `Peak`**. Add **`Retain`** so Mumei can hold it while deciphering the sky. Damage unchanged (`12/16/22 AoE + 2 SCR`). |
| **`Comatose` (Lili)** | Pokémon-fair bounded sleep | Undispellable, `0E`, `+10 BLK`, skips normal cards. **Turn 1 EoR:** D20 `11+` wakes clean. **Turn 2 EoR:** **guaranteed auto-wake** (no 3-turn lock, no forced `Drowsy` chain on auto-wake). |
| **`0E SNORE` (Lili)** | Only while `Comatose` (1/turn) | **`0E` AoE Friendly Fire `[PROVISIONAL]`:** **`4 DMG` all enemies** + **`2 DMG` all allies** (respects Block). |

---

## 2. Phase 2 Spec — `Vanguard / Rearguard` Row Grid *(Engine Handoff)*

| System | Rule / Trigger | Exact Behavior & Numbers |
|---|---|---|
| **Row Model** | `row: 'vanguard' \| 'rearguard'` | **Purely positional** (no stat buffs/nerfs). Supports both heroes and future GM summons (`Bouncer`, `Call Girl`). |
| **Starting Formation** | Battle start | `unit.mumei` → **Vanguard**; `unit.gm`, `unit.lili` → **Rearguard**. |
| **Empty Vanguard Rule** | All living party units in Rearguard | Rearguard loses front-cover protection and is treated as exposed Front until a living unit enters Vanguard. |
| **Player Row Action** | `0E`, 1/turn per living hero, anytime in Player Phase | `PlayerIntent`: `move_row(unitId)` (toggle Front ↔ Back) or `swap_row(unitId, allyId)` (swap with living ally in opposite row). |
| **Sleep Interactions** | `Drowsy` vs `Comatose` | **`Drowsy`:** may move/swap normally (`0E`). **`Comatose`:** cannot self-move; **only** moves if a living teammate in the opposite row uses their `0E` `swap_row` on them. |
| **Enemy Row Targeting** | Data-driven intent tag `rowTarget` | `'vanguard_only'` (falls back to Rearguard if Vanguard empty), `'rearguard_priority'`, `'lowest_hp'`, `'all_rows'`. |
| **Foreman Row Intents** | Uses `rowTarget` + pull op | **`Haymaker`**: `rowTarget: 'vanguard_only'` (12 AoE). **`Hook Pull`**: `rowTarget: 'rearguard_priority'` (8 DMG + **pull target to Vanguard**). **`Rivet Slam`**: exposed / `Wide Open` / lowest-HP Front (14 ST). |
| **GM `Wide Open (+50%)`** | Exclusive to `unit.gm` | Applies **`+50% DMG taken`** whenever **no living ally (or summon) is in Vanguard in front of GM** (i.e. GM is in Vanguard, or Vanguard is empty). |
| **GM `Refuses to Work`** | Tied to GM Summoner kit | **Parked for Step 4 (Retainer Payroll)** alongside `Velvet Bouncer` (Tank Counter-Attacker) & `Velvet Call Girl` (Evasion Assassin DPS) — unless unlocked earlier as a Vanguard-only GM flaw. |

---

## 3. Phase 3 Brief — HUD Info-Hierarchy *(Pre-Gate for UI & Art)*
*No art generated until user supplies 2D anime (Hoyoverse / Epic Seven) references.*
1. **Combat Staging:** Clear foreground/background depth separating **Vanguard** and **Rearguard** (never boxy PowerPoint cards).
2. **Enemy Readability:** Distinct icons for **Action**, **Bonus Action**, and armed **`[RXN READY]`** badge + row-target indicator (`FRONT AoE` / `HOOK REAR`).
3. **Sky Sundial Strip:** Compact top bar showing **Current Phase**, **History dots**, and **Next-Turn Clue** for `CRUEL SUN` deduction.
4. **Solo-First Controls:** One-tap `0E` **Move / Swap** row control per hero, plus `0E SHAKE AWAKE` (`Drowsy`) and `0E SNORE` (`Comatose`).
5. **Impact Feel:** Hitstop frames, micro-shake on heavy hits/pulls, and snappy floating numbers/SFX so every action carries weight.

---

## 4. GM Summons — `Velvet Bouncer` & `Call Girl`

| System | Rule / Trigger | Exact Behavior & Numbers |
|---|---|---|
| **Opening Hand & Return (`openingHandCardIds`, `returnOnSummonEnd`)** | Battle start / summon end | GM starts with **`Velvet Bouncer`** (`2E`, `Retain`) and **`Call Girl`** (`2E`, `Retain`) in hand (never in draw/discard). Casting holds the card off-hand while active and **returns it to GM's hand** when the summon dies, expires after `3T`, or is replaced by stance-swapping. |
| **Max Active Summons (`maxActiveSummons: 1`)** | Data-driven cap on `unit.gm` | GM may have **`1` active summon** at a time (upgradeable later). Casting the other summon card **dismisses the active summon and returns its card** to GM's hand. Enemies **can** target and damage summons normally. |
| **`Velvet Bouncer` (`summon.velvet_bouncer`)** | `2E` GM summon (`placement: 'front'`) | **`20 HP`**, **`3 turns`**, **Vanguard** (shields GM from `Wide Open`), **`tauntFront: true`** (draws single-target Front attacks like `Rivet Slam`; `Hook Pull` still reaches Rearguard). Counters hostile attackers for **`5 DMG`** on any hit aimed at him (even if **fully blocked** or **lethal**). |
| **`Call Girl` (`summon.call_girl`)** | `2E` GM summon (`placement: 'beside'`) | **`12 HP`**, **`3 turns`**, placed in GM's current row, starts with **`1 Evasion`**. Grants GM **`2 Evasion`** on summon, and deals **`3 DMG`** to the attacker whenever **GM or Call Girl** dodges a hostile hit. GM keeps unused Evasion stacks if Call Girl leaves early. |
| **`Evasion` (`status.evasion`)** | Stackable, non-decaying (`dodgesHostileHit: true`) | Dodges the next incoming hostile hit per stack (**`0 DMG`**, cancels follow-up `pull_to_row` on that dodged hit), consuming 1 stack. |

