# DT-09 · App.tsx

[Desktop slice index](../CODESLICE.md)

## DT-09 · desktop/src/app/App.tsx

`LoginScreen.tsx`, `Sidebar.tsx`, `TopBar.tsx`, and `useSessionTimeout.ts` sit alongside the shell.

The sign-in shell loads before the staff console bundle. The renderer warms the shared bundle after the login screen paints. The incident report provider/editor stays mounted at shell level. Responder workspaces keep clinical console drafts mounted and pause their realtime subscription while hidden. Emergency Response Map loads on first open, retains its basemap across workspace switches, and accepts an incident to focus from a desktop map action. The shell marks its main/content nodes with the active records/console workspace kind and uses the sidebar order in `consoleNavigation.ts` to animate staff-initiated navigation. If Terminal access is revoked during focus refresh, the shell returns to Users & roles. Anchor commit: `4e79e9b`; ranges include working-tree changes.

| # | Lines | Anchor | Entry point |
|---|---|---|---|
| 1 | 1-49 | — | Imports and declarations |
| 2 | 50-135 | function AppShell | Session, navigation and connection state |
| 3 | 136-222 | const handleSignOut | Confirm manual sign-out before clearing the session |
| 4 | 223-273 | const handleLogin | Sign-in and console setup |
| 5 | 274-375 | const handleManualReplay | Offline replay and account actions |
| 6 | 376-391 | <LoginScreen | Sign-in screen and credential edits that clear stale errors |
| 7 | 392-412 | <Sidebar | Shared sidebar and workspace providers |
| 8 | 413-515 | <TopBar | Role switcher and console destinations, including the retained Emergency Response Map |
| 9 | 516-644 | <IncidentReportModal | Shell-wide incident reporting and dialogs |
| 10 | 645-651 | export default function App | Application root |
