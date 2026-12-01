import { createHash, randomUUID } from 'node:crypto';
import { createWholeItemCancellation } from '../order-item-cancellation.mjs';
import { createOrderItemModifierCancellation } from '../order-item-modifier-cancellation.mjs';
import { createOrderItemProductCancellation } from '../order-item-product-cancellation.mjs';
import { createPartialPaymentCancellation } from '../payments/partial-payment-cancellation.mjs';
import { releaseEmptyTableInTransaction } from '../tables/release-empty-table.mjs';
import { becoartesInstallation } from '../origins/schema.mjs';
import { parseJaxPdvCommand } from './command-catalog.mjs';

export const jaxPdvReceiptSchema = [
  `CREATE TABLE IF NOT EXISTS pdv_jax_cancellation_receipts (
  receipt_id TEXT PRIMARY KEY, empresa_id TEXT NOT NULL, installation TEXT NOT NULL,
  credential_id TEXT NOT NULL, grant_id TEXT NOT NULL, grant_version TEXT NOT NULL, actor_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL, operation TEXT NOT NULL, digest TEXT NOT NULL, result_json TEXT NOT NULL,
  recorded_at TEXT NOT NULL, UNIQUE(empresa_id,credential_id,idempotency_key)
)`,
];

const fail = (statusCode, code) => {
  throw Object.assign(new Error(code), { statusCode, code });
};
const has = (principal, permission) => principal.permissions.includes(permission);
const one = async (tx, sql, args = []) => (await tx.execute({ sql, args })).rows[0];
const normalizeText = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ');

async function requireOrigin(tx, p, source, id) {
  const row = await one(
    tx,
    `SELECT r.record_id FROM pdv_record_origins r JOIN pdv_origin_installations i
    ON i.installation=r.installation AND i.empresa_id=r.empresa_id WHERE r.source_table=? AND r.record_id=?
    AND r.empresa_id=? AND r.installation=? AND julianday(i.commissioned_at)<=julianday('now')`,
    [source, id, p.empresaId, p.installation],
  );
  if (!row) fail(404, 'pdv_target_unavailable');
}

// Historical menu rows can have an explicit native stock or recipe link.
// Every available link must agree; a product name or table number is never evidence.
async function requireMenu(tx, p, id) {
  const row = await one(
    tx,
    `SELECT m.id FROM menu m LEFT JOIN estoque_produtos s ON s.id=m.remote_stock_id
    LEFT JOIN pdv_record_origins r ON r.source_table='menu' AND r.record_id=m.id
    WHERE m.id=?
    AND (r.record_id IS NULL OR (r.empresa_id=? AND r.installation=? AND EXISTS(
      SELECT 1 FROM pdv_origin_installations i WHERE i.empresa_id=r.empresa_id AND i.installation=r.installation
      AND julianday(i.commissioned_at)<=julianday('now'))))
    AND (NULLIF(m.remote_stock_id,'') IS NULL OR s.empresa_id=?)
    AND NOT EXISTS(SELECT 1 FROM fichas_tecnicas f WHERE f.pdv_product_id=m.id AND f.empresa_id IS NOT ?)
    AND (r.record_id IS NOT NULL OR s.empresa_id=? OR EXISTS(
      SELECT 1 FROM fichas_tecnicas f WHERE f.pdv_product_id=m.id AND f.empresa_id=?))`,
    [id, p.empresaId, p.installation, p.empresaId, p.empresaId, p.empresaId, p.empresaId],
  );
  if (!row) fail(404, 'pdv_target_unavailable');
}

