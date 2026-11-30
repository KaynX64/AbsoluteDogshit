part of '../patient_portal_screen.dart';

class _PortalOverview extends StatelessWidget {
  const _PortalOverview({
    required this.firstName,
    required this.user,
    required this.profileData,
    required this.identity,
    required this.loadingQR,
    required this.qrToken,
    required this.hasValidPass,
    required this.activeQueueTicket,
    required this.fetchProfile,
    required this.fetchActiveQueueTicket,
    required this.fetchQRPass,
    required this.selectTab,
  });

  final String firstName;
  final Map<String, dynamic> user;
  final Map<String, dynamic>? profileData;
  final _PatientIdentity identity;
  final bool loadingQR;
  final String qrToken;
  final bool hasValidPass;
  final Map<String, dynamic>? activeQueueTicket;
  final Future<void> Function() fetchProfile;
  final Future<void> Function() fetchActiveQueueTicket;
  final Future<void> Function() fetchQRPass;
  final ValueChanged<int> selectTab;

  @override
  Widget build(BuildContext context) {
    final rs = Rs.of(context);
    final primaryGreen = AppPalette.of(context).color(0xFF284E3A);
    final textSub = AppPalette.of(context).color(0xFF5A635B);

    final hp = profileData?['healthProfile'] ?? {};
    final u = profileData?['user'] ?? user;

    final maxContentWidth = rs.isTablet ? 560.0 : double.infinity;
    final qrSize = rs.w(180).clamp(150.0, 220.0);

    return Center(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxContentWidth),
        child: RefreshIndicator(
          color: primaryGreen,
          onRefresh: () async {
            await Future.wait([
              fetchQRPass(),
              fetchProfile(),
              fetchActiveQueueTicket(),
            ]);
          },
          child: ListView(
            key: const PageStorageKey('overview'),
            padding: EdgeInsets.symmetric(
              horizontal: rs.w(20),
              vertical: rs.h(12),
            ),
            children: [
              Text(
                'YOUR CAMPUS CARE',
                style: TextStyle(
                  fontSize: rs.sp(10.5),
                  fontWeight: FontWeight.w700,
                  letterSpacing: 2.0,
                  color: textSub,
                ),
              ),
              SizedBox(height: rs.h(4)),
              Text(
                'Hello, $firstName.',
                style: TextStyle(
                  fontSize: rs.sp(28),
                  fontWeight: FontWeight.w800,
                  color: AppPalette.of(context).color(0xFF191C1A),
                  letterSpacing: -0.5,
                ),
              ),
              SizedBox(height: rs.h(2)),
              Text(
                'Your health pass, ready when you need it.',
                style: TextStyle(fontSize: rs.sp(14), color: textSub),
              ),
              SizedBox(height: rs.h(18)),

              if (activeQueueTicket != null) ...[
                _buildActiveQueueCard(context, rs),
                SizedBox(height: rs.h(16)),
              ],

              // Campus Health Pass Card
              Container(
                padding: EdgeInsets.all(rs.w(20)),
                decoration: BoxDecoration(
                  color: AppPalette.of(context).color(0xFFE2EBE1),
                  borderRadius: BorderRadius.circular(rs.r(24)),
                ),
                child: Column(
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            Icon(
                              Icons.qr_code_2_rounded,
                              size: rs.w(20),
                              color: primaryGreen,
                            ),
                            SizedBox(width: rs.w(8)),
                            Text(
                              'Campus health pass',
                              style: TextStyle(
                                fontSize: rs.sp(14),
                                fontWeight: FontWeight.w700,
                                color: AppPalette.of(context).color(0xFF191C1A),
                              ),
                            ),
                          ],
                        ),
                        Icon(
                          Icons.verified_outlined,
                          size: rs.w(18),
                          color: primaryGreen,
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(18)),

                    Container(
                      padding: EdgeInsets.all(rs.w(16)),
                      decoration: BoxDecoration(
                        color: AppPalette.of(context).surface,
                        borderRadius: BorderRadius.circular(rs.r(20)),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.04),
                            blurRadius: 10,
                            offset: const Offset(0, 4),
                          ),
                        ],
                      ),
                      child: loadingQR
                          ? SizedBox(
                              height: qrSize,
                              width: qrSize,
                              child: Center(
                                child: CircularProgressIndicator(
                                  color: primaryGreen,
                                  strokeWidth: 2,
                                ),
                              ),
                            )
                          : hasValidPass
                          ? RepaintBoundary(
                              child: QrImageView(
                                data: qrToken,
                                version: QrVersions.auto,
                                size: qrSize,
                                backgroundColor: Colors.white,
                              ),
                            )
                          : SizedBox(
                              height: qrSize,
                              width: qrSize,
                              child: Center(
                                child: TextButton(
                                  onPressed: fetchQRPass,
                                  child: const Text('Refresh pass'),
                                ),
                              ),
                            ),
                    ),
                    SizedBox(height: rs.h(14)),

                    Text(
                      'Dynamic QR · Valid for touchless check-in',
                      style: TextStyle(
                        fontSize: rs.sp(11),
                        color: textSub,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    SizedBox(height: rs.h(8)),

                    Text(
                      '${u['first_name']} ${u['last_name']}',
                      style: TextStyle(
                        fontSize: rs.sp(18),
                        fontWeight: FontWeight.w800,
                        color: AppPalette.of(context).color(0xFF191C1A),
                      ),
                    ),
                    SizedBox(height: rs.h(2)),

                    // ── Role-aware identity line ───────────────
                    // "Student · 22-LN-0123" for students
                    // "Faculty" for faculty
                    // "Support Staff · PSU-NT-2024-0187" for non-teaching
                    Text(
                      identity.roleWithIdentifier,
                      style: TextStyle(fontSize: rs.sp(12), color: textSub),
                    ),

                    if (identity.affiliation.isNotEmpty) ...[
                      SizedBox(height: rs.h(2)),
                      Text(
                        identity.affiliation,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: rs.sp(11.5),
                          color: textSub.withValues(alpha: 0.85),
                        ),
                      ),
                    ],

                    _qualifiedResponderBadge(
                      top: rs.h(12),
                      child: Container(
                        padding: EdgeInsets.symmetric(
                          horizontal: rs.w(12),
                          vertical: rs.h(8),
                        ),
                        decoration: BoxDecoration(
                          color: AppPalette.of(context).color(0xFFF2F7F1),
                          border: Border.all(
                            color: AppPalette.of(context).color(0xFFDCE8DB),
                          ),
                          borderRadius: BorderRadius.circular(rs.r(999)),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.health_and_safety_rounded,
                              size: rs.w(16),
                              color: primaryGreen,
                            ),
                            SizedBox(width: rs.w(6)),
                            Text(
                              'Qualified Responder',
                              style: TextStyle(
                                fontSize: rs.sp(11.5),
                                fontWeight: FontWeight.w700,
                                color: primaryGreen,
                              ),
                            ),
                            SizedBox(width: rs.w(6)),
                            Icon(
                              Icons.verified_rounded,
                              size: rs.w(15),
                              color: primaryGreen,
                            ),
                          ],
                        ),
                      ),
                    ),
                    const ResponderHubButton(),
                    SizedBox(height: rs.h(18)),

