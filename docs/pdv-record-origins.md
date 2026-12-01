# Procedência do PDV para o OS

Base inspecionada no PDV `14d13dc`. A migração `20261201_0001_pdv_record_origins` cria os registros públicos `pdv_record_origins` e `pdv_origin_installations`. A chave do primeiro é o par tabela/ID. A instalação do Becoartes usa exclusivamente `becoartes-operational`. O leitor deve conferir instalação, empresa e data do comissionamento antes de usar a origem.

## Escritores

| Dados | Operações e origens oficiais |
| --- | --- |
| menu | `server/bff.mjs` sincroniza bebidas da empresa, muda visibilidade, ordem e arquivamento. `server/catalog/product-governance.mjs` mantém cadastro e códigos. |
| orders | BFF lança pedido de mesa, cozinha, tablet e QR, materializa delivery, fecha venda de balcão, muda situação e fecha conta. Limpeza de mesa e fusão por Zuri também alteram pedidos. |
| order_items | BFF insere itens do pedido e da venda de balcão. Cancelamento de item, apenas de adicional ou apenas de produto pode editar, excluir ou inserir um item substituto e recalcular o pedido. |
| closed_bills | BFF fecha mesa, balcão e delivery pago. Fechamentos que permitem repetição usam atualização da mesma chave. |
| table_payments | BFF registra, cancela e aplica pagamento parcial e materializa pagamento online confirmado. `server/payments/qr-payments.mjs` também registra a confirmação. A limpeza de mesa altera a situação do pagamento. |

Serviços auxiliares usam o cliente recebido do BFF. Isso inclui `server/tables/clear-table-service.mjs`, `server/zuri-table-merge.mjs`, `server/order-item-modifier-cancellation.mjs` e `server/order-item-product-cancellation.mjs`. O roteador encontra as operações em `server/routes/handlers.mjs` e as permissões em `server/routes/access-policy.mjs`. O frontend desabilita acesso direto em `src/lib/db.ts`.

O OS pode inserir ou alterar `menu` pela nota fiscal em `src/app/actions/financeiro.ts`, usando nome para localizar produto. Há scripts SQL independentes para criação e publicação de itens em `scripts/catalog/`, `scripts/add-artisanal-gin-20261031.mjs`, `scripts/apply-drink-menu-copy-20261031.mjs` e `scripts/publish-artisanal-drinks-20261031.mjs`. Esses clientes não recebem o contexto privado do BFF. Uma inserção externa fica sem origem. Editar/excluir uma linha atestada por outro cliente falha. Uma edição de legado não adquire procedência. Migrações, seeds, importações e correções diretas têm o mesmo limite.

## Integridade e histórico

A instância configurada valida a empresa ativa com slug único `becoartes`. Em cada gravação declarada nas cinco tabelas, o BFF abre contexto na própria transação libSQL, confere novamente a instalação e remove o contexto antes do commit. Uma FK diferida impede confirmar o contexto aberto. Outros clientes nunca compartilham esse contexto. Os triggers da migração associam exclusivamente inserções novas e não reatribuem linhas descobertas por update, upsert ou replace. A exclusão retira a origem pública e conserva a chave excluída em `pdv_origin_retired_keys`. O controle alcança as chaves observadas desde a migração. Confiar nesse mecanismo pressupõe controlar o acesso administrativo de gravação ao banco, inclusive às tabelas privadas e ao DDL.

Os guards instalados no comissionamento rejeitam evidências contraditórias nos usuários, no estoque, na ficha vinculada e nos vínculos de pedido/pagamento. Um item novo precisa de pedido pai da instalação. Uma mesa já aberta sobre pedido antigo pode precisar de tratamento pela operação ao ativar. Ativações devem considerar todos os consumidores diretos de `menu` e o encerramento dos pedidos antigos. Uma linha financeira pode preceder seu movimento de estoque. O leitor deve continuar verificando vínculos atuais e conflitos depois da criação.

### Limites da prova retroativa