async function requireTableAccess(tx, p, tableId) {
  const table = await one(tx, 'SELECT current_seller_id, status FROM tables WHERE id=?', [tableId]);
  if (!table || table.status === 'available') fail(409, 'pdv_table_not_open');
  const owner = table.current_seller_id;
  if (owner && owner !== p.actorId && !has(p, 'viewOtherOperatorTables'))
    fail(403, 'pdv_table_permission_required');
  if (owner) {
    const user = await one(tx, 'SELECT empresa_id FROM users WHERE id=?', [
      String(owner).replace(/^os:/, ''),
    ]);
    if ((user && user.empresa_id !== p.empresaId) || (!user && owner.startsWith('os:')))
      fail(409, 'pdv_table_company_conflict');
  }
  // A table number alone never establishes company ownership of other live records.
  const mixed = await one(
    tx,
    `SELECT 1 FROM (
    SELECT id,'orders' AS src FROM orders WHERE table_id=? AND status!='closed'
    UNION ALL SELECT id,'table_payments' FROM table_payments WHERE table_id=? AND status='active') t
    WHERE NOT EXISTS(SELECT 1 FROM pdv_record_origins r WHERE r.record_id=t.id AND r.source_table=t.src
      AND r.empresa_id=? AND r.installation=?) LIMIT 1`,
    [tableId, tableId, p.empresaId, p.installation],
  );
  if (mixed) fail(409, 'pdv_table_company_conflict');
  if (await one(tx, "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='lio_intents'")) {
    if (
      await one(
        tx,
        "SELECT 1 FROM lio_intents WHERE table_id=? AND status IN ('pending','verified','recorded') LIMIT 1",
        [tableId],
      )
    )
      fail(409, 'pdv_terminal_payment_pending');
  }
}

async function requireItem(tx, p, operation, input) {
  await requireOrigin(tx, p, 'order_items', input.itemId);
  const item = await one(
    tx,
    `SELECT i.order_id,i.product_id,o.table_id,o.status FROM order_items i JOIN orders o
     ON o.id=i.order_id WHERE i.id=?`,
    [input.itemId],
  );
  if (!item) fail(404, 'pdv_target_unavailable');
  if (item.status === 'closed') fail(409, 'pdv_order_closed');
  await requireOrigin(tx, p, 'orders', item.order_id);
  await requireMenu(tx, p, item.product_id);
  await requireTableAccess(tx, p, item.table_id);
  const mixed = await one(
    tx,
    `SELECT 1 FROM order_items i WHERE i.order_id=? AND NOT EXISTS
    (SELECT 1 FROM pdv_record_origins r WHERE r.source_table='order_items' AND r.record_id=i.id AND
     r.empresa_id=? AND r.installation=?) LIMIT 1`,
    [item.order_id, p.empresaId, p.installation],
  );
  if (mixed) fail(409, 'pdv_order_company_conflict');
  const conflict = await one(
    tx,
    `SELECT 1 FROM estoque_movimentacoes m LEFT JOIN estoque_produtos s ON s.id=m.produto_id
     WHERE m.order_item_id=? AND m.origem='pdv' AND (m.empresa_id IS NOT ? OR s.empresa_id IS NOT ?
     OR m.order_id IS NOT ?) LIMIT 1`,
    [input.itemId, p.empresaId, p.empresaId, item.order_id],
  );
  if (conflict) fail(409, 'pdv_inventory_company_conflict');
  const collision = await one(
    tx,
    `SELECT 1 FROM estoque_movimentacoes m JOIN estoque_movimentacoes r ON r.id='pdv_cancel_'||m.id
    WHERE m.order_item_id=? AND m.origem='pdv' AND m.tipo_movimentacao='saida'
    AND (r.empresa_id IS NOT m.empresa_id OR r.produto_id IS NOT m.produto_id OR r.source_item_id IS NOT m.id
    OR r.source_item_kind IS NOT 'cancel_reversal' OR r.order_item_id IS NOT m.order_item_id
    OR r.order_id IS NOT m.order_id OR r.tipo_movimentacao IS NOT 'entrada' OR r.quantidade IS NOT m.quantidade) LIMIT 1`,
    [input.itemId],
  );
  if (collision) fail(409, 'pdv_inventory_reversal_conflict');
  if (
    operation === 'cancel_item_product' &&
    (await one(tx, 'SELECT 1 FROM order_items WHERE id=?', [`split:${input.itemId}:${input.keepModifierId}`]))
  )
    fail(409, 'pdv_split_already_exists');
}

