// Dedicated discount authority. No role-wide fallback; missing configuration fails closed.
export function createDiscountAuthority({db,companyId,authorizedUserId}) {
 const expected=String(authorizedUserId||'').trim().replace(/^os:/,'');
 return async session=>{
  const id=String(session?.id||'').replace(/^os:/,'');
  if(!expected||!companyId||id!==expected)return false;
  const result=await db.execute({sql:"SELECT role FROM users WHERE id=? AND empresa_id=? AND ativo=1 LIMIT 1",args:[id,companyId]});
  return String(result.rows[0]?.role||'').toLowerCase()==='super_admin';
 };
}
