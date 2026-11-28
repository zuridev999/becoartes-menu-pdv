// Run every statement in the SAME write batch as inserting the payment.
export function paymentSnapshotGuards({key,tableId,items,settingsSnapshot}) {
 const checks=[
  {sql:`INSERT INTO discount_close_guards(id,valid) SELECT ?, CASE WHEN (SELECT count(*) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.table_id=? AND o.status!='closed')=? THEN 1 ELSE 0 END`,args:[key+':count',tableId,items.length]},
  {sql:`INSERT INTO discount_close_guards(id,valid) SELECT ?, CASE WHEN COALESCE((SELECT value FROM app_settings WHERE key='settings'),'')=? THEN 1 ELSE 0 END`,args:[key+':settings',settingsSnapshot]},
  ...items.map(item=>({sql:`INSERT INTO discount_close_guards(id,valid) SELECT ?, CASE WHEN EXISTS(SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=? AND oi.order_id=? AND o.table_id=? AND o.status!='closed' AND oi.quantity=? AND oi.price_at_time=? AND COALESCE(oi.selected_modifiers,'')=?) THEN 1 ELSE 0 END`,args:[key+':item:'+item.id,item.id,item.order_id,tableId,item.quantity,item.price_at_time,item.selected_modifiers||'']}))
 ];
 return {checks,cleanup:checks.map(check=>({sql:'DELETE FROM discount_close_guards WHERE id=?',args:[check.args[0]]}))};
}
