# Valetudo HealthLink desktop console

Electron staff console built with React, TypeScript, and Vite. Module-specific architecture and security guidance lives in [AGENTS.md](./AGENTS.md); repository-wide setup is in the root [AGENTS.md](../AGENTS.md).

## Development

```powershell
npm install
npm run dev
```

The desktop renderer connects to the API configured by `app-config.json`. Vite bakes that API URL into the renderer at build time; changing the URL for a packaged app requires rebuilding it.

The **Development accounts** shortcuts fill the email and shared `Password123!` from `seedData.sql`. If you configured a different fixture password, replace the filled value before signing in. [Local fixture setup](../README.md#synthetic-clinic-data)

Development startup refreshes Electron's HTTP cache before loading Vite, preventing stale cached modules from producing a blank window. Saved sessions, preferences and offline records are preserved. If an already running development window is blank, open DevTools with F12, select **Network → Disable cache**, and reload with **Ctrl+Shift+R** while DevTools is focused. Restart the desktop process to use the startup recovery after updating the code.

## Build and package

```powershell
npm run build
npm run dist
```

`npm run build` checks both TypeScript projects before building the renderer. `npm run dist` creates `release/LeoVitalHealthLink-Setup-<version>.exe` and `release/win-unpacked/LeoVital HealthLink.exe`. Run the setup wizard and choose a destination folder before clicking **Install**. Do not edit or commit generated `dist/` or `release/` output.

The Windows executable embeds the LeoVital icon from `src/assets/valetudo_icon.ico`. Packaged taskbar pins and the installer-created Start Menu shortcut use that icon. Old development shortcuts with the release application ID can make Windows show the Electron icon for the console. Development now uses its own ID. If a stale pin still shows Electron, unpin it and pin **LeoVital HealthLink** from the Start Menu.

### Tailscale demo installer

Set `apiBaseUrl` in `app-config.json` to the Tailscale HTTPS origin, such as `https://100.82.14.107:5000`. Generate the matching server certificate with `..\mobile\run-android-cert.bat` and restart the API if it is already running. The build checks that `../server/certs/cert.pem` covers the configured IP and is signed by `../server/certs/android-dev-ca.pem`.

```powershell
npm run dist:demo
```

Run `release/tailscale-demo/LeoVitalHealthLink-TailscaleDemo-Setup-<version>.exe` as the Windows user who will run the app. Setup imports the bundled public CA into that user's **Trusted Root Certification Authorities** store. Accept the Windows trust prompt if it appears. On an import failure, setup displays a warning. The standard `npm run dist` produces the general installer without a CA import.

## Verification

```powershell
npm test
# Check clinic layouts and admin workspace scrolling
npm run build
npm run test:layout
npm run test:smoke
# To test a different unpacked Windows build
npm run test:smoke -- 'release/alternate/win-unpacked/LeoVital HealthLink.exe'
# Verify only offline migration and replay on that packaged build
npm run test:smoke -- 'release/alternate/win-unpacked/LeoVital HealthLink.exe' --offline-only
```

Packaged smoke tests use synthetic data and an isolated profile to check preload, assets, SQLite replay, encounters, roles, profiles and permissions. They report startup timings and heap snapshots. Use Node.js with native WebSocket and SQLite support.

The Console and layout check use Chromium's hardware acceleration when the workstation supports it. The Console removes the GPU, GPU compositing, and GPU rasterization disable flags at startup. Chromium can still fall back to software when the hardware or driver is unavailable. The Console logs when Chromium reports that hardware compositing is unavailable.

## Desktop interaction

In the nurse console, use **Expected** to review today's bookings and **Triage** to check in patients or register walk-ins.

The dedicated responder console shows when each SOS was reported in Philippine time (PHT).

Doctor/Dentist sections use a [compact, contained layout](docs/COMPACT-CLINIC.md). See [consultation documents](docs/CONSULTATION-DOCUMENTS.md) for prescribing, read-only History, and EMR workflows.

In **Nurse Console → Inventory → Formulary master**, type in **Generic active ingredient** to filter the clinic's list. Select a result with the mouse or use the arrow keys and Enter. If the ingredient is missing, choose **Add new ingredient**, enter its generic name, and review and confirm it. The console selects the saved ingredient and keeps the rest of the medicine draft. If the ingredient is already listed, choose **Use existing ingredient**. Similar spellings appear for review before a distinct ingredient is added.

A registered medicine blocks new entries with the same brand, dosage form, and strength. Matching ignores capitalization, extra spaces between words, and spacing around strength units and slashes. If the generic ingredient, dosage form, and strength match and the brand spelling is similar, **Confirm Formulary Entry** shows the full draft and a red note listing the existing matches. Choose **Edit entry** or **Confirm different brand**. The review catches up to two letter edits when both names have at least eight letters, or one edit for shorter names. Swapping two adjacent letters counts as one edit. The same spelling check applies when adding generic ingredients.

Choose **Sign out** in the sidebar and confirm to end your session.

Super Admins can grant **Use server Terminal** when creating or editing a Limited Admin. The grant enables server events and built-in diagnostics. Restart Server is available to Super Admins.

In **Admin Console → Server Policy**, Super Admins can set when appointment reminders are sent and send a sample **Confirmation**, **Reminder**, or **Cancellation** email to an address they enter. **Accepted by SMTP** means the mail server accepted the message for delivery. The `npm run test:layout -- --admin-only` command checks the reminder preview and test email panel with synthetic fixtures. [Server Policy guide](../server/src/config/SERVER-POLICY.md#appointment-reminders)

Student, Faculty and Non-Teaching account creation includes optional sex, date of birth and emergency contact details.

The account editor separates the responder and immunization panels with a 20px gap. **Password admin override** shows requirements as you type and enables **Force reset** only when all checks pass. Use **Show / Hide** beside the field to check your entry; a Caps Lock warning appears while typing with Caps Lock enabled. Reopening an account hides the password again. Temporary passwords require at least 8 characters and either 12 characters total or at least three character types (uppercase, lowercase, numbers, symbols); common passwords are rejected. Leading and trailing spaces are removed before checking and submitting. The checklist uses the API's password policy.

Database Studio, account lists, Privacy & audit, and Incident Records keep their controls visible at desktop window sizes. Scroll within a table, the System tables list, or the incident list to see more records. Database Studio's pagination stays below the table.

Administrators can review **Incident Records** and its PDFs without a responder appointment. The list and **Incident Summary** display the saved narratives and treatment notes. Super Admins have archive access; Limited Admins need `INCIDENT_RECORDS_VIEW`. Live alerts, operational history, responder report workflows and emergency actions still require the applicable responder qualification.

In **Incident Records → Export spreadsheets**, select a date, month, year, or custom range. The dialog starts on the current campus month and previews the count across the archive. Dates refer to the report's resolution time in Asia/Manila and custom ranges include both dates. Excel and CSV contain incident and SOS references, resolution time, response time, and PDF archive status. Excel includes a Summary sheet with counts and average recorded response time. Patient details stay in the individual reports. Use **Privacy & audit → SHA-256 mutation ledger → EXPORT** to review the actor, period, format, and row count.

Use **Incident Records → Download PDFs** with the same period filters to download the official reports together. The ZIP contains one PDF per matching report, named by report number. If a matching PDF is unavailable, the dialog keeps the selected period so you can retry. Bulk downloads also appear in the PHI access log for each included report.

Use **Incident Records → Export All** to apply one period to both features. Select **Download All as ZIP** to get `incident-records.xlsx`, `incident-records.csv`, and the `PDFs` folder for the same matching reports.

Users & roles uses compact role/status dropdowns alongside the Qualified responders filter and sorting control to leave more room for accounts. Active and Archived accounts share smaller search controls and wider, horizontally scrollable table columns. Expand **About account permissions** below the active list for the permissions explanation.

On Active accounts, the green total and the active/suspended counts update as search and filters narrow the list.

On Archived accounts, filter by role and archive date, then sort by user ID, name, or archive date. The count shows how many accounts match your search and filters.

Under **Archived**, select **Choose dates** to pick a range. Both selected dates are included. Fill either date on its own to search from that date onward or up to that date.

The Admin Terminal focuses its command prompt as soon as the tab opens. Press Enter to run a command and keep typing in the prompt. New output stays in view while the terminal is following the latest line. Requests time out without locking the prompt.

Hover over an analytics line graph to highlight the nearest reporting day and see its count. Use **View data** to read the same values with the keyboard. Expanded tables scroll within the workspace.

In **Health analytics**, choose **Export**, then select a category. **Custom date range** includes both the start and end dates on the clinic calendar. You can also choose a single day, month, or year, or use the default reporting periods. Choose **Download Excel** or **Download PDF** to save the report. Headcount, health-risk profiles, and stock figures show current values. **Print dashboard** prints the dashboard snapshot.

Use the sidebar and keyboard to navigate. See [keyboard and dialog behavior](docs/COMPACT-CLINIC.md#keyboard-and-dialogs) for tab activation, focus and draft handling.

Dropdown menus throughout Desktop use rounded corners and theme-matched option highlights, including filters, role switching and form selectors. They keep native keyboard selection, Escape to dismiss, and scrolling for long option lists. Older preview browsers without customizable-select support use their platform menu.

Controls lift or press by 1 px, with 90 ms press feedback and a 140 ms release. Tabs enter in 220 ms and slide 4 px in the direction of selection. Main sidebar views slide 8 px and fade in over 240 ms. Later destinations enter from the right and earlier ones from the left. Switching roles uses a fade. SOS messages and analytics access changes appear immediately. Windows reduced-motion settings and print disable these effects.

The packaged smoke suite exercises native keyboard input, review draft retention, pending and failed saves, analytics revocation, reduced motion, and narrow dialog layout.

The sign-in screen loads first. The renderer starts loading a single shared staff console bundle during idle time after rendering sign-in. If staff sign in while that bundle is still loading, the form waits for it before opening the workspace. Role switches then use the loaded bundle. QR decoding loads on first use, and the updater loads after the window is shown. Audit and system-health reads start when staff open the corresponding view.

Offline storage opens on the first signed-in account. The first sign-in after upgrading may need to migrate the legacy SQLite database before offline actions become available.

Three alternating packaged runs reduced initial JavaScript from 770 KB to 336 KB and median sign-in form paint from 731 ms to 675 ms; timings varied.

### Import accounts from CSV

In **Database Studio → Import accounts**, select a role to download its template with one example, or choose **Use CSV** for the full template with examples of the roles you can import. Replace the sample rows with your account details and choose the completed UTF-8 file. A blank `role_code` uses the selected default role. Each row supplies the name, email and any required student or faculty number or PRC license. Preserve leading zeros in institutional identifiers when editing the file.

Student, Faculty and Non-Teaching templates include optional patient health columns for blood type, height in cm, weight in kg, allergies, chronic conditions, sex, date of birth (`YYYY-MM-DD`), and emergency contact details. Enter these values per person. In a mixed-role CSV, leave these columns blank for other roles. The preview flags invalid entries. Expand **Health profile** in a patient's row or choose **Expand all** to review the values across all preview pages.

Choose a default role to see its profile fields, or choose **Use CSV** and expand **Profile defaults for mixed roles** to set defaults for several roles. CSV cells with values take precedence over batch defaults. Choose **Preview import** and use the page controls to review resolved accounts. Select **Show errors only** to find rows with validation errors and see their original CSV line numbers. Correct errors and preview again. A successful confirmation creates the entire batch. Student, faculty, and non-teaching accounts use their exact email address as the initial password. Administrator, nurse, doctor, dentist, and emergency responder accounts receive random initial passwords. Download the password list before closing the success dialog. Use **Users & roles** to reset a password.

Import requires both Database Studio and account management access. Only a Super Admin can import administrator accounts. Imported administrators follow their CSV or batch status and start without grants. A Super Admin can assign grants in **Users & roles**.

Open **Database Studio → Import history** to unload a completed CSV batch. Select **Undo import** beside the file and confirm. Older batches display a batch ID and import time. Undo archives only the accounts created by the selected import and ends their sessions. Clinical and audit records are retained, and archived email addresses and institutional IDs stay reserved. Limited Admins with import access can undo their own batches. Super Admins can undo other administrators' batches. An administrator can only undo a batch containing an administrator account if they are a Super Admin and the batch excludes their own account.

## Offline storage

Install the updated API before deploying this desktop version. Each signed-in window must complete an authorized sync page before it can search cached patients or read downloaded encounters. Those records remain available during connectivity loss in the same session. Signing in again rebuilds the permitted record list. At the first database open in each process, the desktop clears previously imported server rows. Pending encounter drafts stay bound to their author.


Electron stores cached patient and encounter data and queued changes in `userData/valetudo_data/valetudo_offline_encrypted.db` using the SQLCipher mode of SQLite3 Multiple Ciphers. Electron's `safeStorage` protects the database key with Windows DPAPI. Keep the encrypted database and its wrapped key together for recovery under the same Windows profile. The application preserves queued changes when key access fails. Applications running under the same Windows user share that OS trust boundary.

The upgrade copies and verifies the old SQLite database, then removes the old file and its SQLite sidecars. On sign-in it imports the previous `localStorage` mirror by mutation ID before clearing that key. It preserves legacy rows whose owner is unknown. For unowned encounter creations, the server verifies appointment assignment before the desktop associates the row with the signed-in clinician. Other unassigned entries stay in encrypted storage for supervised recovery. The top-bar **Discard** action permanently removes unsynced, unassigned local changes and their orphaned drafts; use it only after confirming they are disposable test or stale data. Assigned and synced changes are not affected. Deleting the legacy files and clearing browser storage removes live references. Earlier backups and underlying storage remnants need their own retention or cleanup process.

Replaying after reconnection sends only the signed-in account's queued work. Acknowledged payloads are removed from the queue, and conflicts and rejected changes stay encrypted for review. Offline encounter saves require working encrypted storage. Attachment uploads still require a server connection.

## Offline icons and fonts

The renderer bundles [Material Symbols Outlined](./src/img_icons/material-symbols-outlined.woff2), [Inter](https://fonts.google.com/specimen/Inter), and [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono) from `src/img_icons/`. The Material Symbols font contains the icon set as ligatures. Inline SVG icons and the favicon are already local.

Vite reads the checked-in font files during the build and packages them with their [licenses](./public/licenses/). Once npm dependencies are installed, `npm run build` and renderer icon and font loading work without Google or internet access. The icon font comes from [Google's Material Design Icons repository at `10ecc147`](https://github.com/google/material-design-icons/tree/10ecc14790612ca8fd164e3f4ffe9c16fc50d5b7/variablefont).

Feature controllers and their views live in `src/features/`. See the [code-slice index](./docs/CODESLICE.md) for entry points.

## SOS responder permissions

Nurse, Doctor, Dentist, Dispatch, Alert history and Incident reports share the **Active SOS** panel. It shows unacknowledged alerts first and groups each person's contact and authorized medical details, status, and reported time in Philippine time (PHT). Nurse inventory and analytics show a compact alert with a shortcut to the Triage board.

Non-clinical Qualified Responders can acknowledge an incident, view its limited details and open the map. Acknowledgment keeps the incident active. Dispatch, Resolve, False alarm and official incident reporting require authorized response staff; the Qualified Responder flag never removes existing staff permissions. Access is checked live by the API and shared across the desktop SOS controls. Deploy the server restrictions before updated clients; older clients receive a permission error for forbidden actions.

Open **Emergency Response Map** from the sidebar after signing in with a current staff responder appointment. Choose **Open map** on an SOS alert or select its red pin to focus on that incident and its blue responder pins. **Fit response** brings the current group into view. Select a responder in the list to center on their pin and see the latest fix time and GPS accuracy. **Campus view** returns to the overview. [Emergency Response Map workflow](../server/docs/workflows/LIVE-RESPONSE-MAP.md)

Hover over or use the keyboard to focus an active SOS pin or its sidebar row. The preview shows the patient’s name and student number when available, then blood type and allergies, reported coordinates and location, and response status. **Patient details · Unavailable from server** means the map response omitted the patient summary. Check that the API process is running the version that includes the patient summary in the live map feed.

Hover or use keyboard focus on a pin or sidebar row to preview its details. SOS previews show status, the reported location when available, and the number of responders sharing. Responder previews show the assigned SOS, GPS accuracy, and last update. **Delayed** marks a stale fix. The preview appears by the row when the matching pin is outside the map view. Press **Escape** to close it.

To enable Google Maps, add `VITE_GOOGLE_MAPS_API_KEY=<key>` to the ignored `desktop/.env.local`. Use a Google Cloud project with billing and the Maps JavaScript API enabled. Restart `npm run dev` after changing the key, or rerun `npm run dist` for an installer. The key is included in the renderer build. Packaged Electron windows load from `file://`, which can omit the HTTP referrer that website-restricted keys require. [Google Maps API key guidance](https://developers.google.com/maps/api-security-best-practices)

The console uses the bundled PSU Lingayen map when the key is absent or Google Maps cannot load. Live SOS and responder updates still depend on the HealthLink API.

After its first open, the map stays loaded in the signed-in desktop window while you use other screens. The console clears the live pins and pauses location requests while the map is hidden. Returning fetches fresh positions on the existing map. Signing out or losing map access releases the map.

In the development dispatch console, **Trigger live SOS** creates an alert through the configured API, displays the accepted alert ID, and refreshes the active list. Use an isolated test API with synthetic accounts. The dispatch worker sends notifications to other eligible responders, so use a second responder account to verify delivery. **Test OS tray banner** checks local sound and tray notifications.

`npm run test:layout` also checks community/staff SOS buttons, live permission changes, denied closure and acknowledgment across the banner, dispatch console and nurse SOS band using synthetic fixtures in a hidden window.

Response staff can open **Alert history** and **Incident reports** from the sidebar. **Needs report** includes all unfinished work, **My drafts** resumes private desktop autosaves, and **Filed** is read-only with PDFs. **Save and return** preserves deferred work; over-24-hour items are highlighted. Draft conflicts preserve local text. Install server migration **015** before updated clients. [Workflow, permissions and API guide](../server/docs/workflows/RESPONDER-RECORDS.md).

Returning to the app refreshes responder records in the background without clearing the visible table. Filter changes still load a new result set, and revoked permissions clear protected records. Empty SOS banners take no space above the page heading.

At desktop sizes of at least 1024 × 700, Alert history and Incident reports keep headings, tabs and filters visible while the records table scrolls. **Load more records** stays below the table. Smaller windows scroll the page; wide tables can also scroll horizontally. Switching from a consultation preserves the unfinished draft without restricting report scrolling. Sidebar counts adapt their text color to light and dark themes.

These record views share a compact layout across staff consoles: report counts sit alongside the tabs, search and filters use smaller controls, and the shorter heading leaves more height for incident rows. Controls wrap when the window narrows.

Report tabs prepare their default lists in the background and reuse recently loaded results when switching. Only search typing has a debounce delay. The bounded cache stays in memory, is invalidated by report updates and focus refreshes, and clears on access loss or leaving the records page; it never stores patient information in browser storage.

## Responder qualifications

Use the sidebar to apply or renew your own appointment. Designated clinic nurses/doctors can review applications, record campus assessments and approve other people. Administrators with RESPONDERS_MANAGE inspect the full process, nominate accounts, designate reviewers and suspend/revoke appointments. Qualification is separate from duty mode and does not imply an external certificate. [Workflow, permissions and rollout](../server/docs/workflows/RESPONDER-QUALIFICATIONS.md).

In **Users & roles → Add account**, the **Emergency Responder** role automatically receives a staff responder appointment. For **Doctor**, **Dentist** and **Nurse**, turn on **Qualified Responder** to assign one. The switch starts off. A Super Admin can delegate this ability to a Limited Admin by selecting both **Manage user accounts** and **Manage qualified responders**.

**Edit Account** uses the same responder card. For Doctors, Dentists and Nurses, change the switch and save the profile to grant or end staff SOS access. Saving an eligible Emergency Responder account assigns its initial appointment automatically. Appointment and assessment history remain available in **Responder qualifications**.

The application list and form scroll separately at desktop sizes, with save/review actions kept visible. Search and status filters help find loaded applications. Nominations and reviewer management open in a separate dialog. Refresh keeps the current application and unsaved text visible, including after failed requests. Each local view remembers its selection while open. Save your draft before leaving the qualifications workspace. [Layout, buffering and verification](docs/RESPONDER-QUALIFICATIONS-UI.md).
