# Emergency Response Map

## Desktop dispatch

Open **Emergency Response Map** in the desktop sidebar. Access requires a desktop sign-in and a current staff responder appointment backed by a live response staff role. Select a red SOS pin or roster entry to focus on that incident and its blue responder pins. **Fit response** shows their current positions together. Selecting a responder shows their GPS accuracy radius. Select **Campus view** to return to the PSU Lingayen overview.

Choose **Open map** in an active SOS alert to focus it in the Emergency Response Map. From a closed incident’s details, choose **Open reported location** to show its recorded pin under **Past incident**. These shortcuts require the same staff access as the sidebar entry.

The map refreshes roughly every four seconds while visible. A responder marker changes appearance after 15 seconds without an update and expires after 60 seconds. Switching screens pauses HealthLink requests and clears live pins while retaining the basemap. Returning fetches fresh positions on the same map. Signing out or losing map access releases the map.

With a configured key and internet access, the desktop console displays Google Maps inside an isolated frame. The frame receives the map viewport, pin positions and display state. Patient details, responder names, incident numbers, addresses and session data stay in the console. [Google Maps setup](../../../desktop/README.md#sos-responder-permissions)

Hover or focus a pin or its sidebar row to preview current SOS or responder details. Active SOS previews show patient name, student number when available, blood type, allergies, coordinates, reported address when available, status and the number of responders sharing a location. Blank medical values in a returned patient summary display **Not recorded**. If the map response omits the patient summary, the preview shows **Unavailable from server** for patient details. The preview follows the marker while it is visible and appears near the row when the pin is unavailable or off-screen. The console renders the preview using the current HealthLink snapshot.

When Google Maps is unavailable, Leaflet draws the bundled PSU Lingayen basemap locally. It covers the campus and nearby streets. Coordinates outside that coverage can still appear as markers. [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)

## Mobile sharing

In the **Responder Hub**, select an active SOS and tap **Share live location**. Sharing requires a current community or staff responder appointment and location permission. Each responder can share for one incident at a time. The hub shows delivery status and a **Stop sharing** button.

On Android, wait for the sharing confirmation before tapping **Open directions**. The Android location foreground service continues receiving GPS fixes while Maps is open or the screen is locked. Tap the sharing notification to return to HealthLink and stop sharing. Other platforms use foreground sharing while the hub is open.

Android responders can turn on **Auto-share location** even before an SOS arrives. The preference is saved per account on the phone. Automatic sharing requires the **Allow all the time** location permission and starts when HealthLink is open and exactly one SOS is active. If an SOS arrives in the background, open HealthLink from its notification. With multiple active SOS alerts, choose one manually. **Stop sharing** pauses automatic sharing for the current SOS during that sign-in. Turning off auto-share ends a share it started.

Sharing stops on sign-out, off-duty mode, location permission loss, or incident closure. The client attempts to send a fresh fix at most every five seconds and stops after one minute without a confirmed update. Dispatch sees the last fix until it expires.

## API and storage

- `GET /api/emergency/responder-access` includes `canViewLiveMap` and `canShareLiveLocation`.
- `GET /api/emergency/live-response` checks the signed desktop sign-in method and current staff appointment on each request. Open incidents include the reported coordinates and a patient summary with name, student number, blood type and decrypted allergies. This route is the only one that returns responder positions.
- `POST /api/emergency/live-response/shares` requires a mobile session with a current community or staff appointment, the existing consent gate, and an active incident raised by another account. It returns a share ID bound to the caller’s account and sign-in session.
- `PUT /api/emergency/live-response/shares/:shareId` updates the latest validated point. Sequence numbers prevent delayed uploads from replacing newer points. `DELETE` ends the caller’s share. Updates for expired shares or closed incidents are rejected.
- The API process keeps one expiring share per responder in memory. Map responses use `Cache-Control: no-store`. The access log records desktop reads of active incident data without recording coordinates. Live responder coordinates stay out of Socket.IO, push notifications and browser storage. Closing an incident, revoking a qualification or invalidating a publishing session removes its responder markers from the next map read.

Deploy the server first and then update both clients. No database migration is needed. This version uses a single API process for sharing and map reads. A server restart clears all shares. Responders can start a new share from the hub.

## Bundled basemap data

The [bundled GeoJSON](../../../desktop/src/features/emergency/lingayen-basemap.geo.json) is an OpenStreetMap derivative distributed under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). It was made from the [Lingayen bounding box extract](https://api.openstreetmap.org/api/0.6/map?bbox=120.221,16.023,120.237,16.037) on December 10, 2026. The extract was filtered to roads, paths, buildings, grounds and waterways and the positions were rounded to six decimal places.
