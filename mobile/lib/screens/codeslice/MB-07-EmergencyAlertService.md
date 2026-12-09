# MB-07 · EmergencyAlertService

Mobile slice map · [index](../CODESLICE.md)

## MB-07 · mobile/lib/services/emergency_alert_service.dart
**LOC:** 1242 · **Anchor commit:** 4e79e9b plus working-tree changes

| # | Lines | Anchor | Description |
|---|-------|--------|-------------|
| 1 | 1-28 | `_firebaseMessagingBackgroundHandler` | Background Firebase initialization |
| 2 | 29-83 | `_generateWavBytesIsolate` | Fallback WAV synthesized only if the alarm asset fails |
| 3 | 84-162 | `enum DeliveryStatus` | Delivery UI state, session fields and plugin state |
| 4 | 163-316 | `void beginSession` | Authentication binding, teardown, sign-out and Android push retirement fallback |
| 5 | 317-391 | `void setForeground` | Foreground lifecycle, reconnect recovery and authenticated socket |
| 6 | 392-497 | `void _clearAccess` | Capability and tier refresh, live location share creation and session guards |
| 7 | 498-738 | `Future<bool> refreshIncidents` | Single-flight roster, status actions, read-only report APIs, shared counts, PDFs and permission recovery |
| 8 | 739-774 | `Future<void> setDutyMode` | Local mode persistence and registration retry |
| 9 | 775-876 | `Future<bool> initializeFirebase` | FCM streams, foreground hints and cold/warm tap verification |
| 10 | 877-953 | `Future<String?> currentFcmToken` | Device token and per-installation registration |
| 11 | 954-1042 | `Future<void> requestNotificationPermission` | Android channels and local notification tap registration |
| 12 | 1043-1104 | `void _announce` | Generic local SOS tray entries and cancellation |
| 13 | 1105-1184 | `void testSiren` | Bounded sound test and serialized foreground alarm playback |
| 14 | 1185-1242 | `Future<void> showAppointmentConfirmedNotification` | Local appointment and queue notifications |
