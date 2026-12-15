# Changelog

## Unreleased

## 1.37.0 - 2026-12-14

- Venda balcão com gorjeta desligada por padrão, cálculo em centavos e conferência do recibo, incluindo pagamentos divididos.
- PDV compacto com dois temas, filtros de mesas, tempo dos pedidos e alertas de atendimento.
- Nome do cliente por atendimento no QR e tablet, independente do apelido da equipe. Mantém o esquema de dados da 1.36.1.
- Cancelamento com motivos rápidos e texto dispensado para super admin.

## 1.36.1 - 2026-12-14

- O balcão guarda a referência do recebimento entre abas e recargas, grava a venda em uma transação e confere o recibo em caso de repetição.
- O cardápio público e o QR exibem títulos, descrições e textos alternativos corrigidos em francês.

## 1.36.0 - 2026-12-13

- O PDV aceita uma tentativa de login por vez e protege a sessão durante a sincronização e as atualizações do aplicativo.
- O super admin pode cancelar a mesa inteira com estorno de estoque, selecionar novos motivos e confirmar sem digitar justificativa.

## 1.35.0

- O PDV registra a origem de cardápio, pedidos, itens, contas fechadas e pagamentos parciais na mesma transação da operação.
- O Jax pode cancelar pagamentos parciais locais, itens, adicionais ou o produto mantendo o adicional, segundo a concessão da empresa. O recibo identifica o alvo e a auditoria nativa. Reembolsos de cobrança online continuam com o adquirente.
- O rollout conjunto está descrito em [Staging e rollback do PDV](docs/jax-pdv-release.md).

## 1.32.1 - 2026-10-31

- Adiciona Caipirgin Artesanal por R$ 64,99 com três fotos do gin Apogee Classic, sabores obrigatórios e ficha de 50 ml vinculada ao estoque real.
- Ajusta Caipiroska Artesanal para R$ 56,99, preservando os demais drinks visíveis e seus cadastros.
- Traduz nome e descrição do Caipirgin nos idiomas públicos do cardápio.

## 1.32.0 - 2026-10-31

- Permite registrar o custo de um preparo artesanal externo sem criar estoque fictício ou alertas de falta de insumo.
- Soma o custo do parceiro ao custo da ficha técnica nas versões com vodka e saquê, baixando somente a dose fornecida pela casa.
- Adiciona fotos específicas para os nove sabores artesanais e traduções de nomes e descrições nos idiomas do cardápio.
- Prepara a publicação idempotente de Caipirinha, Saquerinha e Caipiroska Artesanal sem alterar os drinks existentes.

## 1.31.1 - 2026-10-30

- Permite que a Zuri consulte os itens atuais de uma mesa mesmo quando já existe pagamento ativo, informando esse estado sem modificar a cobrança.
- Mantém o cancelamento bloqueado enquanto o pagamento estiver ativo e revalida mesa, item, motivo, solicitante e pagamento no momento da operação.
- Rejeita motivos genéricos como “cliente cancelou” ou “cliente desistiu”, preservando auditoria e exigindo uma explicação curta antes de qualquer cancelamento.

## 1.31.0 - 2026-10-30

- Permite que somente Guilherme e Matheus Alencar consultem a comanda ativa e solicitem à Zuri o cancelamento de item simples no PDV.
- A consulta autenticada informa horário, valor por linha e total atual da mesa sem expor contas fechadas ou dados do cliente.
- Revalida mesa, item, pagamento e solicitante no momento da operação, preserva estoque, auditoria e aviso individual ao proprietário.

## 1.30.2 - 2026-10-29

- Limita o salto por categoria à lista de produtos, restaura o catálogo completo após buscas e mantém um retorno ao início sempre visível.
- Identifica o retorno ao cardápio dentro dos produtos nos quatro idiomas, sem sobrepor os adicionais.

## 1.30.1 - 2026-10-29

- Remove integralmente o AdSense do QR e do cardápio público, incluindo SDK e anúncios automáticos que encobriam conta e controles de rolagem.
- Explica a exigência de CPF para Pix/cartão pelo celular e oferece solicitação de maquininha em português, inglês, espanhol e francês.
- Melhora contraste, seleção de sabores, navegação por teclado e rolagem dos diálogos de conta, pedido e atendimento.
- Revalida bloqueios de insumos no envio de pedidos QR e preserva a indisponibilidade herdada dos adicionais no catálogo público.
- Substitui notas internas por descrições públicas de Red Bull, caju e Monster, preservando histórico de auditoria, preços, custos e saldos.

