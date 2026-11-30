export const SESSION_PURPOSE = 'HEALTHLINK_SESSION';

// Check decoded JWT claims for the HealthLink session purpose and a supported sign-in method.
export function sessionAuthenticationAllowed(user) {
  if (user?.purpose !== SESSION_PURPOSE) return false;
  return user.auth_method === 'mobile_google' || user.auth_method === 'mobile_password' ||
    user.auth_method === 'desktop_password';
}
