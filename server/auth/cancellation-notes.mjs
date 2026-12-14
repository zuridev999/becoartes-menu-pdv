// This only controls free text. Each operation still checks its own authorization.
export const canOmitCancellationNotes = actor =>
  actor?.osRole === 'super_admin' ||
  (actor?.id === 'admin-bootstrap' && actor.permission === 'admin' && !actor.stationAccess);
