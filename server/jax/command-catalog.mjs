import reasons from './cancellation-reasons.json' with {type:'json'};

// This catalog is also consumed by the bridge to describe the four fixed PDV commands.
const recordId = {type:'string',minLength:1,maxLength:128,pattern:'^[^\\s\\u0000-\\u001f\\u007f]+$'};
const reason = {
  reasonCode:{type:'string',minLength:1,maxLength:64},
  reasonLabel:{type:'string',minLength:1,maxLength:160},
  reasonNotes:{type:'string',minLength:3,maxLength:500},
};
const key = {type:'string',minLength:1,maxLength:128,pattern:'^[A-Za-z0-9_-]+$'};

function operation(name, ids, effect) {
  const choices = name==='cancel_partial_payment' ? reasons.payment : reasons.item;
  const fields = {...Object.fromEntries(ids.map(id => [id,recordId])), ...reason,
    reasonCode:{...reason.reasonCode,enum:choices.map(entry=>entry.code)},
    reasonLabel:{...reason.reasonLabel,enum:choices.map(entry=>entry.label)}};

  return {
    mode:'write',module:'PDV',screen:'/[slug]/pdv',effect,reasons:choices,
    inputSchema:{
      type:'object',additionalProperties:false,required:['operation','idempotencyKey','input'],
      properties:{
        operation:{const:name},idempotencyKey:key,
        input:{type:'object',additionalProperties:false,required:Object.keys(fields),properties:fields},
      },
    },
  };
}

function freeze(object) {
  for (const value of Object.values(object)) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) freeze(value);
  }
  return Object.freeze(object);
}

export const jaxPdvCommandCatalog = freeze(Object.fromEntries([
  ['cancel_partial_payment',['paymentId'],'Cancela o lançamento de um pagamento parcial que o PDV permite cancelar. Cobranças online confirmadas dependem do provedor.'],
  ['cancel_order_item',['itemId'],'Cancela o item de pedido e aplica a reversão de estoque/CMV vinculada aos movimentos originais. Atualiza o pedido e registra auditoria no PDV.'],
  ['cancel_item_modifier',['itemId','modifierId'],'Retira o adicional identificado, recalcula o valor do pedido e reverte no estoque os movimentos correspondentes ao adicional.'],
  ['cancel_item_product',['itemId','keepModifierId'],'Cancela o produto da linha, mantém o adicional indicado conforme as regras de desmembramento do PDV e reverte os movimentos aplicáveis ao produto.'],
].map(([name,ids,effect]) => [name,operation(name,ids,effect)])));

function invalid() {
  throw Object.assign(new Error('invalid_jax_pdv_command'),{statusCode:400});
}
function exactObject(object, required) {
  if (!object || Object.getPrototypeOf(object)!==Object.prototype ||
      Object.keys(object).length!==required.length || !required.every(field=>Object.hasOwn(object,field))) invalid();
}
function validateText(value, schema) {
  if (typeof value!=='string' || value!==value.trim() || /[\u0000-\u001f\u007f]/u.test(value) ||
      value.length<schema.minLength || value.length>schema.maxLength ||
      (schema.pattern && !new RegExp(schema.pattern,'u').test(value))) invalid();
}

export function parseJaxPdvCommand(raw) {
  exactObject(raw,['operation','idempotencyKey','input']);
  if (typeof raw.operation!=='string' || !Object.hasOwn(jaxPdvCommandCatalog,raw.operation)) invalid();
  const {properties}=jaxPdvCommandCatalog[raw.operation].inputSchema;
  validateText(raw.idempotencyKey,properties.idempotencyKey);
  exactObject(raw.input,properties.input.required);
  for (const [field,definition] of Object.entries(properties.input.properties)) validateText(raw.input[field],definition);
  if (!jaxPdvCommandCatalog[raw.operation].reasons.some(({code,label})=>code===raw.input.reasonCode && label===raw.input.reasonLabel)) invalid();
  return {operation:raw.operation,idempotencyKey:raw.idempotencyKey,input:{...raw.input}};
}
