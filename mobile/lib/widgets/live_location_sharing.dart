import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../services/emergency_alert_service.dart';
import 'active_incident_card.dart';

class LiveLocationSharing extends StatefulWidget {
  const LiveLocationSharing({super.key, required this.service});

  final EmergencyAlertService service;

  @override
  State<LiveLocationSharing> createState() => _LiveLocationSharingState();
}

class _LiveLocationSharingState extends State<LiveLocationSharing>
    with AutomaticKeepAliveClientMixin {
  int? _selectedIncident;

  @override
  bool get wantKeepAlive => !widget.service.liveLocation.continuesInBackground;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final location = widget.service.liveLocation;
    if (!location.continuesInBackground &&
        ModalRoute.isCurrentOf(context) == false) {
      location.stop();
    }
  }

  @override
  void dispose() {
    final location = widget.service.liveLocation;
    if (!location.continuesInBackground) location.stop();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final location = widget.service.liveLocation;
    final roster = widget.service.roster;
    return ListenableBuilder(
      listenable: Listenable.merge([location, roster]),
      builder: (context, _) {
        final incidents = roster.incidents;
        final selected =
            location.incidentId ??
            (_selectedIncident != null && roster[_selectedIncident!] != null
                ? _selectedIncident
                : incidents.firstOrNull?.id);
        final canShare = selected != null && location.canShare(selected);
        if (!location.autoShareAvailable && !canShare) {
          return const SizedBox.shrink();
        }
        final sharing = location.incidentId != null;
        final incident = canShare ? roster[selected]! : null;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(height: 12),
            Text(
              'Live location',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (location.autoShareAvailable) ...[
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Auto-share location'),
                subtitle: const Text(
                  'Automatically share with dispatch when one SOS is active.',
                ),
                value: location.autoShareEnabled,
                onChanged: location.preferenceBusy
                    ? null
                    : (enabled) =>
                          unawaited(location.setAutoShareEnabled(enabled)),
              ),
              if (location.needsBackgroundPermission) ...[
                const Text(
                  'In Android Settings, set HealthLink’s location permission to Allow all the time.',
                ),
                OutlinedButton(
                  onPressed: location.openLocationSettings,
                  child: const Text('Open location settings'),
                ),
              ],
            ],
            if (incident != null) ...[
              if (incidents.length > 1)
                DropdownButton<int>(
                  isExpanded: true,
                  value: incident.id,
                  items: [
                    for (final choice in incidents)
                      DropdownMenuItem(
                        value: choice.id,
                        child: Text(
                          'SOS #${choice.id} · ${choice.reportedLocation}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: sharing
                      ? null
                      : (value) => setState(() => _selectedIncident = value),
                )
              else
                Text('SOS #${incident.id}'),
              OutlinedButton.icon(
                onPressed: sharing
                    ? location.stopByUser
                    : location.busy
                    ? null
                    : () => unawaited(location.start(incident.id)),
                icon: Icon(
                  sharing ? Icons.location_off_outlined : Icons.my_location,
                ),
                label: Text(sharing ? 'Stop sharing' : 'Share live location'),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size(48, 48),
                ),
              ),
              if (location.continuesInBackground &&
                  location.hasPublished &&
                  incident.latitude != null &&
                  incident.longitude != null)
                OutlinedButton.icon(
                  onPressed: () =>
                      openIncidentMap(context, incident, directions: true),
                  icon: const Icon(Icons.directions_outlined),
                  label: const Text('Open directions'),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(48, 48),
                  ),
                ),
            ],
            if (location.status case final status?)
              Semantics(liveRegion: true, child: Text(status)),
          ],
        );
      },
    );
  }
}
