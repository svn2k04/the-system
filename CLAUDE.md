# CLAUDE.md: instructions for THE SYSTEM

THE SYSTEM is a personal-development RPG (dark, futuristic, Solo Leveling-inspired look) built as a mobile-first offline PWA for one user on an iPhone. Read PROJECT_STATE.md first for architecture and status.

## The developer
- Complete beginner. Explain everything simply, one small task at a time, and say how to test each change.
- Windows laptop, VS Code, PowerShell. PowerShell blocks npm.ps1: ALWAYS use npm.cmd and npx.cmd, never npm or npx.
- Do not claim something works unless it was run. Clearly separate: implemented, tested by the developer, pending.
- Never create a second React project. Continue the existing Vite + React + TypeScript project.

## Working method
- Plan first: show the plan and wait for approval before editing.
- Manual approval of every edit. Only edit the files named in the task.
- No new packages without the developer's approval. No git commands unless the developer explicitly asks.

## Hard rules
- Everything free. No paid APIs or services, no ads, no analytics or trackers. Nothing may ever cost money to build or run.
  - No AI features in v1 or v2. Any AI in v3 is only allowed if it costs nothing to run (no paid service, no per-use fees, works within the free-only rule). It needs an explicit rule review with the developer before any work starts.
- All personal data stays on the device (IndexedDB via Dexie). Never hardcode private, medical, financial or personal data, photos, names or emails in source code. The repository is public.
- No copyrighted artwork or lore text. The hunter figure is an original SVG silhouette.
- No fake data or fake progress. New profiles start at 0 XP.
- Keep dependencies minimal and check compatibility before installing.
- Database changes: NEVER edit an existing Dexie version. A new version repeats every table and adds an upgrade step. Existing user data must survive.
- Backups must cover every table. Validate a backup fully before writing anything.
  - A change to the backup format needs a backup version bump, and files from all older versions must still import.
  - Encrypted backup (AES-GCM, PBKDF2 or similar, random salt, unique IV) is required before serious use.
- Developer Mode must use isolated test data, never touch real data, and be hidden in production (import.meta.env.DEV).
- No XP is ever deducted. Missed quests affect stats and unprotected streaks only.

## Layout hard rule (iPhone dock)
- No transform, filter, will-change, perspective, contain or clip-path on .tab-bar or ANY ancestor of it (html, body, #root, .shell).
  - Any of these makes the fixed dock stick to the page instead of the screen.
- Centre the dock with left/right plus margin-inline: auto, never with transform.

## Health safety (critical)
- Health state (normal, restricted, recovery) is chosen only by the user. Never change it by date or timer. Never assume the user is medically cleared.
- Restricted and Recovery override everything: physical quests paused, streaks and penalties frozen, mental and study quests lightened. Nothing is punished.
- Any code that generates or logs physical work must treat anything other than a successfully loaded health state (healthStore status 'ready') AND state 'normal' as "no physical quests".
- The app gives no medical advice.

## Progression design
- Two systems: Hunter Level (overall) and Physical Evolution. Level and rank are calculated from raw XP, never stored.
- Hunter ladder E, D, C, B, A, S, then two higher tiers named NATIONAL and MONARCH. Tier names live in one list so they are easy to rename. Level cap to be raised from 100 to 200. Thresholds are provisional.
- Rank = the lower of the level-based rank and the physical-gate rank. XP alone must never reach the top ranks. Physical gates apply from Rank E.
- Physical milestones come from real strength relative to bodyweight (reference strength standards chosen by the developer). Use the Epley estimate: 1RM = weight x (1 + reps/30), with a cap on reps. Compare 1RM / bodyweight (bodyweight on the day) with thresholds.
- Bench press ratios (x bodyweight, approximate, derived from a published model): Beginner 0.67, Novice 0.92, Intermediate 1.23, Advanced 1.58, Elite 1.96. Squat intermediate about 1.6, deadlift about 1.9. Other lifts: find reliable sources and show them to the developer before use. Never invent standards.
- Every exercise has its own level and gives a small, capped contribution to the overall physical rank, with diminishing returns per muscle group. Label how each is scored: published standard, estimated from a related lift, or personal progress (own improvement, lower cap).
- Workout split: six muscle days in any order (chest, biceps, triceps, shoulders, back, legs). Forearms, abs and 30 minutes of cardio are done daily on gym days. The user builds a plan from a large exercise library (bodyweight and weighted), can add, remove and swap exercises, and everything is tracked. Start with minimal typing: buttons, steppers, selectable cards.

## Current status
- See PROJECT_STATE.md for current status, tested items and roadmap.

## Commands
- Dev server: npm.cmd run dev (long-running, own terminal), then http://localhost:5173/the-system/
- Compile check: npm.cmd run build. Lint: npx.cmd eslint .
- Production preview: npm.cmd run build, then npm.cmd run preview, then http://localhost:4173/the-system/
- Run the build and lint before every commit. The developer commits after each working step with a clear message.
