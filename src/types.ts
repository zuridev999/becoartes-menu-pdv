export interface ScheduleDay {
  active: boolean;
  startTime: string; // "HH:mm"
  endTime: string;   // "HH:mm"
}

export interface ScheduleConfig {
  enabled: boolean;
  days: {
    [key: number]: ScheduleDay; // 0-6 (Dom-Sab)
  };
  hideTotally: boolean; // false = mostrar como indisponível
  message?: string;
}

export interface Category {
  id: string;
  name: string;
  schedule?: ScheduleConfig;
  sortOrder: number;
  visible: boolean;
}

export interface Modifier {
  id: string;
  name: string;
  price: number;
  status: 'active' | 'inactive';
  linkedProductId?: string;
  productCode?: number;
  inheritedUnavailable?: boolean;
}

export interface ModifierGroup {
  id: string;
  name: string;
  description?: string;
  minChoices: number;
  maxChoices: number;
  isRequired: boolean;
  status: 'active' | 'inactive';
  modifiers: Modifier[];
}

export interface Product {
  id: string;
  name: string;
  description?: string;
  price: number;
  categoryId: string;
  categoryName?: string; // Para compatibilidade e facilidade
  image: string;
  visible: boolean;
  baseVisible?: boolean;
  availabilityBlocked?: boolean;
  deliveryVisible: boolean;
  sortOrder: number;
  schedule?: ScheduleConfig;
  modifierGroups: ModifierGroup[];
  productCode?: number;
  erpCode?: string;
  remoteStockId?: string;
  stockQuantity?: number | null;
  stockMinimum?: number | null;
  cost?: number;
  externalFulfillment?: boolean;
  externalServiceCost?: number;
  costSource?: 'cmv' | 'stock' | 'manual';
  cmvId?: string;
  cmvStatus?: 'complete' | 'empty' | 'incomplete' | 'direct_stock' | 'missing';
  cmvIngredientCount?: number;
  cmvUnlinkedCount?: number;
}

export interface OrderItem {
  id: string; // Unique ID for this item in the cart
  orderId?: string;
  productId: string;
  categoryId?: string;
  categoryName?: string;
  name: string;
  price: number;
  remoteStockId?: string;
  quantity: number;
  selectedModifiers: Modifier[];
  notes?: string;
  orderedAt?: Date;
  status?: 'pending' | 'preparing' | 'ready' | 'delivered';
}

export type ProductionDispatchTargets = { kitchen: boolean; bar: boolean };

export interface SavedDiscount { amount_cents: number; revision: number; }
export interface Table {
  savedDiscount?: SavedDiscount | null;
  id: string;
  nickname?: string;
  guestName?: string;
  number: number;
  status: 'available' | 'ordering' | 'waiting' | 'paid' | 'bill_requested';
  orders: OrderItem[];
  cart: OrderItem[];
  payments?: TablePayment[];
  customerTab?: CustomerTab | null;
  capacity?: number;
  lastActivity?: Date;
  currentSellerId?: string;
  qrFlowOverride?: 'mesa' | 'mesa_until_close' | null;
  qrSessionRevision?: number;
}

export interface CustomerTab {
  id: string;
  customerName: string;
  phone: string;
  cpfMasked: string;
  cpfLast4: string;
  tableId: string;
  tableNumber: number;
  status: 'open' | 'paid' | 'closed' | 'cancelled';
  openedAt?: Date | string;
  paidAt?: Date | string | null;
  closedAt?: Date | string | null;
  totals?: {
    orders: number;
    payments: number;
    balance: number;
  };
}

export interface KitchenOrder {
  id: string;
  orderId?: string;
  station?: 'kitchen' | 'bar';
  tableId: string;
  tableNumber: number;
  sourceTableId?: string | null;
  sourceTableNumber?: number | null;
  customerTabId?: string | null;
  customerTabNumber?: number | null;
  items: OrderItem[];
  status: 'pending' | 'preparing' | 'ready';
  createdAt: Date;
  origin: 'tablet' | 'pdv' | 'qr' | 'delivery';
  chefNotes?: string;
}

