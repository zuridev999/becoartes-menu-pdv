# Cancelamentos do PDV pela ponte do Jax

A rota privada do BFF aceita quatro operações sobre registros da instalação comissionada `becoartes-operational` da empresa ativa de slug `becoartes`. O consentimento do proprietário no OS delega as capacidades ao ator técnico. A ponte conserva a chave privada e mantém a trava da concessão até a resposta do PDV.

## Chamada assinada

`POST /api/jax/pdv/cancellations` recebe `Content-Type: application/json` e `Authorization: Bearer <JWS>`. O caminho é exato e o corpo tem limite de 16 KiB. Use o endpoint HTTPS fixado no manifesto da ponte. Query, cookies, origem de navegador e compressão do corpo são recusados. As respostas usam `Cache-Control: no-store`.

O envelope tem exatamente `operation`, `idempotencyKey` e `input`. Todos os campos abaixo são obrigatórios. O catálogo exportado por `server/jax/command-catalog.mjs` especifica os códigos e respectivos rótulos de motivo aceitos. O parser confere esse par e recusa propriedades adicionais. A chave de idempotência admite 1–128 caracteres de `[A-Za-z0-9_-]`.

| Operação | IDs dentro de input | Permissões mínimas |
| --- | --- | --- |
| `cancel_partial_payment` | `paymentId` | `cancelPayment` |
| `cancel_order_item` | `itemId` | `cancelTableItem`, `cancelTableItemAsOwner` |
| `cancel_item_modifier` | `itemId`, `modifierId` | `cancelTableItem`, `cancelTableItemAsOwner` |
| `cancel_item_product` | `itemId`, `keepModifierId` | `cancelTableItem`, `cancelTableItemAsOwner` |

Toda entrada inclui `reasonCode` (1–64), `reasonLabel` (1–160) e `reasonNotes` (3–500 caracteres). A operação em mesa de outro operador exige também `viewOtherOperatorTables`. A prova leva apenas as permissões da operação e, quando delegado, esse acesso adicional. A permissão administrativa de cancelamento mantém a autoria técnica do Jax. O estorno de cobrança online confirmada segue pelo provedor de pagamento.

Um teste de cancelamento pode usar este envelope sintético.

```json
{"operation":"cancel_partial_payment","idempotencyKey":"teste-pagamento-1","input":{"paymentId":"pagamento-sintetico","reasonCode":"forma_errada","reasonLabel":"Forma errada","reasonNotes":"Correção de lançamento sintético."}}
```

O JWS compacto usa Ed25519. O header protegido admite exatamente `{"alg":"EdDSA","typ":"jax-pdv-command+jwt"}`. Codifique as três partes em base64url sem padding e assine os bytes ASCII de `headerBase64url.payloadBase64url`. O verificador aceita exclusivamente os claims abaixo.

| Claim | Valor |
| --- | --- |
| `iss`, `sub` | Ambos `jax-dot`. |
| `aud`, `scope` | `urn:becoartes:pdv:cancellations:v1` e `pdv.cancellations`. |
| `tenant`, `installation` | ID da empresa configurada e `becoartes-operational`. |
| `actorId` | ID do usuário técnico ativo com role `service_jax` nessa empresa. |
| `credentialId` | SHA-256 em hexadecimal minúsculo do SPKI DER da chave pública Ed25519 fixada. |
| `grantId`, `grantVersion` | Ambos recebem a mesma UUID minúscula retornada por `ledger.activeVersion(pin.id)` para a concessão corrente. |
| `operation`, `permissions` | Nome do comando e vetor de capacidades em ordem lexicográfica, sem duplicatas. |
| `digest` | SHA-256 hexadecimal minúsculo dos bytes UTF-8 de `JSON.stringify` do envelope completo, ordenando as chaves de cada objeto com o sort padrão de JavaScript e conservando a ordem dos arrays. A função de referência é `commandDigest` em `server/jax/http.mjs`. |
| `jti`, `iat`, `exp` | UUID minúscula nova por chamada. Datas Unix inteiras em segundos. `iat <= agora < exp` e validade de 1–60 segundos. |

Em caso de resposta perdida, assine o mesmo comando com um novo `jti` e a mesma chave de idempotência. O executor verifica novamente a concessão antes de devolver o recibo existente. Uma repetição da prova já confirmada ou mudança de intenção na chave de idempotência é conflito. Se uma operação de domínio é rejeitada, a transação reverte o consumo do `jti` junto com os demais efeitos. A ponte deve emitir uma prova nova para a tentativa seguinte.

O sucesso devolve `{ok:true,receiptId,operation,result,replayed}`. Os erros têm a forma `{ok:false,error}` com um código público estável. A rota diferencia corpo inválido (400), recusa de identidade ou concessão (403), operação ou registro indisponível (404), conflito (409), corpo excessivo (413) e indisponibilidade do serviço (503).

