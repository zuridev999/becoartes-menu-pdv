import { submissionId, remainingCart } from './lib/order-submission';
import { create } from 'zustand';
import { cancelledItemState } from './lib/cancelled-item-state';
import { pdvPathname, zordonRuntime } from './lib/zordon-runtime';
import { ProductSchema, SellerSchema } from './lib/schemas';
import { createId } from './lib/id';
import { getOrderItemsTotal } from './lib/totals';
import { postOSMessage } from './lib/osBridge';
import { AdminApi, AppApi, CatalogApi, OperationalApi, OpsApi, getSessionToken, hasApiSessionToken, setApiSessionToken, type NameOffer, type CashState, type CustomerTabOrderContext } from './lib/api';
import { operationalRequestError } from './lib/request-timeout';
import { cancelOrderItemModifier } from './lib/order-item-modifier-cancellation';
import { attachModifierGroupsToMenu, sortProductsByCatalogOrder } from './lib/catalog-menu';
import type { CashCount } from './lib/cash-count';
import { getCustomerTabLocationContext, getServiceRequestLabel, preserveCurrentQrTable } from './lib/order-location';
import type {
  Product, Table, OrderItem, KitchenOrder,
  ServiceRequest, ModifierGroup, ClosedBill, Seller, AppSettings, Modifier, Category, CounterSaleInput, ProductionDispatchTargets
} from './types';

export type { Product, Table, OrderItem, KitchenOrder, ServiceRequest, ModifierGroup, ClosedBill, Seller, AppSettings, Modifier };

type AdminTab = 'config' | 'languages' | 'products' | 'categories' | 'optionals' | 'sellers' | 'movements' | 'finance' | 'qrcodes' | 'delivery';

const TABLET_TABLE_STORAGE_KEY = 'beco_tablet_table_id';
const LEGACY_TABLET_TABLE_STORAGE_KEY = 'becoartes_tablet_table_id';
const SELLER_SESSION_STORAGE_KEY = 'beco_seller_session';
let syncIntervalId: number | undefined;
let syncSessionToken = '';
let syncInFlight: Promise<void> | null = null;
const pendingBillClosures = new Map<string, Table>();
let consecutiveSyncFailures = 0;
let nextSyncAllowedAt = 0;
let lastCatalogSyncAt = 0;
let lastCatalogVersion = '0';
const CATALOG_SYNC_INTERVAL_MS = 5 * 60 * 1000;
const RECENT_PUBLIC_ORDER_PROTECTION_MS = 120_000;
type OrderAcknowledgement = { nameOffer?: NameOffer } | void;
const sendingOrderKeys = new Map<string, Promise<OrderAcknowledgement>>();
const modifierGroupSaveTimers = new Map<string, number>();
const MODIFIER_GROUP_SAVE_DEBOUNCE_MS = 550;

const toSessionSeller = (seller: Seller): Seller => ({ ...seller, pin: '' });

const clearSellerSession = () => {
  localStorage.removeItem(SELLER_SESSION_STORAGE_KEY);
  setApiSessionToken(null);
};

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return '';
};

const isSessionExpiredError = (error: unknown) => /sess[aã]o obrigat[oó]ria|session/i.test(getErrorMessage(error));
const isNetworkError = (error: unknown) => /fetch failed|network|timeout|etimedout|econnreset/i.test(getErrorMessage(error));

const persistSellerSession = (seller: Seller) => {
  const sessionSeller = toSessionSeller(seller);
  localStorage.setItem(SELLER_SESSION_STORAGE_KEY, JSON.stringify(sessionSeller));
  return sessionSeller;
};

export interface AppState {
  menu: Product[];
  categories: Category[];
  tables: Table[];
  kitchenOrders: KitchenOrder[];
  serviceRequests: ServiceRequest[];
  modifierGroups: ModifierGroup[];
  productModifierMapping: Record<string, string[]>;
  categoryModifierMapping: Record<string, string[]>;
  banners: string[];
  sellers: Seller[];
  notifications: { id: string; message: string; tableId: string; type: 'order' | 'bill' | 'service' | 'info' | 'error' }[];
  closedBills: ClosedBill[];
  auditLogs: { id: string; action: string; details: string; table_number: string; origin: string; author_name: string; timestamp: string }[];
  fetchAuditLogs: () => Promise<void>;
  syncData: (options?: { includeCatalog?: boolean }) => Promise<void>;
  addAuditLog: (log: { action: string; details?: any; table_number?: string; origin?: string; author_name?: string } | string, details?: string, tableNumber?: string, origin?: string) => Promise<void>;
  activeView: 'tablet' | 'pdv' | 'admin' | 'kitchen' | 'qr' | 'delivery' | 'comanda' | '';
  adminTab: AdminTab;
  adminMode: 'menu' | 'settings';
  isLoading: boolean;
  initError: string | null;
  syncState: {
    status: 'idle' | 'syncing' | 'online' | 'degraded';
    lastSuccessfulAt: number | null;
    error: string | null;
  };
  setAdminTab: (tab: AdminTab) => void;
  currentShift: { id: string, status: 'open' | 'closed', openingBalance: number } | null;
  cashState: CashState | null;
  serverTimeOffset: number;

  currentTableId: string | null;
  setCurrentTableId: (id: string | null) => void;
  init: () => Promise<void>;
  setActiveView: (view: 'tablet' | 'pdv' | 'admin' | 'kitchen' | 'qr' | 'delivery' | 'comanda', tab?: AdminTab, mode?: 'menu' | 'settings') => void;
  toggleProductVisibility: (id: string) => void;
  toggleProductDeliveryVisibility: (id: string) => void;
  toggleCategoryVisibility: (id: string) => void;
  addProduct: (product: Product) => Promise<void>;
  updateProduct: (id: string, product: Partial<Product>) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  reorderProducts: (categoryId: string, products: Product[]) => Promise<void>;

  currentSeller: Seller | null;
  login: (pin: string, sellerId?: string, onFailure?: (message: string) => void) => Promise<boolean>;
  logout: () => void;

  // Vendedores
  addSeller: (seller: Seller) => Promise<void>;
  updateSeller: (id: string, data: Partial<Seller>) => Promise<void>;
  deleteSeller: (id: string) => Promise<void>;
  toggleSellerStatus: (id: string) => Promise<void>;

  // Grupos de Modificadores
  addModifierGroup: (group: ModifierGroup) => Promise<void>;
  updateModifierGroup: (id: string, group: Partial<ModifierGroup>) => Promise<void>;
  deleteModifierGroup: (id: string) => Promise<void>;
  linkGroupToProduct: (productId: string, groupId: string, linked: boolean) => Promise<void>;
  linkGroupToCategory: (categoryId: string, groupId: string, linked: boolean) => Promise<void>;
  upsertCategory: (cat: Category) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  reorderCategories: (categories: Category[]) => Promise<void>;
  syncBeveragesFromInventory: () => Promise<void>;

  addToCart: (product: Product, quantity: number, selectedModifiers: Modifier[], notes?: string) => void;
  removeOrderItem: (itemId: string, context?: { tableId?: string; tableNumber: number; itemName: string; quantity: number; sellerName?: string; sellerPermission?: Seller['permission']; reasonCode?: string; reasonLabel?: string; reasonNotes?: string }) => Promise<void>;
  removeOrderItemModifier: (itemId: string, modifierId: string, context: { tableId: string; tableNumber: number; reasonCode?: string; reasonLabel?: string; reasonNotes?: string }) => Promise<void>;
  removeOrderItemProduct: (itemId: string, keepModifierId: string, context: { tableId: string; tableNumber: number; reasonCode?: string; reasonLabel?: string; reasonNotes?: string }) => Promise<void>;
  removeFromCart: (itemId: string) => void;
  updateCartItemQuantity: (itemId: string, quantity: number) => void;
  sendToKitchen: (tableId: string, origin?: 'tablet' | 'pdv' | 'qr', sellerId?: string, customerTabContext?: CustomerTabOrderContext, dispatchTargets?: ProductionDispatchTargets) => Promise<OrderAcknowledgement>;
  requestBill: (tableId: string) => void;
  requestService: (tableId: string, type: string, message?: string, customerTabContext?: CustomerTabOrderContext) => void;
  resolveService: (requestId: string) => void;
  clearServiceRequest: (requestId: string) => Promise<void>;
  closeBill: (data: Omit<ClosedBill, 'id' | 'closedAt'>) => Promise<boolean>;
  closeCounterSale: (data: CounterSaleInput) => Promise<boolean | 'rejected'>;
  updateTableStatus: (tableId: string, status: Table['status']) => Promise<boolean>;
  updateKitchenOrderStatus: (orderId: string, status: KitchenOrder['status'], completionMode?: 'notify' | 'delivered') => Promise<void>;
  addNotification: (message: string, type?: 'info' | 'error' | 'order' | 'service', tableId?: string) => void;
  clearNotification: (id: string) => void;

