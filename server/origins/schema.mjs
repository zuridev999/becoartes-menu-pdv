export const originSources = Object.freeze([
  'menu',
  'orders',
  'order_items',
  'closed_bills',
  'table_payments',
]);
export const becoartesInstallation = 'becoartes-operational';
const writer = 'pdv_origin_write_context';
const origins = 'pdv_record_origins';
const retired = 'pdv_origin_retired_keys';
const sourceOwner = (table, id) => `SELECT r.empresa_id,r.installation FROM ${origins} r
  WHERE r.source_table='${table}' AND r.record_id=${id}`;
const context = `SELECT empresa_id,installation FROM ${writer} WHERE slot=1`;
const other = (table, id) => `EXISTS (${sourceOwner(table, id)} EXCEPT ${context})`;

function triggers(table) {
  const on = (suffix, event, body) =>
    `CREATE TRIGGER IF NOT EXISTS pdv_origin_${table}_${suffix} ${event} ON ${table} BEGIN ${body} END`;
  const forbid = (condition, message) => `SELECT RAISE(ABORT,'${message}') WHERE ${condition};`;
  const key = (id) => `source_table='${table}' AND record_id=${id}`;
  const markRetired = (id, condition) => `INSERT INTO ${retired}(source_table,record_id)
    SELECT '${table}',${id} WHERE ${condition} AND NOT EXISTS(SELECT 1 FROM ${retired} WHERE ${key(id)});`;
  // Names are from originSources. The BFF, never an incoming HTTP argument, selects the installation.
  return [
    on(
      'before_insert',
      'BEFORE INSERT',
      [
        forbid("NEW.id IS NULL OR NEW.id=''", 'PDV origin requires stable id'),
        forbid(other(table, 'NEW.id'), 'conflicting PDV insert origin'),
        forbid(
          `NOT EXISTS (SELECT 1 FROM ${table} WHERE id=NEW.id) AND EXISTS(SELECT 1 FROM ${origins} WHERE ${key('NEW.id')})`,
          'stale PDV origin',
        ),
        forbid(
          `NOT EXISTS (SELECT 1 FROM ${table} WHERE id=NEW.id) AND EXISTS(SELECT 1 FROM ${retired} WHERE ${key('NEW.id')})`,
          'retired PDV record key',
        ),
        // REPLACE and UPSERT may target an old row. Preserve the lack of origin even under REPLACE.
        markRetired(
          'NEW.id',
          `EXISTS (SELECT 1 FROM ${table} WHERE id=NEW.id) AND NOT EXISTS(${sourceOwner(table, 'NEW.id')})`,
        ),
      ].join('\n'),
    ),
    on(
      'after_insert',
      'AFTER INSERT',
      `INSERT INTO ${origins}(source_table,record_id,empresa_id,installation)
      SELECT '${table}',NEW.id,w.empresa_id,w.installation FROM ${writer} w
      WHERE w.slot=1 AND NOT EXISTS(SELECT 1 FROM ${retired} WHERE ${key('NEW.id')})
        AND NOT EXISTS(${sourceOwner(table, 'NEW.id')});`,
    ),
    on(
      'before_update',
      'BEFORE UPDATE',
      [
        forbid('NEW.id IS NOT OLD.id', 'PDV origin id is immutable'),
        forbid(other(table, 'OLD.id'), 'conflicting PDV update origin'),
      ].join('\n'),
    ),
    on('before_delete', 'BEFORE DELETE', forbid(other(table, 'OLD.id'), 'conflicting PDV delete origin')),
    on(
      'after_delete',
      'AFTER DELETE',
      markRetired('OLD.id', '1') + `DELETE FROM ${origins} WHERE ${key('OLD.id')};`,
    ),
  ];
}

