import { createHash, createPublicKey, verify } from 'node:crypto';
import { constants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { readJsonBody, sendJson } from '../http.mjs';
import { parseJaxPdvCommand } from './command-catalog.mjs';
import {
  checkedPermissions,
  fingerprint,
  jaxInstallation,
  JaxPdvError,
  operationPermissions,
  reference,
  uuid,
} from './grants.mjs';

export const jaxPdvPath = '/api/jax/pdv/cancellations';
const aud = 'urn:becoartes:pdv:cancellations:v1',
  typ = 'jax-pdv-command+jwt';
const claimKeys = [
  'iss',
  'sub',
  'aud',
  'scope',
  'tenant',
  'installation',
  'grantId',
  'grantVersion',
  'credentialId',
  'actorId',
  'operation',
  'permissions',
  'digest',
  'jti',
  'iat',
  'exp',
];
const fail = (status, code) => {
  throw new JaxPdvError(status, code);
};
const obj = (value) =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const exact = (value, keys) =>
  obj(value) && Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k));
const inFormat = (value, regex) => typeof value === 'string' && regex.test(value);
const hash = (data) => createHash('sha256').update(data).digest('hex');

function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  return obj(value)
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, ordered(value[key])]),
      )
    : value;
}
export const commandDigest = (command) => hash(JSON.stringify(ordered(command)));

// Only the public verification key is mounted on the BFF. Its fingerprint comes from the release manifest.
function loadPin(env) {
  const file = env.JAX_PDV_PUBLIC_KEY_FILE;
  if (!file || !isAbsolute(file) || !inFormat(env.JAX_PDV_PUBLIC_KEY_SHA256, fingerprint))
    throw Error('configuration');
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let contents;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o022) !== 0 || stat.size < 1 || stat.size > 512)
      throw Error('configuration');
    contents = readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
  if (!/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END PUBLIC KEY-----\s*$/.test(contents))
    throw Error('configuration');
  const key = createPublicKey(contents);
  if (
    key.asymmetricKeyType !== 'ed25519' ||
    hash(key.export({ type: 'spki', format: 'der' })) !== env.JAX_PDV_PUBLIC_KEY_SHA256
  )
    throw Error('configuration');
  return key;
}
function decode(segment) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) fail(403, 'forbidden');
  const bytes = Buffer.from(segment, 'base64url');
  if (bytes.toString('base64url') !== segment) fail(403, 'forbidden');
  return bytes;
}
function parseSigned(segment) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(segment)));
  } catch {
    fail(403, 'forbidden');
  }
}
function verifyProof(req, command, key, tenant, credentialId) {
  const auth = req.headers.authorization;
  const parts =
    typeof auth === 'string' &&
    auth.length <= 4096 &&
    /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(auth);
  if (!parts) fail(403, 'forbidden');
  const header = parseSigned(parts[1]);
  const sig = decode(parts[3]);
  if (
    !exact(header, ['alg', 'typ']) ||
    header.alg !== 'EdDSA' ||
    header.typ !== typ ||
    sig.length !== 64 ||
    !verify(null, Buffer.from(parts[1] + '.' + parts[2], 'ascii'), key, sig)
  )
    fail(403, 'forbidden');
  const p = parseSigned(parts[2]);
  const now = Math.floor(Date.now() / 1000);
  if (
    !exact(p, claimKeys) ||
    p.iss !== 'jax-dot' ||
    p.sub !== 'jax-dot' ||
    p.aud !== aud ||
    p.scope !== 'pdv.cancellations' ||
    p.tenant !== tenant ||
    p.installation !== jaxInstallation ||
    p.credentialId !== credentialId ||
    !inFormat(p.grantId, uuid) ||
    p.grantVersion !== p.grantId ||
    !inFormat(p.actorId, reference) ||
    !inFormat(p.jti, uuid) ||
    p.operation !== command.operation ||
    p.digest !== commandDigest(command) ||
    !Number.isSafeInteger(p.iat) ||
    !Number.isSafeInteger(p.exp) ||
    p.iat > now ||
    p.exp <= now ||
    p.exp <= p.iat ||
    p.exp - p.iat > 60
  )
    fail(403, 'forbidden');
  const permissions = checkedPermissions(p.permissions),
    required = operationPermissions(p.operation);
  if (
    permissions.some(
      (v, i) => v !== p.permissions[i] || (!required.includes(v) && v !== 'viewOtherOperatorTables'),
    ) ||
    required.some((v) => !permissions.includes(v))
  )
    fail(403, 'forbidden');
  return Object.freeze({
    actorId: p.actorId,
    empresaId: p.tenant,
    installation: p.installation,
    credentialId,
    grantId: p.grantId,
    grantVersion: p.grantVersion,
    permissions: Object.freeze(permissions),
    proofJti: p.jti,
    proofExpires: p.exp * 1000,
    proofDigest: p.digest,
  });
}

export function createJaxPdvHandler({ service, env = process.env }) {
  const enabled = env.JAX_PDV_CANCELLATIONS_ENABLED === 'true',
    tenant = env.OS_EMPRESA_ID,
    credentialId = env.JAX_PDV_PUBLIC_KEY_SHA256;
  let key;
  if (
    enabled &&
    inFormat(tenant, reference) &&
    env.OS_TENANT_SLUG === 'becoartes' &&
    env.PDV_ORIGIN_INSTALLATION === jaxInstallation
  ) {
    try {
      key = loadPin(env);
    } catch {
      /* Invalid configuration keeps this route disabled. */
    }
  }
  return async (req, res, url) => {
    if (url.pathname !== jaxPdvPath) return false;
    try {
      if (!enabled) fail(404, 'not_found');
      if (!key || !service || typeof service.execute !== 'function') fail(503, 'unavailable');
      if (req.method !== 'POST') fail(405, 'method');
      if (
        req.url !== jaxPdvPath ||
        req.headers.cookie !== undefined ||
        req.headers.origin !== undefined ||
        req.headers['content-encoding'] !== undefined
      )
        fail(403, 'forbidden');
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || ''))
        fail(415, 'invalid_media_type');
      if (!req.headers.authorization) fail(403, 'forbidden');
      const data = await readJsonBody(req, { maxBytes: 16384 });
      const command = parseJaxPdvCommand(data);
      const principal = verifyProof(req, command, key, tenant, credentialId);
      const result = await service.execute(principal, command);
      sendJson(res, 200, { ok: true, ...result });
    } catch (error) {
      const claimed = error?.statusCode ?? error?.status;
      const status =
        error instanceof SyntaxError
          ? 400
          : [400, 403, 404, 405, 409, 413, 415, 422, 429].includes(claimed)
            ? claimed
            : 503;
      const code =
        status === 503
          ? 'unavailable'
          : inFormat(error?.code, /^[a-z][a-z0-9_]{0,63}$/)
            ? error.code
            : 'request_rejected';
      sendJson(res, status, { ok: false, error: code });
    }
    return true;
  };
}