## 1.30.0 - 2026-10-29

- Redesenha o mapa de mesas e a Venda Balcão para telas pequenas, com busca por cliente ou apelido e alertas claros de conta e maquininha.
- Permite nomear temporariamente a mesa sem alterar seu número, preserva o nome da comanda e remove o apelido ao liberar o atendimento.
- Reorganiza a edição de produtos e grupos de adicionais, restringe a criação de grupos ao superadministrador e compartilha o mesmo grupo de sabores entre caipirinha, caipiroska e saquerinha.
- Adiciona miniaturas de sabores, recheios e sucos no catálogo e no QR, com tratamento responsivo e imagens WebP.
- Introduz a escolha inicial de idioma no QR e completa textos públicos de conta, atendimento e pagamento em português, inglês, espanhol e francês.
- Integra ao QR o fluxo de pagamento PagBank por Pix e cartão, com troca segura de método, retorno à conta e conferência explícita no PDV antes da baixa.
- Permite ao cliente pedir conta ou maquininha pelo QR; a solicitação destaca a mesa e gera aviso operacional até o atendimento.
- Atualiza a validação de dados para a versão corrigida do Zod, eliminando a vulnerabilidade bloqueada pelo auditor da imagem de produção.

## 1.29.2 - 2026-10-23

- Compacta o Venda Balcão, melhora o campo de valor em reais e elimina a confirmação duplicada antes do lançamento.
- Mostra adicionais e observações em branco quando o pedido da cozinha está em vermelho, sem retirar as ações atuais do bar.

## 1.29.1 - 2026-10-23

- Preserva a recuperação de acesso à mesa quando o token do QR expira, integrando a correção da release operacional à base mais nova.
- Não carrega publicidade automática nem o banner fixo no PDV, preservando anúncios no QR e no Delivery e evitando que cubram controles em celulares.

## 1.29.0 - 2026-10-19

- Adiciona build isolado Zordon, com rotas por empresa, armazenamento de sessão separado e QR da própria operação.
- Inicializa empresas sem vendedores, metas, anúncios ou mensagens particulares do Becoartes.
- Aplica limite transacional de usuários por plano e permite ao administrador da própria empresa gerenciar a operação.
- Este modo é usado pelo novo serviço Zordon; a publicação não altera o runtime operacional Becoartes.

## 1.28.2 - 2026-10-19

- Corrige altura e largura no QR/PDV móvel; conta e carrinho ficam acessíveis sem reserva fixa para anúncios ausentes.
- Substitui a sequência de aberturas do QR por uma estrutura única de carregamento e antecipa a validação da mesa em paralelo, preservando a autorização.
- Serve imagens WebP redimensionadas sob demanda, com cache limitado e originais preservados; catálogo público deixa de embutir fotos base64.
- Compacta adicionais e rodapés no celular, evita zoom automático dos campos no iOS e carrega fotos do catálogo progressivamente.
- Remove pagamento online incompleto de Minha conta, orientando atendimento pela equipe em português, inglês, espanhol e francês.
- Adia publicidade no QR até o cardápio estar pronto, sem suprimir consentimento; evita recarga do QR na instalação do service worker.

## 1.28.1 - 2026-10-18

- Preserva no navegador o título, descrição e URL canônica da página pública `/cardapio`, sem substituí-los pela instrução de mesa.

## 1.28.0 - 2026-10-18

- Adiciona `https://qr.becoartes.com/cardapio` como URL pública fixa, sem número de mesa, para consultar o mesmo catálogo atualizado do QR.
- Mantém a rota de consulta sem carrinho, pedido, comanda ou ação operacional; os QRs específicos das mesas continuam funcionando normalmente.
- Inclui metadados da rota pública e testes de isolamento entre o cardápio de consulta e o fluxo de pedidos.

## 1.27.0 - 2026-10-18

- Permite à Zuri conferir e unir duas mesas somente após o Alencar escolher o número que permanece e informar que retirou o outro QR code.
- Revalida pagamentos, comandas, pedidos e revisões de QR no momento da transferência; movimenta apenas pedidos abertos e chamados pendentes em transação auditada e idempotente.
- Não move histórico fechado nem afirma transferência quando não há trabalho aberto ou o estado exige conferência humana.

