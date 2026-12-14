import assert from 'node:assert/strict';
import { remainingCart, submissionId } from '../src/lib/order-submission.ts';
import { counterAmounts } from '../src/lib/counter-money.ts';
import { canOmitCancellationNotes } from '../server/auth/cancellation-notes.mjs';

const jambu = { price: 42.99, quantity: 1 };
const promo = { price: 12.99, quantity: 1 };
const combo = [jambu, promo];
assert.deepEqual(counterAmounts(combo, [{amount:55.98}]), {subtotal:55.98, paid:55.98, remaining:0, change:0});
assert.equal(counterAmounts(combo,[{amount:42.99},{amount:12.99}]).change,0);
assert.equal(counterAmounts(combo,[{amount:55.97}]).remaining,0.01);
assert.equal(counterAmounts(combo,[{amount:60}]).change,4.02);
assert.equal(counterAmounts([{...jambu,quantity:5}],[]).subtotal,214.95);
assert.equal(counterAmounts([{...jambu,selectedModifiers:[promo]}],[]).subtotal,55.98);
assert.equal(canOmitCancellationNotes({osRole:'super_admin'}), true);
assert.equal(canOmitCancellationNotes({id:'admin-bootstrap',permission:'admin'}),true);
for(const actor of [null,{permission:'admin',name:'Administrador'},{id:'admin-bootstrap',permission:'operator'},
  {id:'admin-bootstrap',permission:'admin',stationAccess:true},{id:'admin-bypass',permission:'admin'}]){
  assert.equal(canOmitCancellationNotes(actor),false);
}
console.log('OK: valores em centavos, pagamento dividido, adicionais e perfis de cancelamento');

const draft = [{ ...jambu, id:'line-1', productId:'jambu' }];
const next = { ...draft[0], id:'line-2' };
const id = submissionId('pdv','1',draft);
assert.equal(submissionId('pdv','1',structuredClone(draft)), id);
assert.notEqual(submissionId('pdv','1',[next]),id);
assert.notEqual(submissionId('pdv','1',[{...draft[0],quantity:2}]),id);
assert.deepEqual(remainingCart([...draft,next],draft),[next]);
console.log('OK: reenvio estável, pedidos intencionais distintos e conservação das novas linhas');
