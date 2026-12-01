#!/usr/bin/env bash
# Read-only preflight against the two live runtimes. Never export a database URL or token.
set -euo pipefail
set +x
umask 077
out=${1:-}
if [[ $# != 1 || -z "$out" ]]; then
  echo 'Uso: prepare-jax-pdv-binding.sh --check | /caminho/privado/binding.env' >&2
  exit 2
fi

derive() {
  docker exec -i "$1" node --input-type=module - "$2" <<'JS'
import {createHash} from 'node:crypto';
const role = process.argv[2];
let stage = 'tenant';
try {
  const env = process.env;
  const tenant = role === 'os' ? env.JAX_OS_PRIVATE_TENANT_ID : env.OS_EMPRESA_ID;
  const installation = 'becoartes-operational';
  const slug = 'becoartes';
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(tenant || '') ||
      (role === 'pdv' && env.OS_TENANT_SLUG !== slug) ||
      (role === 'os' && (env.ZORDON_SAAS_RUNTIME === 'true' ||
        (env.JAX_OS_PDV_READ_TENANT_ID && env.JAX_OS_PDV_READ_TENANT_ID !== tenant)))) throw Error();
  stage = 'database configuration';
  const url = new URL(env.TURSO_DATABASE_URL);
  const approvedTransport = ['libsql:', 'https:'].includes(url.protocol) || url.href === 'http://becoartes-libsql:8080/';
  if (!approvedTransport || url.username || url.password || url.search ||
      url.hash || !env.TURSO_AUTH_TOKEN) throw Error();
  if (role === 'pdv') {
    stage = 'PDV database driver';
    const {createClient} = await import('@libsql/client');
    const db = createClient({url:url.href, authToken:env.TURSO_AUTH_TOKEN});
    try {
      stage = 'company lookup';
      const result = await db.execute({sql:'SELECT id,status FROM empresas WHERE slug=?', args:[slug]});
      stage = 'unique active company';
      if (result.rows.length !== 1 || result.rows[0].id !== tenant || result.rows[0].status !== 'ativo') throw Error();
    } finally { db.close(); }
  }
  const pin = createHash('sha256').update(JSON.stringify([url.href, installation, tenant, slug])).digest('hex');
  process.stdout.write(tenant + ' ' + pin);
} catch {
  console.error('Verificação recusada (' + role + ', ' + stage + ').');
  process.exitCode=1;
}
JS
}

os_binding=$(derive becoartes-os-app os)
pdv_binding=$(derive becoartes-operational pdv)
if [[ "$os_binding" != "$pdv_binding" || ! "$os_binding" =~ ^([a-zA-Z0-9_-]{1,100})[[:space:]]([a-f0-9]{64})$ ]]; then
  echo 'O OS e o PDV divergem sobre a empresa ou o banco.' >&2
  exit 1
fi
tenant=${BASH_REMATCH[1]}
pin=${BASH_REMATCH[2]}
if [[ "$out" != --check ]]; then
  [[ "$out" = /* ]] || { echo 'Use um caminho absoluto.' >&2; exit 2; }
  temp=$(mktemp "${out}.XXXXXXXX")
  trap 'rm -f -- "$temp"' EXIT
  printf 'OS_EMPRESA_ID=%s\nOS_TENANT_SLUG=becoartes\nPDV_ORIGIN_INSTALLATION=becoartes-operational\nPDV_ORIGIN_TARGET_SHA256=%s\n' "$tenant" "$pin" > "$temp"
  ln -T -- "$temp" "$out"
fi
echo 'Vínculo ativo do OS e do PDV conferido.'
