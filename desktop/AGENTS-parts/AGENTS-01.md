<!-- Desktop guidance, part 1 of 2. Paths in prose are relative to desktop/. -->

# desktop/AGENTS.md — Electron staff console

Electron 44 (main process = CommonJS `.cjs`) + Vite 6 + React 19 + TypeScript 5.7 renderer + socket.io-client. `npm run dist` builds `release/LeoVitalHealthLink-Setup-<version>.exe` and `release/win-unpacked/LeoVital HealthLink.exe`. The Windows x64 NSIS wizard lets users choose a destination. Keep the package name and app ID stable so existing installations can upgrade and Electron can find their offline data. Treat `release/` and `dist/` as generated output.

## Process model — electron/main.cjs

- **Dev** (`npm run dev`) starts Vite and then Electron. Generate `../server/certs/cert.pem` and `key.pem` before launching. Vite serves HTTP when these files are absent, while Electron loads the HTTPS `VITE_URL` from `electron/config.cjs`. Development startup clears the session's HTTP cache before loading Vite to avoid empty cached module responses; keep storage, cookies and offline data intact. The dev window can show after page load if first-paint readiness has not fired.
- **Packaged**: main loads `dist/index.html` over `file://`. This is why `vite.config.mts` sets `base: './'` — keep it or asset URLs break inside the exe.
- **Graphics**: main removes GPU-disable switches before the app is ready and logs changes to unavailable GPU compositing. Keep Chromium's native driver checks and software fallback.
- `app-config.json` (`apiBaseUrl`) is read by main at runtime **and** imported by the renderer at build time — see the gotcha below.
- `certificate-error` policy (security-critical, do not loosen): dev builds tolerate the self-signed cert for local-API and Vite URLs; packaged builds only when `apiBaseUrl` is a loopback host **and** the failing URL is same-origin with it (`isSameOrigin` also blocks userinfo tricks). Any other certificate error stands.
- `npm run dist:demo` builds the Tailscale installer and uses `installer/trust-demo-ca.nsh` to trust the bundled public CA for the installing Windows user. The standard installer has no CA import hook. See the [demo build instructions](../README.md#tailscale-demo-installer).
- `preload.cjs` exposes a minimal `contextBridge` surface (`window.electronAPI`) — extend it deliberately; keep `nodeIntegration: false` / `contextIsolation: true` (current settings).
- **Title bar** (Windows 11 22H2+, build 22621+): the native caption is hidden, `backgroundMaterial: 'acrylic'` makes the window translucent over the blurred desktop (system light/dark tint), and `src/app/TitleBar.tsx` draws the title strip over a transparent `titleBarOverlay` (Windows still draws min/max/close). Older Windows/modern non-Windows keeps the native caption and `--titlebar-h` stays `0`. `WINDOW_TITLE` / `TITLEBAR_HEIGHT` / `CUSTOM_TITLE_BAR` live in `electron/config.cjs`; the renderer gets them through the synchronous `window-chrome` IPC because sandboxed preloads cannot require local modules. Keep the 34px in `config.cjs` and the `--titlebar-h` CSS value in sync.
- **Windows icon:** Electron Builder embeds `src/assets/valetudo_icon.ico` in the executable and bundles a copy in resources for the running window. Packaged taskbar relaunch entries and installer-created shortcuts both read the executable's embedded icon. Keep the installed app's `WINDOWS_APP_ID` aligned with the builder `appId`. Development windows read the ICO from source, use a separate ID and relaunch with the project path. See the [desktop README](../README.md) for taskbar pin troubleshooting.
- `electron-updater` checks a generic `http://localhost:8080/` feed (campus-LAN update server) — intentional, not a bug.

## #1 gotcha — the API URL is baked at build time

`src/config/api.ts` does `import appConfig from '../../app-config.json'`; Vite inlines `apiBaseUrl` into the renderer bundle. Consequence: **editing `app-config.json` inside a packaged exe does not change where renderer fetches/sockets go** (it only affects main-process loopback checks). To retarget a packaged app: edit `app-config.json` → `npm run dist`. Dev mode picks the file up on restart.

## Renderer and Electron ownership

| Area | Location |
|---|---|
| Renderer entry, shell, login and navigation | `src/main.tsx`, `src/app/` |
| Admin accounts, audit, analytics grants, Database Studio and server policy | `src/features/admin/` |
| Doctor/Dentist encounters, patient history and odontogram | `src/features/consultations/` |
| Nurse triage and expected arrivals | `src/features/nurse/` |
| QR intake and booking badge | `src/features/appointments/` |
| Prescriptions, interactions and signatures | `src/features/documents/` |
| Pharmacy, analytics and emergency workflows | `src/features/inventory/`, `src/features/analytics/`, `src/features/emergency/` |
| Reusable controls, theme, assets and ordered CSS entry | `src/shared/ui/`, `src/theme/`, `src/assets/`, `src/index.css` |
| Connectivity, realtime and offline replay | `src/platform/` |
| Electron lifecycle, window, certificate policy, offline database and IPC | `electron/` |

The shell owns session state and one authenticated Socket.IO connection per window. Feature controllers own API requests, drafts, and subscriptions. Presentation components accept data and callbacks. Server RBAC and privacy checks remain authoritative. QR intake imports the shared validator from `server/src/appointments/vitals.js`. Preload exposes the existing `window.electronAPI` surface with its types in `src/electron.d.ts`.

The incident-report listener stays in the shell across role switches. Doctor and Dentist share one console instance when switching directly between those roles.

- **Admin.** Keep incident navigation gated by `INCIDENT_RECORDS_VIEW`, Database Studio by `DATABASE_MANAGE`, and server policy by the Super Admin check. Gate Terminal navigation on `TERMINAL_VIEW` or Super Admin access. Restart Server requires Super Admin access. Account creation saves optional sex, date of birth and emergency contact details for Student, Faculty and Non-Teaching accounts. Super Admins and account managers with `RESPONDERS_MANAGE` use the shared responder card in Add and Edit Account. The card shows automatic Emergency Responder assignment or a switch for Doctor, Dentist and Nurse. System health shows per-process worker telemetry, the oldest pending PDF, and live connected users with sign-in time and connection uptime. Audit filters use the viewer’s current role list when the server provides it. Staff analytics overrides have their own save action in the account editor.
- **Consultations and documents.** The consultation roster, patient directory, document panel, and immunization and preview dialogs live beside DoctorConsole. The console owns draft and request lifetimes. Past EMR history and the archive timeline use the same paginated history hook and SQLite fallback. The active attachment strip requests metadata first. Keep issuer history, signature enrollment, and PDF actions wired through the existing controller callbacks.
- Archived consultation documents use `ConsultationDocuments.tsx` and the shared prescription/clearance history content. Load only the visible document type, cancel stale reads, and match `appointment_id`; show older unlinked documents separately. Completed visits never mount issuance editors.
- **Nurse and emergency.** `src/features/emergency/SosBand.tsx` renders active SOS cards for the clinic consoles, Dispatch, Alert history and Incident reports. Each caller owns its alert feed and status updates. Keep live station counts and the Nurse closure confirmation. The session-scoped access/report providers share permissions, pending counts and the report queue. Staff sidebar History/Reports use paged reads. `IncidentReportModal` hosts `ReportEditor`; private autosaves, conflicts and Save and return live in `useReportDraft`. Mobile is read-only. [Responder records](../../server/docs/workflows/RESPONDER-RECORDS.md).
- **Analytics.** Keep one scoped snapshot for all tabs. Focus refresh clears revoked data. Report authorization is rechecked before building the print portal.