async function requirePayment(tx, p, id) {
  await requireOrigin(tx, p, 'table_payments', id);
  const payment = await one(
    tx,
    'SELECT table_id,status,seller_id,applied_closed_bill_id FROM table_payments WHERE id=?',
    [id],
  );
  if (!payment) fail(404, 'pdv_target_unavailable');
  if (payment.status !== 'active' || payment.applied_closed_bill_id) fail(409, 'pdv_payment_not_active');
  if (/^(qr_qrpay_|pagbank_)/i.test(id) || payment.seller_id === 'pagbank')
    fail(409, 'pdv_acquirer_required');
  if (await one(tx, "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='lio_intents'")) {
    if (await one(tx, 'SELECT 1 FROM lio_intents WHERE id=?', [id])) fail(409, 'pdv_acquirer_required');
  }
  await requireTableAccess(tx, p, payment.table_id);
}

const countReversals = async (tx, id) =>
  Number(
    (
      await one(
        tx,
        `SELECT COUNT(*) AS n FROM estoque_movimentacoes
   WHERE origem='pdv' AND source_item_kind='cancel_reversal' AND order_item_id=?`,
        [id],
      )
    ).n,
  );

async function cancel(tx, p, operation, input, effects) {
  const actor = { id: p.actorId, name: 'Jax', permission: 'jax' };
  const nativeAuditIds = [];
  const createId = () => {
    const id = randomUUID();
    nativeAuditIds.push(id);
    return id;
  };
  const cancelContext = {
    reasonCode: input.reasonCode,
    reasonLabel: input.reasonLabel,
    reasonNotes: input.reasonNotes,
  };
  const ensureTableAccess = (id) => requireTableAccess(tx, p, id);
  const permission = (required) => {
    if (!has(p, required)) fail(403, 'pdv_permission_required');
  };
  if (operation === 'cancel_partial_payment') {
    permission('cancelPayment');
    await requirePayment(tx, p, input.paymentId);
    const result = await createPartialPaymentCancellation({
      db: tx,
      createId,
      requireString: (value) => value,
      assertPermission: () => permission('cancelPayment'),
      ensureTableAccess,
    })({ id: input.paymentId, cancelContext }, actor);
    return { ...result, paymentId: input.paymentId, nativeAuditIds };
  }
  const assertSuperAdminItemCancellation = () => {
    permission('cancelTableItem');
    permission('cancelTableItemAsOwner');
  };
  assertSuperAdminItemCancellation();
  await requireItem(tx, p, operation, input);
  const before = await countReversals(tx, input.itemId);
  const deps = {
    db: tx,
    transaction: tx,
    stockActorId: p.actorId,
    createId,
    normalizeText,
    ensureTableAccess,
    assertSuperAdminItemCancellation,
    osTimestamp: () => Math.floor(Date.now() / 1000),
    resolveOSContext: () => ({ userId: p.actorId }),
    parseJsonArray: (value) => {
      const parsed = JSON.parse(value || '[]');
      if (!Array.isArray(parsed)) fail(409, 'pdv_invalid_item');
      return parsed;
    },
    assertRetainedProduct: (id) => requireMenu(tx, p, id),
    bumpCatalogVersion: () => {
      effects.catalog = true;
    },
    notifyOrderItemCancelled: (message) => {
      effects.notification = message;
    },
    dispatchCancellationAlerts: () => {
      effects.alerts = true;
    },
    releaseEmptyTable: (opts) =>
      releaseEmptyTableInTransaction({
        ...opts,
        tx,
        beforeResolveRequests: async (tableId) => {
          // Native release resolves all pending requests only if the table was actually emptied.
          if (
            await one(tx, "SELECT 1 FROM service_requests WHERE table_id=? AND status!='resolved' LIMIT 1", [
              tableId,
            ])
          ) {
            fail(409, 'pdv_service_request_unattributed');
          }
        },
      }),
  };
  const service = {
    cancel_order_item: createWholeItemCancellation,
    cancel_item_modifier: createOrderItemModifierCancellation,
    cancel_item_product: createOrderItemProductCancellation,
  }[operation](deps);
  const result = await service(
    {
      itemId: input.itemId,
      modifierId: input.modifierId,
      keepModifierId: input.keepModifierId,
      cancelContext,
    },
    actor,
  );
  if (result.idempotent) fail(409, 'pdv_target_changed');
  result.inventoryReversalCount = (await countReversals(tx, input.itemId)) - before;
  if (effects.catalog)
    await tx.execute({
      sql: "INSERT OR REPLACE INTO app_settings(key,value,updated_at) VALUES('catalog_version',?,CURRENT_TIMESTAMP)",
      args: [String(Date.now())],
    });
  const target =
    operation === 'cancel_item_modifier'
      ? { modifierId: input.modifierId }
      : operation === 'cancel_item_product'
        ? { keepModifierId: input.keepModifierId }
        : {};
  return { ...result, itemId: input.itemId, ...target, nativeAuditIds };
}

