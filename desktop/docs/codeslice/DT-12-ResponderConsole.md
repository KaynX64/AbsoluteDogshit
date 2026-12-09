# DT-12 · ResponderConsole.tsx

Desktop component slice map · [index](../CODESLICE.md) · base commit `89592ad` · check from repo root: `python3 scripts/verify_codeslice.py desktop/docs/codeslice .`

## DT-12 · desktop/src/features/emergency/ResponderConsole.tsx
**LOC:** 564 · **Anchor commit:** 265ff8e · **Role:** SOS dispatch console: live alert feed, alarm + tray notifications, status workflow buttons, dev test harness
**Mounted by:** App (activeRoleView EMERGENCY_RESPONDER), inside ResponderAccessProvider
**API surface:** GET /api/emergency/active, PATCH /api/emergency/:alertId/status, POST /api/emergency/sos (dev test); session access via ResponderAccessProvider
**Socket events:** emergency:new_alert, emergency:status_change, reconnect; emit none
**State / key fields:** activeAlerts[], loading · 3s polling interval (setInterval fetchAlerts) · per-alert statuses: triggered, acknowledged, dispatched, resolved, false_alarm

| # | Lines | Anchor | Description |
|---|-------|--------|-------------|
| 1 | 1-20 | ResponderConsole | imports, alert and test submission state |
| 2 | 21-58 | playEmergencyAlarm | WebAudio alarm beep (850 Hz, 0.6s) |
| 3 | 59-91 | fetchAlerts | GET /api/emergency/active with cancellation and silent refresh |
| 4 | 92-135 | emergency:new_alert | mount effect: initial fetch, realtime subscriptions, alarm and tray notice, status updates, 3s poll |
| 5 | 136-165 | updateStatus | PATCH /api/emergency/:id/status (X-Client-Instance-Id header); live-tier action guard, in-flight submission guard, permission refresh and refetch |
| 6 | 166-209 | handleTestDirectNotification | dev helpers: direct tray test; live SOS submission with receipt feedback and immediate roster refresh |
| 7 | 210-223 | statusStyle | status pill colors: triggered/acknowledged/dispatched |
| 8 | 224-235 | vd-page-head | page header: PSU Quick-Response Unit campus dispatch |
| 9 | 236-287 | Dispatch test harness | dev-only test panel: Test OS tray banner, Trigger live SOS buttons |
| 10 | 288-332 | Units available | status strip: active incidents count, units available, campus; Refresh button |
| 11 | 333-353 | All clear | loading placeholder and empty All clear state |
| 12 | 354-407 | first_name | alert card header: patient name, ID/phone, status pill |
| 13 | 408-454 | formatReportedTime | medical grid: blood type, allergy, creation time in Philippine time |
| 14 | 455-496 | GPS coordinates | GPS row: Google Maps link with lat/lng or Not available |
| 15 | 497-564 | Acknowledge | action row: community acknowledgment; clinical Dispatch team / Resolve / False alarm → updateStatus; card close |
