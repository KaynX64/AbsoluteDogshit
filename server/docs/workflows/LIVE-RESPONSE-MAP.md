# Emergency Response Map

## Desktop dispatch

Open **Emergency Response Map** in the desktop sidebar. Access requires a desktop sign-in and a current staff responder appointment backed by a live response staff role. The map shows open SOS locations and the latest position of each responder who is sharing. Click a roster entry to locate it on the map. Selecting a responder also displays their GPS accuracy radius. Select **Campus view** to return to PSU Lingayen.

Choose **Open map** in an active SOS alert to focus it in the Emergency Response Map. From a closed incident’s details, choose **Open reported location** to show its recorded pin under **Past incident**. These shortcuts require the same staff access as the sidebar entry.

The map refreshes roughly every four seconds. A responder marker changes appearance after 15 seconds without an update and expires after 60 seconds. Leaflet renders the bundled basemap locally without a map API key. Campus detail covers PSU Lingayen and nearby streets. Coordinates outside that coverage can still appear as markers. Live positions require a connection to the HealthLink API. Map data comes from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## Mobile sharing

In the **Responder Hub**, select an active SOS and tap **Share live location**. Sharing requires a current community responder appointment and location permission. The hub shows the delivery status and a **Stop sharing** button. Choose the incident before sharing. Only one incident can be selected at a time.

Sharing uses foreground GPS fixes. It stops when the responder leaves the hub, backgrounds the app, signs out, goes off duty, or loses access to the incident. Turning sharing on again requires another tap. If the phone loses connectivity, dispatch can see the last update until it expires. Community responders can still open an incident in Maps for directions.

## API and storage

- `GET /api/emergency/responder-access` includes `canViewLiveMap` and `canShareLiveLocation`.
- `GET /api/emergency/live-response` checks the signed desktop sign-in method and current staff appointment on each request. The map snapshot includes open SOS coordinates and omits patient names and medical details. This route is the only one that returns responder positions.
- `POST /api/emergency/live-response/shares` requires a mobile session with a current community appointment, the existing consent gate, and an active incident raised by another account. It returns a share ID bound to the caller’s account and sign-in session.
- `PUT /api/emergency/live-response/shares/:shareId` updates the latest validated point. Sequence numbers prevent delayed uploads from replacing newer points. `DELETE` ends the caller’s share. Updates for expired shares or closed incidents are rejected.
- The API process keeps one expiring share per responder in memory. Map responses use `Cache-Control: no-store`. The access log records desktop reads of active incident data without recording coordinates. Live responder coordinates stay out of Socket.IO, push notifications and browser storage. Closing an incident, revoking a qualification or invalidating a publishing session removes its responder markers from the next map read.

Deploy the server first and then update both clients. No database migration is needed. This version uses a single API process for sharing and map reads. A server restart clears all shares. Responders can start a new share from the hub.

## Basemap data

The [bundled GeoJSON](../../../desktop/src/features/emergency/lingayen-basemap.geo.json) is an OpenStreetMap derivative distributed under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). It was made from the [Lingayen bounding box extract](https://api.openstreetmap.org/api/0.6/map?bbox=120.221,16.023,120.237,16.037) on December 10, 2026. The extract was filtered to roads, paths, buildings, grounds and waterways and the positions were rounded to six decimal places.