// These guards reference business columns that legacy databases may not have yet.
// Install and compile them during commissioning, when the operator enables this installation.
export const referenceGuards = originSources.flatMap((table) => {
  const forbid = (condition, message) => `SELECT RAISE(ABORT,'${message}') WHERE ${condition};`;
  const conflict = (col, source, field) => `EXISTS (SELECT 1 FROM ${source} s JOIN ${writer} w ON w.slot=1
    WHERE s.id=NEW.${col} AND s.${field} IS NOT w.empresa_id)`;
  const actor =
    table === 'orders'
      ? 'created_by_id'
      : ['closed_bills', 'table_payments'].includes(table)
        ? 'seller_id'
        : null;
  const movementKey = { orders: 'order_id', order_items: 'order_item_id', closed_bills: 'closed_bill_id' }[
    table
  ];
  const contradictory = [
    ...(movementKey
      ? [
          `EXISTS(SELECT 1 FROM estoque_movimentacoes m JOIN ${writer} w ON w.slot=1
       LEFT JOIN estoque_produtos p ON p.id=m.produto_id WHERE m.${movementKey}=NEW.id AND m.origem='pdv'
       AND (m.empresa_id IS NOT w.empresa_id OR (p.id IS NOT NULL AND p.empresa_id IS NOT w.empresa_id)))`,
        ]
      : []),
    ...(table === 'table_payments'
      ? [
          other('closed_bills', 'NEW.applied_closed_bill_id'),
          `EXISTS(SELECT 1 FROM closed_bills b JOIN users u ON u.id=CASE WHEN substr(b.seller_id,1,3)='os:' THEN substr(b.seller_id,4) ELSE b.seller_id END
      JOIN ${writer} w ON w.slot=1 WHERE b.id=NEW.applied_closed_bill_id AND u.empresa_id IS NOT w.empresa_id)`,
        ]
      : []),
    ...(table === 'menu'
      ? [
          conflict('remote_stock_id', 'estoque_produtos', 'empresa_id'),
          `EXISTS(SELECT 1 FROM fichas_tecnicas f JOIN ${writer} w ON w.slot=1 WHERE f.pdv_product_id=NEW.id AND f.empresa_id IS NOT w.empresa_id)`,
        ]
      : []),
    ...(actor
      ? [
          `EXISTS(SELECT 1 FROM users u JOIN ${writer} w ON w.slot=1
       WHERE u.id=CASE WHEN substr(NEW.${actor},1,3)='os:' THEN substr(NEW.${actor},4) ELSE NEW.${actor} END AND u.empresa_id IS NOT w.empresa_id)`,
          `(substr(NEW.${actor},1,3)='os:' AND NOT EXISTS (SELECT 1 FROM users u JOIN ${writer} w ON u.empresa_id=w.empresa_id WHERE u.id=substr(NEW.${actor},4)))`,
        ]
      : []),
    ...(table === 'order_items'
      ? [
          other('orders', 'NEW.order_id'),
          other('menu', 'NEW.product_id'),
          `EXISTS(SELECT 1 FROM menu m JOIN estoque_produtos p ON p.id=m.remote_stock_id JOIN ${writer} w ON w.slot=1
        WHERE m.id=NEW.product_id AND p.empresa_id IS NOT w.empresa_id)`,
          `EXISTS(SELECT 1 FROM fichas_tecnicas f JOIN ${writer} w ON w.slot=1 WHERE f.pdv_product_id=NEW.product_id AND f.empresa_id IS NOT w.empresa_id)`,
          `NOT EXISTS(SELECT 1 FROM ${origins} r JOIN ${writer} w ON r.empresa_id=w.empresa_id AND r.installation=w.installation
        WHERE r.source_table='orders' AND r.record_id=NEW.order_id)`,
        ]
      : []),
  ];
  const checkReferences = contradictory.length
    ? forbid(`EXISTS (${context}) AND (${contradictory.join(' OR ')})`, 'contradictory PDV record origin')
    : '';
  if (!checkReferences) return [];
  return ['INSERT', 'UPDATE', 'DELETE'].map((event) => {
    const name = `pdv_origin_bound_${table}_${event.toLowerCase()}`;
    const previous = checkReferences.replaceAll('NEW.', 'OLD.');
    const checks =
      event === 'INSERT' ? checkReferences : event === 'DELETE' ? previous : previous + checkReferences;
    return {
      name,
      sql: `CREATE TRIGGER IF NOT EXISTS ${name} BEFORE ${event} ON ${table} BEGIN ${checks} END`,
    };
  });
});

export const originSchema = [
  `CREATE TABLE IF NOT EXISTS pdv_origin_installations(
    installation TEXT PRIMARY KEY NOT NULL,empresa_id TEXT NOT NULL,commissioned_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS pdv_record_origins(
    source_table TEXT NOT NULL,record_id TEXT NOT NULL,empresa_id TEXT NOT NULL,installation TEXT NOT NULL,
    PRIMARY KEY(source_table,record_id))`,
  `CREATE TABLE IF NOT EXISTS ${retired}(source_table TEXT NOT NULL, record_id TEXT NOT NULL, PRIMARY KEY(source_table,record_id))`,
  `CREATE TABLE IF NOT EXISTS ${writer}(slot INTEGER PRIMARY KEY CHECK(slot=1),empresa_id TEXT NOT NULL,installation TEXT NOT NULL,
    must_clear_before_commit INTEGER NOT NULL DEFAULT 0 CHECK(must_clear_before_commit=0)
      REFERENCES pdv_origin_write_context(slot) DEFERRABLE INITIALLY DEFERRED)`,
  `CREATE TRIGGER IF NOT EXISTS pdv_origin_marker_no_update BEFORE UPDATE ON pdv_origin_installations
    BEGIN SELECT RAISE(ABORT,'immutable PDV origin installation'); END`,
  `CREATE TRIGGER IF NOT EXISTS pdv_origin_marker_no_delete BEFORE DELETE ON pdv_origin_installations
    BEGIN SELECT RAISE(ABORT,'immutable PDV origin installation'); END`,
  `CREATE TRIGGER IF NOT EXISTS pdv_origin_marker_no_replace BEFORE INSERT ON pdv_origin_installations
    WHEN EXISTS(SELECT 1 FROM pdv_origin_installations WHERE installation=NEW.installation)
    BEGIN SELECT RAISE(ABORT,'existing PDV origin installation'); END`,
  ...originSources.flatMap(triggers),
];
