# DT-12 · ResponderConsole.tsx

Desktop component slice map · [index](../CODESLICE.md) · check from repo root: `python3 scripts/verify_codeslice.py desktop/docs/codeslice .`

## DT-12 · desktop/src/features/emergency/ResponderConsole.tsx
**LOC:** 349 · **Anchor commit:** 0d10601 (base for working-tree ranges) · **Role:** SOS dispatch console with a live feed, alarm and tray notifications, the shared `SosBand.tsx`, and a dev test harness
**Mounted by:** App (activeRoleView EMERGENCY_RESPONDER), inside ResponderAccessProvider
**API surface:** GET /api/emergency/active, PATCH /api/emergency/:alertId/status, POST /api/emergency/sos (dev test); session access via ResponderAccessProvider
**Socket events:** emergency:new_alert, emergency:status_change, reconnect; emit none
**State / key fields:** activeAlerts[], loading · 3s polling interval (setInterval fetchAlerts) · per-alert statuses: triggered, acknowledged, dispatched, resolved, false_alarm

| # | Lines | Anchor | Description |
|---|-------|--------|-------------|
| 1 | 1-22 | ResponderConsole | imports, alert and test submission state |
| 2 | 23-60 | playEmergencyAlarm | WebAudio alarm beep (850 Hz, 0.6s) |
| 3 | 61-93 | fetchAlerts | GET /api/emergency/active with cancellation and silent refresh |
| 4 | 94-136 | emergency:new_alert | Initial fetch, realtime subscriptions, alarm and tray notice, status updates, 3s poll |
| 5 | 137-166 | updateStatus | Status PATCH with client instance ID, live access check, in-flight submission guard, permission refresh and refetch |
| 6 | 167-211 | handleTestDirectNotification | Tray notification test and live SOS submission with receipt feedback and immediate roster refresh |
| 7 | 212-222 | vd-page-head | PSU Quick-Response Unit campus dispatch header |
| 8 | 223-273 | Dispatch test harness | Development panel with Test OS tray banner and Trigger live SOS buttons |
| 9 | 274-316 | Units available | Status strip with incident count, units available, campus, and Refresh |
| 10 | 317-349 | <SosBand | Loading and All clear states, shared active SOS panel and action callbacks |