- No fechamento da mesa, `closeBillWithInventorySync` recebe o ID escolhido pelo cliente, confere um vendedor ativo em `getAuthSellers` e grava o ID encontrado. A lista reúne operadores do OS por `empresa_id`, expressos como `os:<id>`, e a tabela `sellers` do PDV sem filtro de empresa. Autoatendimento grava `self-service`; delivery pode gravar `delivery`. O balcão usa o ID da sessão ou `counter-sale`. Uma coincidência entre `closed_bills.seller_id` bruto e `users.id` não define qual lista ou escritor produziu a linha antiga.
- Em `sendToKitchen`, a origem PDV privilegia o ID de sessão. Tablet e QR podem receber o ID pelo pedido. Delivery admite criador nulo. Em `createTablePayment`, a sessão tem precedência sobre o campo de entrada. Pagamentos de QR passam pelo serviço de confirmação. O prefixo OS deve apontar a um usuário da empresa, e colidir com usuário de outra empresa impede a atestação.
- Em `syncPdvOrderItemsToInventory` e no fechamento, a baixa insere `estoque_movimentacoes.empresa_id` e `produto_id` selecionando o produto por ID e empresa. O movimento carrega `closed_bill_id`, `order_id` e `order_item_id` quando disponíveis. A venda pode fechar sem movimento, com conciliação posterior ou com estoque parcial. Ocorre também movimento anterior ao fechamento, com `closed_bill_id` nulo. A ausência de vínculo não atribui o registro. Um vínculo com empresa divergente precisa excluir a linha da apuração. Esta migração nunca reconstrói origens antigas por nome, maioria, coincidência de ID ou ausência de outra empresa.
- O integrador comunicou 2.700 de 4.040 contas com ID bruto coincidente e nenhuma coincidência na outra empresa. A contagem não foi repetida neste checkout. O histórico de qual versão/instalação criou essas contas permanece indeterminado.

## Cupons e cancelamentos

O CRM do OS emite cupons em `src/app/actions/crm.ts` (geração manual e de campanha) e lê a mesma tabela em `src/app/api/agent/crm-coupons/route.ts`. No PDV, `createCoupon` escreve em `pdv_coupons`, `listCoupons` lista, `validateCoupon` busca por código e `closeBillWithInventorySync` consome por código/status. A tabela não identifica a empresa. O código é globalmente único. Autorizar o operador no OS não restringe o resgate no consumidor. A emissão por Jax depende de migração coordenada do esquema, produtores, resgate e leituras de ambos os sistemas. Cupons anteriores precisam de evidência independente para atribuição.

`POST /api/order-items/delete`, `/api/order-items/modifier/delete` e `/api/order-items/product/delete` exigem sessão do PDV e `cancelTableItem`. `POST /api/table-payments/cancel` exige sessão, acesso à mesa, permissão `cancelPayment` e pagamento local cancelável. Pagamentos online `qr_qrpay_*` são recusados com instrução para verificar o estorno no PagBank. O canal técnico de cancelamento da Zuri tem autenticação e confirmação próprias. A rota privada do Jax exige instalação comissionada, consentimento do proprietário projetado para a versão atual e prova Ed25519 por comando. O contrato descreve as quatro operações e seus recibos. [Cancelamentos do PDV pelo Jax](./jax-pdv-cancellations.md)

## Execução local e integração

1. Aplicar as migrações normais do BFF em uma base sintética isolada com o identificador da instalação desativado. Preencher localmente a empresa fictícia ativa e o slug. A migração não comissiona a instalação.
2. Com autorização para essa base, executar `node scripts/commission-pdv-origin-local.mjs /caminho/fixture.sqlite ID_SINTETICO --commission-local`. O utilitário aceita um arquivo local existente. Verifica o vínculo, compila os guards e grava uma vez o instante UTC. A repetição válida conserva o marker anterior.
3. No BFF da instalação, configurar `PDV_ORIGIN_INSTALLATION=becoartes-operational`, `OS_EMPRESA_ID` e `OS_TENANT_SLUG=becoartes`. O processo recusa habilitar a gravação atestada diante de marker, empresa ou guards inconsistentes. A integração do OS lê os contratos no mesmo banco.
4. Rodar `node scripts/test-pdv-record-origins.mjs` e `node scripts/test-critical-backend.mjs --commission-origin-fixture`. A primeira suíte cobre duas empresas, clientes concorrentes, legado, retry, rollback, exclusão e reinício. A segunda executa o BFF HTTP e confere as cinco origens. Ambas criam e removem bancos temporários locais.