## 1.26.0 - 2026-10-18

- Registra em auditoria cada cancelamento de item, produto ou adicional e envia um aviso individual ao proprietário pelo WhatsApp da Zuri, com mesa, item, responsável e motivo.
- Reconstrói avisos pendentes do registro transacional após reinício, evita duplicações por ID de auditoria e separa envio confirmado de resultado incerto para revisão humana.
- Expõe consulta e cancelamento interno de item simples à Zuri com token de serviço, mesa e item revalidados, motivo específico e bloqueio para pagamentos ativos, pedidos fechados, quantidades múltiplas e adicionais.

## 1.25.1 - 2026-10-13

- Corrige singular e plural nas contagens das categorias em todos os idiomas do cardápio.

## 1.25.0 - 2026-10-13

- Adiciona francês ao QR e completa os textos de acesso, catálogo, adicionais, carrinho, conta e atendimento; revisa o inglês e preserva a preferência de idioma.
- Traduz o catálogo visível sem alterar IDs, preços, disponibilidade ou os nomes originais enviados ao PDV/cozinha.
- Corrige o retorno de falhas de rede no envio pelo QR para não exibir sucesso nem esvaziar o carrinho antes da confirmação.
- Inclui testes de cobertura de traduções e fluxo simulado em Chromium e WebKit, sem lançar pedidos reais.

## 1.24.1 - 2026-10-12

- Aceita a contagem padrão zerada de notas e moedas no fechamento, sem exigir que o operador redigite zero quando a gaveta está vazia.
- Mantém o total em espécie calculado pelas quantidades e todas as validações de PIN e divergência do caixa.

## 1.24.0 - 2026-10-12

- Redesenha a gestão de grupos de adicionais com busca, identificação interna, contagem de opções e visão dos vínculos por categoria e produto.
- Permite abrir e editar os adicionais vinculados diretamente pelo produto, distinguindo vínculos diretos dos herdados sem duplicá-los ao salvar.
- Corrige a rolagem do cardápio QR e dos adicionais em iPhones antigos com gesto vertical nativo e fallback para navegadores sem suporte a `dvh`.

## 1.23.3 - 2026-10-12

- Diferencia pedidos prontos das demais solicitações pendentes com cartão e cabeçalho azuis.
- Amplia e pulsa somente o título “Pedido Pronto”, mantendo outras solicitações vermelhas e atendimentos verdes.
- Destaca a retirada com selo amarelo e mantém o pedido na linha do tempo após o atendimento.

## 1.23.2 - 2026-10-12

- Mantém solicitações pendentes e atendidas juntas na mesma linha do tempo do PDV, sem esconder pedidos concluídos atrás de “Ver atendidos”.
- Preserva a ordem cronológica e o status visual de cada solicitação; dar ciência apenas muda o cartão de vermelho para verde.
- Oculta completamente a seção de observações dos itens quando nenhuma observação foi registrada.
- Sincroniza `VERSION`, manifesto e versão exibida, incorporando também as atualizações de dependências seguras da versão anterior.

## 1.22.0 - 2026-10-04

- Registra diariamente a quantidade de notas e moedas no fechamento do caixa, com cálculo automático e histórico de conferências sem alterar o total em espécie usado no controle de dinheiro.
- Introduz vínculos de disponibilidade por SKU e insumo, com revisão do impacto antes de ocultar produtos e adicionais, preservando exceções, visibilidade manual e histórico de vendas.

## 1.21.0 - 2026-10-03

- Compacta a Venda Balcão para aproveitar melhor a altura da tela e reduzir espaços vazios nos produtos e no carrinho.
- Torna a busca da Venda Balcão global entre categorias e restaura o Bolinho de Feijoada na categoria Porções.
- Adiciona a limpeza administrativa de mesa exclusivamente para o superadmin, com confirmação, encerramento consistente e registro de auditoria.

## 1.20.0 - 2026-10-02

- Oferece três ações para itens com adicional vendável: cancelar só o prato e manter o adicional como SKU próprio, cancelar só o adicional ou cancelar ambos.
- Preserva o preço histórico do adicional e sua baixa de estoque, estornando somente o preparo cancelado, com autorização de superadmin e auditoria.