export interface ServiceRequest {
  id: string;
  tableId: string;
  tableNumber: number;
  sourceTableId?: string | null;
  sourceTableNumber?: number | null;
  customerTabId?: string | null;
  customerTabNumber?: number | null;
  orderId?: string;
  type: string; // 'waiter' | 'bill' | 'glass' | 'cutlery' | 'napkin' | 'ice' | 'lemon' | 'physical_menu' | 'help' | 'problem' | 'other'
  message?: string;
  items?: OrderItem[];
  status: 'pending' | 'viewed' | 'resolved';
  createdAt: Date;
}

export interface ClosedBill {
  savedDiscountRevision?: number;
  tableSessionRevision?: number;
  id: string;
  tableId: string;
  tableNumber: number;
  sellerId: string;
  sellerName: string;
  subtotal: number;
  serviceFee: number;
  discount: number;
  discountReason?: string;
  couponCode?: string;
  couponAmount?: number;
  couponBenefit?: string;
  total: number;
  payments: Array<{
    id?: string;
    method: 'credit' | 'debit' | 'cash' | 'pix';
    amount: number;
  }>;
  items?: OrderItem[];
  closedAt: Date;
}

export interface CounterSaleInput {
  serviceFee?: number;
  orderId: string;
  items: OrderItem[];
  payments: Array<{
    id?: string;
    method: 'credit' | 'debit' | 'cash' | 'pix';
    amount: number;
  }>;
  subtotal: number;
  total: number;
}

export interface TablePayment {
  id: string;
  tableId: string;
  tableNumber: number;
  sellerId: string;
  sellerName: string;
  method: 'credit' | 'debit' | 'cash' | 'pix';
  amount: number;
  status: 'active' | 'applied' | 'cancelled';
  createdAt: Date;
}

export interface Coupon {
  id: string;
  code: string;
  amount: number;
  status: 'active' | 'redeemed' | 'cancelled' | 'expired';
  note?: string;
  customerId?: string;
  customerName?: string;
  phone?: string;
  campaignName?: string;
  validUntil?: string;
  minOrderValue?: number;
  selectedBenefit?: string;
  benefitType?: string;
  discountType?: string;
  targetCategory?: string;
  targetProductId?: string;
  targetProductName?: string;
  freeItemName?: string;
  benefitLabel?: string;
  ruleJson?: string;
  usedByEmployee?: string;
  tableNumber?: number | null;
  orderId?: string;
  whatsappMessage?: string;
  sentAt?: string | null;
  createdByName?: string;
  createdAt: Date;
  redeemedAt?: Date | null;
  redeemedTableId?: string | null;
  redeemedClosedBillId?: string | null;
}

export interface Seller {
  id: string;
  name: string;
  nickname?: string;
  pin: string;
  lastLogin?: Date;
  status: 'active' | 'inactive';
  role: 'garçom' | 'atendente' | 'gerente' | 'outro';
  permission: 'admin' | 'manager' | 'operator' | 'standard' | 'restricted';
  source?: 'os' | 'pdv';
  canAuthorizeSavedDiscount?: boolean;
  osRole?: string;
  allowRemote?: boolean;
  canSellInPdv?: boolean;
  employmentType?: string;
}

export type PublicLanguageCode = string;

export interface PublicLanguageConfig {
  code: PublicLanguageCode;
  name: string;
  nativeName: string;
  flag: string;
  enabled: boolean;
  copy?: Record<string, string>;
  catalog?: Record<string, { name?: string; description?: string }>;
}

export interface AppSettings {
  unitName: string;
  currency: string;
  serviceTax: number;
  qrMode?: 'mesa' | 'comanda';
  pdv?: {
    tickerEnabled?: boolean;
    tickerText?: string;
  };
  qrCodes?: {
    tableRevisions?: Record<string, string>;
    lastRotatedAt?: Record<string, string>;
  };
  pdvPermissions?: {
    admin?: Record<string, boolean>;
    manager?: Record<string, boolean>;
    operator?: Record<string, boolean>;
  };
  pdvUserPermissions?: Record<string, Record<string, boolean>>;
  publicLanguages?: PublicLanguageConfig[];
  tablet: {
    bannerUrls: string[];
    bannerText: string;
    autoBanner: boolean;
    inactivityTimeout: number;
    viewMode: 'grid' | 'list';
    sendToKitchenOnFinish: boolean;
  };
  kitchen: {
    showTable: boolean;
    visualAlert: boolean;
    soundAlert: boolean;
  };
}
