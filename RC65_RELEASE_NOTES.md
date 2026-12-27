# Albert AI Pro 4.0.0-rc.65

- Continued from the supplied RC63 archive and preserved the existing Windows setup scripts and Inno Setup definition.
- Confirmed JSZip is declared as a direct runtime dependency in package.json and package-lock.json.
- Retained CSV formula-injection neutralization on the CSV export path and its focused regression tests.
- Updated package and lockfile version to 4.0.0-rc.65.

## Verification limits
A clean `npm ci` attempt exceeded the available execution window. Consequently dependency-backed core, smoke, and PowerPoint suites were not run in this build. Node.js syntax checks and the three dependency-free CSV safety tests passed. The Inno Setup compiler and Windows runtime are unavailable here; no compiled `.exe` is included.