## 1.19.0 - 2026-10-02

- Permite ao superadmin cancelar separadamente um adicional ou o item inteiro de uma mesa no PDV, com motivo obrigatório.
- Recalcula a conta, mantém o prato quando só o adicional é removido, registra auditoria e estorna apenas o estoque correspondente.
- Bloqueia o cancelamento de itens de mesa por operadores e gerentes também no servidor.

## 1.18.1 - 2026-10-01

- Preserva itens ainda não enviados no carrinho do QR quando a atualização pública da mesa acontece.

## 1.18.0 - 2026-09-29

- Prepara a integração opcional da Cielo LIO ON com o PDV atual, incluindo catálogo, mesas, pedidos e conciliação de pagamentos.
- Inclui painel administrativo e aplicativo Android nativo para os três terminais previstos.
- Mantém a integração desligada por padrão; ativação exige migração aditiva explícita e credenciais da Cielo.

## 1.17.0 - 2026-09-28

- Inclui busca de produtos em todas as categorias ao abrir uma mesa ou adicionar itens a uma mesa aberta no PDV.
- Permite escolher, por pedido, o envio para cozinha e bar; os dois destinos vêm selecionados.
- Registra os itens na conta e baixa o estoque mesmo quando um destino é desmarcado, sem criar preparo ou aviso pendente para ele.

## 1.16.1 - 2026-09-27

- Limita ao QR o anúncio âncora do Google ao formato recolhido na parte inferior, sem alterar o comportamento das outras frentes.

## 1.16.0 - 2026-09-19

- Separa no Bar as ações “Pronto para retirar” e “Já entregue ao cliente”.
- Envia aviso ao PDV somente quando outra pessoa ainda precisa retirar ou entregar o pedido.
- Mantém pedidos já entregues fora da fila pendente e disponíveis no histórico de atendidos.
- Mostra no painel principal do PDV somente solicitações que ainda exigem ação.

## 1.15.0 - 2026-09-19

- Permite recuperar uma comanda ativa em outro navegador ou celular com um código de três dígitos enviado pelo WhatsApp via Zuri.
- Mantém o código válido por cinco minutos e de uso único, sem limite de tentativas nem bloqueio de reenvio.
- Fecha automaticamente comandas antigas que já possuem conta encerrada, pedidos fechados e nenhum pagamento ativo, liberando o CPF preso.
- Faz novos fechamentos encerrarem também a comanda do cliente, evitando que o problema volte a ocorrer.
- Atualiza automaticamente uma tela QR antiga quando há uma nova versão publicada e não existe uma credencial ativa naquele navegador.

## 1.14.2 - 2026-09-19

- Retoma automaticamente a mesma comanda no mesmo celular ao escanear qualquer outro QR físico.
- Troca a dependência do CPF salvo no navegador por uma credencial opaca vinculada à comanda ativa.
- Amplia e renova a credencial do aparelho, mantendo o bloqueio imediato quando a comanda é encerrada.
- Remove o botão de retomada manual que exigia uma credencial invisível e não ajudava em outro aparelho.

## 1.14.1 - 2026-09-19

- Corrige o espaçamento do campo de CPF ou telefone para impedir a sobreposição da lupa sobre os primeiros números.

## 1.14.0 - 2026-09-19

- Publica a conferência de saída em `comanda.becoartes.com`, protegida por PIN e isolada da sessão do PDV.
- Restringe a consulta a CPF ou telefone, bloqueia pesquisa por nome e mantém fora da tela a fila de novas solicitações.
- Corrige o campo numérico para aceitar no máximo 11 dígitos sem misturar máscaras de telefone e documento.

## 1.13.0 - 2026-09-19

- Reorganiza Venda Balcão e abertura de mesas com cards responsivos, fotos do catálogo e categorias operacionais mais claras.
- Reconstrói a finalização de conta para celular e desktop, simplifica desconto e taxa de serviço, e elimina a confirmação intermediária de pagamento.
- Valida a digitação monetária, bloqueia excesso em cartão ou Pix e calcula troco em dinheiro na Venda Balcão.
- Permite manter mesas físicas específicas no fluxo tradicional quando o modo comanda estiver ativo, sem interromper contas abertas.
- Remove do PDV o aviso de auditoria de estoque e mantém a barra de rolagem operacional sempre visível.
- Registra no histórico técnico de cada pedido QR o IP, o dispositivo/navegador e a visita associada, sem alterar o esquema do banco.

