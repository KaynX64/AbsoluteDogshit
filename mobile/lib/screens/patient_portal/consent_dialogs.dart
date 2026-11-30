part of '../patient_portal_screen.dart';

extension _PortalConsentDialogs on _PatientPortalScreenState {
  void _showConsentModal({bool isMandatory = false}) {
    final rs = Rs.of(context);
    showDialog(
      context: context,
      barrierDismissible: !isMandatory,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(rs.r(20)),
        ),
        backgroundColor: AppPalette.of(context).surface,
        title: Row(
          children: [
            Icon(
              Icons.privacy_tip_outlined,
              color: AppPalette.of(context).color(0xFF284E3A),
            ),
            SizedBox(width: rs.w(8)),
            Expanded(
              child: Text(
                'Data Privacy Notice',
                style: TextStyle(
                  fontSize: rs.sp(16),
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
          ],
        ),
        content: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Republic Act No. 10173 (Data Privacy Act of 2012)',
                style: TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 13,
                  color: AppPalette.of(context).color(0xFF284E3A),
                ),
              ),
              const SizedBox(height: 10),
              Text(
                'Pangasinan State University Infirmary collects and processes your Protected Health Information (PHI) '
                'for clinical consultation, emergency dispatch, and digital certification.\n\n'
                '• All clinical data is encrypted with AES-256-GCM.\n'
                '• Stored under statutory 5-year retention lifecycle.\n'
                '• Access monitored with immutable SHA-256 hash chains.',
                style: TextStyle(
                  fontSize: 13.5,
                  height: 1.5,
                  color: AppPalette.of(context).color(0xFF5A635B),
                ),
              ),
            ],
          ),
        ),
        actions: [
          if (isMandatory)
            TextButton(
              onPressed: _signOut,
              child: const Text(
                'Decline (Exit)',
                style: TextStyle(color: Colors.red),
              ),
            )
          else
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Close'),
            ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppPalette.of(context).background(0xFF284E3A),
              foregroundColor: AppPalette.of(context).onPrimary,
              shape: const StadiumBorder(),
            ),
            onPressed: () async {
              Navigator.pop(ctx);
              await _recordConsent();
            },
            child: const Text('Agree & Consent'),
          ),
        ],
      ),
    );
  }

  void _showRevokeDialog() {
    final rs = Rs.of(context);
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(rs.r(20)),
        ),
        backgroundColor: AppPalette.of(context).surface,
        title: Text(
          'Revoke Consent?',
          style: TextStyle(
            fontWeight: FontWeight.w800,
            color: AppPalette.of(context).color(0xFF7A2E26),
            fontSize: rs.sp(16),
          ),
        ),
        content: Text(
          'Under R.A. 10173, revoking consent will suspend your access to digital health passes, prescriptions, and online scheduling.',
          style: TextStyle(
            fontSize: rs.sp(13),
            color: AppPalette.of(context).color(0xFF5A635B),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppPalette.of(context).background(0xFF7A2E26),
              foregroundColor: Colors.white,
              shape: const StadiumBorder(),
            ),
            onPressed: () {
              Navigator.pop(ctx);
              _revokeConsent();
            },
            child: const Text('Confirm Revocation'),
          ),
        ],
      ),
    );
  }
}
