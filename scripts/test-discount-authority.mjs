import assert from 'node:assert/strict';
import {createClient} from '@libsql/client';
import {createDiscountAuthority} from '../server/tables/discount-authority.mjs';
const db=createClient({url:'file::memory:'});
try {
 await db.execute('CREATE TABLE users(id TEXT,empresa_id TEXT,role TEXT,ativo INTEGER)');
 await db.batch(["INSERT INTO users VALUES('gui','beco','super_admin',1)","INSERT INTO users VALUES('other','beco','super_admin',1)","INSERT INTO users VALUES('admin','beco','admin',1)"]);
 const check=createDiscountAuthority({db,companyId:'beco',authorizedUserId:'gui'});
 assert.equal(await check({id:'os:gui',osRole:'super_admin'}),true);
 assert.equal(await check({id:'other',osRole:'super_admin'}),false);
 assert.equal(await check({id:'admin',osRole:'super_admin'}),false);
 assert.equal(await check({id:'unknown',osRole:'super_admin'}),false);
 assert.equal(await createDiscountAuthority({db,companyId:'other',authorizedUserId:'gui'})({id:'gui'}),false);
 assert.equal(await createDiscountAuthority({db,companyId:'beco'})({id:'gui',osRole:'super_admin'}),false);
 await db.execute("UPDATE users SET ativo=0 WHERE id='gui'");assert.equal(await check({id:'gui',osRole:'super_admin'}),false);
 await db.execute("UPDATE users SET ativo=1,role='admin' WHERE id='gui'");assert.equal(await check({id:'gui',osRole:'super_admin'}),false);
 await db.execute("UPDATE users SET ativo=NULL,role='super_admin' WHERE id='gui'");assert.equal(await check({id:'gui',osRole:'super_admin'}),false);
 console.log('PASS dedicated discount authority: exact ID, active DB role, company, missing config, other superadmin denied');
}finally{db.close();}