## 1.12.0 - 2026-09-15

- Separa acessos técnicos do Nginx de visitas reais ao QR com um `visit_id` persistente por sessão de 30 minutos.
- Registra, sem dados pessoais, o funil diário de cardápio visível, produto aberto, início do pedido, pedido enviado e comanda aberta.
- Protege a coleta pública pelo token assinado da mesa, evita duplicidade por etapa e restringe o relatório consolidado a usuários com permissão de faturamento.

## 1.11.5 - 2026-09-12

- Corrige o arraste vertical por toque no QR ao limitar o catálogo à altura real do celular e criar uma área interna de rolagem, sem alterar o desenho da tela.

## 1.11.4 - 2026-09-12

- Restaura integralmente o layout de rolagem do QR usado na versão 1.10.5 e mantém somente o isolamento dos alertas de checklist.

## 1.11.3 - 2026-09-12

- Limita explicitamente o painel do cardápio à área abaixo do cabeçalho e mantém o catálogo contido no pai, garantindo arraste vertical real no QR.

## 1.11.2 - 2026-09-12

- Ancora o QR diretamente à viewport para manter a área interna rolável mesmo em navegadores que calculam incorretamente unidades dinâmicas de altura.

## 1.11.1 - 2026-09-12

- Restaura a rolagem vertical do cardápio QR em telas móveis e desktop, limitando a área pública à altura real da viewport.
- Impede que alertas e consultas de checklist sejam montados nos domínios QR, tablet e delivery; permanecem restritos às telas operacionais.

## 1.11.0 - 2026-09-12

- Destaca no PDV o lembrete de coleta do lixo às segundas, quartas e sextas, com prazo explícito de 19h.
- Usa a mensagem e o prazo enviados pelo catálogo canônico do OS e mantém o aviso até a confirmação do checklist.

## 1.10.5 - 2026-09-09

- Oculta temporariamente o botão flutuante da conta enquanto o anúncio interno do QR está visível, mantendo o anúncio longe de controles clicáveis e preservando o acesso à conta pelo cabeçalho.

## 1.10.4 - 2026-09-09

- Move o anúncio do QR para dentro do cardápio, depois dos três primeiros produtos, para que mesa, categorias e itens apareçam antes da publicidade.
- Troca o banner estreito de 320 x 50 pixels por um bloco retangular responsivo, sem adicionar vignette nem ocupar carrinho, pedido ou pagamento.

## 1.10.3 - 2026-09-09

- Impede que o carregador inicial permaneça sobre o QR, PDV, tablet, cozinha e bar após os dados estarem prontos.

## 1.10.2 - 2026-09-09

- Remove dependências de desenvolvimento da imagem final e bloqueia o build quando a auditoria de produção encontra vulnerabilidade alta.

## 1.10.1 - 2026-09-09

- Atualiza o processamento de imagens para a versão corrigida do Sharp e zera a auditoria de vulnerabilidades de produção.

## 1.10.0 - 2026-09-09

- Prepara PDV, cozinha, bar, tablet, QR e delivery para o libSQL definitivo na KVM8.
- Remove materializações e inicializações de escrita dos caminhos de leitura do BFF.
- Mantém as inicializações necessárias em startup e nos fluxos explícitos de mutação.

## 1.9.19 - 2026-09-02

- Mostra no PDV um alerta individual sonoro para o usuario autenticado enquanto o checklist de abertura ligado ao ponto estiver pendente.
- Permite confirmar o aviso e o reapresenta apos cinco minutos ate a validacao, consultando o OS a cada quinze segundos.
- Encaminha a identidade assinada da sessao ao OS para impedir alertas de outro colaborador no mesmo terminal.

## 1.9.18 - 2026-09-02

- Limita o comercial superior do PDV a 320 x 50 pixels também na operação.
- Reserva a altura correta abaixo do anúncio e restaura a rolagem até o fim da tela em celulares.

## 1.9.12 - 2026-08-26

- Restaura a barra de mesa, idioma, atendimento e conta imediatamente abaixo do anúncio no QR.
- Mantém a barra compacta no celular e reserva o restante da tela para o cardápio, sem espaço vazio duplicado.

## 1.9.11 - 2026-08-26

