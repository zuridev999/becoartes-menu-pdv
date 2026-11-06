# PDV 1.33.0 — fechamento e liberação de mesa

Integra a interface aprovada de fechamento do commit local af5c201349f665106616d01529fe61aea1096253 sobre main b5c6f73418d329bcd9f97c3dcdbdbfc19d027a30. Imagens oficiais do Banco Central: public/assets/currency/SOURCES.md.

Contagem por cédulas/moedas, total em centavos, PIN mascarado e preservação da contagem após erro. As permissões e validações de fechamento no servidor permanecem vigentes.

Cancelamento do último item agora tenta liberar a mesa em transação, somente quando não há pedido aberto, pagamento ativo ou comanda aberta/paga. Atualiza estado local e registra auditoria. Repetições recuperam a liberação pendente sem novo estorno. O botão de superadmin “Liberar mesa vazia” usa a mesma proteção; não encerra pedidos nem cancela pagamentos.

Validação: npm run validate; npm run test:empty-table-release; npm audit --omit=dev --audit-level=high. A suíte completa passou, com uma advertência de hooks preexistente em ChecklistAlertDisplay.tsx. Nenhuma migration ou alteração de caixa foi incluída. A liberação da mesa 7 em produção depende da verificação do estado atual no fluxo autenticado.
