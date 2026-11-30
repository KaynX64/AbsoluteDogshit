part of '../patient_portal_screen.dart';

class _PortalSos extends StatelessWidget {
  const _PortalSos({
    required this.sosConsent,
    required this.changeConsent,
    required this.holdProgressNotifier,
    required this.isHolding,
    required this.sosStatusMessage,
    required this.launchDialer,
    required this.emergencyInfo,
    required this.startHold,
    required this.cancelHold,
  });

  final bool sosConsent;
  final ValueChanged<bool> changeConsent;
  final ValueNotifier<double> holdProgressNotifier;
  final bool isHolding;
  final String sosStatusMessage;
  final Future<void> Function(String) launchDialer;
  final Future<Map<String, dynamic>?> Function() emergencyInfo;
  final VoidCallback startHold;
  final VoidCallback cancelHold;

  @override
  Widget build(BuildContext context) {
    final rs = Rs.of(context);
    final textSub = AppPalette.of(context).color(0xFF5A635B);
    final textMain = AppPalette.of(context).color(0xFF191C1A);
    final primaryGreen = AppPalette.of(context).color(0xFF284E3A);

    final peachCardBg = AppPalette.of(context).color(0xFFF9EDE5);
    final demoBadgeBg = AppPalette.of(context).color(0xFFF2D9CE);
    final demoBadgeText = AppPalette.of(context).color(0xFF8D3F33);
    final sirenCircleBg = AppPalette.of(context).color(0xFFF1D8CC);
    final activeCrimson = AppPalette.of(context).background(0xFFA03B30);
    final activeHalo = AppPalette.of(context).color(0xFFF4C8C1);
    final inactiveCircle = AppPalette.of(context).color(0xFFBFA298);
    final inactiveHalo = AppPalette.of(context).color(0xFFE8D8CF);

    final isOffline = !ConnectivityService().isOnline;
    final maxContentWidth = rs.isTablet ? 560.0 : double.infinity;

    final outerSize = rs.w(220).clamp(170.0, 250.0);
    final progressSize = outerSize * 0.80;
    final innerSize = outerSize * 0.74;

    return SafeArea(
      child: Center(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: maxContentWidth),
          child: SingleChildScrollView(
            key: const PageStorageKey('sos'),
            padding: EdgeInsets.symmetric(
              horizontal: rs.w(20),
              vertical: rs.h(12),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  "WE'RE HERE WHEN YOU NEED US",
                  style: TextStyle(
                    fontSize: rs.sp(10.5),
                    fontWeight: FontWeight.w700,
                    letterSpacing: 1.8,
                    color: textSub,
                  ),
                ),
                SizedBox(height: rs.h(4)),
                Text(
                  'Emergency SOS',
                  style: TextStyle(
                    fontSize: rs.sp(30),
                    fontWeight: FontWeight.w800,
                    color: textMain,
                    letterSpacing: -0.5,
                  ),
                ),
                SizedBox(height: rs.h(18)),

                Container(
                  width: double.infinity,
                  padding: EdgeInsets.symmetric(
                    horizontal: rs.w(22),
                    vertical: rs.h(26),
                  ),
                  decoration: BoxDecoration(
                    color: peachCardBg,
                    borderRadius: BorderRadius.circular(rs.r(28)),
                  ),
                  child: Column(
                    children: [
                      Container(
                        padding: EdgeInsets.symmetric(
                          horizontal: rs.w(14),
                          vertical: rs.h(6),
                        ),
                        decoration: BoxDecoration(
                          color: demoBadgeBg,
                          borderRadius: BorderRadius.circular(rs.r(20)),
                        ),
                        child: Text(
                          'IN CASE OF EMERGENCY ONLY',
                          style: TextStyle(
                            fontSize: rs.sp(10),
                            fontWeight: FontWeight.w800,
                            letterSpacing: 1.0,
                            color: demoBadgeText,
                          ),
                        ),
                      ),
                      SizedBox(height: rs.h(20)),

                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Container(
                            width: rs.w(38),
                            height: rs.w(38),
                            decoration: BoxDecoration(
                              color: sirenCircleBg,
                              shape: BoxShape.circle,
                            ),
                            child: Icon(
                              Icons.notifications_active_outlined,
                              size: rs.w(20),
                              color: demoBadgeText,
                            ),
                          ),
                          SizedBox(width: rs.w(10)),
                          Flexible(
                            child: Text(
                              'Your campus SOS',
                              style: TextStyle(
                                fontSize: rs.sp(20),
                                fontWeight: FontWeight.w800,
                                color: textMain,
                                letterSpacing: -0.3,
                              ),
                            ),
                          ),
                        ],
                      ),
                      SizedBox(height: rs.h(12)),

                      Padding(
                        padding: EdgeInsets.symmetric(horizontal: rs.w(10)),
                        child: Text(
                          'In the connected app, your campus response team would receive your location and essential medical details.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: rs.sp(13),
                            color: textSub,
                            height: 1.45,
                          ),
                        ),
                      ),
                      SizedBox(height: rs.h(20)),

                      Padding(
                        padding: EdgeInsets.symmetric(horizontal: rs.w(4)),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            SizedBox(
                              width: rs.w(22),
                              height: rs.w(22),
                              child: Checkbox(
                                value: sosConsent,
                                activeColor: activeCrimson,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(rs.r(4)),
                                ),
                                side: BorderSide(
                                  color: sosConsent
                                      ? activeCrimson
                                      : AppPalette.of(context)
                                            .color(0xFFC7AAA0),
                                  width: 1.8,
                                ),
                                onChanged: (val) => changeConsent(val ?? false),
                              ),
                            ),
                            SizedBox(width: rs.w(12)),
                            Expanded(
                              child: Text(
                                'I consent to sharing my location and medical details with authorized campus responders.',
                                style: TextStyle(
                                  fontSize: rs.sp(12.5),
                                  color: textSub,
                                  height: 1.4,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      SizedBox(height: rs.h(26)),

                      GestureDetector(
                        onTapDown: (_) => startHold(),
                        onTapUp: (_) => cancelHold(),
                        onTapCancel: () => cancelHold(),
                        child: Container(
                          width: outerSize,
                          height: outerSize,
                          decoration: BoxDecoration(
                            color: sosConsent ? activeHalo : inactiveHalo,
                            shape: BoxShape.circle,
                          ),
                          alignment: Alignment.center,
                          child: Stack(
                            alignment: Alignment.center,
                            children: [
                              SizedBox(
                                width: progressSize,
                                height: progressSize,
                                child: RepaintBoundary(
                                  child: ValueListenableBuilder<double>(
                                    valueListenable: holdProgressNotifier,
                                    builder: (context, progress, _) {
                                      if (progress == 0) {
                                        return const SizedBox.shrink();
                                      }
                                      return CircularProgressIndicator(
                                        value: progress,
                                        strokeWidth: 5,
                                        valueColor:
                                            const AlwaysStoppedAnimation<Color>(
                                              Colors.white,
                                            ),
                                        backgroundColor: Colors.transparent,
                                      );
                                    },
                                  ),
                                ),
                              ),
                              Container(
                                width: innerSize,
                                height: innerSize,
                                decoration: BoxDecoration(
                                  color: sosConsent
                                      ? activeCrimson
                                      : inactiveCircle,
                                  shape: BoxShape.circle,
                                  boxShadow: isHolding
                                      ? [
                                          BoxShadow(
                                            color: activeCrimson.withValues(
                                              alpha: 0.45,
                                            ),
                                            blurRadius: 20,
                                            spreadRadius: 4,
                                          ),
                                        ]
                                      : null,
                                ),
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Icon(
                                      Icons.back_hand_rounded,
                                      size: rs.w(30),
                                      color: Colors.white,
                                    ),
                                    SizedBox(height: rs.h(6)),
                                    Text(
                                      'HOLD TO',
                                      style: TextStyle(
                                        fontSize: rs.sp(11),
                                        fontWeight: FontWeight.w800,
                                        letterSpacing: 1.2,
                                        color: Colors.white,
                                      ),
                                    ),
                                    Text(
                                      'TRY SOS',
                                      style: TextStyle(
                                        fontSize: rs.sp(18),
                                        fontWeight: FontWeight.w900,
                                        letterSpacing: 0.8,
                                        color: Colors.white,
                                      ),
                                    ),
                                    SizedBox(height: rs.h(2)),
                                    DefaultTextStyle(
                                      style: TextStyle(
                                        fontSize: rs.sp(11),
                                        fontWeight: FontWeight.w500,
                                        color: Colors.white.withValues(
                                          alpha: 0.85,
                                        ),
                                      ),
                                      child: isHolding
                                          ? ValueListenableBuilder<double>(
                                              valueListenable:
                                                  holdProgressNotifier,
                                              builder: (context, progress, _) =>
                                                  Text(
                                                    '${((1.0 - progress) * 2.5).toStringAsFixed(1)}s remaining',
                                                  ),
                                            )
                                          : const Text('for 2.5 seconds'),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      SizedBox(height: rs.h(18)),

                      Text(
                        sosStatusMessage.isNotEmpty ? sosStatusMessage : 'Hold to send your current location to campus responders.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: rs.sp(12),
                          fontWeight: sosStatusMessage.isNotEmpty
                              ? FontWeight.w700
                              : FontWeight.w500,
                          color:
                              sosStatusMessage.startsWith(
                                'Campus server accepted',
                              )
                              ? primaryGreen
                              : sosStatusMessage.isNotEmpty
                              ? activeCrimson
                              : textSub,
                        ),
                      ),
                    ],
                  ),
                ),

                Container(
                  margin: EdgeInsets.only(top: rs.h(16)),
                  padding: EdgeInsets.all(rs.w(16)),
                  decoration: BoxDecoration(
                    color: AppPalette.of(context).color(0xFFFDE8E8),
                    border: Border.all(
                      color: AppPalette.of(context).color(0xFFF8B4B4),
                    ),
                    borderRadius: BorderRadius.circular(rs.r(16)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(
                            Icons.wifi_off_rounded,
                            color: AppPalette.of(context).color(0xFF7A2E26),
                            size: rs.w(20),
                          ),
                          SizedBox(width: rs.w(8)),
                          Expanded(
                            child: Text(
                              isOffline
                                  ? 'You are currently offline'
                                  : 'Emergency calls',
                              style: TextStyle(
                                fontSize: rs.sp(14),
                                fontWeight: FontWeight.w800,
                                color: AppPalette.of(context).color(0xFF7A2E26),
                              ),
                            ),
                          ),
                        ],
                      ),
                      SizedBox(height: rs.h(8)),
                      Text(
                        "Use these buttons to contact help directly. Calls and texts depend on your phone service.",
                        style: TextStyle(
                          fontSize: rs.sp(12.5),
                          color: AppPalette.of(context).color(0xFF7A2E26),
                          height: 1.4,
                        ),
                      ),
                      SizedBox(height: rs.h(14)),
                      _buildOfflineCallButton(
                        context,
                        rs,
                        '📞  Call 911',
                        '911',
                      ),
                      SizedBox(height: rs.h(8)),
                      FutureBuilder<Map<String, dynamic>?>(
                        future: emergencyInfo(),
                        builder: (ctx, snap) {
                          final info = snap.data;
                          final name =
                              info?['contact_name'] ?? 'Emergency contact';
                          final phone = info?['contact_phone'];
                          if (phone == null) return const SizedBox.shrink();
                          return Column(
                            children: [
                              _buildOfflineCallButton(
                                context,
                                rs,
                                '📞  Call $name',
                                phone,
                              ),
                              SizedBox(height: rs.h(8)),
                              _buildOfflineSmsButton(
                                context,
                                rs,
                                name,
                                phone,
                                'EMERGENCY: I need help. This is an automated alert from LeoVital HealthLink.',
                              ),
                            ],
                          );
                        },
                      ),
                    ],
                  ),
                ),
                SizedBox(height: rs.h(20)),

                SizedBox(height: rs.h(24)),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildOfflineCallButton(
    BuildContext context,
    Rs rs,
    String label,
    String number,
  ) {
    return SizedBox(
      width: double.infinity,
      height: rs.h(48).clamp(44.0, 54.0),
      child: ElevatedButton(
        style: ElevatedButton.styleFrom(
          backgroundColor: AppPalette.of(context).background(0xFF7A2E26),
          foregroundColor: Colors.white,
          shape: const StadiumBorder(),
          elevation: 0,
        ),
        onPressed: () => launchDialer(number),
        child: Text(
          label,
          style: TextStyle(fontSize: rs.sp(14), fontWeight: FontWeight.w700),
        ),
      ),
    );
  }

  Widget _buildOfflineSmsButton(
    BuildContext context,
    Rs rs,
    String recipientLabel,
    String phone,
    String body,
  ) {
    return SizedBox(
      width: double.infinity,
      height: rs.h(44).clamp(40.0, 50.0),
      child: OutlinedButton(
        style: OutlinedButton.styleFrom(
          foregroundColor: AppPalette.of(context).color(0xFF7A2E26),
          side: BorderSide(color: AppPalette.of(context).color(0xFF7A2E26)),
          shape: const StadiumBorder(),
        ),
        onPressed: () =>
            OfflineSosService().composeEmergencySms(phone, body: body),
        child: Text(
          '💬  Text $recipientLabel',
          style: TextStyle(fontSize: rs.sp(13), fontWeight: FontWeight.w700),
        ),
      ),
    );
  }
}
