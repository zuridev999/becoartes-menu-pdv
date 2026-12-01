export const jaxInstallation = 'becoartes-operational';
export const jaxPermissions = Object.freeze([
  'cancelPayment',
  'cancelTableItem',
  'cancelTableItemAsOwner',
  'viewOtherOperatorTables',
]);
export const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const reference = /^[A-Za-z0-9_-]{1,100}$/;
export const fingerprint = /^[a-f0-9]{64}$/;

export const jaxPdvGrantSchema = [
  `CREATE TABLE IF NOT EXISTS pdv_jax_grants(
    grant_id TEXT PRIMARY KEY NOT NULL, empresa_id TEXT NOT NULL, installation TEXT NOT NULL,
    actor_id TEXT NOT NULL, credential_id TEXT NOT NULL, owner_id TEXT NOT NULL, permissions_json TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), is_current INTEGER NOT NULL CHECK(is_current IN (0,1)),
    changed_at INTEGER NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS pdv_jax_grants_current_idx ON pdv_jax_grants(empresa_id,installation) WHERE is_current=1',
  `CREATE TABLE IF NOT EXISTS pdv_jax_used_proofs(
    credential_id TEXT NOT NULL, jti TEXT NOT NULL, expires_at INTEGER NOT NULL, intent TEXT NOT NULL,
    PRIMARY KEY(credential_id,jti))`,
  'CREATE INDEX IF NOT EXISTS pdv_jax_used_proofs_expiry ON pdv_jax_used_proofs(expires_at)',
];

export class JaxPdvError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.statusCode = status;
    this.code = code;
  }
}
const reject = (status = 403, code = 'forbidden') => {
  throw new JaxPdvError(status, code);
};
const matches = (regex, value) => typeof value === 'string' && regex.test(value);
export function checkedPermissions(values) {
  if (
    !Array.isArray(values) ||
    !values.length ||
    values.length > jaxPermissions.length ||
    values.some((value) => !jaxPermissions.includes(value)) ||
    new Set(values).size !== values.length
  )
    reject();
  return [...values].sort();
}
export function operationPermissions(operation) {
  if (operation === 'cancel_partial_payment') return ['cancelPayment'];
  if (['cancel_order_item', 'cancel_item_modifier', 'cancel_item_product'].includes(operation))
    return ['cancelTableItem', 'cancelTableItemAsOwner'];
  reject(400, 'invalid_command');
}

async function commissioned(tx, tenant, installation) {
  const { rows } = await tx.execute({
    sql: `SELECT 1 FROM empresas e JOIN pdv_origin_installations i ON i.empresa_id=e.id
    WHERE e.id=? AND e.slug='becoartes' AND e.status='ativo' AND i.installation=?
    AND julianday(i.commissioned_at)<=julianday('now') AND (SELECT COUNT(*) FROM empresas WHERE slug='becoartes')=1`,
    args: [tenant, installation],
  });
  if (rows.length !== 1) reject();
}

async function activeUser(tx, tenant, id, role) {
  const { rows } = await tx.execute({
    sql: 'SELECT id FROM users WHERE id=? AND empresa_id=? AND role=? AND ativo=1',
    args: [id, tenant, role],
  });
  if (rows.length !== 1) reject();
}

// Trusted OS owner-management call. Caller holds the active ledger lock and supplies a write transaction.
// Opaque grant revisions are compared by exact equality. Old revisions remain recorded permanently.
export async function setJaxPdvGrant(
  tx,
  { tenant, installation, grantId, expectedGrantId, credentialId, actorId, ownerId, permissions, enabled },
) {
  if (
    !matches(reference, tenant) ||
    installation !== jaxInstallation ||
    !uuid.test(grantId) ||
    !(expectedGrantId === null || uuid.test(expectedGrantId)) ||
    !fingerprint.test(credentialId) ||
    !matches(reference, actorId) ||
    !matches(reference, ownerId) ||
    typeof enabled !== 'boolean'
  )
    reject();
  const projected = JSON.stringify(checkedPermissions(permissions));
  await commissioned(tx, tenant, installation);
  await activeUser(tx, tenant, ownerId, 'super_admin');
  if (enabled) await activeUser(tx, tenant, actorId, 'service_jax');
  const {
    rows: [current],
  } = await tx.execute({
    sql: 'SELECT * FROM pdv_jax_grants WHERE empresa_id=? AND installation=? AND is_current=1',
    args: [tenant, installation],
  });
  if (
    current?.grant_id === grantId &&
    current.enabled === Number(enabled) &&
    current.actor_id === actorId &&
    current.credential_id === credentialId &&
    current.owner_id === ownerId &&
    current.permissions_json === projected
  )
    return;
  if ((current?.grant_id ?? null) !== expectedGrantId) reject(409, 'grant_version_conflict');
  if (current?.grant_id === grantId) {
    if (
      enabled ||
      current.enabled !== 1 ||
      current.credential_id !== credentialId ||
      current.actor_id !== actorId
    )
      reject(409, 'grant_version_conflict');
    await tx.execute({
      sql: 'UPDATE pdv_jax_grants SET enabled=0,owner_id=?,changed_at=? WHERE grant_id=? AND is_current=1',
      args: [ownerId, Date.now(), grantId],
    });
    return;
  }
  const existing = await tx.execute({
    sql: 'SELECT 1 FROM pdv_jax_grants WHERE grant_id=?',
    args: [grantId],
  });
  if (existing.rows.length) reject(409, 'grant_version_conflict');
  if (current)
    await tx.execute({
      sql: 'UPDATE pdv_jax_grants SET is_current=0,enabled=0 WHERE grant_id=?',
      args: [current.grant_id],
    });
  await tx.execute({
    sql: `INSERT INTO pdv_jax_grants(grant_id,empresa_id,installation,actor_id,credential_id,owner_id,permissions_json,enabled,is_current,changed_at)
    VALUES(?,?,?,?,?,?,?,?,1,?)`,
    args: [
      grantId,
      tenant,
      installation,
      actorId,
      credentialId,
      ownerId,
      projected,
      Number(enabled),
      Date.now(),
    ],
  });
}

export async function assertGrantActive(tx, p, operation) {
  if (
    p.grantId !== p.grantVersion ||
    p.installation !== jaxInstallation ||
    !Number.isSafeInteger(p.proofExpires) ||
    Date.now() >= p.proofExpires ||
    !uuid.test(p.proofJti) ||
    !fingerprint.test(p.proofDigest) ||
    !operationPermissions(operation).every((v) => p.permissions.includes(v))
  )
    reject();
  await commissioned(tx, p.empresaId, p.installation);
  const {
    rows: [grant],
  } = await tx.execute({
    sql: `SELECT g.permissions_json FROM pdv_jax_grants g
    JOIN users owner ON owner.id=g.owner_id AND owner.empresa_id=g.empresa_id AND owner.ativo=1 AND owner.role='super_admin'
    JOIN users actor ON actor.id=g.actor_id AND actor.empresa_id=g.empresa_id AND actor.ativo=1 AND actor.role='service_jax'
    WHERE g.grant_id=? AND g.actor_id=? AND g.empresa_id=? AND g.installation=? AND g.credential_id=? AND g.enabled=1 AND g.is_current=1`,
    args: [p.grantId, p.actorId, p.empresaId, p.installation, p.credentialId],
  });
  if (!grant) reject();
  const allowed = checkedPermissions(JSON.parse(grant.permissions_json));
  if (!checkedPermissions(p.permissions).every((v) => allowed.includes(v))) reject();
  await tx.execute({ sql: 'DELETE FROM pdv_jax_used_proofs WHERE expires_at<=?', args: [Date.now()] });
  const insert = await tx.execute({
    sql: `INSERT INTO pdv_jax_used_proofs(credential_id,jti,expires_at,intent) VALUES(?,?,?,?) ON CONFLICT DO NOTHING`,
    args: [p.credentialId, p.proofJti, p.proofExpires, p.proofDigest],
  });
  if (insert.rowsAffected !== 1) reject(409, 'proof_replayed');
  if (Date.now() >= p.proofExpires) reject();
}
