# PROJECT_STATE.md: THE SYSTEM

Last updated: after health system and backup v2 (Phase 3A).

## Legend
- IMPLEMENTED = code or setup exists.
- TESTED = the developer confirmed it works.
- PENDING = not done yet.

## Environment
- Windows laptop, VS Code, Node.js, npm (use npm.cmd and npx.cmd because PowerShell blocks npm.ps1).
- Vite 8.4.2, npm 11.21.3, React + TypeScript + ESLint.
- Project folder: Desktop\THE-SYSTEM (do NOT create another React project).
- Git 2.56.1 installed. Branch: main. Git email is a GitHub noreply address.
- Dev server: npm.cmd run dev (leave it running in its own terminal).
- Compile check: npm.cmd run build (run in a second terminal).

## Hosting plan
- GitHub account: svn2k04. Repository: the-system (Public, currently empty).
- Planned permanent address: https://svn2k04.github.io/the-system/
- The address must never change, because iPhone data is tied to it.
- STATUS: GitHub flagged the account (git push sign-in fails). 2FA enabled. Reinstatement ticket submitted and confirmed. No reply yet. Nothing pushed. All commits are local only.
- PLAN: finish local work first (Developer Mode). If GitHub has not replied by then, choose another free host ONCE (Cloudflare Pages direct upload or Netlify drag-and-drop), after checking their current terms. No real data is stored until the address is final.

## Rules
- Free only. No paid APIs, no AI, no ads, no tracking.
- All personal data stays on the device. Never put private, medical, financial or photo data in source code.
- Never use copyrighted Solo Leveling artwork. The hunter figure is an ORIGINAL SVG silhouette that evolves with rank.
- Medical restrictions override physical quests, streaks and penalties. Never assume medical clearance from a date.
- SAFETY RULE FOR THE QUEST ENGINE: treat anything other than a successfully loaded health state (healthStore status 'ready') as "generate no physical quests".
- No XP deduction. Missed quests affect stats and unprotected streaks only.
- Two progression systems: Hunter Level and Physical Evolution. Top rank requires real physical capability, not XP alone.
- Encrypted backup (AES-GCM, PBKDF2 or similar, random salt, unique IV) before serious use.
- Database changes use new Dexie versions with upgrade steps. Never edit an old version.
- Developer Mode uses isolated test data and is hidden in production.
- One small task at a time. Wait for confirmation.
- Always click the file in the Explorer and check the tab name before pasting. After pasting a long file, press Ctrl+End and check the last line (a long paste was once cut off).
- No fake data or fake progress. New profiles start at 0 XP.

## Architecture (src/)
- main.tsx: loads fonts and index.css, renders App.
- App.tsx: loads profile and health at startup; shows LOADING, SYSTEM ERROR, Awakening (first launch) or the shell with five tabs (STATUS, QUESTS, TRAIN, MIND, MORE). MORE shows HealthPanel then DataPanel.
- screens/Awakening, Status, HealthPanel, DataPanel (each .tsx + .css).
- storage/db.ts: Dexie database 'the-system'. Version 1: profile. Version 2: profile + health.
  - profile: id, hunterName, createdAt, hunterXp, physicalXp (raw facts only).
  - health: id, state ('normal' | 'restricted' | 'recovery'), changedAt.
- storage/backup.ts: backup format 'the-system-backup', VERSION 2 (includes health). Version 1 files are accepted and leave health unchanged. Validates everything before writing.
- store/profileStore.ts, store/healthStore.ts: Zustand stores (status loading/ready/error).
- engine/progression.ts: PROVISIONAL. XP for level L = 100 x (L-1)^2, max level 100. Hunter rank E/D/C/B/A from level (10/25/40/60). No S rank yet. Physical rank NOT defined.
- Packages: react, zustand, dexie, @fontsource/orbitron, @fontsource/rajdhani.

## Health system (decisions)
- Three states chosen only by the user: Normal, Restricted (limited activity), Recovery (rest only).
- While Restricted or Recovery: physical quests paused, streaks and penalties frozen, mental and study quests lightened. No XP loss.
- Changing state needs a confirmation. Choosing Normal shows a warning that the app cannot verify medical clearance.
- No date or timer ever changes the state. App gives no medical advice.

## Completed and tested by developer
- Dev server, Git, local repository (22 commits before this file update).
- Dark theme, fonts, bottom tab shell, animations.
- Awakening screen, profile saved, persists after reload. Hunter name in use: VENOM.
- Status Window: two panels at Level 1, Rank E (hunter), 0 XP.
- Data panel: export, import with validation, confirm and cancel, bad file rejected.
- Database migration from version 1 to 2 kept the profile.
- Health panel: three states, confirmation, persistence across reload.
- Backup version 2 includes health; import warns when health would change.

## Implemented, not yet tested
- XP bar fill animation (bars are empty at 0 XP).
- Levels above 1 and rank changes (engine exists, never shown with real XP).
- Error screens for storage failure.
- Importing an old version 1 backup file (health left unchanged).

## Pending
- Phase 0: push to GitHub (blocked by flag).
- NEXT: Developer Mode with isolated test data (preview ranks, XP bar, rank-up, silhouette).
- Rank colour themes and the original SVG silhouette (previewed through Developer Mode).
- Phase 3: PWA and deployment (host decision).
- Encrypted backup before serious use.
- Rename hunter; plain black screen instead of LOADING flash.
- Quest engine (must obey the health safety rule), attributes, and the rest of the roadmap.
- Define physical rank requirements and the top-rank gate with the developer.