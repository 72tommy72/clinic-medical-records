/**
 * Where each role starts, and which part of the app a role may be sent back to.
 * Kept in one place so the sign-in screen and the route guards cannot drift apart.
 */

/** The first screen a role sees after signing in. */
export function homeForRole(role: string | undefined): string {
  switch (role) {
    case 'admin':
      return '/admin/dashboard';
    case 'doctor':
      return '/clinic/today';
    case 'lab':
      return '/clinic/lab';
    case 'receptionist':
      return '/admin/appointments';
    default:
      return '/';
  }
}

/**
 * Whether `path` is somewhere this role may be sent, mirroring the route guards:
 * the console belongs to administrators and the front desk, the clinical workspace
 * to doctors, lab staff and administrators, and everything else is the patient app.
 */
export function canOpen(role: string | undefined, path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//')) return false;
  if (path.startsWith('/admin')) return role === 'admin' || role === 'receptionist';
  if (path.startsWith('/clinic')) return role === 'doctor' || role === 'lab' || role === 'admin';
  return role === 'patient';
}