export function createJaxPdvCancellationService({
  db,
  assertGrantActive,
  notifyOrderItemCancelled,
  dispatchCancellationAlerts,
  onCatalogChanged,
}) {
  return {
    async execute(p, raw) {
      const { operation, idempotencyKey, input } = parseJaxPdvCommand(raw);
      if (
        !p ||
        p.installation !== becoartesInstallation ||
        ![p.actorId, p.empresaId, p.credentialId, p.grantId, p.grantVersion].every(
          (v) => typeof v === 'string' && v.length,
        ) ||
        !Array.isArray(p.permissions) ||
        typeof assertGrantActive !== 'function'
      )
        fail(403, 'pdv_grant_required');
      const digest = createHash('sha256')
        .update(
          JSON.stringify([
            operation,
            Object.keys(input)
              .sort()
              .map((k) => [k, input[k]]),
          ]),
        )
        .digest('hex');
      const tx = await db.transaction('write');
      const effects = {};
      let receipt;
      try {
        await assertGrantActive(tx, p, operation);
        const previous = await one(
          tx,
          `SELECT * FROM pdv_jax_cancellation_receipts WHERE empresa_id=? AND credential_id=? AND idempotency_key=?`,
          [p.empresaId, p.credentialId, idempotencyKey],
        );
        if (previous) {
          if (
            previous.digest !== digest ||
            previous.grant_version !== p.grantVersion ||
            previous.actor_id !== p.actorId ||
            previous.grant_id !== p.grantId ||
            previous.installation !== p.installation
          )
            fail(409, 'pdv_idempotency_conflict');
          receipt = {
            receiptId: previous.receipt_id,
            operation,
            result: JSON.parse(previous.result_json),
            replayed: true,
          };
        } else {
          const result = await cancel(tx, p, operation, input, effects);
          receipt = { receiptId: randomUUID(), operation, result, replayed: false };
          await tx.execute({
            sql: `INSERT INTO pdv_jax_cancellation_receipts(receipt_id,empresa_id,installation,credential_id,
          grant_id,grant_version,actor_id,idempotency_key,operation,digest,result_json,recorded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
            args: [
              receipt.receiptId,
              p.empresaId,
              p.installation,
              p.credentialId,
              p.grantId,
              p.grantVersion,
              p.actorId,
              idempotencyKey,
              operation,
              digest,
              JSON.stringify(result),
              new Date().toISOString(),
            ],
          });
        }
        if (!Number.isFinite(p.proofExpires) || Date.now() >= p.proofExpires) fail(403, 'pdv_proof_expired');
        await tx.commit();
      } catch (error) {
        if (!tx.closed) await tx.rollback();
        if (error.code && /^[a-z][a-z0-9_]*$/.test(error.code)) throw error;
        fail(
          error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 409,
          'pdv_cancellation_unavailable',
        );
      } finally {
        tx.close();
      }
      // The native audit row persists with the receipt. Only committed work wakes the alert dispatcher.
      for (const callback of [
        effects.catalog && onCatalogChanged,
        effects.notification && (() => notifyOrderItemCancelled?.(effects.notification)),
        effects.alerts && dispatchCancellationAlerts,
      ]) {
        if (callback) {
          try {
            await callback();
          } catch {
            console.warn('Jax PDV post-commit notification pending');
          }
        }
      }
      return receipt;
    },
  };
}
