# PROJECT_STATE.md: THE SYSTEM

Last updated: Phase 0 in progress.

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

## Hosting plan
- GitHub account: svn2k04. Repository: the-system (Public).
- Planned permanent address: https://svn2k04.github.io/the-system/
- The address must never change, because iPhone data is tied to it.
- STATUS: GitHub flagged the account. 2FA enabled. Support ticket (reinstatement request) submitted and confirmed. Awaiting reply. No code has been pushed to GitHub yet.
- If GitHub refuses, a different free HTTPS host must be chosen ONCE, before real data is stored.

## Rules
- Free only. No paid APIs, no AI, no ads, no tracking.
- All personal data stays on the device. Never put private, medical, financial or photo data in source code.
- Medical restrictions override physical quests, streaks and penalties. Never assume medical clearance from a date.
- No XP deduction. Missed quests affect stats and unprotected streaks only.
- Two progression systems: Hunter Level and Physical Evolution. Top rank requires real physical capability.
- Recovery Mode and medical safety come BEFORE any physical quest engine.
- Basic export/import early, encrypted backup (AES-GCM, PBKDF2 or similar, random salt, unique IV) before serious use.
- Database must be versioned with migrations.
- Developer Mode uses isolated test data and is hidden in production.
- Give the developer one small task at a time. Wait for confirmation.

## Completed and tested by developer
- Vite dev server runs and shows the page in Chrome.
- Git installed and configured.
- Git repository created. Two commits made:
  1. Initial Vite React TypeScript starter
  2. Replace Vite demo with blank placeholder
- GitHub account and empty repository created.
- Placeholder screen (THE SYSTEM / Initializing...) displays correctly.

## Implemented, not yet tested
- Nothing.

## Pending
- Phase 0: push to GitHub (blocked by flag), publish this file.
- Phase 1: system shell (dark theme, fonts, navigation).
- Phase 2: player profile and Status Window.
- Phase 3: PWA and deployment.
- Phase 4 onward: see roadmap. Recovery Mode comes before physical quests.

## Important decisions
- Plain CSS with variables, Zustand, Dexie.js, vite-plugin-pwa (check compatibility first), Web Crypto for backups.
- Keep dependencies minimal.