## Consentimento no banco compartilhado

A migração `20261201_0002_jax_cancellation_grants_receipts` instala as tabelas vazias. O coordenador autenticado do OS executa a função interna abaixo dentro de uma transação libSQL de escrita, sob a mesma trava de gestão do proprietário do ledger. Essa chamada registra o consentimento já decidido no fluxo oficial.

```js
import {setJaxPdvGrant} from './server/jax/grants.mjs';

await setJaxPdvGrant(tx, {
  tenant, installation: 'becoartes-operational',
  grantId, expectedGrantId, credentialId, actorId, ownerId,
  permissions, enabled,
});
```

`ownerId` deve ser um `super_admin` ativo da empresa. A ativação exige um `service_jax` ativo da mesma empresa e a instalação comissionada. Cada operação consulta novamente as duas identidades, a instalação e as permissões dentro da transação da mutação. `assertGrantActive(tx,principal,operation)` consome a prova nessa transação antes de verificar idempotência ou alterar o domínio. A camada HTTP pública só expõe cancelamentos.

| Campo em pdv_jax_grants | Finalidade |
| --- | --- |
| `grant_id` | PK de versão que nunca pode voltar a ser ativada depois de encerrada. |
| `empresa_id`, `installation` | Identificam a projeção dessa empresa na instalação. O índice único parcial admite uma revisão corrente para o par. |
| `actor_id`, `credential_id`, `owner_id` | Registram o usuário técnico, fingerprint e proprietário. |
| `permissions_json` | Array JSON ordenado com capacidades explicitamente concedidas. |
| `enabled`, `is_current` | Ambos iguais a 1 habilitam a revisão. Revisões antigas ficam preservadas. |
| `changed_at` | Instante da alteração em milissegundos Unix. |

`pdv_jax_used_proofs` usa a PK `(credential_id,jti)` e guarda `expires_at` em milissegundos mais `intent` com o digest do comando. O serviço remove provas expiradas. O recibo durável, segregado por empresa, fingerprint e chave de idempotência, conserva a identidade técnica e a versão da concessão.

1. Na ativação inicial, segure a trava do proprietário e gere a versão no ledger. Passe o fingerprint, a empresa, o ator, o conjunto delegado, essa versão e `expectedGrantId:null` ao escritor da projeção. Habilite a emissão de provas pela ponte e confirme o sucesso ao proprietário somente depois de confirmar as duas gravações.
2. Na revogação, suspenda a emissão e invalide primeiro a revisão corrente no PDV. Para desabilitar a revisão vigente use `enabled:false` e `grantId=expectedGrantId=versão vigente`. Também é possível gravar a nova UUID de revogação do ledger como estado desabilitado, mantendo `expectedGrantId` na revisão anterior. Complete a revogação no ledger sob a trava. O commit no PDV serializa com comandos em voo.
3. Na troca de capacidades, chave ou ator, encerre a revisão anterior e ative uma UUID nova. O escritor compara `expectedGrantId` com a revisão corrente, registra a nova revisão e conserva a anterior desabilitada. Uma revisão encerrada não pode ser reaproveitada. Na troca da chave Ed25519, atualize a chave pública e o fingerprint pelos manifestos confiáveis das duas pontas.
4. Se qualquer lado falhar, mantenha suspensa a emissão e reconcilie sob a trava antes de informar a conclusão. Um PDV inalcançável ainda pode ter a projeção anterior ativa. A revogação só fica comprovada depois da invalidação confirmada no PDV. Repetir a escrita da revisão que já se encontra no estado exato é idempotente.

## Integração e verificação

O rollout conjunto usa o override opcional `docker-compose.jax.yml` com `JAX_PDV_CANCELLATIONS_ENABLED=true`, `JAX_PDV_PUBLIC_KEY_FILE=/run/jax-pdv/standing.pub` e `JAX_PDV_PUBLIC_KEY_SHA256` fixado no manifesto. O PDV recebe somente a chave pública montada. O BFF verifica que ela é um arquivo regular, sem symlink, sem escrita de grupo ou outros, com SPKI Ed25519 correspondente ao fingerprint. A configuração de procedência exige `PDV_ORIGIN_INSTALLATION=becoartes-operational`, `OS_EMPRESA_ID` e `OS_TENANT_SLUG=becoartes`. A ativação individual do consentimento no OS e a assinatura no Dot pertencem à integração da ponte.

`node scripts/test-jax-pdv-auth.mjs` verifica a fronteira HTTP com duas empresas, chaves temporárias e SQLite local. `node scripts/test-jax-pdv-cancellations-http.mjs` exercita o BFF real com o mesmo contrato. A aceitação do proprietário e a verificação de uma operação em produção são evidências separadas.
