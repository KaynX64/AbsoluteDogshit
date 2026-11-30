part of '../patient_portal_screen.dart';

class _PortalProfile extends StatelessWidget {
  const _PortalProfile({
    required this.initials,
    required this.user,
    required this.profileData,
    required this.identity,
    required this.loadingProfile,
    required this.hasConsented,
    required this.selectTab,
    required this.fetchProfile,
    required this.checkPrivacyConsent,
    required this.handleSignOut,
    required this.showConsentModal,
    required this.showRevokeDialog,
  });

  final String initials;
  final Map<String, dynamic> user;
  final Map<String, dynamic>? profileData;
  final _PatientIdentity identity;
  final bool loadingProfile;
  final bool hasConsented;
  final ValueChanged<int> selectTab;
  final Future<void> Function() fetchProfile;
  final Future<void> Function() checkPrivacyConsent;
  final Future<void> Function() handleSignOut;
  final void Function({bool isMandatory}) showConsentModal;
  final VoidCallback showRevokeDialog;

  @override
  Widget build(BuildContext context) {
    final rs = Rs.of(context);
    final primaryGreen = AppPalette.of(context).color(0xFF284E3A);
    final softSage = AppPalette.of(context).color(0xFFE5EDE4);
    final textSub = AppPalette.of(context).color(0xFF5A635B);

    if (loadingProfile && profileData == null) {
      return Center(child: CircularProgressIndicator(color: primaryGreen));
    }

    final hp = profileData?['healthProfile'] ?? {};
    final u = profileData?['user'] ?? user;
    final maxContentWidth = rs.isTablet ? 560.0 : double.infinity;
    final bmi = double.tryParse('${hp['bmi'] ?? ''}');
    final bmiCategory = hp['bmi_category']?.toString();

    List<String> immunizations = [];
    final rawImm = hp['immunization_history'];
    if (rawImm is List) {
      immunizations = rawImm.map((e) => e.toString()).toList();
    } else if (rawImm is String && rawImm.isNotEmpty) {
      try {
        final decoded = jsonDecode(rawImm);
        if (decoded is List) {
          immunizations = decoded.map((e) => e.toString()).toList();
        }
      } catch (_) {
        immunizations = [rawImm];
      }
    }

    return Center(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxContentWidth),
        child: RefreshIndicator(
          color: primaryGreen,
          onRefresh: () async {
            await fetchProfile();
            await checkPrivacyConsent();
          },
          child: ListView(
            key: const PageStorageKey('profile'),
            padding: EdgeInsets.symmetric(
              horizontal: rs.w(20),
              vertical: rs.h(12),
            ),
            children: [
              Text(
                "A SPACE THAT'S YOURS",
                style: TextStyle(
                  fontSize: rs.sp(10.5),
                  fontWeight: FontWeight.w700,
                  letterSpacing: 1.8,
                  color: textSub,
                ),
              ),
              SizedBox(height: rs.h(4)),
              Text(
                'Your health. Your profile.',
                style: TextStyle(
                  fontSize: rs.sp(28),
                  fontWeight: FontWeight.w800,
                  color: AppPalette.of(context).color(0xFF191C1A),
                  letterSpacing: -0.5,
                ),
              ),
              SizedBox(height: rs.h(2)),
              Text(
                'The important details that help us care for you.',
                style: TextStyle(fontSize: rs.sp(14), color: textSub),
              ),
              SizedBox(height: rs.h(18)),

              // User card — role-aware
              Container(
                padding: EdgeInsets.all(rs.w(20)),
                decoration: BoxDecoration(
                  color: AppPalette.of(context).surface,
                  borderRadius: BorderRadius.circular(rs.r(24)),
                  border: Border.all(
                    color: AppPalette.of(context).color(0xFFE2EBE2),
                  ),
                ),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Container(
                          width: rs.w(54).clamp(46.0, 60.0),
                          height: rs.w(54).clamp(46.0, 60.0),
                          decoration: BoxDecoration(
                            color: AppPalette.of(context).color(0xFFE6DDCF),
                            shape: BoxShape.circle,
                          ),
                          alignment: Alignment.center,
                          child: Text(
                            initials,
                            style: TextStyle(
                              fontSize: rs.sp(18),
                              fontWeight: FontWeight.w800,
                              color: AppPalette.of(context).color(0xFF4A4133),
                            ),
                          ),
                        ),
                        SizedBox(width: rs.w(14)),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${u['first_name']} ${u['last_name']}',
                                style: TextStyle(
                                  fontSize: rs.sp(18),
                                  fontWeight: FontWeight.w800,
                                  color: AppPalette.of(context)
                                      .color(0xFF191C1A),
                                ),
                              ),
                              SizedBox(height: rs.h(2)),
                              // "Student · 22-LN-0123" / "Faculty" /
                              // "Support Staff · PSU-NT-2024-0187"
                              Text(
                                identity.roleWithIdentifier,
                                style: TextStyle(
                                  fontSize: rs.sp(12.5),
                                  color: textSub,
                                ),
                              ),
                              if (identity.affiliation.isNotEmpty)
                                Text(
                                  identity.affiliation,
                                  style: TextStyle(
                                    fontSize: rs.sp(12),
                                    color: textSub,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    _qualifiedResponderBadge(
                      top: rs.h(14),
                      child: Container(
                        width: double.infinity,
                        padding: EdgeInsets.symmetric(
                          horizontal: rs.w(12),
                          vertical: rs.h(10),
                        ),
                        decoration: BoxDecoration(
                          color: AppPalette.of(context).color(0xFFF2F7F1),
                          border: Border.all(
                            color: AppPalette.of(context).color(0xFFDCE8DB),
                          ),
                          borderRadius: BorderRadius.circular(rs.r(14)),
                        ),
                        child: Row(
                          children: [
                            Container(
                              width: rs.w(34),
                              height: rs.w(34),
                              decoration: BoxDecoration(
                                color: softSage,
                                borderRadius: BorderRadius.circular(rs.r(11)),
                              ),
                              child: Icon(
                                Icons.health_and_safety_rounded,
                                size: rs.w(19),
                                color: primaryGreen,
                              ),
                            ),
                            SizedBox(width: rs.w(10)),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Qualified Responder',
                                    style: TextStyle(
                                      fontSize: rs.sp(13),
                                      fontWeight: FontWeight.w700,
                                      color: primaryGreen,
                                    ),
                                  ),
                                  SizedBox(height: rs.h(2)),
                                  Text(
                                    'Campus emergency support',
                                    style: TextStyle(
                                      fontSize: rs.sp(11.5),
                                      color: textSub,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            Icon(
                              Icons.verified_rounded,
                              size: rs.w(18),
                              color: primaryGreen,
                            ),
                          ],
                        ),
                      ),
                    ),
                    const ResponderHubButton(),
                    SizedBox(height: rs.h(16)),
                    SizedBox(
                      width: double.infinity,
                      height: rs.h(44).clamp(40.0, 50.0),
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: softSage,
                          foregroundColor: primaryGreen,
                          elevation: 0,
                          shape: const StadiumBorder(),
                        ),
                        onPressed: () => selectTab(0),
                        icon: const Icon(Icons.qr_code_2_rounded, size: 18),
                        label: Text(
                          'View health pass',
                          style: TextStyle(
                            fontSize: rs.sp(13),
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              SizedBox(height: rs.h(20)),

              // Clinical details
              Container(
                padding: EdgeInsets.all(rs.w(20)),
                decoration: BoxDecoration(
                  color: AppPalette.of(context).surface,
                  borderRadius: BorderRadius.circular(rs.r(24)),
                  border: Border.all(
                    color: AppPalette.of(context).color(0xFFE2EBE2),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Clinical details',
                      style: TextStyle(
                        fontSize: rs.sp(16),
                        fontWeight: FontWeight.w800,
                        color: AppPalette.of(context).color(0xFF191C1A),
                      ),
                    ),
                    SizedBox(height: rs.h(16)),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Date of Birth / Age',
                                style: TextStyle(
                                  fontSize: rs.sp(11.5),
                                  color: textSub,
                                ),
                              ),
                              SizedBox(height: rs.h(4)),
                              Text(
                                hp['date_of_birth'] != null
                                    ? "${hp['date_of_birth'].toString().split('T')[0]}${hp['age'] != null ? ' (${hp['age']} yrs)' : ''}"
                                    : 'Not recorded',
                                style: TextStyle(
                                  fontSize: rs.sp(14),
                                  fontWeight: FontWeight.w600,
                                  color: AppPalette.of(context)
                                      .color(0xFF191C1A),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(12)),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Sex',
                                style: TextStyle(
                                  fontSize: rs.sp(11.5),
                                  color: textSub,
                                ),
                              ),
                              SizedBox(height: rs.h(4)),
                              Text(
                                hp['sex'] ?? 'Not recorded',
                                style: TextStyle(
                                  fontSize: rs.sp(14),
                                  fontWeight: FontWeight.w600,
                                  color: AppPalette.of(context)
                                      .color(0xFF191C1A),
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
                                'BMI',
                                style: TextStyle(
                                  fontSize: rs.sp(11.5),
                                  color: textSub,
                                ),
                              ),
                              SizedBox(height: rs.h(4)),
                              Text(
                                bmi != null && bmi > 0
                                    ? '${bmi.toStringAsFixed(1)}${bmiCategory == null ? '' : ' · $bmiCategory'}'
                                    : 'Not available',
                                style: TextStyle(
                                  fontSize: rs.sp(14),
                                  fontWeight: FontWeight.w600,
                                  color: AppPalette.of(context)
                                      .color(0xFF191C1A),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(6)),
                    Text(
                      'Adult BMI ranges are the same for MALE and FEMALE.',
                      style: TextStyle(fontSize: rs.sp(11), color: textSub),
                    ),
                    SizedBox(height: rs.h(16)),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Blood type',
                                style: TextStyle(
                                  fontSize: rs.sp(11.5),
                                  color: textSub,
                                ),
                              ),
                              SizedBox(height: rs.h(4)),
                              Text(
                                hp['blood_type'] ?? '—',
                                style: TextStyle(
                                  fontSize: rs.sp(17),
                                  fontWeight: FontWeight.w800,
                                  color: AppPalette.of(context)
                                      .color(0xFF191C1A),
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
                                  fontSize: rs.sp(11.5),
                                  color: textSub,
                                ),
                              ),
                              SizedBox(height: rs.h(4)),
                              Text(
                                (hp['allergies'] != null &&
                                        hp['allergies'].toString().isNotEmpty)
                                    ? hp['allergies']
                                    : 'None',
                                style: TextStyle(
                                  fontSize: rs.sp(15),
                                  fontWeight: FontWeight.w700,
                                  color: AppPalette.of(context)
                                      .color(0xFF7A2E26),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(16)),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Condition',
                                style: TextStyle(
                                  fontSize: rs.sp(11.5),
                                  color: textSub,
                                ),
                              ),
                              SizedBox(height: rs.h(4)),
                              Text(
                                hp['chronic_conditions'] ?? 'None',
                                style: TextStyle(
                                  fontSize: rs.sp(14),
                                  fontWeight: FontWeight.w600,
                                  color: AppPalette.of(context)
                                      .color(0xFF191C1A),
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
                                'Height',
                                style: TextStyle(
                                  fontSize: rs.sp(11.5),
                                  color: textSub,
                                ),
                              ),
                              SizedBox(height: rs.h(4)),
                              Text(
                                hp['height'] != null
                                    ? '${hp['height']} cm'
                                    : '—',
                                style: TextStyle(
                                  fontSize: rs.sp(14),
                                  fontWeight: FontWeight.w600,
                                  color: AppPalette.of(context)
                                      .color(0xFF191C1A),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(16)),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Weight',
                          style: TextStyle(
                            fontSize: rs.sp(11.5),
                            color: textSub,
                          ),
                        ),
                        SizedBox(height: rs.h(4)),
                        Text(
                          hp['weight'] != null ? '${hp['weight']} kg' : '—',
                          style: TextStyle(
                            fontSize: rs.sp(14),
                            fontWeight: FontWeight.w600,
                            color: AppPalette.of(context).color(0xFF191C1A),
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(14)),
                    Row(
                      children: [
                        Icon(Icons.update, size: rs.w(13), color: textSub),
                        SizedBox(width: rs.w(5)),
                        Expanded(
                          child: Text(
                            'Last verified by clinic staff: ${_formatRelativeDate(hp['updated_at']?.toString())}',
                            style: TextStyle(
                              fontSize: rs.sp(11),
                              color: textSub,
                              fontStyle: FontStyle.italic,
                            ),
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(14)),
                    Container(
                      padding: EdgeInsets.symmetric(
                        horizontal: rs.w(14),
                        vertical: rs.h(10),
                      ),
                      decoration: BoxDecoration(
                        color: softSage,
                        borderRadius: BorderRadius.circular(rs.r(14)),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.verified_outlined,
                            size: rs.w(16),
                            color: primaryGreen,
                          ),
                          SizedBox(width: rs.w(8)),
                          Expanded(
                            child: Text(
                              'Clinical details can only be updated in person by campus infirmary staff.',
                              style: TextStyle(
                                fontSize: rs.sp(11.5),
                                color: primaryGreen,
                                fontWeight: FontWeight.w500,
                                height: 1.3,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              SizedBox(height: rs.h(20)),

              // Immunizations
              Container(
                padding: EdgeInsets.all(rs.w(20)),
                decoration: BoxDecoration(
                  color: AppPalette.of(context).surface,
                  borderRadius: BorderRadius.circular(rs.r(24)),
                  border: Border.all(
                    color: AppPalette.of(context).color(0xFFE2EBE2),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Immunizations',
                      style: TextStyle(
                        fontSize: rs.sp(16),
                        fontWeight: FontWeight.w800,
                        color: AppPalette.of(context).color(0xFF191C1A),
                      ),
                    ),
                    SizedBox(height: rs.h(14)),
                    if (immunizations.isEmpty)
                      Text(
                        'No records logged.',
                        style: TextStyle(fontSize: rs.sp(13), color: textSub),
                      )
                    else
                      ...immunizations.map(
                        (imm) => Padding(
                          padding: EdgeInsets.only(bottom: rs.h(10)),
                          child: Row(
                            children: [
                              Container(
                                padding: EdgeInsets.all(rs.w(4)),
                                decoration: BoxDecoration(
                                  color: softSage,
                                  borderRadius: BorderRadius.circular(rs.r(6)),
                                ),
                                child: Icon(
                                  Icons.check,
                                  size: rs.w(14),
                                  color: primaryGreen,
                                ),
                              ),
                              SizedBox(width: rs.w(10)),
                              Expanded(
                                child: Text(
                                  imm,
                                  style: TextStyle(
                                    fontSize: rs.sp(13.5),
                                    fontWeight: FontWeight.w600,
                                    color: AppPalette.of(context)
                                        .color(0xFF191C1A),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              SizedBox(height: rs.h(20)),

              // Contact details
              Container(
                padding: EdgeInsets.all(rs.w(20)),
                decoration: BoxDecoration(
                  color: AppPalette.of(context).surface,
                  borderRadius: BorderRadius.circular(rs.r(24)),
                  border: Border.all(
                    color: AppPalette.of(context).color(0xFFE2EBE2),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          'Contact details',
                          style: TextStyle(
                            fontSize: rs.sp(16),
                            fontWeight: FontWeight.w800,
                            color: AppPalette.of(context).color(0xFF191C1A),
                          ),
                        ),
                        TextButton(
                          onPressed: () async {
                            final updated = await Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => EditProfileScreen(
                                  user: u,
                                  healthProfile: hp,
                                ),
                              ),
                            );
                            if (updated == true) fetchProfile();
                          },
                          child: Text(
                            'Edit',
                            style: TextStyle(
                              color: primaryGreen,
                              fontWeight: FontWeight.w700,
                              fontSize: rs.sp(14),
                            ),
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: rs.h(8)),
                    Text(
                      'YOUR MOBILE NUMBER',
                      style: TextStyle(
                        fontSize: rs.sp(10.5),
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1.2,
                        color: textSub,
                      ),
                    ),
                    SizedBox(height: rs.h(4)),
                    Text(
                      u['phone'] ?? '—',
                      style: TextStyle(
                        fontSize: rs.sp(14),
                        fontWeight: FontWeight.w600,
                        color: AppPalette.of(context).color(0xFF191C1A),
                      ),
                    ),
                    SizedBox(height: rs.h(14)),
                    Text(
                      'EMERGENCY CONTACT',
                      style: TextStyle(
                        fontSize: rs.sp(10.5),
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1.2,
                        color: textSub,
                      ),
                    ),
                    SizedBox(height: rs.h(4)),
                    Text(
                      hp['emergency_contact_name'] ?? '—',
                      style: TextStyle(
                        fontSize: rs.sp(14),
                        fontWeight: FontWeight.w600,
                        color: AppPalette.of(context).color(0xFF191C1A),
                      ),
                    ),
                    Text(
                      hp['emergency_contact_phone'] ?? '—',
                      style: TextStyle(fontSize: rs.sp(13), color: textSub),
                    ),
                  ],
                ),
              ),
              SizedBox(height: rs.h(20)),

              // Settings links
              Material(
                color: AppPalette.of(context).surface,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(rs.r(24)),
                  side: BorderSide(
                    color: AppPalette.of(context).color(0xFFE2EBE2),
                  ),
                ),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: [
                    ListTile(
                      leading: Icon(
                        Icons.lock_outline_rounded,
                        size: rs.w(20),
                        color: primaryGreen,
                      ),
                      title: Text(
                        'Change password',
                        style: TextStyle(
                          fontSize: rs.sp(14),
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      trailing: Icon(
                        Icons.chevron_right,
                        size: rs.w(18),
                        color: textSub,
                      ),
                      onTap: () => Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => const ChangePasswordScreen(),
                        ),
                      ),
                    ),
                    const Divider(height: 1, indent: 52),
                    ListTile(
                      leading: Icon(
                        Icons.privacy_tip_outlined,
                        size: rs.w(20),
                        color: primaryGreen,
                      ),
                      title: Text(
                        'Data privacy terms (R.A. 10173)',
                        style: TextStyle(
                          fontSize: rs.sp(14),
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      subtitle: Text(
                        hasConsented
                            ? 'Consent active · Encrypted with AES-256'
                            : 'Consent pending verification',
                        style: TextStyle(
                          fontSize: rs.sp(11.5),
                          color: hasConsented
                              ? AppPalette.of(context).color(0xFF284E3A)
                              : AppPalette.of(context).color(0xFF7A2E26),
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (hasConsented)
                            TextButton(
                              onPressed: showRevokeDialog,
                              child: Text(
                                'Revoke',
                                style: TextStyle(
                                  color: AppPalette.of(context)
                                      .color(0xFF7A2E26),
                                  fontSize: rs.sp(12),
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          Icon(
                            Icons.chevron_right,
                            size: rs.w(18),
                            color: textSub,
                          ),
                        ],
                      ),
                      onTap: () => showConsentModal(isMandatory: false),
                    ),
                    const Divider(height: 1, indent: 52),
                    ListTile(
                      leading: Icon(
                        Icons.logout_rounded,
                        size: rs.w(20),
                        color: Colors.red,
                      ),
                      title: Text(
                        'Sign out of portal',
                        style: TextStyle(
                          fontSize: rs.sp(14),
                          fontWeight: FontWeight.w600,
                          color: Colors.red,
                        ),
                      ),
                      trailing: Icon(
                        Icons.chevron_right,
                        size: rs.w(18),
                        color: Colors.red,
                      ),
                      onTap: handleSignOut,
                    ),
                  ],
                ),
              ),
              SizedBox(height: rs.h(28)),
            ],
          ),
        ),
      ),
    );
  }
}
