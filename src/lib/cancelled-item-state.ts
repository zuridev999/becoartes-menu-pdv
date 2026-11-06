import type { KitchenOrder, ServiceRequest, Table } from '../types';

export function cancelledItemState(
  state: { tables: Table[]; serviceRequests: ServiceRequest[]; kitchenOrders: KitchenOrder[] },
  tableId: string, itemId: string, tableReleased = false,
) {
  return {
    tables: state.tables.map(table => table.id === tableId ? {
      ...table,
      orders: table.orders.filter(item => item.id !== itemId),
      ...(tableReleased ? { status: 'available' as const, currentSellerId: '', nickname: undefined } : {}),
    } : table),
    serviceRequests: tableReleased
      ? state.serviceRequests.map(request => request.tableId === tableId ? { ...request, status: 'resolved' as const } : request)
      : state.serviceRequests,
    kitchenOrders: state.kitchenOrders
      .map(order => ({ ...order, items: order.items.filter(item => item.id !== itemId) }))
      .filter(order => order.items.length > 0),
  };
}
