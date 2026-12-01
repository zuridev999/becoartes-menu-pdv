import { createClient } from '@libsql/client';
import { commissionOrigin, createOriginWriter } from '../../server/origins/writer.mjs';
import { setJaxPdvGrant } from '../../server/jax/grants.mjs';

const write = (sql, ...args) => ({sql,args});

async function inWriteTransaction(db, work) {
  const tx = await db.transaction('write');
  try { await work(tx); await tx.commit(); }
  catch (error) { await tx.rollback(); throw error; }
  finally { tx.close(); }
}

async function seed(db, {tenant, installation, actorId, credentialId, grantId, permissions, ownerId}) {
  const binding = {installation, empresaId:tenant, slug:'becoartes'};
  await db.execute('CREATE TABLE IF NOT EXISTS empresas(id TEXT PRIMARY KEY,slug TEXT,status TEXT)');
  await db.batch([
    write("INSERT INTO empresas VALUES(?, 'becoartes','ativo'),('empresa_b','outra','ativo')",tenant),
    write("INSERT INTO users(id,empresa_id,nome,role,ativo) VALUES(?,?,'Titular','super_admin',1),(?,?,'Jax','service_jax',1),('person_b','empresa_b','Pessoa B','operator',1)",ownerId,tenant,actorId,tenant),
    write("INSERT INTO categories(id,name) VALUES('cat','Synthetic')"),
    write("INSERT INTO tables(id,number,status) VALUES('table_a','91','occupied'),('table_b','92','occupied')"),
    write("INSERT INTO estoque_produtos(id,empresa_id,nome,quantidade_atual,estoque_minimo) VALUES('base',?,'Base',10,0),('extra',?,'Adicional',7,0),('stock_b','empresa_b','B',41,0)",tenant,tenant),
    write("INSERT INTO table_payments(id,table_id,table_number,seller_id,method,amount) VALUES('foreign_payment','table_b',92,'os:person_b','Dinheiro',39)"),
    write("INSERT INTO orders(id,table_id,total,status,created_by_id) VALUES('foreign_order','table_b',23,'open','os:person_b')"),
    write("INSERT INTO menu(id,name,price,category_id,remote_stock_id) VALUES('foreign_sku','B',23,'cat','stock_b')"),
    write("INSERT INTO order_items(id,order_id,product_id,quantity,price_at_time,selected_modifiers) VALUES('foreign_item','foreign_order','foreign_sku',1,23,'[]')"),
  ], 'write');
  await inWriteTransaction(db, tx => commissionOrigin(tx,binding));
  const writer = createOriginWriter(db,binding);
  await writer.activate();
  const scoped = writer.db;
  await scoped.batch([
    write("INSERT INTO menu(id,name,price,category_id,visible,remote_stock_id) VALUES('base_sku','Base',15,'cat',1,'base'),('extra_sku','Adicional',4,'cat',1,'extra')"),
    write("INSERT INTO table_payments(id,table_id,table_number,seller_id,method,amount,status) VALUES('local_payment','table_a',91,?,'Dinheiro',21,'active'),('qr_qrpay_online','table_a',91,'pagbank','PIX',7,'active')",'os:'+ownerId),
  ],'write');

  const priorStock = {base:15,extra:9};
  const modifier = {id:'add_1',name:'Adicional',price:4,linkedProductId:'extra_sku'};
  for (const [id, quantity, modifiers] of [['whole',2,[]],['minus_extra',1,[modifier]],['keep_extra',1,[modifier]],['rollback',1,[]]]) {
    const sum = quantity * (15 + (modifiers.length ? 4 : 0));
    await scoped.batch([
      write("INSERT INTO orders(id,table_id,total,status,created_by_id) VALUES(?, 'table_a',?, 'open',?)",'order_'+id,sum,'os:'+ownerId),
      write('INSERT INTO order_items(id,order_id,product_id,quantity,price_at_time,selected_modifiers) VALUES(?,?,?, ?,15,?)',id,'order_'+id,'base_sku',quantity,JSON.stringify(modifiers)),
    ],'write');
    for (const [source,qty,kind,description] of [
      ['base',quantity,'product','Saída sintética'], ...(modifiers.length ? [['extra',quantity,'modifier','Saída sintética | Opcional Adicional']] : []),
    ]) {
      await db.execute(write("INSERT INTO estoque_movimentacoes(id,empresa_id,produto_id,tipo_movimentacao,quantidade,quantidade_anterior,quantidade_nova,custo_unitario_centavos,custo_total_centavos,motivo,responsavel_id,created_at,order_id,order_item_id,origem,source_item_id,source_item_kind) VALUES(?,?,?,'saida',?,?,?,120,?,?,?,1,?,?,'pdv',?,?)",
        id+'_'+source,tenant,source,qty,priorStock[source],priorStock[source]-qty,120*qty,description,ownerId,'order_'+id,id,source+'_sku',kind));
      priorStock[source] -= qty;
    }
  }
  await inWriteTransaction(db, tx => setJaxPdvGrant(tx,{tenant,installation,actorId,credentialId,grantId,permissions,
    enabled:true,expectedGrantId:null,ownerId}));
}

// The process exits before the HTTP server starts, releasing all native SQLite handles.
const [url, config] = process.argv.slice(2);
if (!url?.startsWith('file:')) throw new Error('Expected a local fixture database');
const db = createClient({url});
try {
  await seed(db, JSON.parse(config));
} finally {
  db.close();
}