- Remove no celular o espaço reservado pelo cabeçalho do QR que ficava escondido sob o anúncio.
- Mantém o cabeçalho em telas maiores, posicionado abaixo do banner compacto.

## 1.9.10 - 2026-08-26

- Limita o banner superior do QR a 320 x 50 pixels para não bloquear o cardápio em celulares.
- Remove o formato responsivo automático desse bloco para impedir criativos verticais grandes.

## 1.9.9 - 2026-08-26

- Deixa scripts e anúncios externos fora da interceptação do service worker do QR.
- Atualiza o cache offline para distribuir a correção aos aparelhos já instalados.

## 1.9.8 - 2026-08-26

- Mantém o espaço do banner do QR enquanto o Google AdSense processa a solicitação, sem descartá-lo por tempo.
- Identifica cada rota `/mesa/N` com título, descrição e endereço canônico próprios para o rastreador do AdSense.
- Publica `robots.txt` e sitemap com as 50 mesas reais e mantém somente um banner manual no QR.

## 1.9.7 - 2026-08-25

- Mantém o banner manual responsivo no topo do QR code em celulares e computadores.
- Mantém o banner superior do PDV sem faixa inferior nessa tela.

## 1.9.6 - 2026-08-25

- Adiciona banner manual responsivo fixado no topo do PDV.
- Mantém a faixa inferior das telas operacionais fora do PDV.

## 1.9.5 - 2026-08-25

- Preserva o nonce no script principal gerado pelo Vite para carregar o aplicativo junto com o AdSense.

## 1.9.4 - 2026-08-25

- Aplica a CSP com nonce também no BFF Node usado em produção e injeta o nonce real no HTML servido.

## 1.9.3 - 2026-08-25

- Move o carregador oficial do AdSense para o `head` e autoriza sua cadeia com CSP baseada em nonce.
- Publica `ads.txt` válido em todos os domínios operacionais e elimina faixas vazias de anúncios não preenchidos.
- Impede que o banner inferior cubra os botões de conta e checkout no QR e no delivery.

## 1.9.2 - 2026-08-25

- Remove a publicidade própria de todas as telas operacionais e do cardápio.
- Mantém somente os blocos oficiais do Google AdSense.

## 1.9.1 - 2026-08-25

- Ativa os blocos reais do AdSense usando o publisher aprovado do site Becoartes.
- Exibe topo e faixa inferior móvel no QR/delivery, topo no tablet e faixa discreta nas telas operacionais.
- Mantém as campanhas próprias separadas e oculta slots sem preenchimento para não deixar espaços vazios.

## 1.9.0 - 2026-08-24

- Exibe campanhas próprias da Becoartes no PDV, QR, tablet, cozinha, bar, delivery e telas de acesso.
- Mantém a faixa fora dos controles operacionais e permite configurar ou alternar campanhas por ambiente.

## 1.8.3 - 2026-08-22

- Adiciona cupom de identificação reutilizável para registrar a origem de uma mesa sem alterar o valor da conta.
- Mantém cada uso gravado no fechamento e na auditoria da mesa, sem transformar o identificador em cupom resgatado.

## 1.8.2 - 2026-08-15

- Corrige 27 vínculos legados de ficha técnica para a unidade-base real de batata, cachaça, gin, tônica, cheddar, pão e temperos.
- Consolida alertas históricos repetidos sem reprocessar vendas antigas nem alterar o saldo físico atual.
- Mantém pendências de vínculo não relacionadas abertas e auditáveis por mesa.

## 1.8.1 - 2026-08-15

- Diferencia vínculo ausente de conversão de unidade pendente nas notificações de estoque do OS.
- Agrupa ocorrências repetidas por mesa e item, informa a quantidade que não foi baixada e evita alertas duplicados.
- Resolve a notificação quando a reconciliação da mesa termina sem outros eventos pendentes.

## 1.8.0 - 2026-08-13

- Mantem mesas que ja estavam abertas no fluxo de mesa durante a mudanca para o modo comanda.
- Abre novas comandas por QR depois do fechamento da mesa e preserva a mesa fisica de origem em pedidos e solicitacoes.
- Restringe cada cliente a sua propria comanda e remove dados internos das respostas publicas.
- Protege contra pedidos duplicados, encerramento concorrente, tokens antigos e indisponibilidade de comandas.

