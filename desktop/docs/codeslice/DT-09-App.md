# DT-09 · App.tsx

[Desktop slice index](../CODESLICE.md)

## DT-09 · desktop/src/app/App.tsx

`LoginScreen.tsx`, `Sidebar.tsx`, `TopBar.tsx`, and `useSessionTimeout.ts` sit alongside the shell.

The sign-in shell loads before the staff console bundle. The renderer warms the shared bundle after the login screen paints. The incident report provider/editor stays mounted at shell level. Responder workspaces keep clinical console drafts mounted and pause their realtime subscription while hidden. Emergency Response Map loads on demand. The shell marks its main/content nodes with the active records/console workspace kind and uses the sidebar order in `consoleNavigation.ts` to animate staff-initiated navigation. If Terminal access is revoked during focus refresh, the shell returns to Users & roles. Anchor commit: `4e79e9b`; ranges include working-tree changes.

| # | Lines | Anchor | Entry point |
|---|---|---|---|
| 1 | 1-48 | — | Imports and declarations |
| 2 | 49-129 | function AppShell | Session, navigation and connection state |
| 3 | 130-214 | const handleSignOut | Confirm manual sign-out before clearing the session |
| 4 | 215-265 | const handleLogin | Sign-in and console setup |
| 5 | 266-367 | const handleManualReplay | Offline replay and account actions |
| 6 | 368-383 | <LoginScreen | Sign-in screen and credential edits that clear stale errors |
| 7 | 384-402 | <Sidebar | Shared sidebar and workspace providers |
| 8 | 403-505 | <TopBar | Role switcher and console destinations, including Emergency Response Map |
| 9 | 506-633 | <IncidentReportModal | Shell-wide incident reporting and dialogs |
| 10 | 634-640 | export default function App | Application root |
