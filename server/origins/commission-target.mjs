// Production also uses the dedicated libSQL service on the shared Docker network.
export function commissionTarget(value, {allowLocal = false} = {}) {
  const target = new URL(value);
  const allowed = ['libsql:', 'https:'].includes(target.protocol) ||
    target.href === 'http://becoartes-libsql:8080/' || (allowLocal && target.protocol === 'file:');
  if (!allowed || target.username || target.password || target.search || target.hash) {
    throw new Error('Unexpected database URL format.');
  }
  return target;
}