## 1.7.9 - 2026-08-09

- Volta a mostrar todos os itens e escolhas de cada novo pedido QR em "Novas solicitações".
- Mantém o cartão limitado ao pedido recém-enviado, sem acumular produtos anteriores da mesa.

## 1.7.4 - 2026-08-07

- Integra a base remota atual do PDV com a proteção contra baixa por nome quando há vínculo por ID.
- Converte unidades compatíveis antes da baixa de estoque e bloqueia misturas de dimensões sem conversão.
- Mantém as melhorias de segurança, Delivery, terminais confiáveis e prevenção de baixa duplicada.

## 1.7.3 - 2026-08-03

- Impede que adicionais sem vínculo explícito encontrem fichas técnicas por nome e baixem ingredientes em duplicidade.
- Mantém a baixa por CMV do item principal e preserva adicionais que possuam um ID de estoque ou de ficha vinculado.

## 1.7.2 - 2026-08-02

- Permite ao superadministrador autorizar o computador do PDV mesmo depois de uma troca do IP público da loja.
- Mantém o PIN individual de cada operador e registra a autorização do terminal na auditoria.
- Impede que celulares sejam cadastrados ou reutilizados como terminais confiáveis do PDV.

## 1.7.1 - 2026-08-02

- Vincula eventos de abertura, tentativa e fechamento ao autor, à empresa e ao caixa corretos.
- Mantém o contrato de auditoria compatível com o histórico detalhado do Controle do Dinheiro no OS.

## 1.7.0 - 2026-07-31

- Reconcilia o estoque de vendas concluídas e bloqueia produtos sem ciclo operacional completo.
- Centraliza contratos de banco e dinheiro, mantendo telas críticas úteis durante falhas parciais de sincronização.
- Compartilha o rate limit entre instâncias e reforça a cobertura de autorização e idempotência.

## 1.6.2 - 2026-07-30

- Exige propriedade e tokens assinados para pedidos, rastreamento e comandas do Delivery.
- Reduz a duração das sessões de clientes, revoga acessos anteriores após recuperação e limpa sessões expiradas.
- Atualiza dependências vulneráveis, adiciona health check do container e amplia testes de autorização cruzada.

## 1.6.1 - 2026-07-30

- Protege cadastro, login e recuperação de conta do Delivery contra enumeração, replay e acesso cruzado.
- Remove gravações legadas da Goomer e garante inicialização segura sem a integração descontinuada.

## 1.6.0 - 2026-07-29

- Exibe sabores, adicionais e observações diretamente nas solicitações do PDV e nos detalhes do movimento.
- Unifica a leitura operacional dos itens entre PDV e Cozinha sem remover regras específicas de produção, como a indicação de batata nos pratos.
- Simplifica os cards e o detalhe do Cozinha, mantendo escolhas e observações junto ao produto correspondente.

## 1.5.9 - 2026-07-29

- Registra toda tentativa de fechamento de caixa, inclusive bloqueios por diferença e recusas de PIN ou permissão.
- Envia ao OS uma notificação com valores informado e esperado, diferença e responsável, preservando a confirmação normal quando o fechamento é válido.

## 1.5.7 - 2026-07-28

- Vincula computadores autorizados do PDV a uma chave criptográfica local, preservando o acesso por PIN mesmo quando o IP externo do restaurante muda.
- Mantém o primeiro vínculo restrito à rede operacional autorizada e preserva as permissões individuais de cada usuário.

## 1.5.5 - 2026-07-26

- Mantem os nomes de categorias e produtos em português como padrão no QR, com traduções próprias somente nos idiomas escolhidos pelo cliente.
- Amplia a área do Catálogo administrativo para a mesma leitura em desktop usada em Categorias.

## 1.5.4 - 2026-07-26

- Reordena o cardápio para destacar Pratos para Dois, Brazilian Dishes, Burgers e Sharing Plates.
- Amplia descrições no QR, remove o título duplicado do modal e dá mais espaço aos adicionais.
- Completa as traduções-base em inglês e espanhol dos novos pratos para dois.
- Expõe a data de build no endpoint de saúde da operação.

## 1.4.99 - 2026-07-26

- Habilita reordenamento de categorias e produtos por toque no cardapio administrativo.
- Mantem a rolagem do celular ao exigir uma pressao curta antes de iniciar o arraste.
