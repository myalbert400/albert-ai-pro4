# RC84 Release Notes

## Preferences: Dark/Light and Amharic/English
- Added a persistent Dark/Light theme toggle shared by the authenticated portal and AI assistant.
- Added persistent Amharic/English language preference controls to the portal sign-in and dashboard.
- Reused the assistant's existing Amharic/English UI dictionary and made its language choice persist across visits.
- Added light-theme contrast overrides for portal cards, navigation, forms, tables, and controls.
- Added `public/preferences.js` as the shared preference controller.
- Added explicit allowlisted routes for the browser assets (`theme.css`, `preferences.js`, `notify.js`, `extras.js`, and approved images/manifest); avoids exposing the whole project directory.
- Added focused regression tests for theme persistence, language persistence, portal controls, and light-theme surfaces.

## Validation
- `node --check server.js`: passed.
- `node --check public/preferences.js`: passed.
- `node scripts/check-portal.js`: passed.
- Focused preferences and workspace UI tests: 11/11 passed.
- `npm run check`: passed, including portal inline JavaScript syntax check.
- Full dependency-backed and live browser/API validation has not been performed in this environment.

Payment integration (Chapa/Telebirr) remains intentionally paused.