  // Logística de Mesas
  openTable: (tableId: string, initialItems?: OrderItem[], origin?: 'tablet' | 'pdv', sellerId?: string) => Promise<void>;
  transferTable: (fromTableId: string, toTableId: string) => Promise<void>;
  joinTables: (tableIds: string[], targetTableId: string) => Promise<void>;

  // Gestão de Caixa
  openShift: (openingBalance: number) => Promise<void>;
  closeShift: (closingBalance: number) => Promise<void>;
  refreshCashState: () => Promise<void>;
  openCash: (openingBalance: number, notes?: string, confirmationPin?: string) => Promise<void>;
  closeCash: (closingBalance: number, notes?: string, confirmationPin?: string, cashCount?: CashCount) => Promise<void>;

  settings: AppSettings;
  updateSettings: (settings: Partial<AppSettings>) => Promise<void>;
}

export const useStore = create<AppState>((set, get) => ({
  activeView: '',
  adminTab: 'config',
  adminMode: 'settings',
  isLoading: true,
  initError: null,
  syncState: {
    status: 'idle',
    lastSuccessfulAt: null,
    error: null,
  },
  banners: [
    '/slideshow/beco-drinks.jpg',
    '/slideshow/beco-food.jpg',
    '/slideshow/beco-bar.jpg'
  ],
  sellers: [],
  auditLogs: [],
  notifications: [],
  closedBills: [],
  kitchenOrders: [],
  serverTimeOffset: 0,
  serviceRequests: [],
  modifierGroups: [],
  productModifierMapping: {},
  categoryModifierMapping: {},
  menu: [],
  categories: [],
  tables: [],
  currentShift: null,
  cashState: null,
  settings: {
    unitName: zordonRuntime ? 'Sua empresa' : 'Becoartes',
    mode: zordonRuntime ? 'production' : 'demo',
    currency: 'BRL',
    serviceTax: zordonRuntime ? 0 : 13,
    qrMode: 'mesa',
    qrCodes: {
      tableRevisions: {},
      lastRotatedAt: {}
    },
    pdvPermissions: {},
    pdvUserPermissions: {},
    pdv: {
      tickerEnabled: !zordonRuntime,
      tickerText: 'Sempre circular, andar entre as mesas, conversar com os clientes, recolher copos e talheres sujos com agilidade. Nunca deixar copos e talheres sujos na mesa depois do consumo do cliente. Simpatia: recebam o cliente como se aqui fosse a segunda casa deles.'
    },
    theme: 'dark-becoartes',
    tablet: {
      inactivityTimeout: 60,
      autoBanner: true,
      bannerText: zordonRuntime ? 'Bem-vindo!' : 'Bem-vindo ao Becoartes!',
      bannerUrls: ['/slideshow/beco-drinks.jpg', '/slideshow/beco-food.jpg', '/slideshow/beco-bar.jpg'],
      fullscreen: false,
      viewMode: 'grid',
      sendToKitchenOnFinish: true
    },
    tables: {
      count: 12,
      statuses: ['livre', 'aberta', 'pedido enviado', 'aguardando pagamento', 'fechada']
    },
    orders: {
      allowNotes: true,
      allowChangeQty: true,
      allowRemove: true,
      groupItems: true,
      saveHistory: true,
      sendToKitchenOnFinish: true
    },
    kitchen: {
      showTable: true,
      visualAlert: true,
      soundAlert: true
    }
  },

  updateSettings: async (newSettings) => {
    const currentSettings = get().settings;
    const nextSettings = {
      ...currentSettings,
      ...newSettings,
      tablet: newSettings.tablet ? { ...currentSettings.tablet, ...newSettings.tablet } : currentSettings.tablet,
      kitchen: newSettings.kitchen ? { ...currentSettings.kitchen, ...newSettings.kitchen } : currentSettings.kitchen,
      pdv: newSettings.pdv ? { ...(currentSettings.pdv || {}), ...newSettings.pdv } : currentSettings.pdv,
      pdvPermissions: newSettings.pdvPermissions || currentSettings.pdvPermissions,
      pdvUserPermissions: newSettings.pdvUserPermissions || currentSettings.pdvUserPermissions,
      qrCodes: newSettings.qrCodes ? {
        ...currentSettings.qrCodes,
        ...newSettings.qrCodes,
        tableRevisions: {
          ...(currentSettings.qrCodes?.tableRevisions || {}),
          ...(newSettings.qrCodes.tableRevisions || {})
        },
        lastRotatedAt: {
          ...(currentSettings.qrCodes?.lastRotatedAt || {}),
          ...(newSettings.qrCodes.lastRotatedAt || {})
        }
      } : currentSettings.qrCodes
    };

    set({ settings: nextSettings });

    try {
      await AdminApi.saveSettings(nextSettings);
    } catch (error) {
      console.error("❌ Erro ao salvar configurações:", error);
      set({ settings: currentSettings });
      get().addNotification("Erro ao salvar configurações.", "error");
    }
  },

  currentTableId: localStorage.getItem(TABLET_TABLE_STORAGE_KEY) || localStorage.getItem(LEGACY_TABLET_TABLE_STORAGE_KEY),
  setCurrentTableId: (id) => {
    if (id) {
      localStorage.setItem(TABLET_TABLE_STORAGE_KEY, id);
      localStorage.removeItem(LEGACY_TABLET_TABLE_STORAGE_KEY);
    } else {
      localStorage.removeItem(TABLET_TABLE_STORAGE_KEY);
      localStorage.removeItem(LEGACY_TABLET_TABLE_STORAGE_KEY);
    }
    set({ currentTableId: id });
  },

  currentSeller: null,

  login: async (pin, sellerId, onFailure) => {
    clearSellerSession();
    set({ currentSeller: null });

    let result;
    try {
      result = await AppApi.login(pin, sellerId);
    } catch (error) {
      console.warn('Login bloqueado ou recusado:', error);
      if (onFailure) {
        const status = (error as { status?: number })?.status;
        onFailure(status === 429 ? 'Muitas tentativas. Aguarde 1 minuto antes de entrar novamente.'
          : !status ? 'Sem resposta do servidor. Confira a conexão e tente de novo.'
          : 'Confira seu PIN e a autorização deste computador.');
      } else get().addNotification(error instanceof Error ? error.message : 'Login não autorizado.', 'error');
      return false;
    }

    if (!result.seller) {
      const message = result.accessRestricted ? 'Este PIN só funciona na rede autorizada do Becoartes.'
        : 'Confira seu PIN e a autorização deste computador.';
      if (onFailure) onFailure(message);
      else if (result.accessRestricted) get().addNotification(message, 'error');
      return false;
    }

    setApiSessionToken(result.sessionToken || null);
    const sessionSeller = persistSellerSession(result.seller as Seller);
    set({ currentSeller: sessionSeller });
    const firstName = sessionSeller.nickname || String(sessionSeller.name || '').trim().split(' ')[0] || 'equipe';
    if (get().activeView !== 'pdv') get().addNotification(`Bem-vindo, ${firstName}!`, 'info');
    nextSyncAllowedAt = 0;
    void get().syncData();
    return true;
  },

  logout: () => {
    clearSellerSession();
    set({ currentSeller: null });
  },

  addAuditLog: async (logOrAction: any, details?: string, tableNumber?: string, origin?: string) => {
    const id = createId();
    const timestamp = new Date().toISOString();

    let logData;
    if (typeof logOrAction === 'object') {
      logData = {
        action: logOrAction.action,
        details: JSON.stringify(logOrAction.details || {}),
        table_number: logOrAction.table_number || null,
        origin: logOrAction.origin || 'pdv',
        author_name: logOrAction.author_name || get().currentSeller?.name || 'Sistema'
      };
    } else {
      logData = {
        action: logOrAction,
        details: details || '',
        table_number: tableNumber || null,
        origin: origin || 'pdv',
        author_name: get().currentSeller?.name || 'Sistema'
      };
    }

    await OpsApi.addAuditLog({
      id,
      action: logData.action,
      details: logData.details,
      tableNumber: logData.table_number,
      origin: logData.origin,
      authorName: logData.author_name,
      timestamp
    });

    const newLog = { id, ...logData, timestamp, details: logData.details || '' };
    set((state) => ({ auditLogs: [newLog as any, ...state.auditLogs].slice(0, 50) }));
  },

  init: async () => {
    set({ initError: null });
    if (get().categories.length === 0) {
      set({ isLoading: true });
    }

    try {
      const savedSession = localStorage.getItem(SELLER_SESSION_STORAGE_KEY);
      if (savedSession && hasApiSessionToken()) {
        set({ currentSeller: JSON.parse(savedSession) });
      } else if (savedSession) {
        // Sessões antigas da UI não têm o token assinado do BFF. Força novo PIN
        // para evitar estado "logado" no cliente e bloqueado no backend.
        clearSellerSession();
        set({ currentSeller: null });
      }
      let initToken = getSessionToken();
      let snapshot = await AppApi.init();
      while (initToken !== getSessionToken()) {
        initToken = getSessionToken();
        snapshot = await AppApi.init();
      }
      if (snapshot.accessRestricted) {
        clearSellerSession();
        set({ currentSeller: null });
      }
      const catalogData = snapshot.catalogData;
      const { categories, menuItems, modifierGroups, productMapping, categoryMapping, catalogVersion } = catalogData;
      const { orders: kitchenOrders, serverNow } = snapshot.kitchenData;
      const serverTimeOffset = serverNow.getTime() - new Date().getTime();

      const menuWithModifierGroups = sortProductsByCatalogOrder(
        attachModifierGroupsToMenu(menuItems, modifierGroups, productMapping, categoryMapping),
        categories
      );
      lastCatalogSyncAt = Date.now();
      lastCatalogVersion = catalogVersion;

      // 4. Determinar View Inicial pela URL e Hostname
      const hostname = window.location.hostname;
      const fullPath = pdvPathname().substring(1);

      let initialView: any = 'tablet';
      let initialAdminMode: any = 'settings';

      if (fullPath.startsWith('delivery')) {
        initialView = 'delivery';
      } else if (fullPath.startsWith('qr/') || fullPath.startsWith('mesa/')) {
        initialView = 'qr';
      } else if (fullPath.startsWith('admin/menu')) {
        initialView = 'admin';
        initialAdminMode = 'menu';
      } else if (fullPath.startsWith('admin/settings') || fullPath.startsWith('admin/config')) {
        initialView = 'admin';
        initialAdminMode = 'settings';
      } else if (['tablet', 'pdv', 'admin', 'kitchen', 'qr', 'delivery', 'comanda'].includes(fullPath)) {
        initialView = fullPath;
      } else if (fullPath === 'bar') {
        initialView = 'kitchen';
      } else if (hostname.startsWith('pdv.')) initialView = 'pdv';
      else if (hostname.startsWith('coz.')) initialView = 'kitchen';
      else if (hostname.startsWith('bar.')) initialView = 'kitchen';
      else if (hostname.startsWith('tablet.')) initialView = 'tablet';
      else if (hostname.startsWith('qr.')) initialView = 'qr';
      else if (hostname.startsWith('delivery.')) initialView = 'delivery';
      else if (hostname.startsWith('comanda.')) initialView = 'comanda';
      else {
        initialView = 'tablet';
      }

      set({
        categories,
        menu: menuWithModifierGroups,
        modifierGroups,
        productModifierMapping: productMapping,
        categoryModifierMapping: categoryMapping,
        sellers: snapshot.sellers,
        kitchenOrders,
        serviceRequests: snapshot.serviceRequests,
        closedBills: snapshot.closedBills,
        auditLogs: snapshot.auditLogs,
        settings: snapshot.savedSettings ? { ...get().settings, ...snapshot.savedSettings } : get().settings,
        cashState: snapshot.cashState || null,
        activeView: initialView as any,
        adminMode: initialAdminMode,
        adminTab: initialAdminMode === 'menu' ? 'products' : 'config',
        tables: snapshot.tables.sort((a: Table, b: Table) => a.number - b.number),
        serverTimeOffset,
        syncState: {
          status: 'online',
          lastSuccessfulAt: Date.now(),
          error: null,
        },
      });

      console.log(`🚀 Sistema Becoartes Inicializado! View: ${initialView} | Host: ${hostname}`);

      // NOTA TÉCNICA MODO KIOSK:
      // Para bloqueio total do hardware (botão Home, recentes, etc) no Android,
      // utilize o "Fully Kiosk Browser" apontando para este URL com "Kiosk Mode" ATIVO.

      // Admin/QR/Delivery nao possuem polling proprio. PDV, tablet e cozinha controlam seus ciclos nas views.
      if (initialView === 'admin' || initialView === 'qr' || initialView === 'delivery') {
        if (syncIntervalId) window.clearInterval(syncIntervalId);
        syncIntervalId = window.setInterval(() => {
          get().syncData();
        }, 60000);
      }

    } catch (e) {
      console.error("❌ Erro ao inicializar App:", e);
      set({
        initError: operationalRequestError(e),
      });
    } finally {
      set({ isLoading: false });
    }
  },

  setActiveView: (view, tab, mode) => {
    const url = view === 'admin' ? `/admin/${mode || 'settings'}` : `/${view}`;
    window.history.pushState({}, '', url);
    set({
      activeView: view,
      adminTab: tab || (mode === 'menu' ? 'products' : 'config'),
      adminMode: mode || get().adminMode
    });
  },
  setAdminTab: (tab) => set({ adminTab: tab }),
  toggleProductVisibility: async (id) => {
    const product = get().menu.find(p => p.id === id);
    if (!product) return;
    const newVisible = !product.visible;

    if (!hasApiSessionToken()) {
      clearSellerSession();
      set({ currentSeller: null });
      get().addNotification("Sessão expirada. Entre com o PIN novamente para alterar o produto.", "error");
      return;
    }

    // 1. Atualização Otimista (Interface responde na hora)
    set((state) => ({
      menu: state.menu.map(p => p.id === id ? { ...p, visible: newVisible } : p)
    }));

    try {
      // 2. Persistir no Banco
      const result = await CatalogApi.toggleProductVisibility(id, newVisible);
      lastCatalogVersion = result.catalogVersion;
    } catch (e) {
      // 3. Reverter se falhar
      console.error("❌ Falha ao sincronizar visibilidade:", e);
      set((state) => ({
        menu: state.menu.map(p => p.id === id ? { ...p, visible: !newVisible } : p)
      }));
      if (isSessionExpiredError(e)) {
        clearSellerSession();
        set({ currentSeller: null });
        get().addNotification("Sessão expirada. Entre com o PIN novamente para alterar o produto.", "error");
        return;
      }
      const action = newVisible ? 'mostrar' : 'ocultar';
      const message = getErrorMessage(e);
      get().addNotification(message || `Não foi possível ${action} o produto. Tente novamente.`, "error");
    }
  },
  toggleProductDeliveryVisibility: async (id) => {
    const product = get().menu.find(p => p.id === id);
    if (!product) return;
    const currentVisible = product.deliveryVisible !== false;
    const newVisible = !currentVisible;

    if (!hasApiSessionToken()) {
      clearSellerSession();
      set({ currentSeller: null });
      get().addNotification("Sessão expirada. Entre com o PIN novamente para alterar o delivery.", "error");
      return;
    }

    set((state) => ({
      menu: state.menu.map(p => p.id === id ? { ...p, deliveryVisible: newVisible } : p)
    }));

    try {
      const result = await CatalogApi.toggleProductDeliveryVisibility(id, newVisible);
      lastCatalogVersion = result.catalogVersion;
    } catch (e) {
      console.error("❌ Falha ao sincronizar delivery do produto:", e);
      set((state) => ({
        menu: state.menu.map(p => p.id === id ? { ...p, deliveryVisible: currentVisible } : p)
      }));
      if (isSessionExpiredError(e)) {
        clearSellerSession();
        set({ currentSeller: null });
        get().addNotification("Sessão expirada. Entre com o PIN novamente para alterar o delivery.", "error");
        return;
      }
      const message = getErrorMessage(e);
      get().addNotification(message || "Não foi possível alterar o produto no delivery.", "error");
    }
  },
  toggleCategoryVisibility: async (id) => {
    const category = get().categories.find(c => c.id === id);
    if (!category) return;
    const newVisible = !category.visible;

    if (!hasApiSessionToken()) {
      clearSellerSession();
      set({ currentSeller: null });
      get().addNotification("Sessão expirada. Entre com o PIN novamente para alterar a categoria.", "error");
      return;
    }

    // 1. Atualização Otimista
    set((state) => ({
      categories: state.categories.map(c => c.id === id ? { ...c, visible: newVisible } : c)
    }));

    try {
      const result = await CatalogApi.toggleCategoryVisibility(id, newVisible);
      lastCatalogVersion = result.catalogVersion;
    } catch (e) {
      console.error("❌ Falha ao sincronizar visibilidade da categoria:", e);
      set((state) => ({
        categories: state.categories.map(c => c.id === id ? { ...c, visible: !newVisible } : c)
      }));
      if (isSessionExpiredError(e)) {
        clearSellerSession();
        set({ currentSeller: null });
        get().addNotification("Sessão expirada. Entre com o PIN novamente para alterar a categoria.", "error");
        return;
      }
      const action = newVisible ? 'mostrar' : 'ocultar';
      const message = getErrorMessage(e);
      get().addNotification(message || `Não foi possível ${action} a categoria.`, "error");
    }
  },
  updateProduct: async (id, data) => {
    try {
      const currentProduct = get().menu.find(p => p.id === id);
      const categoryId = data.categoryId ?? currentProduct?.categoryId ?? '';
      const category = get().categories.find(c => c.id === categoryId);
      // Limpeza profunda para evitar nulos em campos obrigatórios do schema
      const cleanData = {
        ...currentProduct,
        ...data,
        description: data.description ?? currentProduct?.description ?? "",
        erpCode: data.erpCode ?? currentProduct?.erpCode ?? "",
        remoteStockId: data.remoteStockId ?? currentProduct?.remoteStockId ?? "",
        image: data.image ?? currentProduct?.image ?? "",
        cost: Number(data.cost ?? currentProduct?.cost ?? 0) || 0,
        price: Number(data.price ?? currentProduct?.price ?? 0) || 0,
        categoryId,
        deliveryVisible: data.deliveryVisible ?? currentProduct?.deliveryVisible ?? true,
        sortOrder: Number(data.sortOrder ?? currentProduct?.sortOrder ?? 0)
      };

      const validated = ProductSchema.parse({ ...cleanData, id, categoryName: category?.name });
      const result = await CatalogApi.upsertProduct(validated as Product);
      lastCatalogVersion = result.catalogVersion;
      set((state) => ({
        menu: sortProductsByCatalogOrder(state.menu.map(p => p.id === id ? validated as Product : p), state.categories)
      }));
      get().addNotification(`Produto "${validated.name}" atualizado com sucesso!`, 'info');
    } catch (e: any) {
      console.error("❌ Erro ao atualizar produto:", e);
      // Se for erro do Zod, extrair a mensagem amigável
      const msg = e.errors ? e.errors.map((err: any) => `${err.path}: ${err.message}`).join(', ') : e.message;
      get().addNotification(msg || "Dados inválidos", 'error');
      throw e;
    }
  },

  addProduct: async (product) => {
    try {
      const category = get().categories.find(c => c.id === product.categoryId);
      const nextSortOrder = Math.max(
        -1,
        ...get().menu
          .filter(item => item.categoryId === product.categoryId)
          .map(item => Number(item.sortOrder ?? 0))
      ) + 1;
      const cleanData = {
        ...product,
        description: product.description || "",
        erpCode: product.erpCode || "",
        remoteStockId: product.remoteStockId || "",
        image: product.image || "",
        cost: Number(product.cost) || 0,
        price: Number(product.price) || 0,
        deliveryVisible: product.deliveryVisible ?? true,
        sortOrder: Number(product.sortOrder ?? nextSortOrder)
      };

      const validated = ProductSchema.parse({ ...cleanData, categoryName: category?.name });
      const result = await CatalogApi.upsertProduct(validated as Product);
      lastCatalogVersion = result.catalogVersion;
      set((state) => ({ menu: sortProductsByCatalogOrder([...state.menu, validated as Product], state.categories) }));
      get().addNotification(`Produto "${validated.name}" adicionado!`, 'info');
    } catch (e: any) {
      console.error("❌ Erro ao adicionar produto:", e);
      const msg = e.errors ? e.errors.map((err: any) => `${err.path}: ${err.message}`).join(', ') : e.message;
      get().addNotification(msg || "Dados inválidos", 'error');
      throw e;
    }
  },

  deleteProduct: async (id) => {
    try {
      const result = await CatalogApi.deleteProduct(id);
      lastCatalogVersion = result.catalogVersion;
      set((state) => ({ menu: state.menu.filter(x => x.id !== id) }));
      get().addNotification("Produto removido do cardápio. Histórico preservado.", 'info');
    } catch (e: any) {
      console.error("❌ Erro ao deletar produto:", e);
      get().addNotification(e?.message || "Erro ao remover produto.", 'error');
      throw e;
    }
  },

  reorderProducts: async (categoryId, products) => {
    const menuBefore = get().menu;
    const orderedProducts = products
      .filter(product => product.categoryId === categoryId)
      .map((product, index) => ({ ...product, sortOrder: index }));

    // Persistimos apenas o que mudou de posição, em UMA chamada batch.
    const changedItems = orderedProducts
      .filter(product => {
        const before = menuBefore.find(item => item.id === product.id);
        return !before || Number(before.sortOrder ?? 0) !== product.sortOrder;
      })
      .map(({ id, sortOrder }) => ({ id, sortOrder }));

    set((state) => ({
      menu: sortProductsByCatalogOrder(
        state.menu.map(product => {
          const reordered = orderedProducts.find(item => item.id === product.id);
          return reordered || product;
        }),
        state.categories
      )
    }));

    if (changedItems.length === 0) return;

    try {
      const result = await CatalogApi.reorderProducts(changedItems);
      lastCatalogVersion = result.catalogVersion;
      get().addNotification('Ordem do catálogo atualizada em QR, Tablet e Delivery.', 'info');
    } catch (error: any) {
      console.error('❌ Erro ao reordenar produtos:', error);
      get().addNotification(error.message || 'Falha ao salvar ordem dos produtos.', 'error');
      await get().syncData({ includeCatalog: true });
      throw error;
    }
  },

  syncData: async (options = {}) => {
    if (!options.includeCatalog && Date.now() < nextSyncAllowedAt) return;
    const token = getSessionToken();
    if (syncInFlight && syncSessionToken === token) {
      if (options.includeCatalog) {
        return syncInFlight.then(() => get().syncData(options));
      }
      return syncInFlight;
    }

    const runSync = (async () => {
      set((state) => ({
        syncState: {
          ...state.syncState,
          status: 'syncing',
          error: null,
        },
      }));
      try {
        const shouldRefreshCatalog =
          Boolean(options.includeCatalog)
          || Date.now() - lastCatalogSyncAt > CATALOG_SYNC_INTERVAL_MS;
        let snapshot = await AppApi.sync(shouldRefreshCatalog);
        if (token !== getSessionToken()) return;
        if (snapshot.accessRestricted) {
          clearSellerSession();
          set({ currentSeller: null });
        }

        if (!shouldRefreshCatalog && snapshot.catalogVersion && snapshot.catalogVersion !== lastCatalogVersion) {
          snapshot = await AppApi.sync(true);
          if (token !== getSessionToken()) return;
          if (snapshot.accessRestricted) {
            clearSellerSession();
            set({ currentSeller: null });
          }
        }

        const { orders: kitchenOrders, serverNow } = snapshot.kitchenData;
        const serverTimeOffset = serverNow.getTime() - new Date().getTime();

        const catalogUpdate = snapshot.catalogData
          ? (() => {
              lastCatalogSyncAt = Date.now();
              lastCatalogVersion = snapshot.catalogData.catalogVersion;
              return {
                categories: snapshot.catalogData.categories,
                menu: sortProductsByCatalogOrder(
                  attachModifierGroupsToMenu(snapshot.catalogData.menuItems, snapshot.catalogData.modifierGroups, snapshot.catalogData.productMapping, snapshot.catalogData.categoryMapping),
                  snapshot.catalogData.categories
                ),
                modifierGroups: snapshot.catalogData.modifierGroups,
                productModifierMapping: snapshot.catalogData.productMapping,
                categoryModifierMapping: snapshot.catalogData.categoryMapping
              };
            })()
          : null;

        if (snapshot.catalogVersion) {
          lastCatalogVersion = snapshot.catalogVersion;
        }

        const currentTables = get().tables;
        const currentView = get().activeView;
        const shouldProtectRecentPublicOrders = currentView === 'qr' || currentView === 'tablet';
        const now = Date.now();
        const synchronizedTables = snapshot.tables.map((newTable: Table) => {
          const localTable = currentTables.find(t => t.id === newTable.id);
          const pendingClosure = pendingBillClosures.get(newTable.id);
          if (pendingClosure && newTable.status === 'available') {
            pendingBillClosures.delete(newTable.id);
          }
          if (pendingClosure && newTable.status !== 'available') {
            return {
              ...pendingClosure,
              status: 'available' as const,
              guestName: '', nickname: '',
              orders: [],
              payments: [],
              cart: localTable?.cart || [],
            };
          }
          const localOrders = localTable?.orders || [];
          const serverOrders = newTable.orders || [];
          const hasRecentLocalOrder = localOrders.some((order) => {
            const rawTime = order.orderedAt instanceof Date ? order.orderedAt.getTime() : new Date(order.orderedAt || 0).getTime();
            return Number.isFinite(rawTime) && now - rawTime < RECENT_PUBLIC_ORDER_PROTECTION_MS;
          });
          const shouldKeepLocalOrders =
            shouldProtectRecentPublicOrders
            && localOrders.length > 0
            && serverOrders.length === 0
            && newTable.status !== 'available'
            && hasRecentLocalOrder;
          return {
            ...newTable,
            orders: shouldKeepLocalOrders ? localOrders : serverOrders,
            cart: localTable?.cart || [],
          };
        });

        const finalTables = preserveCurrentQrTable(synchronizedTables, currentTables, get().currentTableId, currentView);

        set({
          ...(catalogUpdate || {}),
          kitchenOrders,
          serviceRequests: snapshot.serviceRequests,
          closedBills: snapshot.closedBills,
          settings: snapshot.savedSettings ? { ...get().settings, ...snapshot.savedSettings } : get().settings,
          cashState: snapshot.cashState || get().cashState,
          tables: finalTables.sort((a, b) => a.number - b.number),
          serverTimeOffset,
          syncState: {
            status: 'online',
            lastSuccessfulAt: Date.now(),
            error: null,
          },
        });
        consecutiveSyncFailures = 0;
        nextSyncAllowedAt = 0;
      } catch (error) {
        if (token !== getSessionToken()) return;
        consecutiveSyncFailures += 1;
        const backoffMs = Math.min(60_000, 2_000 * (2 ** Math.min(consecutiveSyncFailures - 1, 5)));
        nextSyncAllowedAt = Date.now() + backoffMs;
        console.error("❌ Erro no sync de dados:", error);
        set((state) => ({
          syncState: {
            status: 'degraded',
            lastSuccessfulAt: state.syncState.lastSuccessfulAt,
            error: operationalRequestError(error),
          },
        }));
      }
    })();

    syncSessionToken = token;
    syncInFlight = runSync;
    try {
      await runSync;
    } finally {
      if (syncInFlight === runSync) syncInFlight = null;
    }
  },

  syncBeveragesFromInventory: async () => {
    set({ isLoading: true });
    try {
      const result = await AdminApi.syncBeveragesFromInventory();
      lastCatalogVersion = result.catalogVersion;

      // Recarregar o menu
      await get().init();
      set({ notifications: [...get().notifications, { id: Date.now().toString(), message: 'Bebidas sincronizadas com o estoque!', type: 'info', tableId: '' }] });
    } catch (error) {
      console.error("Erro na sincronização:", error);
    } finally {
      set({ isLoading: false });
    }
  },

  addToCart: (product, quantity, selectedModifiers = [], notes = '') => {
    const { currentTableId, addNotification } = get();
    if (!currentTableId) return;

    const newItem: OrderItem = {
      id: createId(),
      productId: product.id,
      categoryId: product.categoryId,
      categoryName: product.categoryName,
      name: product.name,
      price: product.price,
      remoteStockId: product.remoteStockId,
      quantity,
      selectedModifiers,
      notes,
      status: 'pending',
      orderedAt: new Date()
    };

    set((state) => ({
      tables: state.tables.map(t => t.id === currentTableId ? {
        ...t,
        cart: [...t.cart, newItem]
      } : t)
    }));

    if (get().activeView !== 'pdv') addNotification(`${quantity}x ${product.name} adicionado ao carrinho!`);
  },

  removeFromCart: (itemId) => {
    const { currentTableId } = get();
    if (!currentTableId) return;
    set((state) => ({
      tables: state.tables.map(t => t.id === currentTableId ? { ...t, cart: t.cart.filter(i => i.id !== itemId) } : t)
    }));
  },

  updateCartItemQuantity: (itemId, quantity) => {
    const { currentTableId } = get();
    if (!currentTableId) return;

    const nextQuantity = Math.max(0, Math.floor(Number(quantity) || 0));
    set((state) => ({
      tables: state.tables.map(t => {
        if (t.id !== currentTableId) return t;
        if (nextQuantity <= 0) {
          return { ...t, cart: t.cart.filter(i => i.id !== itemId) };
        }
        return {
          ...t,
          cart: t.cart.map(i => i.id === itemId ? { ...i, quantity: nextQuantity } : i)
        };
      })
    }));
  },

  removeOrderItem: async (itemId, context) => {
    const { currentTableId } = get();
    const targetTableId = context?.tableId || currentTableId;
    if (!targetTableId) return;

    try {
      const result = await OperationalApi.deleteOrderItem({
        itemId,
        cancelContext: context ? {
          tableNumber: context.tableNumber,
          itemName: context.itemName,
          quantity: context.quantity,
          sellerName: context.sellerName || get().currentSeller?.name || 'Sistema',
          sellerPermission: context.sellerPermission || get().currentSeller?.permission || 'standard',
          reasonCode: context.reasonCode,
          reasonLabel: context.reasonLabel,
          reasonNotes: context.reasonNotes
        } : undefined
      });

      set(state => cancelledItemState(state, targetTableId, itemId, result.tableReleased));
    } catch (error) {
      const message = getErrorMessage(error);
      get().addNotification(message ? `Erro ao cancelar item: ${message}` : 'Erro ao cancelar item. Tente novamente.', 'error');
      throw error;
    }
  },

  removeOrderItemModifier: (itemId, modifierId, context) => cancelOrderItemModifier(itemId, modifierId, context, get, set),

  removeOrderItemProduct: async (itemId, keepModifierId, context) => {
    try {
      const { item } = await OperationalApi.deleteOrderItemProduct({ itemId, keepModifierId,
        cancelContext: { tableNumber: context.tableNumber, reasonCode: context.reasonCode,
          reasonLabel: context.reasonLabel, reasonNotes: context.reasonNotes } });
      set(state => ({
        tables: state.tables.map(table => table.id === context.tableId
          ? { ...table, orders: [...table.orders.filter(orderItem => orderItem.id !== itemId), item] }
          : table),
        kitchenOrders: state.kitchenOrders.map(order => ({ ...order,
          items: order.items.filter(orderItem => orderItem.id !== itemId && !orderItem.id.startsWith(`${itemId}:`)) })).filter(order => order.items.length > 0),
      }));
      void get().syncData().catch(error => console.warn('Atualização da mesa após cancelamento:', error));
    } catch (error) {
      get().addNotification(`Erro ao manter o adicional: ${getErrorMessage(error)}`, 'error');
      throw error;
    }
  },

  requestService: async (tableId, type, message = '', customerTabContext) => {
    const table = get().tables.find(t => t.id === tableId);
    const id = createId();
    const created = await OpsApi.createServiceRequest({ id, tableId, type, message, customerTabContext });
    const location = getCustomerTabLocationContext(table?.number || created.request.tableNumber || 0, customerTabContext);
    const newRequest: ServiceRequest = {
      ...created.request,
      tableNumber: typeof table?.number === 'number' ? table.number : created.request.tableNumber || 0,
      ...location.fields,
    };

    set((state) => ({
      serviceRequests: [...state.serviceRequests, newRequest]
    }));
    get().addNotification(`${location.label}: ${getServiceRequestLabel(type)}`, 'service', tableId);
    postOSMessage('table_alert', {
      tableId,
      tableNumber: location.publicTableNumber,
      alertType: type,
      message: message || getServiceRequestLabel(type),
      createdAt: newRequest.createdAt.toISOString()
    });
  },

  resolveService: async (requestId) => {
    const request = get().serviceRequests.find(r => r.id === requestId);
    if (!request) return;

    if (!hasApiSessionToken()) {
      clearSellerSession();
      set({ currentSeller: null });
      get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
      return;
    }

    const newStatus = 'resolved';

    try {
      const reply = await OpsApi.resolveServiceRequest({
        requestId,
        tableId: request.tableId,
        type: request.type,
        message: request.message,
        currentStatus: request.status
      });

      if (reply.status !== newStatus) throw new Error('Atendimento sem confirmação.');
      set((state) => ({
        serviceRequests: state.serviceRequests.map(r => r.id === requestId ? { ...r, status: newStatus } : r)
      }));
    } catch (error) {
      console.error("Erro ao atualizar solicitação:", error);
      if (isSessionExpiredError(error)) {
        clearSellerSession();
        set({ currentSeller: null });
        get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
        return;
      }
      const message = getErrorMessage(error);
      get().addNotification(message || "Não foi possível dar ciente. Tente novamente.", "error");
    }
  },

  clearServiceRequest: async (requestId) => {
    const request = get().serviceRequests.find(r => r.id === requestId);
    if (!request || request.status !== 'resolved') return;

    if (!hasApiSessionToken()) {
      clearSellerSession();
      set({ currentSeller: null });
      get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
      return;
    }

    try {
      await OpsApi.clearServiceRequest(requestId);
      set((state) => ({
        serviceRequests: state.serviceRequests.filter(r => r.id !== requestId)
      }));
    } catch (error) {
      console.error("Erro ao limpar solicitação:", error);
      if (isSessionExpiredError(error)) {
        clearSellerSession();
        set({ currentSeller: null });
        get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
        return;
      }
      const message = getErrorMessage(error);
      get().addNotification(message || "Não foi possível limpar a solicitação.", "error");
    }
  },

  sendToKitchen: async (tableId, origin = 'pdv', sellerId, customerTabContext, dispatchTargets) => {
    if (origin === 'pdv' && !hasApiSessionToken()) {
      clearSellerSession();
      set({ currentSeller: null });
      get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
      return;
    }

    const table = get().tables.find(t => t.id === tableId);
    if (!table || table.cart.length === 0) return;

    const clientRequestId = submissionId(origin, tableId, table.cart);
    const sendKey = clientRequestId;
    const inFlight = sendingOrderKeys.get(sendKey);
    if (inFlight) return inFlight;

    const sendPromise = (async () => {
      const orderId = clientRequestId;
      const submittedAt = new Date(Date.now() + get().serverTimeOffset);
      const total = getOrderItemsTotal(table.cart);
      const persistedItems: OrderItem[] = table.cart.map(item => ({
        ...item,
        id: createId(),
        orderId,
        orderedAt: submittedAt
      }));

      const sendResult = await OperationalApi.sendToKitchen({
        orderId,
        tableId,
        total,
        origin,
        sellerId: sellerId || null,
        clientRequestId,
        customerTabContext,
        items: persistedItems,
        dispatchTargets: origin === 'pdv' ? dispatchTargets : undefined,
      });

      if (sendResult.duplicate) {
        if (sendResult.request.orderId !== orderId || sendResult.request.tableId !== tableId) {
          throw new Error('O pedido retornado não confere. Confira a mesa.');
        }
        // A retry has fresh local line IDs. Use only the server's persisted rows.
        set(state => ({ tables: state.tables.map(t => t.id === tableId
          ? { ...t, cart: remainingCart(t.cart, table.cart) } : t) }));
        await get().syncData({ includeCatalog: false });
        if (origin === 'pdv') get().addNotification('Pedido já registrado. Confira a mesa.', 'info', tableId);
        return { nameOffer: undefined };
      }
      const location = getCustomerTabLocationContext(table.number, customerTabContext);

      const newKitchenOrder: KitchenOrder = {
        id: orderId,
        tableId: tableId,
        tableNumber: table.number,
        ...location.fields,
        items: persistedItems,
        status: 'pending',
        origin,
        createdAt: submittedAt
      };

      // Criar uma solicitação de serviço imediata para o PDV (para drinks/bebidas)
      const requestId = 'new_order_' + orderId;
      const itemsList = table.cart.map(i => `${i.quantity}x ${i.name}`).join(', ');

      const newRequest: ServiceRequest = {
        id: requestId,
        tableId,
        tableNumber: table.number,
        ...location.fields,
        orderId,
        type: 'new_order',
        message: itemsList,
        items: persistedItems,
        status: 'pending',
        createdAt: submittedAt
      };

      set((state) => ({
        kitchenOrders: state.kitchenOrders.some(order => order.id === orderId)
          || state.tables.some(t => t.id === tableId && t.orders.some(item => item.orderId === orderId))
          || (origin === 'pdv' && (dispatchTargets?.kitchen === false || dispatchTargets?.bar === false))
          ? state.kitchenOrders
          : [...state.kitchenOrders, newKitchenOrder],
        serviceRequests: sendResult.request.status === 'pending' && !state.serviceRequests.some(r => r.id === requestId)
          ? [newRequest, ...state.serviceRequests]
          : state.serviceRequests,
        tables: state.tables.map(t => t.id === tableId ? {
          ...t,
          orders: t.orders.some(item => item.orderId === orderId) ? t.orders : [...t.orders, ...persistedItems],
          cart: remainingCart(t.cart, table.cart),
          status: 'ordering',
          lastActivity: new Date(),
          currentSellerId: sellerId || t.currentSellerId
        } : t)
      }));

      if (origin === 'pdv') get().addNotification(
        sendResult.sentToProduction === false ? `Itens registrados na ${location.label}.` : `Novo pedido: ${location.label}!`,
        'order',
        tableId,
      );
      if (sendResult.inventorySyncError) {
        get().addNotification("Pedido lançado, mas a baixa de estoque falhou. Confira o estoque.", "error", tableId);
      }

      if (sendResult.sentToProduction !== false) {
        postOSMessage('table_alert', {
          tableId,
          tableNumber: location.publicTableNumber,
          alertType: 'new_order',
          message: `Novo pedido realizado!`,
          createdAt: new Date().toISOString()
        });
      }

      if (origin === 'pdv' && (dispatchTargets?.kitchen === false || dispatchTargets?.bar === false)) {
        void get().syncData({ includeCatalog: false });
      }

      try {
        await get().addAuditLog('order_sent', `Itens: ${table.cart.length} | Total: R$ ${total.toFixed(2)}${location.customerTabNumber ? ` | Comanda ${location.customerTabNumber}` : ''}`, String(location.publicTableNumber), origin);
      } catch (error) {
        console.warn('Pedido enviado, mas a auditoria falhou:', error);
      }

      if (sendResult.inventorySync?.movementCount || sendResult.inventorySync?.catalogVersion) {
        await get().syncData({ includeCatalog: true });
      }
      return { nameOffer: sendResult.nameOffer };
    })();

    sendingOrderKeys.set(sendKey, sendPromise);

    try {
      return await sendPromise;
    } catch (error) {
      console.error("Erro ao enviar pedido para a cozinha:", error);
      if (isSessionExpiredError(error)) {
        clearSellerSession();
        set({ currentSeller: null });
        get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
        if (origin === 'qr') throw error; else return;
      }

      if (origin === 'pdv' && (isNetworkError(error) || /failed to fetch|load failed|aborted|timed out/i.test(getErrorMessage(error)))) {
        get().addNotification("Envio sem confirmação. Confira a mesa. Se precisar, reenvie o mesmo pedido sem editar.", "error", tableId);
        void get().syncData({ includeCatalog: false });
        throw error;
      }
      if (isNetworkError(error)) {
        get().addNotification("Banco demorou para responder. Atualize a mesa e tente novamente.", "error", tableId);
        if (origin === 'qr') throw error; else return;
      }

      const message = getErrorMessage(error);
      get().addNotification(
        origin === 'pdv' && message ? `Erro ao enviar pedido: ${message}` : message || 'Não foi possível enviar seu pedido. Tente novamente.',
        'error',
        tableId,
      );
      throw error;
    } finally {
      if (sendingOrderKeys.get(sendKey) === sendPromise) {
        sendingOrderKeys.delete(sendKey);
      }
    }
  },

  updateKitchenOrderStatus: async (orderId, status, completionMode = 'notify') => {
    const result = await OperationalApi.updateOrderStatus(orderId, status, completionMode);

    // Se o pedido ficou pronto, cria uma solicitação de serviço automática para o PDV
    if (status === 'ready') {
      const order = get().kitchenOrders.find(o => o.id === orderId);
      if (order && result.request) {
        const itemsList = order.items.map(i => `${i.quantity}x ${i.name}`).join(', ');

        const newRequest: ServiceRequest = {
          ...result.request,
          tableId: order.tableId,
          tableNumber: order.tableNumber,
          orderId: result.request.orderId || order.orderId || order.id,
          type: 'order_ready',
          message: result.request.message || itemsList,
          items: result.request.items?.length ? result.request.items : order.items,
          status: result.request.status,
          createdAt: result.request.createdAt
        };

        set((state) => ({
          serviceRequests: [
            newRequest,
            ...state.serviceRequests.filter(request => request.id !== newRequest.id)
          ]
        }));

        if (newRequest.status !== 'resolved') {
          postOSMessage('table_alert', {
            tableId: order.tableId,
            tableNumber: order.tableNumber,
            alertType: 'order_ready',
            message: `Pedido da Mesa ${order.tableNumber} está PRONTO!`,
            createdAt: new Date().toISOString()
          });
        }
      }
    }

    set((state) => ({
      kitchenOrders: state.kitchenOrders.map(o => o.id === orderId ? { ...o, status } : o)
    }));
  },

  requestBill: async (tableId) => {
    const table = get().tables.find(t => t.id === tableId);
    await OpsApi.requestBill(tableId);
    set((state) => ({ tables: state.tables.map(t => t.id === tableId ? { ...t, status: 'bill_requested' } : t) }));
    get().addNotification(`A Mesa ${table?.number || tableId} solicitou o fechamento da conta!`, 'info', tableId);
    postOSMessage('table_alert', {
      tableId,
      tableNumber: table?.number || tableId,
      alertType: 'bill_requested',
      message: 'Cliente solicitou o fechamento da conta.',
      createdAt: new Date().toISOString()
    });
    await get().addAuditLog('bill_requested', 'Cliente solicitou a conta via Tablet', table?.number.toString(), 'tablet');
  },

  closeBill: async (data) => {
    if (!hasApiSessionToken()) {
      clearSellerSession();
      set({ currentSeller: null });
      get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
      return false;
    }

    const tableBeforeClosing = get().tables.find((table) => table.id === data.tableId);
    if (!tableBeforeClosing) {
      get().addNotification('Mesa não encontrada para finalizar.', 'error');
      return false;
    }
    const serviceRequestsBeforeClosing = get().serviceRequests.filter((request) => request.tableId === data.tableId);

    pendingBillClosures.set(data.tableId, tableBeforeClosing);
    set((state) => ({
      tables: state.tables.map((table) => table.id === data.tableId
        ? { ...table, status: 'available', nickname: '', guestName: '', orders: [], payments: [] }
        : table),
      serviceRequests: state.serviceRequests.map((request) => request.tableId === data.tableId
        ? { ...request, status: 'resolved' }
        : request),
    }));

    try {
      const closeResult = await OperationalApi.closeBill(data);

      if (closeResult.skipped || !closeResult.closedBill || !closeResult.inventorySync) {
        get().addNotification("Este fechamento já foi processado ou está em andamento.", "info");
        await get().syncData();
        return false;
      }

      pendingBillClosures.delete(data.tableId);
      set((state) => ({
        closedBills: [...state.closedBills, closeResult.closedBill],
        tables: state.tables.map(t => t.id === data.tableId ? { ...t, status: 'available', nickname: '', guestName: '', orders: [], payments: [] } : t),
        serviceRequests: state.serviceRequests.map(r => r.tableId === data.tableId ? { ...r, status: 'resolved' } : r)
      }));
      postOSMessage('bill_closed', {
        tableId: data.tableId,
        tableNumber: data.tableNumber,
        total: data.total,
        sellerId: data.sellerId,
        sellerName: data.sellerName,
        closedBillId: closeResult.closedBill.id,
        inventorySync: closeResult.inventorySync,
        closedAt: closeResult.closedBill.closedAt.toISOString()
      });

      const inventorySuffix = closeResult.inventorySync.unmatched.length > 0
        ? ` ${closeResult.inventorySync.unmatched.length} item(ns) sem vínculo de estoque.`
        : '';
      const pendingSuffix = closeResult.inventorySyncError
        ? ' Baixa de estoque registrada como pendente para nova tentativa automática.'
        : '';
      get().addNotification(`Conta Lançada! Mesa ${data.tableNumber} finalizada com sucesso!${inventorySuffix}${pendingSuffix}`, 'info');
      return true;
    } catch (error) {
      pendingBillClosures.delete(data.tableId);
      set((state) => ({
        tables: state.tables.map((table) => table.id === data.tableId ? tableBeforeClosing : table),
        serviceRequests: state.serviceRequests.map((request) => {
          const previousRequest = serviceRequestsBeforeClosing.find((previous) => previous.id === request.id);
          return previousRequest || request;
        }),
      }));
      console.error("Erro ao fechar conta:", error);
      if (isSessionExpiredError(error)) {
        clearSellerSession();
        set({ currentSeller: null });
        get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
        return false;
      }

      if (isNetworkError(error)) {
        get().addNotification("Banco demorou para responder. Atualize a mesa e tente novamente.", "error");
        return false;
      }

      const message = getErrorMessage(error);
      get().addNotification(message ? `Erro ao lançar conta: ${message}` : "Erro ao lançar conta. Tente novamente.", "error");
      return false;
    }
  },

  closeCounterSale: async (data) => {
    if (!hasApiSessionToken()) {
      clearSellerSession();
      set({ currentSeller: null });
      get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
      return false;
    }

    try {
      const closeResult = await OperationalApi.closeCounterSale(data);

      const { closedBill: bill, inventorySync: stock } = closeResult;
      if (!bill || bill.id !== `pdv_counter_${data.orderId}` || bill.id !== closeResult.integrationId ||
          Math.round(bill.total * 100) !== Math.round(data.total * 100) ||
          Math.round(bill.subtotal * 100) !== Math.round(data.subtotal * 100) ||
          Math.round(bill.serviceFee * 100) !== Math.round((data.serviceFee ?? 0) * 100) ||
          bill.payments?.length !== data.payments.length || bill.payments.some((p, i) =>
            p.id !== data.payments[i].id || p.method !== data.payments[i].method ||
            Math.round(p.amount * 100) !== Math.round(data.payments[i].amount * 100)) ||
          !Number.isFinite(bill.closedAt.getTime())) {
        get().addNotification("Sem recibo correspondente. Confira a venda antes de continuar.", "error");
        return false;
      }
      set(state => ({ closedBills: [...state.closedBills.filter(row => row.id !== bill.id), bill] }));
      const message = closeResult.skipped ? 'Venda balcão já registrada. Recibo conferido.' : 'Venda balcão finalizada com sucesso!';
      const detail = closeResult.inventorySyncError ? ' Baixa de estoque pendente.'
        : stock?.unmatched.length ? ` ${stock.unmatched.length} item(ns) sem vínculo de estoque.` : '';
      get().addNotification(message + detail, 'info');
      if (closeResult.skipped || stock?.movementCount || stock?.unmatched.length) {
        void get().syncData({ includeCatalog: true });
      }
      return true;
    } catch (error) {
      console.error("Erro ao fechar venda balcão:", error);
      if (isSessionExpiredError(error)) {
        clearSellerSession();
        set({ currentSeller: null });
        get().addNotification("Sessão expirada. Entre com o PIN novamente.", "error");
        return false;
      }

      if (isNetworkError(error)) {
        get().addNotification("Resposta pendente. Confira a mesma venda sem cobrar novamente.", "error");
        return false;
      }

      const message = getErrorMessage(error);
      get().addNotification(message ? `Erro na venda balcão: ${message}` : "Erro na venda balcão. Confira o recebimento.", "error");
      return [400, 403].includes((error as {status?: number})?.status || 0) ? 'rejected' : false;
    }
  },

  updateTableStatus: async (tableId, status) => {
    try {
      await OpsApi.updateTableStatus(tableId, status);
      set((state) => ({
        tables: state.tables.map(t => t.id === tableId ? {
          ...t,
          status,
          currentSellerId: status === 'available' || status === 'paid' ? '' : t.currentSellerId,
          customerTab: status === 'available' ? undefined : t.customerTab,
          orders: status === 'available' ? [] : t.orders,
          payments: status === 'available' ? [] : t.payments,
        } : t)
      }));
      return true;
    } catch (error) {
      const message = getErrorMessage(error);
      get().addNotification(message ? `Não foi possível limpar a mesa: ${message}` : 'Não foi possível limpar a mesa.', 'error');
      return false;
    }
  },

  // CRUD VENDEDORES
  addSeller: async (s) => {
    try {
      const id = createId();
      const validated = SellerSchema.parse({ ...s, id, status: 'active' });
      await AdminApi.addSeller(validated);
      set((state) => ({ sellers: [...state.sellers, toSessionSeller(validated as Seller)] }));
      get().addNotification("Vendedor cadastrado com sucesso!", "info");
    } catch (e: any) {
      get().addNotification(e.message || "Dados inválidos", 'error');
    }
  },

  updateSeller: async (id, data) => {
    const previousSellers = get().sellers;
    const visibleData = { ...data };
    delete (visibleData as Partial<Seller>).pin;

    set((state) => ({
      sellers: state.sellers.map((seller) => (
        seller.id === id ? { ...seller, ...visibleData } : seller
      )),
    }));

    try {
      await AdminApi.updateSeller(id, data);
      get().addNotification("Usuário do PDV atualizado.", "info");
    } catch (error: any) {
      set({ sellers: previousSellers });
      get().addNotification(error.message || "Não foi possível atualizar o usuário.", "error");
      throw error;
    }
  },

  deleteSeller: async (id) => {
    // Verificar se tem vendas
    const result = await AdminApi.deleteSeller(id);
    if (!result.deleted && result.reason === 'seller_has_bills') {
      get().addNotification("Não é possível excluir: vendedor possui vendas vinculadas.", "error");
      return;
    }
    set((state) => ({ sellers: state.sellers.filter(s => s.id !== id) }));
  },

  toggleSellerStatus: async (id) => {
    const seller = get().sellers.find(s => s.id === id);
    if (!seller) return;
    const newStatus = seller.status === 'active' ? 'inactive' : 'active';
    await AdminApi.updateSellerStatus(id, newStatus);
    set((state) => ({ sellers: state.sellers.map(s => s.id === id ? { ...s, status: newStatus } : s) }));
  },


  addNotification: (message, type = 'info', tableId = '') => {
    const id = createId();
    set((state) => ({
      notifications: [...state.notifications, { id, message, type, tableId }]
    }));
    setTimeout(() => {
      get().clearNotification(id);
    }, 4000);
  },

  clearNotification: (id) => set((state) => ({
    notifications: state.notifications.filter(n => n.id !== id)
  })),

  // --- CATEGORIES ---
  upsertCategory: async (cat) => {
    const result = await CatalogApi.upsertCategory(cat);
    lastCatalogVersion = result.catalogVersion;
    set((state) => {
      const exists = state.categories.find(c => c.id === cat.id);
      let newCats;
      if (exists) {
        newCats = state.categories.map(c => c.id === cat.id ? cat : c);
      } else {
        newCats = [...state.categories, cat];
      }
      return { categories: newCats.sort((a, b) => a.sortOrder - b.sortOrder) };
    });
  },

  deleteCategory: async (id) => {
    const result = await CatalogApi.deleteCategory(id);
    lastCatalogVersion = result.catalogVersion;
    set((state) => ({
      categories: state.categories.filter(c => c.id !== id),
      menu: state.menu.map(p => p.categoryId === id ? { ...p, categoryId: '', categoryName: 'Sem Categoria' } : p)
    }));
  },

  reorderCategories: async (newCategories) => {
    const ordered = newCategories.map((c, idx) => ({ ...c, sortOrder: idx }));
    set({ categories: ordered });
    for (const cat of ordered) {
      const result = await CatalogApi.upsertCategory(cat);
      lastCatalogVersion = result.catalogVersion;
    }
  },

  // --- MODIFIERS ---
  addModifierGroup: async (group) => {
    const result = await CatalogApi.saveModifierGroup(group);
    lastCatalogVersion = result.catalogVersion;
    set((state) => ({ modifierGroups: [...state.modifierGroups, group] }));
    await get().syncData({ includeCatalog: true });
  },

  updateModifierGroup: async (id, data) => {
    const { modifierGroups } = get();
    const group = modifierGroups.find(g => g.id === id);
    if (group) {
      const updated = { ...group, ...data };
      set((state) => ({
        modifierGroups: state.modifierGroups.map(g => g.id === id ? updated : g)
      }));

      const existingTimer = modifierGroupSaveTimers.get(id);
      if (existingTimer) window.clearTimeout(existingTimer);

      if (!String(updated.name || '').trim()) return;

      const timer = window.setTimeout(async () => {
        try {
          const result = await CatalogApi.saveModifierGroup({
            ...updated,
            name: String(updated.name).trim(),
            minChoices: Number(updated.minChoices) || 0,
            maxChoices: Math.max(1, Number(updated.maxChoices) || 1),
            modifiers: (updated.modifiers || [])
              .filter(modifier => String(modifier.name || '').trim())
              .map(modifier => ({
                ...modifier,
                name: String(modifier.name).trim(),
                price: Number(modifier.price) || 0,
              })),
          });
          lastCatalogVersion = result.catalogVersion;
        } catch (error) {
          console.error("❌ Erro ao salvar grupo de opcionais:", error);
          get().addNotification("Falha ao salvar opcionais. Tente novamente.", "error");
        } finally {
          modifierGroupSaveTimers.delete(id);
        }
      }, MODIFIER_GROUP_SAVE_DEBOUNCE_MS);

      modifierGroupSaveTimers.set(id, timer);
    }
  },

  deleteModifierGroup: async (id) => {
    const result = await CatalogApi.deleteModifierGroup(id);
    lastCatalogVersion = result.catalogVersion;
    set((state) => ({
      modifierGroups: state.modifierGroups.map(g => g.id === id ? { ...g, status: 'inactive' } : g)
    }));
    await get().syncData({ includeCatalog: true });
  },


  linkGroupToProduct: async (productId, groupId, linked) => {
    const result = await CatalogApi.linkModifierGroup('product', productId, groupId, linked);
    lastCatalogVersion = result.catalogVersion;
    await get().syncData({ includeCatalog: true });
  },

  linkGroupToCategory: async (categoryId, groupId, linked) => {
    const result = await CatalogApi.linkModifierGroup('category', categoryId, groupId, linked);
    lastCatalogVersion = result.catalogVersion;
    await get().syncData({ includeCatalog: true });
  },

  openTable: async (tableId, initialItems = [], origin = 'pdv', sellerId) => {
    const currentTable = get().tables.find(t => t.id === tableId);
    if (currentTable?.status === 'available') {
      // Limpeza de pedidos/solicitações antigas fica no BFF.
    }

    await OpsApi.openTable(tableId, currentTable?.status === 'available');

    set((state) => ({
      tables: state.tables.map(t => t.id === tableId ? { ...t, status: 'ordering', orders: initialItems, lastActivity: new Date(), currentSellerId: sellerId || t.currentSellerId } : t),
      serviceRequests: state.serviceRequests.map(r => r.tableId === tableId ? { ...r, status: 'resolved' } : r)
    }));

    if (initialItems.length > 0) {
      await get().sendToKitchen(tableId, origin, sellerId);
    } else {
      const table = get().tables.find(t => t.id === tableId);
      await get().addAuditLog('table_opened', 'Mesa aberta sem itens iniciais', table?.number.toString(), origin);
    }
  },

  transferTable: async (fromTableId, toTableId) => {
    const state = get();
    const fromTable = state.tables.find(t => t.id === fromTableId);
    const toTable = state.tables.find(t => t.id === toTableId);

    if (!fromTable || !toTable) return;

    await OpsApi.transferTable(fromTableId, toTableId);

    set((state) => ({
      tables: state.tables.map(t => {
        if (t.id === fromTableId) return { ...t, status: 'available', nickname: '', guestName: '', orders: [], currentSellerId: '' };
        if (t.id === toTableId) return { ...t, status: 'ordering', guestName: t.guestName || fromTable.guestName, nickname: t.nickname || fromTable.nickname, orders: [...t.orders, ...fromTable.orders], currentSellerId: fromTable.currentSellerId || t.currentSellerId };
        return t;
      })
    }));
  },

  joinTables: async (tableIds, targetTableId) => {
    const state = get();
    const allOrders: OrderItem[] = [];

    for (const id of tableIds) {
      const table = state.tables.find(t => t.id === id);
      if (table) {
        allOrders.push(...table.orders);
        if (id !== targetTableId) {
          // Persistência feita em lote no BFF abaixo.
        }
      }
    }

    await OpsApi.joinTables(tableIds, targetTableId);

    set((state) => ({
      tables: state.tables.map(t => {
        if (tableIds.includes(t.id) && t.id !== targetTableId) return { ...t, status: 'available', nickname: '', guestName: '', orders: [], currentSellerId: '' };
        if (t.id === targetTableId) return { ...t, status: 'ordering', orders: [...t.orders, ...allOrders], currentSellerId: t.currentSellerId || state.tables.find(table => tableIds.includes(table.id) && table.currentSellerId)?.currentSellerId };
        return t;
      })
    }));
  },

  openShift: async (openingBalance) => {
    const id = createId();
    await OpsApi.openShift(id, openingBalance);
    set({ currentShift: { id, status: 'open', openingBalance } });
  },

  closeShift: async (closingBalance) => {
    const shift = get().currentShift;
    if (!shift) return;

    await OpsApi.closeShift(shift.id, closingBalance);

    set({ currentShift: null });
  },

  refreshCashState: async () => {
    const result = await OperationalApi.getCashStatus();
    set({ cashState: result.cashState });
  },

  openCash: async (openingBalance, notes = '', confirmationPin = '') => {
    const result = await OperationalApi.openCash(openingBalance, notes, confirmationPin);
    set({ cashState: result.cashState });
    get().addNotification('Caixa aberto. PDV liberado para operação.', 'info');
  },

  closeCash: async (closingBalance, notes = '', confirmationPin = '', cashCount) => {
    const result = await OperationalApi.closeCash(closingBalance, notes, confirmationPin, cashCount);
    set({ cashState: result.cashState });
    get().addNotification('Caixa fechado. Operação do PDV bloqueada.', 'info');
  },

  fetchAuditLogs: async () => {
    const result = await AppApi.fetchAuditLogs(50);
    set({ auditLogs: result.auditLogs as any });
  },
}));
