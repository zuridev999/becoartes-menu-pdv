import assert from 'node:assert/strict';
import {jaxPdvCommandCatalog,parseJaxPdvCommand} from '../server/jax/command-catalog.mjs';

const cases = {
  cancel_partial_payment:{paymentId:'test:payment-1'},
  cancel_order_item:{itemId:'test:item-1'},
  cancel_item_modifier:{itemId:'test:item-1',modifierId:'test:modifier-1'},
  cancel_item_product:{itemId:'test:item-1',keepModifierId:'test:modifier-1'},
};
assert.deepEqual(Object.keys(cases).sort(),Object.keys(jaxPdvCommandCatalog).sort());
for (const [operation,ids] of Object.entries(cases)) {
  const input={...ids,reasonCode:'correcao_administrativa',reasonLabel:'Correção administrativa',reasonNotes:'Motivo sintético de conferência'};
  const valid={operation,idempotencyKey:'synthetic-key',input};
  assert.deepEqual(parseJaxPdvCommand(valid),valid);
  const reject=raw=>assert.throws(()=>parseJaxPdvCommand(raw),error=>error.statusCode===400);
  reject({...valid,empresaId:'foreign'});
  reject({...valid,input:{...input,actorId:'owner'}});
  reject({...valid,operation:'toString'});
  reject({...valid,input:{...input,reasonNotes:'a'}});
  reject({...valid,input:{...input,reasonLabel:'Outro motivo'}});
  reject({...valid,input:{...input,reasonLabel:'x\ny'}});
  reject({...valid,idempotencyKey:'a/b'});
  for (const field of Object.keys(input)) {
    const partial={...input};
    delete partial[field];
    reject({...valid,input:partial});
  }
  assert.ok(Object.isFrozen(jaxPdvCommandCatalog[operation].inputSchema.properties.input.properties));
}
console.log('4 contratos fixos de cancelamento do PDV e rejeições de argumentos verificados.');
