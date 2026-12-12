# PROJECT_STATE.md: THE SYSTEM

Last updated: after backup version 3 (body data and plans).

## Legend
- IMPLEMENTED = code exists.
- TESTED = the developer confirmed it works.
- PENDING = not done yet.

## Environment
- Windows laptop, VS Code, Node.js, npm (use npm.cmd and npx.cmd because PowerShell blocks npm.ps1).
- Vite 8.4.2, npm 11.21.3, React + TypeScript + ESLint.
- Project folder: Desktop\THE-SYSTEM (do NOT create another React project).
- Git 2.56.1. Branch main. Git email is a GitHub noreply address.
- Dev server: npm.cmd run dev (leave it running in its own terminal). Compile check: npm.cmd run build.
- Claude Code (Pro plan) is installed in VS Code. Keep it on Manual or Plan mode. It reads CLAUDE.md. It must not run git, install packages or edit outside the files named in each task.

## Hosting
- GitHub account svn2k04, repository the-system (public, still empty). The account is flagged (git push sign-in fails). 2FA is on. A reinstatement ticket was submitted and confirmed. No reply. Nothing has been pushed. All commits are local only.
- DECISION: do not wait for GitHub. Use Cloudflare Pages with Direct Upload (build locally, upload the dist folder, no GitHub needed). Free plan, pages.dev address. Re-check Cloudflare's terms when deploying.
- The address is permanent because iPhone data is tied to it. Choose the project name carefully, once, before storing real data.

## Rules
- Free only. No paid APIs, no AI, no ads, no tracking.
- All personal data stays on the device. Never put private, medical, financial, photo or personal data (including names) in source code or in this file. The repository will be public.
- No copyrighted Solo Leveling artwork. The hunter figure is an ORIGINAL SVG silhouette that evolves with rank (to build later, previewed through Developer Mode).
- Medical restrictions override physical quests, streaks and penalties. Never assume medical clearance from a date.
- SAFETY RULE: anything that generates or logs physical work must treat anything other than a successfully loaded health state ('ready') AND state 'normal' as "no physical quests". Editing a plan is allowed in every health state.
- No XP deduction. Missed quests affect stats and unprotected streaks only.
- Encrypted backup (AES-GCM, PBKDF2 or similar, random salt, unique IV) before serious use.
- Database changes: add a new Dexie version that repeats every table. Never edit an old version.
- Developer Mode uses isolated test data and is hidden in production (import.meta.env.DEV).
- No fake data. New profiles start at 0 XP.
- One small task at a time. Check the tab name before pasting. After a long paste press Ctrl+End and check the last line.
- Test backup files contain personal data: save them in Downloads, never in the project, and delete them afterwards.

## Architecture (src/)
- App.tsx: loads profile, health and body; shows LOADING, SYSTEM ERROR, Awakening or the shell with tabs STATUS, QUESTS, TRAIN, MIND, MORE. MORE shows DevPanel (dev only), BodyPanel, HealthPanel, DataPanel.
- screens/: Awakening, Status, BodyPanel, HealthPanel, DataPanel (each with CSS).
- dev/DevPanel: XP and level simulator with no database (dev server only).
- storage/db.ts: Dexie database 'the-system', version 4. Tables: profile, health, body, plans (version 1 profile; 2 adds health; 3 adds body; 4 adds plans).
- storage/backup.ts: backup format 'the-system-backup', VERSION 3 (profile, health, body, plans). Version 1 and 2 files import and leave missing tables untouched. Whole file validated before any write.
- storage/planRules.ts: plan days, DAY_GROUPS, max 30 exercises per day, checks.
- store/: profileStore, healthStore, bodyStore (height 100-250 cm, weight 30-300 kg), planStore (edits queue, refuses if not loaded).
- engine/progression.ts: PROVISIONAL. XP for level L = 100 x (L-1)^2, max 100. Hunter rank E/D/C/B/A from level (10/25/40/60).
- data/: exercise library, 278 exercises across chest, biceps, triceps, shoulders, back, legs, forearms, abs, cardio. Kinds: weighted, bodyweight, timed, cardio. index.ts exports ALL_EXERCISES, EXERCISES_BY_ID, getExercisesByGroup and checks duplicate ids (throws in dev, logs in production).
- Packages: react, zustand, dexie, @fontsource/orbitron, @fontsource/rajdhani.

## Design decisions
- Health states chosen only by the user: Normal, Restricted, Recovery. Restricted and Recovery pause physical quests and freeze streaks and penalties; mental and study quests are lightened.
- Hunter ladder (to build): E, D, C, B, A, S, then NATIONAL and MONARCH (generic names kept in one list). Level cap to rise to 200. Thresholds provisional.
- Rank = the lower of the level-based rank and the physical-gate rank. XP alone never reaches the top. Physical gates apply from Rank E.
- Physical strength is judged against bodyweight on the day, male reference standards, using Epley 1RM = weight x (1 + reps/30) with a rep cap. Bench ratios (x bodyweight, approximate): Beginner 0.67, Novice 0.92, Intermediate 1.23, Advanced 1.58, Elite 1.96. Squat intermediate about 1.6, deadlift about 1.9. Other lifts: find reliable sources and show the developer first. Never invent standards.
- Every exercise has its own level and gives a small, capped contribution to the overall physical rank, with diminishing returns per muscle group. Label each: published standard, estimated from a related lift, or personal progress (own improvement, lower cap).
- Training plan: six muscle days in any order (chest, biceps, triceps, shoulders, back, legs). Forearms, abs and 30 minutes of cardio are done daily on gym days. The user builds plans from the library, can add, remove and swap exercises, and everything is tracked. Minimal typing.
- Start weak bodyweight moves low; levels rise as the user improves.

## Tested by the developer
- Dev server, Git, local repository, dark theme, fonts, tab shell, animations.
- Awakening, profile persistence, Status Window at Level 1.
- Health panel: three states, confirmation, persistence.
- Body panel: save, range checks, persistence.
- Database migrations 1 to 2 to 3 to 4 keep existing data.
- Developer Mode XP simulator and rank boundaries.
- Exercise library loads (278) and the duplicate-id alarm fires.
- Plan store: add, remove, swap, group and duplicate rules, unknown ids, 30 limit, refusal when not loaded, persistence after reload.
- Backup version 3: export, round trip, old version 2 file leaves body and plans untouched, seven bad files rejected, unknown exercise ids kept, bad file through the screen changes nothing.

## Implemented, not tested
- Error screens for storage failure; planStore error path when the database cannot be read.
- A database failure partway through an import (Dexie should cancel the transaction).
- XP bar fill animation and levels above 1 in the real Status screen.

## Pending
- GitHub push (blocked). Cloudflare Pages deployment, PWA install and offline (Phase 3).
- NEXT: plan builder screen (browse by muscle group and kind, add, swap, remove), then set logging with steppers (weighted: weight and reps; bodyweight: reps and optional weight; timed: seconds; cardio: minutes), then the strength-level engine, one verified exercise at a time.
- Encrypted backup.
- Rank ladder to NATIONAL and MONARCH, level cap 200, rank colour themes, the original SVG silhouette, rank-up effects.
- Physical rank gates and milestones; define the top-rank gate with the developer.
- Quest engine (daily, weekly, monthly, emergency, hidden, boss), achievements and titles, adaptive difficulty, sleep, study, finance, analytics, optional private photos.
- Rename hunter; plain black screen instead of the LOADING flash.