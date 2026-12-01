# PDV 1.35.0 no rollout conjunto

O candidato usa o projeto Compose `becoartes-operational-release` e o serviço `becoartes-operational`. No levantamento de 1º de dezembro, o processo ativo servia `v1.34.0 / 14d13dc` em `127.0.0.1:8080`. O diretório `/root/becoartes-operational-release` continha `.env`, `becoartes.db` e `local.db`. A fonte de dados de produção do BFF é o Turso configurado pelo servidor.

## 1. Preparar o staging

Após a aprovação da PR, escolha o SHA exato a implantar e verifique a CI desse SHA. Se o merge gerar outro SHA, valide esse novo commit. A publicação da tag anotada `pdv-v1.35.0` acompanha a liberação central. Execute no Mac com Bash a partir do checkout validado.

```bash
set -euo pipefail
SHA=$(git rev-parse HEAD)
HOST=root@72.60.252.50
SSH=(ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -i "$HOME/.ssh/id_rsa_becoartes_ed")
STAGE="/root/becoartes-operational-staging/$SHA"
test "$(git show "$SHA:VERSION")" = 1.35.0
"${SSH[@]}" "$HOST" "umask 077; mkdir -p /root/becoartes-operational-staging && mkdir '$STAGE'"
git archive "$SHA" -- . ':(exclude,glob)**/.env*' ':(exclude,glob)**/*.db*' \
  ':(exclude,glob)**/*.sqlite*' ':(exclude,glob)**/*.pem' ':(exclude,glob)**/*.key' |
  "${SSH[@]}" "$HOST" "tar -xf - -C '$STAGE'"
```

Os comandos seguintes rodam no mesmo shell Bash da VPS. Defina `SHA` pelo manifesto aprovado. Carregue pelo mecanismo protegido do release `JAX_PDV_PUBLIC_KEY_SOURCE` e `JAX_PDV_PUBLIC_KEY_SHA256`, o caminho da chave pública Ed25519 e o SHA-256 independente do seu DER SPKI. O preflight abaixo compara os vínculos derivados dentro de cada contêiner, consulta o cadastro ativo da empresa e grava quatro parâmetros no diretório privado do staging. Para conferir apenas a leitura, use `scripts/prepare-jax-pdv-binding.sh --check` na VPS. A chave privada permanece na unidade da ponte. [Contrato de comissionamento](pdv-record-origins.md)

```bash
set -euo pipefail
: "${SHA:?SHA completo aprovado}"
[[ "$SHA" =~ ^[a-f0-9]{40}$ ]]
LIVE=/root/becoartes-operational-release
STAGE="/root/becoartes-operational-staging/$SHA"
SVC=becoartes-operational
PROJECT=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$SVC")
test "$PROJECT" = becoartes-operational-release
test -f "$LIVE/.env" && test -f "$STAGE/docker-compose.yml"
test "$(cat "$STAGE/VERSION")" = 1.35.0
"$STAGE/scripts/prepare-jax-pdv-binding.sh" "$STAGE/jax-binding.env"
set -a
source "$STAGE/jax-binding.env"
set +a
export JAX_PDV_PUBLIC_KEY_SOURCE JAX_PDV_PUBLIC_KEY_SHA256
test "$(openssl pkey -pubin -in "$JAX_PDV_PUBLIC_KEY_SOURCE" -outform DER | sha256sum | cut -d' ' -f1)" = "$JAX_PDV_PUBLIC_KEY_SHA256"
export VITE_APP_VERSION=v1.35.0 VITE_APP_COMMIT="${SHA:0:7}"
export VITE_APP_BUILD_DATE=$(date -u +%FT%TZ)
DC=(docker compose -p "$PROJECT" --project-directory "$STAGE" --env-file "$LIVE/.env"
    -f "$STAGE/docker-compose.yml" -f "$STAGE/docker-compose.jax.yml")
"${DC[@]}" config --quiet
docker inspect -f '{{range .Mounts}}{{println .Type .Source .Destination .RW}}{{end}}' "$SVC"
OLD_IMAGE=$(docker inspect -f '{{.Image}}' "$SVC")
docker tag "$OLD_IMAGE" "becoartes-operational-rollback:${SHA:0:12}"
"${DC[@]}" build "$SVC"
```

Compare as montagens e os arquivos Compose ativos com o manifesto do corte. Preserve qualquer volume ou override adicional encontrado. O staging usa o `.env` existente por referência. O contexto de build exclui dados locais. Para backup novo e limpeza de excedentes aplica-se a autorização de Gui definida no protocolo operacional. [Protocolo do repositório](../DEPLOY_PROTOCOL.md)

## 2. Aplicar e comissionar na janela única

Suspenda novos comandos do Dot e drene os escritores do OS e do PDV que afetam essas tabelas. Com as entradas em manutenção, pare o BFF após concluir as requisições em curso. Isso também interrompe seus workers. Execute as migrações no Turso com um processo administrativo da imagem candidata. A verificação do alvo acontece antes da primeira escrita.

