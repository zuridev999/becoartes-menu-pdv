# Idiomas do QR Becoartes

- Toda alteração no QR inclui português brasileiro, inglês, espanhol e francês. A configuração do estabelecimento determina os idiomas disponíveis. Exiba o nome de cada idioma na própria língua.
- Respeite a última escolha habilitada. Se ela ficar indisponível, use o primeiro idioma habilitado. Preserve a escolha ao abrir uma janela, enviar um pedido, ver a conta ou recarregar.
- Cadastre a mesma chave e os mesmos parâmetros nos quatro idiomas do catálogo público. Use `t` para títulos, ações, rótulos acessíveis, campos, estados vazios, carregamento, erros e confirmações. Use `catalogText` para nome e descrição dos produtos. Preserve nomes próprios, dados digitados e a identificação do produto no pedido.
- Só mostre a pergunta de nome após confirmação do pedido. O X fecha sem salvar. Salvar o nome ou lidar com falha nessa etapa nunca deve reenviar o pedido. Não exiba “Opcional”, “Pular” ou equivalentes.
- Execute `npm run test:public-i18n` e `npm run validate`. A checagem cobre chaves, parâmetros e textos literais em JSX e atributos dos componentes auditados. Confira também as mensagens construídas dinamicamente, as traduções personalizadas e os dados do cardápio em uma cópia isolada.
- Teste em celular os quatro idiomas da escolha inicial à confirmação, incluindo X, nome salvo, falha e recarga. Confirme um único pedido, ausência de cortes e o idioma dos leitores de tela.
