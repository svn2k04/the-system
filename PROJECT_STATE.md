# PROJECT_STATE.md: THE SYSTEM

Last updated: end of Phase 2 (profile and Status Window).

## Legend
- IMPLEMENTED = code or setup exists.
- TESTED = the developer confirmed it works.
- PENDING = not done yet.

## Environment
- Windows laptop, VS Code, Node.js, npm (use npm.cmd and npx.cmd because PowerShell blocks npm.ps1).
- Vite 8.4.2, npm 11.21.3, React + TypeScript + ESLint.
- Project folder: Desktop\THE-SYSTEM (do NOT create another React project).
- Git 2.56.1 installed. Branch: main.
- Git email is a GitHub noreply address (never a real email).
- Run the dev server with: npm.cmd run dev (leave it running in its own terminal).
- Check compile with: npm.cmd run build

## Hosting plan
- GitHub account: svn2k04. Repository: the-system (Public, currently empty).
- Planned permanent address: https://svn2k04.github.io/the-system/
- The address must never change, because iPhone data is tied to it.
- STATUS: GitHub flagged the account (cannot authorize third party apps, so git push sign-in fails). 2FA enabled. Reinstatement ticket submitted and confirmed. Awaiting reply. No code has been pushed yet. All commits exist locally only.
- If GitHub refuses, a different free HTTPS host must be chosen ONCE, before real data is stored.

## Rules
- Free only. No paid APIs, no AI, no ads, no tracking.
- All personal data stays on the device. Never put private, medical, financial or photo data in source code.
- Medical restrictions override physical quests, streaks and penalties. Never assume medical clearance from a date.
- No XP deduction. Missed quests affect stats and unprotected streaks only.
- Two progression systems: Hunter Level and Physical Evolution. Top rank requires real physical capability, not XP alone.
- Recovery Mode and medical safety come BEFORE any physical quest engine.
- Basic export/import early, encrypted backup (AES-GCM, PBKDF2 or similar, random salt, unique IV) before serious use.
- Database must be versioned with migrations. Never edit Dexie version 1; add version 2 with an upgrade step.
- Developer Mode uses isolated test data and is hidden in production.
- Give the developer one small task at a time. Wait for confirmation.
- Always click the file in the Explorer and check the tab name before pasting (a paste once landed in the wrong file).
- No fake data or fake progress. New profiles start at 0 XP.

## Architecture (src/)
- main.tsx: loads fonts and index.css, renders App.
- App.tsx: loads profile; shows LOADING, SYSTEM ERROR, Awakening (first launch) or the shell with five tabs.
- screens/Awakening.tsx + .css: intro animation, hunter name entry (max 24 chars).
- screens/Status.tsx + .css: Hunter Level panel and Physical Evolution panel with XP bars.
- storage/db.ts: Dexie database 'the-system', version 1, table profile (id, hunterName, createdAt, hunterXp, physicalXp). Raw facts only.
- store/profileStore.ts: Zustand store (status loading/none/ready/error, load, createProfile).
- engine/progression.ts: PROVISIONAL rules. XP for level L = 100 x (L-1)^2, max level 100. Hunter rank E/D/C/B/A from level (10/25/40/60). No S rank yet (needs physical milestones). Physical rank is NOT defined yet.
- Packages: react, zustand, dexie, @fontsource/orbitron, @fontsource/rajdhani.

## Completed and tested by developer
- Vite dev server, Git, local repository (14 commits).
- Dark theme, Orbitron and Rajdhani fonts, bottom tab shell, animations.
- Awakening screen: first launch, name saved, profile persists after reload.
- Status Window shows two panels at Level 1, Rank E (hunter), 0 XP.
- npm run build passes with zustand and dexie installed.
- Hunter name in use: VENOM (entered through the app).

## Implemented, not yet tested
- XP bar fill animation (bars are empty at 0 XP; test later in Developer Mode).
- Levels above 1 and rank changes (engine implemented, never displayed with real XP).
- Error screen for storage failure.

## Pending
- Phase 0: push to GitHub (blocked by flag).
- Phase 2 leftovers: way to rename hunter; replace the LOADING flash with a plain black screen (polish).
- Phase 3: PWA and deployment (needs a host decision if GitHub stays blocked).
- Basic data export/import (early), then encrypted backup before serious use.
- Recovery Mode and medical safety (before any physical quest engine).
- Developer Mode with isolated test data.
- Quest engine, attributes, rank themes, and everything else in the roadmap.
- Define physical rank requirements and top-rank gate with the developer.

## Important decisions
- Plain CSS with variables, Zustand, Dexie.js, vite-plugin-pwa (check compatibility first), Web Crypto for backups.
- Keep dependencies minimal.
- Tabs use simple React state, no router for now.
- Status Window: two separate panels. Awakening: name plus short intro animation, no medical notice screen.