```bash
docker stop "$SVC"
"${DC[@]}" run --rm -T --no-deps "$SVC" node --input-type=module - <<'JS'
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {commissionTarget} from './server/origins/commission-target.mjs';
import {runtimeDatabase} from './server/runtime-database.mjs';
import {originBinding,verifyOriginCompany} from './server/origins/writer.mjs';
import {SCHEMA_MIGRATIONS,runSchemaMigrations,assertMigrationsApplied} from './server/migrations/schema.mjs';
const env=process.env;
const binding=originBinding({installation:env.PDV_ORIGIN_INSTALLATION,empresaId:env.OS_EMPRESA_ID,slug:env.OS_TENANT_SLUG});
assert.ok(binding);
const cfg=runtimeDatabase(env,{serverOnly:true});
const url=commissionTarget(cfg.url);
const pin=createHash('sha256').update(JSON.stringify([url.href,binding.installation,binding.empresaId,binding.slug])).digest('hex');
assert.ok(pin === env.PDV_ORIGIN_TARGET_SHA256, "Vínculo de destino divergente");
const db=cfg.connect();
try {
  const tx=await db.transaction('write');
  try {
    await verifyOriginCompany(tx,binding);
    const added=new Set(['20261201_0001_pdv_record_origins','20261201_0002_jax_cancellation_grants_receipts']);
    await runSchemaMigrations(tx,SCHEMA_MIGRATIONS.filter(m=>added.has(m.id)));
    await assertMigrationsApplied(tx);
    await tx.commit();
  } catch(error) { if(!tx.closed) await tx.rollback(); throw error; }
  finally {tx.close();}
} finally {db.close();}
JS
"${DC[@]}" run --rm -T --no-deps "$SVC" node server/origins/commission-cli.mjs --check
"${DC[@]}" run --rm -T --no-deps "$SVC" node server/origins/commission-cli.mjs --confirm=becoartes-operational
"${DC[@]}" run --rm -T --no-deps "$SVC" node server/origins/commission-cli.mjs --check
```

Confirme `active: true`. O comissionamento vincula registros novos à instalação. Registros históricos conservam sua procedência anterior.

## 3. Virar o serviço e conferir

Na janela central, suba a imagem preparada. Verifique os seis domínios, a versão, o commit e o banco antes de reabrir tráfego. A projeção da concessão e a ativação no OS/Dot são etapas da mesma liberação. A primeira prova do Jax em produção é o piloto de leitura.

```bash
"${DC[@]}" up -d --no-build --no-deps "$SVC"
docker inspect -f '{{range .Mounts}}{{println .Destination .RW}}{{end}}' "$SVC"
docker exec "$SVC" node --input-type=module -e '
  import {readFileSync} from "node:fs"; import {createPublicKey,createHash} from "node:crypto";
  const key=createPublicKey(readFileSync(process.env.JAX_PDV_PUBLIC_KEY_FILE));
  if(key.asymmetricKeyType!=="ed25519" || createHash("sha256").update(key.export({type:"spki",format:"der"})).digest("hex")!==process.env.JAX_PDV_PUBLIC_KEY_SHA256)process.exit(1)'
for host in pdv tablet coz bar qr delivery; do
  curl --retry 5 --retry-delay 2 --retry-all-errors -fsS "https://$host.becoartes.com/api/health" |
    jq -e --arg sha "$VITE_APP_COMMIT" '.status=="healthy" and .db.ok==true and .version=="v1.35.0" and .commit==$sha'
done
```

A montagem de `/run/jax-pdv/standing.pub` deve mostrar `RW=false`. O caminho privado de cancelamento deve retornar 403 ao POST sem assinatura com JSON vazio. A autorização do proprietário e os cancelamentos sintéticos são descritos no [contrato do PDV](jax-pdv-cancellations.md).

## 4. Rollback

- **Antes das migrações**, se o serviço anterior já foi parado, use `docker start "$SVC"` e valide o health da versão anterior.
- **Depois das migrações e antes do comissionamento**, se o contêiner original continua presente, mantenha o Dot suspenso, confirme que a instalação segue inativa e use `docker start "$SVC"`. As migrações são aditivas; confira os fluxos do escritor anterior antes de liberar tráfego.
- **Após o comissionamento**, revogue a concessão no OS, confirme a desativação projetada no PDV e mantenha a ponte suspensa. Para desligar o comando preservando a capacidade de gravar procedência, execute o override abaixo com a imagem comissionada. As cinco tabelas, saldos, recibos e origens permanecem no mesmo banco.

```bash
cat > "$STAGE/jax-disabled.yml" <<'YAML'
services:
  becoartes-operational:
    environment:
      JAX_PDV_CANCELLATIONS_ENABLED: "false"
YAML
"${DC[@]}" -f "$STAGE/jax-disabled.yml" up -d --no-build --no-deps "$SVC"
docker exec "$SVC" node -e 'if(process.env.JAX_PDV_CANCELLATIONS_ENABLED!=="false" || process.env.PDV_ORIGIN_INSTALLATION!=="becoartes-operational")process.exit(1)'
```

Reconfira o health e a recusa do endpoint. Se a própria imagem falhar após o comissionamento, mantenha os escritores parados até disponibilizar uma imagem de recuperação que implemente o mesmo contrato de procedência. O binário 1.34.0 perde acesso de escrita a registros já atribuídos. Reutilizar o banco corrente preserva operações posteriores ao corte e o histórico de auditoria.