                    // Buttons collapse to a column on compact screens.
                    rs.isCompact
                        ? Column(
                            children: [
                              SizedBox(
                                width: double.infinity,
                                child: OutlinedButton(
                                  onPressed: () => fetchQRPass(),
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: primaryGreen,
                                    side: BorderSide(color: primaryGreen),
                                    shape: const StadiumBorder(),
                                    padding: EdgeInsets.symmetric(
                                      vertical: rs.h(10),
                                    ),
                                  ),
                                  child: Row(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      Text(
                                        'Refresh pass',
                                        style: TextStyle(
                                          fontSize: rs.sp(13),
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                      SizedBox(width: rs.w(4)),
                                      const Icon(
                                        Icons.north_east_rounded,
                                        size: 14,
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                              SizedBox(height: rs.h(8)),
                              SizedBox(
                                width: double.infinity,
                                child: ElevatedButton(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: primaryGreen,
                                    foregroundColor: AppPalette.of(context)
                                        .onPrimary,
                                    elevation: 0,
                                    shape: const StadiumBorder(),
                                    padding: EdgeInsets.symmetric(
                                      vertical: rs.h(12),
                                    ),
                                  ),
                                  onPressed: () => selectTab(1),
                                  child: Row(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      Text(
                                        'Book consultation',
                                        style: TextStyle(
                                          fontSize: rs.sp(13),
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                      SizedBox(width: rs.w(4)),
                                      const Icon(
                                        Icons.arrow_forward_rounded,
                                        size: 14,
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ],
                          )
                        : OverflowBar(
                            alignment: MainAxisAlignment.spaceBetween,
                            overflowAlignment: OverflowBarAlignment.center,
                            spacing: rs.w(8),
                            overflowSpacing: rs.h(8),
                            children: [
                              TextButton(
                                onPressed: () => fetchQRPass(),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      'Refresh pass',
                                      style: TextStyle(
                                        color: primaryGreen,
                                        fontSize: rs.sp(13),
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    SizedBox(width: rs.w(4)),
                                    Icon(
                                      Icons.north_east_rounded,
                                      size: 14,
                                      color: primaryGreen,
                                    ),
                                  ],
                                ),
                              ),
                              ElevatedButton(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: primaryGreen,
                                  foregroundColor: AppPalette.of(context)
                                      .onPrimary,
                                  elevation: 0,
                                  shape: const StadiumBorder(),
                                  padding: EdgeInsets.symmetric(
                                    horizontal: rs.w(16),
                                    vertical: rs.h(10),
                                  ),
                                ),
                                onPressed: () => selectTab(1),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      'Book consultation',
                                      style: TextStyle(
                                        fontSize: rs.sp(13),
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    SizedBox(width: rs.w(4)),
                                    const Icon(
                                      Icons.arrow_forward_rounded,
                                      size: 14,
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                  ],
                ),
              ),
              SizedBox(height: rs.h(24)),

              // Shortcut to Care
              Text(
                'A shortcut to your care',
                style: TextStyle(
                  fontSize: rs.sp(16),
                  fontWeight: FontWeight.w800,
                  color: AppPalette.of(context).color(0xFF191C1A),
                ),
              ),
              SizedBox(height: rs.h(12)),
              Row(
                children: [
                  Expanded(
                    child: GestureDetector(
                      onTap: () => selectTab(3),
                      child: Container(
                        padding: EdgeInsets.all(rs.w(16)),
                        decoration: BoxDecoration(
                          color: AppPalette.of(context).color(0xFFEDEBF7),
                          borderRadius: BorderRadius.circular(rs.r(20)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Icon(
                                  Icons.medication_outlined,
                                  size: rs.w(24),
                                  color: AppPalette.of(context)
                                      .color(0xFF5B4EA1),
                                ),
                                Icon(
                                  Icons.north_east_rounded,
                                  size: 16,
                                  color: AppPalette.of(context)
                                      .color(0xFF5B4EA1),
                                ),
                              ],
                            ),
                            SizedBox(height: rs.h(14)),
                            Text(
                              'Prescriptions',
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: rs.sp(14),
                                color: AppPalette.of(context).color(0xFF261D52),
                              ),
                            ),
                            SizedBox(height: rs.h(4)),
                            Text(
                              'Your medication, made clear.',
                              style: TextStyle(
                                fontSize: rs.sp(11.5),
                                color: AppPalette.of(context).color(0xFF5A5285),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  SizedBox(width: rs.w(12)),
                  Expanded(
                    child: GestureDetector(
                      onTap: () => selectTab(3),
                      child: Container(
                        padding: EdgeInsets.all(rs.w(16)),
                        decoration: BoxDecoration(
                          color: AppPalette.of(context).color(0xFFF7F1E6),
                          borderRadius: BorderRadius.circular(rs.r(20)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Icon(
                                  Icons.description_outlined,
                                  size: rs.w(24),
                                  color: AppPalette.of(context)
                                      .color(0xFF8C6826),
                                ),
                                Icon(
                                  Icons.north_east_rounded,
                                  size: 16,
                                  color: AppPalette.of(context)
                                      .color(0xFF8C6826),
                                ),
                              ],
                            ),
                            SizedBox(height: rs.h(14)),
                            Text(
                              'Medical clearances',
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: rs.sp(14),
                                color: AppPalette.of(context).color(0xFF422F0A),
                              ),
                            ),
                            SizedBox(height: rs.h(4)),
                            Text(
                              'Ready for your next step.',
                              style: TextStyle(
                                fontSize: rs.sp(11.5),
                                color: AppPalette.of(context).color(0xFF6B5731),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              SizedBox(height: rs.h(24)),

              // Dark green "At a glance" card — role-aware identifier line
              Container(
                padding: EdgeInsets.all(rs.w(20)),
                decoration: BoxDecoration(
                  color: AppPalette.of(context).color(0xFF244333),
                  borderRadius: BorderRadius.circular(rs.r(24)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            Icon(
                              Icons.favorite_border_rounded,
                              size: 16,
                              color: Colors.white,
                            ),
                            SizedBox(width: rs.w(8)),
                            Text(
                              'YOUR HEALTH AT A GLANCE',
                              style: TextStyle(
                                fontSize: rs.sp(10),
                                letterSpacing: 1.8,
                                fontWeight: FontWeight.w700,
                                color: Colors.white,
                              ),
                            ),
                          ],
                        ),
                        IconButton(
                          icon: const Icon(
                            Icons.more_horiz,
                            color: Colors.white,
                          ),
                          padding: EdgeInsets.zero,
                          constraints: const BoxConstraints(),
                          onPressed: () => selectTab(4),
                        ),
                      ],
                    ),
                    Row(
                      children: [
                        Container(
                          width: rs.w(44),
                          height: rs.w(44),
                          decoration: BoxDecoration(
                            color: AppPalette.of(context).surface
                                .withValues(alpha: 0.15),
                            shape: BoxShape.circle,
                          ),
                          alignment: Alignment.center,
                          child: Text(
                            _getInitials(
                              u['first_name'] ?? 'P',
                              u['last_name'] ?? 'S',
                            ),
                            style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.bold,
                              fontSize: rs.sp(14),
                            ),
                          ),
                        ),
                        SizedBox(width: rs.w(12)),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${u['first_name']} ${u['last_name']}',
                                style: TextStyle(
                                  color: Colors.white,
                                  fontSize: rs.sp(16),
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                identity.roleWithIdentifier,
                                style: TextStyle(
                                  color: Colors.white70,
                                  fontSize: rs.sp(12),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(16)),
                    const Divider(color: Colors.white24, height: 1),
                    SizedBox(height: rs.h(16)),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  const Icon(
                                    Icons.opacity,
                                    size: 14,
                                    color: Colors.redAccent,
                                  ),
                                  SizedBox(width: rs.w(4)),
                                  Text(
                                    'Blood type',
                                    style: TextStyle(
                                      color: Colors.white70,
                                      fontSize: rs.sp(11),
                                    ),
                                  ),
                                ],
                              ),
                              SizedBox(height: rs.h(4)),
                              Text(
                                hp['blood_type'] ?? '—',
                                style: TextStyle(
                                  color: Colors.white,
                                  fontSize: rs.sp(18),
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Known allergy',
                                style: TextStyle(
                                  color: Colors.white70,
                                  fontSize: rs.sp(11),
                                ),
                              ),
                              SizedBox(height: rs.h(4)),
                              Text(
                                (hp['allergies'] != null &&
                                        hp['allergies'].toString().isNotEmpty)
                                    ? hp['allergies']
                                    : 'None',
                                style: TextStyle(
                                  color: Colors.white,
                                  fontSize: rs.sp(15),
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(16)),
                    GestureDetector(
                      onTap: () => selectTab(4),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'View full profile',
                            style: TextStyle(
                              color: Colors.white,
                              fontSize: rs.sp(13),
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const Icon(
                            Icons.arrow_forward_rounded,
                            size: 16,
                            color: Colors.white,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              SizedBox(height: rs.h(20)),

              // Campus Infirmary Info
              Container(
                padding: EdgeInsets.all(rs.w(18)),
                decoration: BoxDecoration(
                  color: AppPalette.of(context).surface,
                  borderRadius: BorderRadius.circular(rs.r(20)),
                  border: Border.all(
                    color: AppPalette.of(context).color(0xFFE2EBE2),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(Icons.circle, size: 8, color: primaryGreen),
                        SizedBox(width: rs.w(8)),
                        Text(
                          'Your campus infirmary',
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: rs.sp(13),
                            color: AppPalette.of(context).color(0xFF191C1A),
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(12)),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.location_on_outlined,
                          size: rs.w(16),
                          color: textSub,
                        ),
                        SizedBox(width: rs.w(8)),
                        Expanded(
                          child: Text(
                            'Pangasinan State University\nLingayen Campus, Pangasinan',
                            style: TextStyle(
                              fontSize: rs.sp(12),
                              color: textSub,
                              height: 1.4,
                            ),
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(10)),
                    Row(
                      children: [
                        Icon(
                          Icons.access_time_rounded,
                          size: rs.w(16),
                          color: textSub,
                        ),
                        SizedBox(width: rs.w(8)),
                        Text(
                          'Monday–Friday · 8:00 AM – 5:00 PM',
                          style: TextStyle(fontSize: rs.sp(12), color: textSub),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              SizedBox(height: rs.h(16)),

              // Gentle Reminder
              Container(
                padding: EdgeInsets.all(rs.w(18)),
                decoration: BoxDecoration(
                  color: AppPalette.of(context).surface,
                  borderRadius: BorderRadius.circular(rs.r(20)),
                  border: Border.all(
                    color: AppPalette.of(context).color(0xFFE2EBE2),
                  ),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      Icons.eco_outlined,
                      size: rs.w(20),
                      color: primaryGreen,
                    ),
                    SizedBox(width: rs.w(12)),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'A gentle reminder',
                            style: TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: rs.sp(13),
                              color: AppPalette.of(context).color(0xFF191C1A),
                            ),
                          ),
                          SizedBox(height: rs.h(4)),
                          Text(
                            'Take a breath. Drink some water.\nSmall habits make a big difference.',
                            style: TextStyle(
                              fontSize: rs.sp(12),
                              color: textSub,
                              height: 1.4,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              SizedBox(height: rs.h(20)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildActiveQueueCard(BuildContext context, Rs rs) {
    final ticket = activeQueueTicket!;
    final status = ticket['status'] ?? 'waiting';
    final ticketNo = ticket['ticket_no'] ?? 'Q-00';
    final isServing = status == 'in-consultation';
    final patientsAhead = ticket['patients_ahead'] ?? 0;
    final waitMins = ticket['estimated_wait_minutes'] ?? 0;

    return Container(
      width: double.infinity,
      padding: EdgeInsets.all(rs.w(18)),
      decoration: BoxDecoration(
        color: isServing
            ? AppPalette.of(context).color(0xFFFEF3C7)
            : AppPalette.of(context).color(0xFFE5EDE4),
        borderRadius: BorderRadius.circular(rs.r(22)),
        border: Border.all(
          color: isServing
              ? Colors.amber.shade700
              : AppPalette.of(context).color(0xFF284E3A),
          width: 1.5,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  isServing
                      ? 'NOW SERVING YOUR TICKET!'
                      : 'ACTIVE CLINIC QUEUE',
                  style: TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: rs.sp(11),
                    letterSpacing: 1.5,
                    color: isServing
                        ? Colors.amber.shade900
                        : AppPalette.of(context).color(0xFF284E3A),
                  ),
                ),
              ),
              Container(
                padding: EdgeInsets.symmetric(
                  horizontal: rs.w(10),
                  vertical: rs.h(4),
                ),
                decoration: BoxDecoration(
                  color: isServing
                      ? Colors.amber.shade800
                      : AppPalette.of(context).color(0xFF284E3A),
                  borderRadius: BorderRadius.circular(rs.r(16)),
                ),
                child: Text(
                  isServing ? 'YOUR TURN' : 'WAITING',
                  style: TextStyle(
                    color: isServing
                        ? Colors.white
                        : AppPalette.of(context).onPrimary,
                    fontSize: rs.sp(9.5),
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ],
          ),
          SizedBox(height: rs.h(12)),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                ticketNo,
                style: TextStyle(
                  fontSize: rs.sp(36),
                  fontWeight: FontWeight.w900,
                  color: isServing
                      ? Colors.amber.shade900
                      : AppPalette.of(context).color(0xFF284E3A),
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    isServing ? 'Proceed To' : 'Patients Ahead',
                    style: TextStyle(
                      fontSize: rs.sp(11),
                      color: AppPalette.of(context).color(0xFF5A635B),
                    ),
                  ),
                  Text(
                    isServing
                        ? (ticket['clinic_room'] ?? 'Clinic Room 1')
                        : '$patientsAhead',
                    style: TextStyle(
                      fontSize: rs.sp(isServing ? 14 : 20),
                      fontWeight: FontWeight.bold,
                      color: AppPalette.of(context).color(0xFF191C1A),
                    ),
                  ),
                ],
              ),
            ],
          ),
          SizedBox(height: rs.h(6)),
          Text(
            'Practitioner: ${ticket['doctor_name']} • Est: ~${waitMins > 0 ? waitMins : 5} mins',
            style: TextStyle(
              fontSize: rs.sp(12),
              color: AppPalette.of(context).color(0xFF5A635B),
            ),
          ),
        ],
      ),
    );
  }
}
