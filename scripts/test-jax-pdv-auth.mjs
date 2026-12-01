import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { createJaxPdvHandler, commandDigest, jaxPdvPath } from '../server/jax/http.mjs';
import {
  assertGrantActive,
  jaxInstallation,
  jaxPdvGrantSchema,
  setJaxPdvGrant,
} from '../server/jax/grants.mjs';

const dir = await mkdtemp(join(tmpdir(), 'pdv-jax-proof-'));
const db = createClient({ url: 'file:' + join(dir, 'fixture.sqlite') });
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const credentialId = createHash('sha256')
  .update(publicKey.export({ format: 'der', type: 'spki' }))
  .digest('hex');
const grantId = randomUUID(),
  ownerId = 'synthetic-owner',
  actorId = 'synthetic-jax',
  tenant = 'synthetic-company';
const specification = {
  tenant,
  actorId,
  ownerId,
  credentialId,
  grantId,
  installation: jaxInstallation,
  permissions: ['cancelPayment'],
  expectedGrantId: null,
  enabled: true,
};
const keyFile = join(dir, 'verification.pem');
const env = {
  JAX_PDV_CANCELLATIONS_ENABLED: 'true',
  JAX_PDV_PUBLIC_KEY_SHA256: credentialId,
  JAX_PDV_PUBLIC_KEY_FILE: keyFile,
  OS_EMPRESA_ID: tenant,
  OS_TENANT_SLUG: 'becoartes',
  PDV_ORIGIN_INSTALLATION: jaxInstallation,
};
const command = {
  operation: 'cancel_partial_payment',
  idempotencyKey: 'fixture-1',
  input: {
    paymentId: 'fiction',
    reasonCode: 'forma_errada',
    reasonLabel: 'Forma errada',
    reasonNotes: 'Apenas fixture',
  },
};
async function write(fn) {
  const tx = await db.transaction('write');
  try {
    const data = await fn(tx);
    await tx.commit();
    return data;
  } finally {
    tx.close();
  }
}
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function proof({ claims = {}, header = {}, body = command, key = privateKey } = {}) {
  const iat = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'EdDSA', typ: 'jax-pdv-command+jwt', ...header });
  const p = b64({
    iss: 'jax-dot',
    sub: 'jax-dot',
    aud: 'urn:becoartes:pdv:cancellations:v1',
    scope: 'pdv.cancellations',
    tenant,
    installation: jaxInstallation,
    grantId,
    grantVersion: grantId,
    credentialId,
    actorId,
    operation: body.operation,
    permissions: ['cancelPayment'],
    digest: commandDigest(body),
    jti: randomUUID(),
    iat,
    exp: iat + 60,
    ...claims,
  });
  return h + '.' + p + '.' + sign(null, Buffer.from(h + '.' + p), key).toString('base64url');
}
let http;
try {
  await writeFile(keyFile, publicKey.export({ type: 'spki', format: 'pem' }), { mode: 0o600 });
  for (const sql of [
    'CREATE TABLE empresas(id TEXT PRIMARY KEY,slug TEXT,status TEXT)',
    'CREATE TABLE users(id TEXT PRIMARY KEY,empresa_id TEXT,role TEXT,ativo INTEGER)',
    'CREATE TABLE pdv_origin_installations(installation TEXT PRIMARY KEY,empresa_id TEXT,commissioned_at TEXT)',
    ...jaxPdvGrantSchema,
  ])
    await db.execute(sql);
  await db.batch(
    [
      {
        sql: 'INSERT INTO empresas VALUES(?,?,?),(?,?,?)',
        args: [tenant, 'becoartes', 'ativo', 'foreign', 'other', 'ativo'],
      },
      {
        sql: 'INSERT INTO users VALUES(?,?,?,1),(?,?,?,1),(?,?,?,1)',
        args: [
          actorId,
          tenant,
          'service_jax',
          ownerId,
          tenant,
          'super_admin',
          'foreign-owner',
          'foreign',
          'super_admin',
        ],
      },
      {
        sql: "INSERT INTO pdv_origin_installations VALUES(?,?,datetime('now','-1 hour'))",
        args: [jaxInstallation, tenant],
      },
    ],
    'write',
  );
  const handle = createJaxPdvHandler({
    env,
    service: {
      execute: (principal, body) =>
        write(async (tx) => {
          await assertGrantActive(tx, principal, body.operation);
          return { receiptId: 'fixture-receipt', operation: body.operation };
        }),
    },
  });
  http = createServer(async (req, res) => {
    if (!(await handle(req, res, new URL(req.url, 'http://localhost')))) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const endpoint = 'http://127.0.0.1:' + http.address().port + jaxPdvPath;
  async function call({ token = proof(), body = command, path = '', extraHeaders = {} } = {}) {
    return fetch(endpoint + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, ...extraHeaders },
      body: JSON.stringify(body),
    });
  }
  assert.equal((await call()).status, 403);
  await assert.rejects(write((tx) => setJaxPdvGrant(tx, { ...specification, ownerId: 'foreign-owner' })));
  await assert.rejects(write((tx) => setJaxPdvGrant(tx, { ...specification, tenant: 'foreign' })));
  await write((tx) => setJaxPdvGrant(tx, specification));
  await write((tx) => setJaxPdvGrant(tx, specification));
  const token = proof(),
    first = await call({ token });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).receiptId, 'fixture-receipt');
  assert.equal((await call({ token })).status, 409);
  assert.equal(
    (await call({ token, body: { ...command, input: { ...command.input, paymentId: 'altered' } } })).status,
    403,
  );
  assert.equal(
    (
      await call({
        token: generateKeyPairSync('ed25519')
          .publicKey.export({ format: 'der', type: 'spki' })
          .toString('base64url'),
      })
    ).status,
    403,
  );
  assert.equal(
    (await call({ token: proof({ key: generateKeyPairSync('ed25519').privateKey }) })).status,
    403,
  );
  for (const claims of [
    { tenant: 'foreign' },
    { sub: 'zuri' },
    { iss: 'owner' },
    { aud: 'different' },
    { installation: 'other' },
    { scope: 'all' },
    { actorId: ownerId },
    { credentialId: '0'.repeat(64) },
    { grantId: randomUUID() },
    { grantVersion: randomUUID() },
    { permissions: ['cancelPayment', 'cancelTableItemAsOwner'] },
    { permissions: ['cancelTableItem'] },
    { permissions: ['cancelPayment', 'viewOtherOperatorTables'] },
    { operation: 'cancel_order_item' },
    { iat: 0, exp: 1 },
    { exp: Math.floor(Date.now() / 1000) + 120 },
    { jti: 'x' },
    { injected: true },
  ]) {
    assert.equal((await call({ token: proof({ claims }) })).status, 403, JSON.stringify(claims));
  }
  for (const extraHeaders of [{ origin: 'https://example.invalid' }, { cookie: 'synthetic=1' }])
    assert.equal((await call({ extraHeaders })).status, 403);
  assert.equal((await call({ path: '?scope=all' })).status, 403);
  assert.equal((await call({ token: proof({ header: { jwk: {} } }) })).status, 403);
  assert.equal(
    (await call({ body: { ...command, input: { ...command.input, actorId: ownerId } } })).status,
    400,
  );
  assert.equal(
    (await call({ body: { ...command, input: { ...command.input, reasonNotes: 'x'.repeat(17500) } } }))
      .status,
    413,
  );
  await db.execute({ sql: 'UPDATE users SET ativo=0 WHERE id=?', args: [actorId] });
  assert.equal((await call()).status, 403);
  await db.execute({ sql: 'UPDATE users SET ativo=1 WHERE id=?', args: [actorId] });
  const next = randomUUID();
  await write((tx) => setJaxPdvGrant(tx, { ...specification, grantId: next, expectedGrantId: grantId }));
  assert.equal((await call()).status, 403);
  await assert.rejects(write((tx) => setJaxPdvGrant(tx, { ...specification, expectedGrantId: next })));
  const current = { grantId: next, grantVersion: next };
  assert.equal((await call({ token: proof({ claims: current }) })).status, 200);
  await write((tx) =>
    setJaxPdvGrant(tx, { ...specification, grantId: next, expectedGrantId: next, enabled: false }),
  );
  assert.equal((await call({ token: proof({ claims: current }) })).status, 403);
  await assert.rejects(
    write((tx) => setJaxPdvGrant(tx, { ...specification, grantId: next, expectedGrantId: next })),
  );
  console.log(
    'PASS PDV Jax HTTP auth: pinned Ed25519, exact signed command, active technical actor and owner, two tenants, commissioning, single-use proof, rotation and revocation',
  );
} finally {
  if (http) {
    http.closeAllConnections();
    await new Promise((resolve) => http.close(resolve));
  }
  db.close();
  await rm(dir, { recursive: true, force: true });
}