## Comissionamento administrativo no rollout conjunto

A imagem contém `server/origins/commission-cli.mjs`. Primeiro aplicar as migrações do BFF com o escritor atestado desligado. Em seguida iniciar um processo administrativo descartável da mesma imagem, com o ambiente oficial de servidor (`TURSO_DATABASE_URL`, credencial de Turso, `OS_EMPRESA_ID`, `OS_TENANT_SLUG=becoartes`, `PDV_ORIGIN_INSTALLATION=becoartes-operational`). Usar o ambiente já provisionado no serviço e o fingerprint aprovado de forma independente no manifesto. A CLI não recebe URL, credencial ou empresa por argumento.

O valor de `PDV_ORIGIN_TARGET_SHA256` é o SHA-256 em hexadecimal minúsculo dos bytes UTF-8 de `JSON.stringify([new URL(urlAprovada).href, "becoartes-operational", empresaIdAprovada, "becoartes"])`. A equipe do rollout fornece o valor a partir da configuração esperada já atestada. Copiar a configuração desconhecida do alvo para construir esse valor anularia a verificação. A URL remota precisa usar HTTPS ou libSQL com TLS, sem usuário, senha, query ou fragmento.

1. Rodar `node server/origins/commission-cli.mjs --check` no processo administrativo. Confere o fingerprint, os checksums de todas as migrações do BFF e a empresa ativa única. A transação é somente leitura.
2. Após a autorização do responsável, rodar `node server/origins/commission-cli.mjs --confirm=becoartes-operational` na mesma configuração. A CLI prepara os guards e grava o instante UTC. Repetir o comando conserva o primeiro instante.
3. Confirmar `active: true` em `--check` e iniciar o BFF com a instalação configurada. A primeira evidência funcional em produção cabe à implantação coordenada. Uma credencial do Jax continua dependendo de ativação e recibo no OS.

A suíte HTTP verifica a CLI real com arquivo local sintético, duas execuções, fingerprint divergente, empresa trocada, confirmação incorreta, argumentos adicionais e configuração exclusiva do frontend. Credenciais remotas e URL real não participam desses testes.

## Efeitos dos comandos técnicos de cancelamento

| Comando | Efeito e condições específicas |
| --- | --- |
| `cancel_partial_payment` | Cancela o recebimento local ativo. Pagamentos `qr_qrpay_*`, `pagbank_*`, vendedor PagBank e IDs de intenção Lio ficam com o adquirente. |
| `cancel_order_item` | Cancela a linha, repõe as baixas pelo custo histórico, recalcula o pedido e libera a mesa se o serviço nativo a considerar vazia. Solicitações de serviço que seriam encerradas sem comprovação de empresa impedem a liberação. |
| `cancel_item_modifier` | Retira o adicional identificado e repõe somente as baixas correspondentes, preservando o restante da linha. |
| `cancel_item_product` | Mantém o adicional identificado como SKU independente com preço histórico, transfere a baixa mantida e devolve as demais quantidades. |

A operação exige procedência no registro de pagamento ou no item e pedido. Outros registros vivos que compartilham a mesa ou o pedido precisam concordar sobre a empresa. O produto principal e o SKU mantido admitem origem do escritor ou vínculo inequívoco por estoque/ficha. Qualquer vínculo divergente impede o comando. A transação grava o movimento compensatório, o ator técnico, a auditoria e o recibo. A liberação verifica novamente o prazo da prova antes do commit. O teste de domínio está em `scripts/test-jax-pdv-cancellation-service.mjs`.
