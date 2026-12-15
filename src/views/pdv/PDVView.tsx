import './pdv-design.css';
import './pdv-opcao-2.css';
import { ElapsedTime } from '../../components/pdv/ElapsedTime';
import { canOmitCancellationNotes } from '../../../server/auth/cancellation-notes.mjs';
import { useEffect, useMemo, useState, useRef, type CSSProperties } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Plus, 
  Minus,
  X,
  PlusCircle, ReceiptText,
  LayoutDashboard,
  LogOut,
  Settings, Soup, Bell, Check, Trash2, Wallet, Sparkles, Clock, AlertTriangle, ChevronRight, ExternalLink, LockKeyhole, ShoppingBag, Search, Printer, Sun, Moon, History
} from 'lucide-react';
import { useStore, type OrderItem, type Product, type Table as TableType } from '../../store';
import type { CustomerTab } from '../../types';
import { CheckoutModal } from '../../components/modals/CheckoutModal';
import { CounterSaleModal } from '../../components/modals/CounterSaleModal';
import { ActionDialog } from '../../components/common/ActionDialog';
import { OrderItemDetails } from '../../components/common/OrderItemDetails';
import { ReceiptPrintModal } from '../../components/common/ReceiptPrintModal';
import { ProductModal } from '../../components/modals/ProductModal';
import { PdvTerminalLogin } from '../../components/auth/PdvTerminalLogin';
import { PdvTicker } from '../../components/pdv/PdvTicker';
import { can, getPermissionLabel } from '../../lib/permissions';
import { getOrderItemTotal, getOrderItemsTotal } from '../../lib/totals';
import { calculateBillTotal, calculateServiceFee, clampServiceFeePercent, MAX_SERVICE_FEE_PERCENT } from '../../lib/billing';
import { AdminApi, AppApi, CustomerTabApi, OperationalApi, OpsApi, type PdvLockState } from '../../lib/api';
import type { ReceiptData } from '../../lib/receiptPrint';
import { businessDateKey, businessWeekday } from '../../lib/business-time';
import { getOrderLocation, getPhysicalTablesPendingTransition, isTableVisibleForQrMode } from '../../lib/order-location';
import { applyImageFallback, getImageSrc } from '../../lib/image'; import { zordonRuntime } from '../../lib/zordon-runtime';
import { buildPdvCatalogCategories, getPdvCategoriesById, getPdvProductCategoryId, searchPdvProducts } from '../../lib/pdv-catalog';
import { TableDispatchFooter, TableProductSearchHeader } from '../../components/pdv/TableOrderControls';
import { TableOrderItemCard } from '../../components/pdv/TableOrderItemCard';
import { TableOrderDetailsDialog } from '../../components/pdv/TableOrderDetailsDialog';
import { CancellationReasonPicker } from '../../components/pdv/CancellationReasonPicker';
import { CANCEL_REASONS } from '../../lib/order-cancel-reasons';
import { cashCountTotalCents, emptyCashCount, type CashCount } from '../../lib/cash-count';
import { CashRegisterDialog } from '../../components/pdv/CashRegisterDialog';
import { CancelTableButton } from '../../components/pdv/CancelTableButton';
import { TableNicknameEditor } from '../../components/pdv/TableNicknameEditor';
import { PdvTableMap } from './PdvTableMap';
import { getOnlinePaymentLabel, isOnlinePaidAwaitingConference } from '../../lib/online-payment';
import { createId } from '../../lib/id';

const DAILY_GOALS_BY_WEEKDAY: Record<number, number> = {
  0: 6000,
  1: 3000,
  2: 2000,
  3: 2000,
  4: 2800,
  5: 4000,
  6: 7500,
};

const DAILY_GOAL_EXCEPTIONS: Record<string, number> = {
  '2026-06-24': 3000,
  '2026-07-09': 7000,
};

const formatCurrency = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const formatMoneyInput = (value: string) => {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '';
  const amount = Number(digits) / 100;
  return amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

function getLocalDateKey(date = new Date()) {
  return businessDateKey(date);
}

function getSaoPauloWeekday(date = new Date()) {
  return businessWeekday(getLocalDateKey(date));
}

function isSameSaoPauloDate(date: Date | string | null | undefined, dateKey = getLocalDateKey()) {
  if (!date) return false;
  const parsedDate = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsedDate.getTime())) return false;
  return getLocalDateKey(parsedDate) === dateKey;
}

function getDailyGoal(date = new Date()) {
  const dateKey = getLocalDateKey(date);
  return zordonRuntime ? 0 : DAILY_GOAL_EXCEPTIONS[dateKey] ?? DAILY_GOALS_BY_WEEKDAY[getSaoPauloWeekday(date)] ?? 0;
}

function getGoalMessage(percent: number) {
  if (percent >= 100) return 'Parabéns, alcançamos a meta diária!';
  if (percent >= 80) return 'Já foram 80%, falta pouco, acreditem!';
  if (percent >= 50) return 'Já passamos da metade, vamos focar.';
  return 'Foco nas vendas, pessoal.';
}

const GOAL_TICKER_MESSAGE = 'Foco nas vendas. Aumentar o som para que se escute da rua e não sejamos engolidos por sons de outros lugares. Manter playlist Becoartes que é estudada há 6 anos para atrair nosso público alvo. Aqui não é lugar de fofoca. Nós ganhamos por hora, então faça sua hora valer.';

function PdvGoalTicker({ totalToday }: { totalToday: number }) {
  const goal = getDailyGoal();
  if (goal <= 0) return null;

  const percent = Math.min(999, (totalToday / goal) * 100);
  const message = getGoalMessage(percent);
  const durationSeconds = Math.round(Math.min(96, Math.max(44, GOAL_TICKER_MESSAGE.length / 2.2)) * 0.8);
  const tickerStyle = {
    '--pdv-ticker-duration': `${durationSeconds}s`,
  } as CSSProperties;

  return (
    <section className="solid-panel mb-3 -mt-1 overflow-hidden rounded-xl border border-emerald-200/25 bg-gradient-to-r from-emerald-950 via-emerald-800 to-emerald-950 px-4 py-2">
      <div className="pdv-ticker-track flex w-max items-center gap-10 whitespace-nowrap" style={tickerStyle}>
        {[0, 1, 2].map((item) => (
          <span key={item} className="inline-flex items-center gap-10 text-xs sm:text-sm font-black uppercase tracking-[0.14em] text-yellow-200 drop-shadow">
            {message} {GOAL_TICKER_MESSAGE}
            <span className="h-2.5 w-2.5 rounded-full bg-yellow-300 shadow-lg shadow-yellow-300/40" />
          </span>
        ))}
      </div>
    </section>
  );
}

// Toggle claro/escuro do PDV — persiste em localStorage, aplica classe no <html>.
function useThemeToggle() {
  const [isLight, setIsLight] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('light')
  );
  const toggleTheme = () => {
    const next = !isLight;
    document.documentElement.classList.toggle('light', next);
    try { localStorage.setItem('pdv-theme', next ? 'light' : 'dark'); } catch { /* noop */ }
    setIsLight(next);
  };
  return { isLight, toggleTheme };
}

function ThemeToggleButton() {
  const { isLight, toggleTheme } = useThemeToggle();
  const label = isLight ? 'Mudar para tema escuro' : 'Mudar para tema claro';
  return (
    <button
      type="button"
      aria-label={label}
      onClick={toggleTheme}
      className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:border-accent/50 hover:text-accent"
      title={label}
    >
      {isLight ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

function setSettingsFromQrModeResult(settingsResult: unknown, fallbackMode: 'mesa' | 'comanda') {
  const currentSettings = useStore.getState().settings;
  const nextSettings = settingsResult && typeof settingsResult === 'object'
    ? { ...currentSettings, ...(settingsResult as Record<string, unknown>) }
    : { ...currentSettings, qrMode: fallbackMode };
  useStore.setState({ settings: nextSettings });
}

export function PDVView() {
  const { 
    tables, 
    menu, 
    categories, 
    closedBills, 
    currentSeller, 
    logout,
    addAuditLog,
    addToCart,
    removeOrderItem,
    removeOrderItemModifier,
    removeOrderItemProduct,
    removeFromCart,
    updateCartItemQuantity,
    setCurrentTableId,
    sendToKitchen,
    serviceRequests,
    resolveService,
    clearServiceRequest,
    syncData,
    cashState,
    settings,
    openCash,
    closeCash,
    addNotification
  } = useStore();
  const kitchenOrders = useStore((state) => state.kitchenOrders);

  const [isSendingOrder, setIsSendingOrder] = useState(false);
  const [selectedTable, setSelectedTable] = useState<TableType | null>(null);
  const [showCheckout, setShowCheckout] = useState(false);
  const [onlinePaidTableId, setOnlinePaidTableId] = useState<string | null>(null);
  const [onlineConference, setOnlineConference] = useState(false);
  const [showProductMenu, setShowProductMenu] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [sendToKitchenStation, setSendToKitchenStation] = useState(true);
  const [sendToBarStation, setSendToBarStation] = useState(true);
  const [showCounterSale, setShowCounterSale] = useState(false);
  const [showSalesBreakdown, setShowSalesBreakdown] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [showOnlyActive, setShowOnlyActive] = useState(true);
  const [cancelItemDialog, setCancelItemDialog] = useState<{ item: OrderItem; tableId: string; tableNumber: number; mode: 'all' | 'modifier' | 'product'; modifier?: OrderItem['selectedModifiers'][number] } | null>(null);
  const [expandedOrderItemId, setExpandedOrderItemId] = useState<string | null>(null);
  const [selectedOrderItemDetails, setSelectedOrderItemDetails] = useState<OrderItem | null>(null);
  const [repeatItemDialog, setRepeatItemDialog] = useState<{ item: OrderItem; tableId: string; tableNumber: number; orderId: string; lineId: string } | null>(null);
  const [cancelReasonCode, setCancelReasonCode] = useState('');
  const [cancelReasonNotes, setCancelReasonNotes] = useState('');
  
  const [selectedRequestForDetails, setSelectedRequestForDetails] = useState<any>(null);
  const [isPanicDismissed, setIsPanicDismissed] = useState(false);
  const [hasPanicAlert, setHasPanicAlert] = useState(false);
  const [cashDialog, setCashDialog] = useState<'open' | 'close' | null>(null);
  const [cashValue, setCashValue] = useState('');
  const [cashCount, setCashCount] = useState<CashCount>(emptyCashCount);
  const [cashNotes, setCashNotes] = useState('');
  const [cashConfirmationPin, setCashConfirmationPin] = useState('');
  const [cashError, setCashError] = useState('');
  const [isCashSubmitting, setIsCashSubmitting] = useState(false);
  const [isEmbedded, setIsEmbedded] = useState(false);
  const [pdvLockState, setPdvLockState] = useState<PdvLockState | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<ReceiptData | null>(null);
  const [isSwitchingQrMode, setIsSwitchingQrMode] = useState(false);
  const [isSavingTableMode, setIsSavingTableMode] = useState(false);
  const [showPhysicalTables, setShowPhysicalTables] = useState(false);
  const [showQrModePinDialog, setShowQrModePinDialog] = useState(false);
  const [showQrModeTransitionDialog, setShowQrModeTransitionDialog] = useState(false);
  const [customerTabSearch, setCustomerTabSearch] = useState('');
  const [customerTabResults, setCustomerTabResults] = useState<CustomerTab[]>([]);
  const [isCustomerTabSearching, setIsCustomerTabSearching] = useState(false);
  const [isFinalizingCustomerTab, setIsFinalizingCustomerTab] = useState<string | null>(null);
  // Mantém solicitações pendentes e atendidas na mesma linha do tempo. O backend
  // já limita o histórico resolvido às últimas 12 horas e mantém pendências antigas.
  const panelRequests = [...serviceRequests].sort((left, right) => {
    const leftCreatedAt = left.createdAt instanceof Date ? left.createdAt : new Date(left.createdAt);
    const rightCreatedAt = right.createdAt instanceof Date ? right.createdAt : new Date(right.createdAt);
    return rightCreatedAt.getTime() - leftCreatedAt.getTime();
  });
  const pendingBillRequests = panelRequests.filter(request => request.type === 'bill' && request.status === 'pending' && !tables.some(table => table.id === request.tableId && isOnlinePaidAwaitingConference(table, settings.serviceTax)));
  const [dismissedBillAlert, setDismissedBillAlert] = useState('');
  const billAlert = pendingBillRequests.find(request => request.id !== dismissedBillAlert);
  const pendingRequests = panelRequests.filter(req => req.status !== 'resolved');
  const resolvedRequests = panelRequests.filter(req => req.status === 'resolved');
  const hasPendingOrderReadyRequests = pendingRequests.some(req => req.type === 'order_ready');
  const hasPendingOtherRequests = pendingRequests.some(req => req.type !== 'order_ready');
  const permissionOverrides = settings.pdvPermissions;
  const userPermissionOverrides = settings.pdvUserPermissions;
  const canClearResolvedRequests = can(currentSeller, 'manageSettings', permissionOverrides, userPermissionOverrides);

  // Referência para o container de scroll da lista de solicitações
  const listRef = useRef<HTMLDivElement>(null);
  const prevPendingRequestsLength = useRef(pendingRequests.length);

  useEffect(() => {
    setIsEmbedded(window.self !== window.top);
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('openCash') === '1') {
      setCashDialog('open');
    }
    if (searchParams.get('closeCash') === '1') {
      setCashDialog('close');
    }
  }, []);

  useEffect(() => {
    setSelectedOrderItemDetails(null);
    setExpandedOrderItemId(null);
  }, [selectedTable?.id]);

  // Auto-scroll para o topo quando uma nova solicitação chega
  useEffect(() => {
    if (pendingRequests.length > prevPendingRequestsLength.current) {
      listRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
    prevPendingRequestsLength.current = pendingRequests.length;
  }, [pendingRequests.length]);

  // Verificação de Modo Pânico (5 minutos) - considerando apenas as visíveis
  useEffect(() => {
    const checkPanic = () => {
      const nowCheck = new Date(Date.now() + useStore.getState().serverTimeOffset);
      const hasOldAlert = pendingRequests.some(req => {
        const createdAt = req.createdAt instanceof Date ? req.createdAt : new Date(req.createdAt);
        const diffMinutes = (nowCheck.getTime() - createdAt.getTime()) / (1000 * 60);
        return diffMinutes >= 5;
      });

      if (hasOldAlert) {
        if (!isPanicDismissed) setHasPanicAlert(true);
      } else {
        setHasPanicAlert(false);
        setIsPanicDismissed(false);
      }
    };

    const interval = setInterval(checkPanic, 5000);
    return () => clearInterval(interval);
  }, [pendingRequests, isPanicDismissed]);

  // Se o número de solicitações visíveis mudar, reseta o dismiss
  useEffect(() => {
    setIsPanicDismissed(false);
  }, [pendingRequests.length]);

  // Auto-sync para o PDV em tempo real
  useEffect(() => {
    if (!currentSeller) return;
    let isSyncing = false;

    const runSync = async (reason: string) => {
      if (isSyncing) return;
      isSyncing = true;
      try {
        console.log(`PDV syncing: ${reason}`);
        await syncData();
      } catch (error) {
        console.warn('Falha ao sincronizar PDV:', error);
      } finally {
        isSyncing = false;
      }
    };

    const interval = setInterval(() => {
      runSync('interval');
    }, 5000);

    const handleResume = () => {
      if (!document.hidden) runSync('resume');
    };

    window.addEventListener('focus', handleResume);
    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    runSync('mount');

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [currentSeller, syncData]);

  useEffect(() => {
    if (!currentSeller) {
      setPdvLockState(null);
      return;
    }

    let cancelled = false;

    async function loadLockState() {
      try {
        const state = await AppApi.getPdvLockState();
        if (!cancelled) setPdvLockState(state);
      } catch (error) {
        console.warn('Falha ao consultar bloqueio do PDV:', error);
      }
    }

    loadLockState();
    const timer = window.setInterval(loadLockState, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentSeller]);

  useEffect(() => {
    if (cashDialog !== 'open' || !cashState?.mustInheritLastClosing) return;
    const cents = Math.round(Number(cashState.lastClosingBalance || 0) * 100);
    setCashValue(formatMoneyInput(String(cents)));
  }, [cashDialog, cashState?.mustInheritLastClosing, cashState?.lastClosingBalance]);

  const canSellUnavailableProduct = can(currentSeller, 'sellUnavailableProduct', permissionOverrides, userPermissionOverrides);
  const pdvCategoriesById = useMemo(() => getPdvCategoriesById(categories), [categories]);
  const pdvProducts = useMemo(
    () => menu.filter(product => product.visible || canSellUnavailableProduct),
    [canSellUnavailableProduct, menu],
  );
  const pdvCategories = useMemo(
    () => buildPdvCatalogCategories(categories, pdvProducts),
    [categories, pdvProducts],
  );
  const pdvProductsForActiveCategory = useMemo(
    () => pdvProducts.filter(product => getPdvProductCategoryId(product, pdvCategoriesById) === activeCategory),
    [activeCategory, pdvCategoriesById, pdvProducts],
  );
  const visiblePdvProducts = useMemo(() => {
    if (!productSearch.trim()) return pdvProductsForActiveCategory;
    return searchPdvProducts(pdvProducts, pdvCategoriesById, productSearch);
  }, [pdvCategoriesById, pdvProducts, pdvProductsForActiveCategory, productSearch]);

  useEffect(() => {
    if (!pdvCategories.length) {
      if (activeCategory !== null) setActiveCategory(null);
      return;
    }
    if (!activeCategory || !pdvCategories.some(category => category.id === activeCategory)) {
      setActiveCategory(pdvCategories[0].id);
    }
  }, [activeCategory, pdvCategories]);

  if (!currentSeller) {
    return <PdvTerminalLogin />;
  }

  // Derived state
  const currentTable = tables.find(t => t.id === selectedTable?.id);
  const managedTable = currentTable || selectedTable;
  const cart = currentTable?.cart || [];

  const handlePrintOpenTableReceipt = (table: TableType) => {
    const subtotal = getOrderItemsTotal(table.orders || []);
    const serviceFeePercent = clampServiceFeePercent(Number(settings.serviceTax ?? MAX_SERVICE_FEE_PERCENT));
    const serviceFee = calculateServiceFee(subtotal, serviceFeePercent);
    const total = calculateBillTotal({ subtotal, serviceFee, discount: 0 });
    setReceiptPreview({
      title: `Mesa ${table.number}`,
      subtitle: 'CONTA ABERTA',
      tableNumber: table.number,
      sellerName: currentSeller?.name,
      items: table.orders || [],
      subtotal,
      serviceFee,
      serviceFeePercent,
      total,
    });
  };

  // Stats
  const todayKey = getLocalDateKey();
  const todayBills = closedBills
    .filter(bill => isSameSaoPauloDate(bill.closedAt, todayKey));
  const totalToday = todayBills
    .reduce((acc, bill) => acc + Number(bill.subtotal || 0), 0);
  const salesBreakdown = todayBills.reduce((acc, bill) => {
    const billSubtotal = Number(bill.subtotal || 0);
    const billTotal = Number(bill.total || 0);
    const paymentTotal = (bill.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const productRatio = paymentTotal > 0 ? billSubtotal / paymentTotal : billTotal > 0 ? billSubtotal / billTotal : 0;

    (bill.payments || []).forEach((payment) => {
      if (!acc[payment.method]) acc[payment.method] = { total: 0, count: 0 };
      acc[payment.method].total += Number(payment.amount || 0) * productRatio;
      acc[payment.method].count += 1;
    });
    return acc;
  }, {
    credit: { total: 0, count: 0 },
    debit: { total: 0, count: 0 },
    cash: { total: 0, count: 0 },
    pix: { total: 0, count: 0 },
  } as Record<'credit' | 'debit' | 'cash' | 'pix', { total: number; count: number }>);
  const totalTodayByPayments = Object.values(salesBreakdown).reduce((sum, item) => sum + item.total, 0);
  const salesBreakdownItems = [
    { method: 'credit' as const, label: 'Crédito', tone: 'text-violet-300', bg: 'bg-violet-500/10', border: 'border-violet-400/20' },
    { method: 'debit' as const, label: 'Débito', tone: 'text-sky-300', bg: 'bg-sky-500/10', border: 'border-sky-400/20' },
    { method: 'cash' as const, label: 'Dinheiro', tone: 'text-emerald-300', bg: 'bg-emerald-500/10', border: 'border-emerald-400/20' },
    { method: 'pix' as const, label: 'Pix', tone: 'text-amber-300', bg: 'bg-amber-500/10', border: 'border-amber-400/20' },
  ];
  const isCashOpen = Boolean(cashState?.isOpen);
  const isSandboxMode = Boolean(cashState?.sandbox);
  const isOperationEnabled = isCashOpen || isSandboxMode;
  const isCashOverdue = Boolean(cashState?.requiresClosing);
  const canViewSalesTotals = can(currentSeller, 'viewSalesTotals', permissionOverrides, userPermissionOverrides);
  const canCancelTableItem = can(currentSeller, 'cancelTableItem', permissionOverrides, userPermissionOverrides)
    && (currentSeller?.osRole === 'super_admin'
      || (currentSeller?.permission === 'admin' && ['admin-bootstrap', 'admin-bypass', 'master'].includes(currentSeller.id)));
  const canCloseBill = can(currentSeller, 'closeBill', permissionOverrides, userPermissionOverrides);
  const canLaunchPayment = can(currentSeller, 'launchPayment', permissionOverrides, userPermissionOverrides);
  const canOpenCash = can(currentSeller, 'openCash', permissionOverrides, userPermissionOverrides);
  const canCloseCash = can(currentSeller, 'closeCash', permissionOverrides, userPermissionOverrides);
  const canUseCashAction = isCashOpen ? canCloseCash : canOpenCash;
  const canOpenTable = can(currentSeller, 'openTable', permissionOverrides, userPermissionOverrides);
  const isSuperAdmin = String(currentSeller?.osRole || '').toLowerCase() === 'super_admin';
  const canViewOtherOperatorTables = can(currentSeller, 'viewOtherOperatorTables', permissionOverrides, userPermissionOverrides);
  const canAddOrderItem = can(currentSeller, 'addOrderItem', permissionOverrides, userPermissionOverrides);
  const canSendOrderToProduction = can(currentSeller, 'sendOrderToProduction', permissionOverrides, userPermissionOverrides);
  const canAddItems = canAddOrderItem && canSendOrderToProduction;
  const canResolveServiceRequests = can(currentSeller, 'resolveServiceRequest', permissionOverrides, userPermissionOverrides);
  const currentSellerPermission = currentSeller?.permission === 'admin'
    ? 'admin'
    : currentSeller?.permission === 'manager' || currentSeller?.permission === 'standard'
      ? 'manager'
      : 'operator';
  const canSwitchQrModeDirectly = currentSellerPermission === 'admin' || currentSellerPermission === 'manager';
  const canUseQrModeSwitch = Boolean(currentSeller);
  const canInspectCustomerTabs = canViewSalesTotals;
  const isAdminProfile = currentSeller.permission === 'admin';
  const canPreviewTablesWithClosedCash = isAdminProfile || isSandboxMode;
  const isComandaMode = settings.qrMode === 'comanda';
  const cashActionLabel = isCashOpen ? 'Fechar caixa' : 'Abrir caixa';
  const canAccessTable = (table: TableType) => (
    canViewOtherOperatorTables || !table.currentSellerId || table.currentSellerId === currentSeller.id
  );
  const visibleTables = tables.filter(table => table.number > 0)
    .filter(table => isComandaMode && showPhysicalTables
      ? table.number >= 1 && table.number <= 50
      : isTableVisibleForQrMode(table, isComandaMode))
    .filter(canAccessTable);
  const operationalTables = tables.filter(table => table.number > 0).filter(table => isTableVisibleForQrMode(table, isComandaMode)).filter(canAccessTable);
  const activeVisibleTables = operationalTables.filter(t => t.status === 'ordering' || t.status === 'bill_requested' || t.customerTab);
  const physicalTablesPendingTransition = getPhysicalTablesPendingTransition(tables);
  const activeTablesCount = activeVisibleTables.length;
  const visibleTableNumbers = new Set(operationalTables.map(table => Number(table.number || 0)));
  const servedTablesToday = new Set<string>();
  todayBills.forEach((bill) => {
    const tableNumber = Number(bill.tableNumber || 0);
    if (tableNumber > 0 && visibleTableNumbers.has(tableNumber)) {
      servedTablesToday.add(`mesa:${tableNumber}`);
    }
  });
  activeVisibleTables.forEach((table) => {
    const tableNumber = Number(table.number || 0);
    if (tableNumber > 0) servedTablesToday.add(`mesa:${tableNumber}`);
  });
  const servedTablesTodayCount = servedTablesToday.size;
  const openTablesAmount = operationalTables.reduce((sum, table) => {
    const ordersTotal = getOrderItemsTotal(table.orders || []);
    const paymentsTotal = (table.payments || []).reduce((acc, payment) => acc + Number(payment.amount || 0), 0);
    const customerBalance = Number(table.customerTab?.totals?.balance ?? NaN);
    const balance = Number.isFinite(customerBalance)
      ? customerBalance
      : Math.max(0, ordersTotal - paymentsTotal);
    return sum + Math.max(0, balance);
  }, 0);

  const parseMoneyValue = (value: string) => {
    const digits = value.replace(/\D/g, '');
    return (Number(digits) || 0) / 100;
  };

  const saveTraditionalTableMode = async (table: TableType, traditional: boolean) => {
    if (isSavingTableMode) return;
    setIsSavingTableMode(true);
    try {
      const result = await AdminApi.setPhysicalTableMode(table.id, traditional);
      useStore.setState(state => ({ tables: state.tables.map(item => item.id === result.tableId ? { ...item, qrFlowOverride: result.qrFlowOverride } : item) }));
      setSelectedTable(current => current?.id === result.tableId ? { ...current, qrFlowOverride: result.qrFlowOverride } : current);
      addNotification(traditional
        ? `Mesa ${table.number} mantida no modo tradicional.`
        : result.qrFlowOverride === 'mesa_until_close'
          ? `Mesa ${table.number} seguirá o modo comanda depois de fechar esta conta.`
          : `Mesa ${table.number} voltou a seguir o modo comanda.`, 'info');
      await syncData({ includeCatalog: false });
    } catch (error) {
      addNotification(error instanceof Error ? error.message : 'Não foi possível alterar o modo desta mesa.', 'error');
    } finally {
      setIsSavingTableMode(false);
    }
  };

  const submitQrModeSwitch = async (authorizationPin?: string) => {
    if (isSwitchingQrMode) return;
    setIsSwitchingQrMode(true);
    const nextMode = isComandaMode ? 'mesa' : 'comanda';
    try {
      const result = await AdminApi.setQrMode(nextMode, authorizationPin);
      setSettingsFromQrModeResult(result.settings, nextMode);
      const inherited = result.transitionTables || [];
      addNotification(
        nextMode === 'comanda'
          ? inherited.length > 0
            ? `Modo comanda ativado. ${inherited.length} mesa(s) continuam como mesa até o fechamento: ${inherited.join(', ')}.`
            : 'Modo comanda ativado. Novos acessos já abrirão comandas.'
          : 'Modo mesa ativado no QR.',
        'info',
      );
      setShowQrModePinDialog(false);
      await syncData({ includeCatalog: false });
    } catch (error) {
      addNotification(error instanceof Error ? error.message : 'Não foi possível alterar o modo do QR.', 'error');
      throw error;
    } finally {
      setIsSwitchingQrMode(false);
    }
  };

  const continueQrModeSwitch = async () => {
    if (!canUseQrModeSwitch || isSwitchingQrMode) return;
    if (!canSwitchQrModeDirectly) {
      setShowQrModePinDialog(true);
      return;
    }
    try {
      await submitQrModeSwitch();
    } catch {
      // A notificação já foi exibida em submitQrModeSwitch.
    }
  };

  const switchQrMode = async () => {
    if (!canUseQrModeSwitch || isSwitchingQrMode) return;
    if (!isComandaMode && physicalTablesPendingTransition.length > 0) {
      setShowQrModeTransitionDialog(true);
      return;
    }
    await continueQrModeSwitch();
  };

  const runCustomerTabSearch = async (query = customerTabSearch) => {
    if (!canInspectCustomerTabs) return;
    setIsCustomerTabSearching(true);
    try {
      const result = await CustomerTabApi.lookup(query);
      setCustomerTabResults(result.tabs);
    } catch (error) {
      addNotification(error instanceof Error ? error.message : 'Falha ao buscar comandas.', 'error');
    } finally {
      setIsCustomerTabSearching(false);
    }
  };

  const finalizeCustomerTab = async (tab: CustomerTab) => {
    if (!canCloseBill) return;
    setIsFinalizingCustomerTab(tab.id);
    try {
      await CustomerTabApi.finalize(tab.id);
      addNotification(`Comanda ${tab.tableNumber} finalizada.`, 'info');
      await runCustomerTabSearch(customerTabSearch);
      await syncData({ includeCatalog: false });
    } catch (error) {
      addNotification(error instanceof Error ? error.message : 'Falha ao finalizar comanda.', 'error');
    } finally {
      setIsFinalizingCustomerTab(null);
    }
  };

  const submitCashDialog = async () => {
    const value = cashDialog === 'close' ? cashCountTotalCents(cashCount) / 100 : parseMoneyValue(cashValue);
    setCashError('');
    if ((cashDialog === 'open' || cashDialog === 'close') && !/^\d{4}$/.test(cashConfirmationPin)) {
      setCashError('Digite o PIN de 4 dígitos de quem está fazendo esta ação no caixa.');
      return;
    }
    setIsCashSubmitting(true);
    try {
      if (cashDialog === 'open') await openCash(value, cashNotes, cashConfirmationPin);
      if (cashDialog === 'close') await closeCash(value, cashNotes, cashConfirmationPin, cashCount);
      setCashDialog(null);
      setCashValue('');
      setCashCount(emptyCashCount());
      setCashNotes('');
      setCashConfirmationPin('');
      await syncData({ includeCatalog: false });
    } catch (error) {
      setCashError(error instanceof Error ? error.message : 'Falha ao processar caixa.');
    } finally {
      setIsCashSubmitting(false);
    }
  };

  const openProductMenu = () => {
    setProductSearch('');
    setSendToKitchenStation(true);
    setSendToBarStation(true);
    setShowProductMenu(true);
  };

  const handleTableClick = (table: TableType) => {
    if (!canAccessTable(table)) {
      addNotification('Mesa vinculada a outro operador.', 'error');
      return;
    }
    if (isOnlinePaidAwaitingConference(table, settings.serviceTax)) {
      setOnlinePaidTableId(table.id);
      return;
    }
    setOnlineConference(false);
    setSelectedTable(table);
    setCurrentTableId(table.id);
    if (table.status === 'available' && !(isComandaMode && table.number <= 50)) {
      openProductMenu();
      if (pdvCategories.length > 0) setActiveCategory(pdvCategories[0].id);
    }
  };

  const hasProductionInProgress = (table: TableType) => {
    return kitchenOrders.some(order => order.tableId === table.id && order.status !== 'ready');
  };

  const getStatusColor = (table: TableType) => {
    if (isOnlinePaidAwaitingConference(table, settings.serviceTax)) return 'pdv-paid-online bg-emerald-500/25 border-emerald-300 text-emerald-200';
    if (table.customerTab?.status === 'paid') return 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300';
    if (table.customerTab?.status === 'open') return 'bg-amber-500/20 border-amber-400/40 text-amber-300';
    switch (table.status) {
      case 'available': return 'bg-zinc-800/50 border-zinc-700/50 text-zinc-500';
      case 'bill_requested': return 'bg-rose-600/20 border-rose-500/40 text-rose-400';
      case 'ordering': return hasProductionInProgress(table)
        ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
        : 'bg-purple-600/20 border-purple-500/30 text-purple-400';
      default: return 'bg-zinc-800/50 border-zinc-700/50 text-zinc-500';
    }
  };

  const getModifierGroupsLabel = (product: Product) => {
    const groupCount = product.modifierGroups?.length || 0;
    if (groupCount === 0) return 'Sem opcionais';
    if (groupCount === 1) return '1 grupo de opcionais';
    return `${groupCount} grupos de opcionais`;
  };

  return (
    <div 
      className="pdv-mobile-shell min-h-0 bg-transparent text-white font-['Outfit'] p-3 sm:p-6 xl:p-8 relative overflow-x-hidden overflow-y-scroll overscroll-contain custom-scrollbar"
      onClick={() => {
        if (hasPanicAlert) {
          setHasPanicAlert(false);
          setIsPanicDismissed(true);
        }
      }}
    >
      {billAlert && !selectedTable && !showCounterSale && <aside className="pdv-bill-corner pdv-bill-attention" aria-label="Solicitação de conta" role="status">
        <button className="pdv-bill-open" onClick={() => setSelectedRequestForDetails(billAlert)}><Bell size={24}/><span><strong>Cliente mesa {billAlert.sourceTableNumber || billAlert.tableNumber} pediu {billAlert.message?.includes('maquininha') ? 'a maquininha' : 'a conta'}</strong><small>{pendingBillRequests.length > 1 ? `${pendingBillRequests.length} solicitações · ` : ''}Toque para atender</small></span></button>
        <button aria-label="Recolher aviso de conta" className="pdv-bill-dismiss" onClick={() => setDismissedBillAlert(billAlert.id)}><X size={19}/></button>
      </aside>}
      {/* MODO PÂNICO OVERLAY */}
      <AnimatePresence>
        {pdvLockState?.locked && currentSeller.permission !== 'admin' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="solid-panel fixed inset-0 z-[1400] flex flex-col items-center justify-center bg-[#11090c] p-6 text-center sm:p-10"
          >
            <div className="mb-7 grid h-24 w-24 place-items-center rounded-full border-2 border-rose-500/40 bg-rose-500/10 shadow-[0_0_80px_rgba(244,63,94,0.22)]">
              <LockKeyhole size={48} className="text-rose-500" />
            </div>
            <h1 className="text-5xl sm:text-7xl xl:text-8xl font-black italic tracking-tighter text-rose-500">
              PDV BLOQUEADO
            </h1>
            <div className="mt-8 w-full max-w-3xl rounded-[2rem] border-2 border-rose-500/35 bg-white px-7 py-8 shadow-2xl sm:px-12 sm:py-10">
              <p className="mb-3 text-[11px] font-black uppercase tracking-[0.25em] text-zinc-500">Recado da gerência</p>
              <p className="whitespace-pre-wrap text-2xl font-black leading-tight text-rose-600 sm:text-4xl">
                {pdvLockState.message || 'Aguarde orientação da gerência.'}
              </p>
            </div>
          </motion.div>
        )}
        {hasPanicAlert && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="solid-panel fixed inset-0 z-[999] bg-rose-600/95 backdrop-blur-2xl flex flex-col items-center justify-center"
          >
            <div className="animate-pulse flex flex-col items-center text-center p-12">
               <AlertTriangle size={120} className="text-white mb-8 animate-bounce" />
               <h1 className="text-4xl sm:text-6xl xl:text-8xl font-black italic tracking-tighter text-white mb-4">ATENÇÃO CRÍTICA!</h1>
               <p className="text-base sm:text-xl xl:text-2xl font-black uppercase tracking-[0.16em] sm:tracking-[0.3em] text-white/80">EXISTEM SOLICITAÇÕES PENDENTES HÁ MAIS DE 5 MINUTOS</p>
               <p className="mt-12 text-sm font-bold bg-white text-rose-600 px-8 py-4 rounded-full uppercase tracking-widest shadow-2xl">Clique em qualquer lugar para silenciar</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* HEADER */}
      <div className="pdv-tickers">
        <PdvTicker enabled={settings.pdv?.tickerEnabled !== false} text={settings.pdv?.tickerText} />
        <PdvGoalTicker totalToday={totalToday} />
      </div>
      {/* Barra de comando: status do caixa + operador + ações rápidas em UMA linha. */}
      <header className="pdv-top mb-3 flex flex-wrap items-center justify-between gap-3 py-1">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${isOperationEnabled ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${isOperationEnabled ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-black leading-tight">
              PDV <span className="text-primary">{settings.unitName}</span>
            </p>
            <p className="truncate text-[10px] font-black uppercase tracking-[0.18em] text-zinc-500">
              {isSandboxMode ? 'Sandbox liberado' : (isCashOpen ? 'Caixa aberto' : 'Caixa fechado')}
              {' · '}{currentSeller.nickname || currentSeller.name}
              <span className="pdv-operator-role">{' · '}{getPermissionLabel(currentSeller)}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-label="Abrir gestão de cardápio"
            onClick={() => useStore.getState().setActiveView('admin', 'products', 'menu')}
            className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:border-emerald-400/40 hover:text-emerald-400"
            title="Gestão de Cardápio"
          >
            <Soup size={18} />
          </button>
          {isAdminProfile && canViewSalesTotals && (
            <button
              type="button"
              aria-label="Abrir fechamentos e pagamentos"
              onClick={() => useStore.getState().setActiveView('admin', 'finance', 'settings')}
              className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:border-emerald-400/40 hover:text-emerald-400"
              title="Fechamentos e pagamentos"
            >
              <Wallet size={18} />
            </button>
          )}
          {can(currentSeller, 'manageSettings', permissionOverrides, userPermissionOverrides) && (
            <button
              type="button"
              aria-label="Abrir configurações gerais"
              onClick={() => useStore.getState().setActiveView('admin', 'config', 'settings')}
              className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:border-primary/40 hover:text-primary"
              title="Configurações Gerais"
            >
              <Settings size={18} />
            </button>
          )}
          <ThemeToggleButton />
          <button
            type="button"
            aria-label="Sair do PDV"
            onClick={logout}
            className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-400 transition-colors hover:border-rose-400/40 hover:text-rose-400"
            title="Sair"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {/* Faixa única de indicadores + progresso da meta. */}
      {(() => {
        const dailyGoal = getDailyGoal();
        const missingToday = Math.max(0, dailyGoal - totalToday);
        const goalPercent = dailyGoal > 0 ? Math.min(100, Math.round((totalToday / dailyGoal) * 100)) : 0;
        return (
          <section className="pdv-metrics metal-surface metal-flow mb-3" data-goal={canViewSalesTotals && dailyGoal > 0}>
            <div className={`grid ${canViewSalesTotals && dailyGoal > 0 ? 'grid-cols-2 md:grid-cols-5' : canViewSalesTotals ? 'grid-cols-2 md:grid-cols-3' : 'grid-cols-1 md:grid-cols-2'}`}>
              {canViewSalesTotals && (
                <button
                  type="button"
                  onClick={() => setShowSalesBreakdown(true)}
                  className="px-4 py-3 text-left transition-colors hover:bg-emerald-400/[0.06]"
                  title="Ver vendas de produtos de hoje por forma de pagamento"
                >
                  <span className="block truncate text-[9px] font-black uppercase tracking-[0.16em] text-zinc-500">Vendas de produtos · hoje</span>
                  <span className="mt-0.5 block truncate text-lg font-black tabular-nums leading-tight text-emerald-400">{formatCurrency(totalToday)}</span>
                </button>
              )}
              {canViewSalesTotals && dailyGoal > 0 && (
                <>
                  <div className="border-l border-white/10 px-4 py-3 max-md:border-l-0 max-md:border-t md:border-t-0">
                    <span className="block truncate text-[9px] font-black uppercase tracking-[0.16em] text-zinc-500">Meta do dia</span>
                    <span className="mt-0.5 block truncate text-lg font-black tabular-nums leading-tight">{formatCurrency(dailyGoal)}</span>
                  </div>
                  <div className="border-l border-white/10 px-4 py-3 max-md:border-l-0 max-md:border-t">
                    <span className="block truncate text-[9px] font-black uppercase tracking-[0.16em] text-zinc-500">Faltam</span>
                    <span className={`mt-0.5 block truncate text-lg font-black tabular-nums leading-tight ${missingToday > 0 ? 'text-yellow-300' : 'text-emerald-400'}`}>
                      {missingToday > 0 ? formatCurrency(missingToday) : 'Meta batida'}
                    </span>
                  </div>
                </>
              )}
              <div className={`${canViewSalesTotals ? 'border-l border-white/10 max-md:border-t' : ''} px-4 py-3`}>
                <span className="block truncate text-[9px] font-black uppercase tracking-[0.16em] text-zinc-500">Mesas ativas</span>
                <span className="mt-0.5 block truncate text-lg font-black tabular-nums leading-tight text-primary">{activeTablesCount}</span>
                <div className="mt-1 flex items-center justify-between gap-2 border-t border-white/10 pt-1">
                  <span className="truncate text-[8px] font-black uppercase tracking-[0.14em] text-zinc-500">Atendidas hoje</span>
                  <span className="shrink-0 text-sm font-black tabular-nums leading-none text-zinc-700">{servedTablesTodayCount}</span>
                </div>
              </div>
              <div className="border-l border-white/10 px-4 py-3 max-md:border-l-0 max-md:border-t">
                <span className="block truncate text-[9px] font-black uppercase tracking-[0.16em] text-zinc-500">Em aberto</span>
                <span className="mt-0.5 block truncate text-lg font-black tabular-nums leading-tight text-amber-300">{formatCurrency(openTablesAmount)}</span>
              </div>
            </div>
            {canViewSalesTotals && dailyGoal > 0 && (
              <div className="flex items-center gap-3 border-t border-white/10 px-4 py-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full ${goalPercent >= 100 ? 'bg-gradient-to-r from-primary to-yellow-300' : 'bg-primary'}`}
                    style={{ width: `${goalPercent}%` }}
                  />
                </div>
                <span className="whitespace-nowrap text-[10px] font-black tabular-nums uppercase tracking-[0.14em] text-zinc-500">
                  {goalPercent}% da meta
                </span>
              </div>
            )}
          </section>
        );
      })()}

      {/* Fileira de ações operacionais. */}
      <div className="pdv-shortcuts mb-4 flex flex-wrap items-center gap-2">
        <button
          onClick={switchQrMode}
          disabled={!canUseQrModeSwitch || isSwitchingQrMode}
          className={`flex h-11 items-center gap-2.5 rounded-xl border px-3.5 transition-colors ${
            canUseQrModeSwitch
              ? (isComandaMode
                ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/15'
                : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/20')
              : 'cursor-not-allowed border-white/5 opacity-40 text-zinc-600'
          }`}
          title="Modo comanda desligado = modo mesa. Modo comanda ligado = comandas."
        >
          <span className={`relative h-5 w-10 shrink-0 rounded-full border p-0.5 transition-colors ${
            isComandaMode ? 'border-emerald-300/50 bg-emerald-400/25' : 'border-white/20 bg-white/10'
          }`}>
            <span className={`block h-3.5 w-3.5 rounded-full transition-transform ${
              isComandaMode ? 'translate-x-5 bg-emerald-200' : 'translate-x-0 bg-zinc-400'
            }`} />
          </span>
          <span className="text-[10px] font-black uppercase tracking-[0.14em]">
            {isSwitchingQrMode ? 'Salvando...' : `Comanda ${isComandaMode ? 'ligada' : 'desligada'}`}
            <span className="ml-1.5 text-white/35">QR {isComandaMode ? '200' : '50'}</span>
          </span>
        </button>
        {isSandboxMode ? (
          <div className="flex h-11 items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3.5 text-[10px] font-black uppercase tracking-[0.14em] text-emerald-300">
            <Wallet size={16} />
            Sandbox liberado
          </div>
        ) : (
          <button
            onClick={() => canUseCashAction && setCashDialog(isCashOpen ? 'close' : 'open')}
            disabled={!canUseCashAction}
            className={`flex h-11 items-center gap-2 rounded-xl border px-3.5 text-[10px] font-black uppercase tracking-[0.14em] transition-colors ${
              canUseCashAction
                ? (isCashOpen
                  ? 'border-rose-400/25 bg-rose-500/10 text-rose-300 hover:bg-rose-500/15'
                  : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15')
                : 'cursor-not-allowed border-white/5 opacity-40 text-zinc-600'
            }`}
            title={cashActionLabel}
          >
            <Wallet size={16} />
            {cashActionLabel}
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setShowOnlyActive(false); if (isComandaMode) setShowPhysicalTables(true); }}
            disabled={!canOpenTable || !canAddItems || (!isCashOpen && !canPreviewTablesWithClosedCash)}
            className={`flex h-12 items-center gap-2.5 rounded-xl border px-5 text-[11px] font-black uppercase tracking-[0.16em] transition-all ${
              canOpenTable && canAddItems && (isCashOpen || canPreviewTablesWithClosedCash)
                ? 'border-violet-400/35 bg-violet-500/15 text-violet-200 shadow-lg shadow-violet-950/20 hover:bg-violet-500/25 active:scale-[0.98]'
                : 'cursor-not-allowed border-white/5 bg-white/[0.02] opacity-40 text-zinc-600'
            }`}
            title="Mostrar as mesas para abrir um atendimento"
          >
            <LayoutDashboard size={17} />
            Abrir mesa
          </button>
          {/* Venda balcão: ação principal do turno — destaque amarelo, canto direito. */}
          <button
            onClick={() => setShowCounterSale(true)}
            disabled={!isOperationEnabled || !canAddOrderItem || !canLaunchPayment || !canCloseBill}
            className={`flex h-12 items-center gap-2.5 rounded-xl px-6 text-[11px] font-black uppercase tracking-[0.16em] transition-all ${
              isOperationEnabled && canAddOrderItem && canLaunchPayment && canCloseBill
                ? 'bg-gradient-to-b from-yellow-300 to-amber-400 text-black shadow-lg shadow-amber-400/30 hover:brightness-105 hover:shadow-amber-400/45 active:scale-[0.98]'
                : 'cursor-not-allowed border border-white/5 bg-white/[0.02] opacity-40 text-zinc-600'
            }`}
            title="Venda balcão"
          >
            <ShoppingBag size={18} />
            Venda balcão
          </button>
        </div>
      </div>

      {isEmbedded && (
        <button
          onClick={() => window.open(window.location.pathname, '_blank', 'noopener,noreferrer')}
          className="fixed right-8 bottom-8 z-50 glass-card p-4 border-primary/30 text-primary hover:bg-primary/10 transition-all"
          title="Abrir PDV em nova janela"
        >
          <ExternalLink size={24} />
        </button>
      )}

      {!isOperationEnabled && !canPreviewTablesWithClosedCash && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="fixed inset-x-4 sm:inset-x-8 top-48 sm:top-64 bottom-8 z-30 flex items-center justify-center pointer-events-none"
        >
          <div className="pointer-events-auto max-w-xl w-full glass-card border-amber-400/30 p-10 text-center shadow-2xl shadow-black/40">
            <div className="w-20 h-20 rounded-[2rem] bg-amber-400/10 text-amber-300 flex items-center justify-center mx-auto mb-6">
              <LockKeyhole size={38} />
            </div>
            <p className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-300 mb-3">Operação bloqueada</p>
            <h2 className="text-4xl font-black tracking-tight mb-4">Abra o caixa para operar o PDV</h2>
            <p className="text-sm font-bold text-zinc-500 leading-relaxed mb-8">
              As mesas, lançamentos e fechamento ficam pausados até alguém da equipe abrir a casa.
            </p>
            <button
              onClick={() => setCashDialog('open')}
              className="btn-beco btn-beco-purple px-10 py-5 rounded-2xl font-black uppercase tracking-widest"
            >
              Abrir caixa agora
            </button>
            {cashState?.lastClosingBalance !== undefined && (
              <p className="mt-5 text-[11px] font-black uppercase tracking-widest text-zinc-600">
                Último fechamento: {formatCurrency(cashState.lastClosingBalance)}
              </p>
            )}
          </div>
        </motion.div>
      )}

      {isCashOverdue && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-5 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-5 py-4"
        >
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">Caixa pendente de fechamento</p>
          <p className="mt-1 text-sm font-bold text-zinc-300">
            Aberto há mais de 18 horas. A operação continua liberada; feche quando fizer a conferência física.
          </p>
        </motion.div>
      )}

      <div className={`pdv-main-layout transition-all duration-300 ${
        isOperationEnabled || canPreviewTablesWithClosedCash ? '' : 'blur-sm opacity-40 pointer-events-none select-none'
      }`}>
        <div>
          <PdvTableMap requests={serviceRequests} tables={visibleTables} serviceTax={settings.serviceTax} onlyActive={showOnlyActive} onOnlyActive={setShowOnlyActive} onOpen={handleTableClick} isPreparing={hasProductionInProgress} statusClass={getStatusColor}
            modeAction={isComandaMode ? <button type="button" onClick={() => { setShowPhysicalTables(value => !value); setShowOnlyActive(false); }}>{showPhysicalTables ? 'Ver comandas' : 'Mesas físicas'}</button> : undefined}/>
        </div>

        {/* RIGHT: LANÇAMENTOS & ACTIVITY */}
        <div className="glass-card border-white/5 flex flex-col overflow-hidden min-h-[360px]">
          {isComandaMode && canInspectCustomerTabs && (
            <div className="border-b border-white/5 bg-amber-400/[0.03] p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4 mb-4">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.24em] text-amber-300">Saída</p>
                  <h3 className="text-xl font-black italic tracking-tight">Conferir comanda</h3>
                </div>
                <span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-3 py-1 text-[9px] font-black uppercase tracking-widest text-amber-200">
                  CPF chave
                </span>
              </div>
              <div className="flex gap-2">
                <div className="flex flex-1 items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-4">
                  <Search size={16} className="text-amber-300" />
                  <input
                    value={customerTabSearch}
                    onChange={(event) => setCustomerTabSearch(event.target.value)}
                    onKeyDown={(event) => event.key === 'Enter' && runCustomerTabSearch()}
                    className="w-full bg-transparent py-4 text-sm font-black outline-none placeholder:text-zinc-600"
                    placeholder="CPF, nome ou telefone"
                  />
                </div>
                <button
                  onClick={() => runCustomerTabSearch()}
                  disabled={isCustomerTabSearching}
                  className="rounded-2xl bg-amber-300 px-4 text-[10px] font-black uppercase tracking-widest text-black disabled:opacity-50"
                >
                  {isCustomerTabSearching ? '...' : 'Buscar'}
                </button>
              </div>
              <div className="mt-4 max-h-72 space-y-3 overflow-y-auto pr-1 custom-scrollbar">
                {customerTabResults.map((result) => {
                  const balance = result.totals?.balance || 0;
                  const isPaid = result.status === 'paid' || balance <= 0.009;
                  return (
                    <div key={result.id} className={`rounded-3xl border p-4 ${isPaid ? 'border-emerald-400/20 bg-emerald-400/10' : 'border-rose-400/20 bg-rose-400/10'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-base font-black">{result.customerName}</p>
                          <p className="text-[10px] font-black uppercase tracking-widest text-white/45">
                            Comanda {result.tableNumber} • {result.cpfMasked}
                          </p>
                          <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-white/35">
                            Celular {result.phone || 'não informado'}
                          </p>
                        </div>
                        <span className={`rounded-full px-3 py-1 text-[9px] font-black uppercase tracking-widest ${isPaid ? 'bg-emerald-400 text-black' : 'bg-rose-500 text-white'}`}>
                          {isPaid ? 'Liberado' : 'Pendente'}
                        </span>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-2xl bg-black/20 p-3">
                          <p className="text-[8px] font-black uppercase tracking-widest text-zinc-500">Consumo</p>
                          <p className="text-sm font-black">{formatCurrency(result.totals?.orders || 0)}</p>
                        </div>
                        <div className="rounded-2xl bg-black/20 p-3">
                          <p className="text-[8px] font-black uppercase tracking-widest text-zinc-500">Pago</p>
                          <p className="text-sm font-black">{formatCurrency(result.totals?.payments || 0)}</p>
                        </div>
                        <div className="rounded-2xl bg-black/20 p-3">
                          <p className="text-[8px] font-black uppercase tracking-widest text-zinc-500">Saldo</p>
                          <p className={`text-sm font-black ${balance > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{formatCurrency(balance)}</p>
                        </div>
                      </div>
                      <button
                        onClick={() => finalizeCustomerTab(result)}
                        disabled={!canCloseBill || !isPaid || isFinalizingCustomerTab === result.id}
                        className="mt-3 w-full rounded-2xl border border-white/10 bg-white/[0.06] py-3 text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-40"
                      >
                        {isFinalizingCustomerTab === result.id ? 'Finalizando...' : isPaid ? 'Finalizar e desvincular CPF' : 'Precisa pagar antes'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {/* SOLICITAÇÕES DE SERVIÇO */}
          {panelRequests.length > 0 && (
            <div className="pdv-activity solid-panel flex-1 flex flex-col min-h-0 border-b border-white/5 relative z-10">
              <div className={`p-5 sm:p-8 border-b border-white/20 flex justify-between items-center ${hasPendingOtherRequests ? 'bg-rose-600 animate-pulse' : hasPendingOrderReadyRequests ? 'bg-blue-700' : 'bg-emerald-700'} shrink-0`}>
                <h3 className="text-xs sm:text-sm font-black uppercase tracking-[0.16em] sm:tracking-[0.2em] flex items-center gap-3 text-white">
                  {pendingRequests.length > 0 ? <Bell size={16} className="animate-bounce" /> : <History size={16} />}
                  Solicitações e atendimentos
                </h3>
                <div className="flex items-center gap-2">
                  {pendingRequests.length > 0 && (
                    <span className={`rounded-full bg-white px-3 py-1 text-xs font-black shadow-xl ${hasPendingOtherRequests ? 'text-rose-700' : 'text-blue-700'}`} title="Solicitações pendentes">
                      {pendingRequests.length} pendente{pendingRequests.length === 1 ? '' : 's'}
                    </span>
                  )}
                  {resolvedRequests.length > 0 && (
                    <span className="rounded-full bg-emerald-950/45 px-3 py-1 text-xs font-black text-emerald-100" title="Atendimentos concluídos">
                      {resolvedRequests.length} atendido{resolvedRequests.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
              </div>
              <div ref={listRef} className="flex-1 overflow-y-auto custom-scrollbar bg-[#0d0d0f]">
                {panelRequests.map((req) => {
                  const isResolved = req.status === 'resolved';
                  const isPendingOrderReady = !isResolved && req.type === 'order_ready';
                  const isOrderActionable = req.type === 'order_ready' || req.type === 'new_order';
                  const location = getOrderLocation(req);
                  return (
                    <motion.div 
                      key={req.id} 
                      data-request-id={req.id} data-request={isResolved ? 'done' : isPendingOrderReady ? 'ready' : 'pending'}
                      onClick={() => {
                        setSelectedRequestForDetails(req);
                      }}
                      className={`p-4 sm:p-6 border-b border-white/10 last:border-0 flex justify-between items-center gap-3 group transition-colors cursor-pointer ${isResolved ? 'bg-emerald-500/20 hover:bg-emerald-500/30' : isPendingOrderReady ? 'bg-blue-600 hover:bg-blue-500' : 'bg-rose-600 hover:bg-rose-500'}`}
                    >
                      <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                         <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center font-black italic text-xl shadow-inner shrink-0 ${isResolved ? 'bg-emerald-500 text-white' : isPendingOrderReady ? 'bg-blue-200 text-blue-950' : 'bg-white/20 text-white'}`}>
                           {req.sourceTableNumber || req.tableNumber}
                         </div>
                         <div className="min-w-0">
                           <div className="flex items-center gap-2 mb-1">
                             <p className={`font-black uppercase tracking-tight truncate ${isPendingOrderReady ? 'animate-pulse text-lg text-white drop-shadow-[0_1px_0_rgba(0,0,0,0.45)] sm:text-xl' : 'text-sm text-white sm:text-base'}`}>
                               {req.type === 'waiter' ? 'Chamar Garçom' : 
                                req.type === 'bill' ? (req.message?.includes('maquininha') ? 'Pedir maquininha' : 'Pedido de Conta') :
                                req.type === 'glass' ? 'Copo Extra' :
                                req.type === 'cutlery' ? 'Pedir Talher' :
                                req.type === 'order_ready' ? 'Pedido Pronto' :
                                req.type === 'new_order' ? 'Novo Pedido' :
                                req.type}
                             </p>
                             {isOrderActionable && (
                               <span className={`text-[9px] px-2 py-0.5 rounded-full font-black uppercase ${isPendingOrderReady ? 'bg-amber-300 text-zinc-950' : 'bg-white/20 text-white'}`}>
                                 {req.type === 'order_ready' ? 'Retirada' : 'Bebidas'}
                               </span>
                             )}
                           </div>
                           <p className={`text-[10px] font-black uppercase tracking-widest flex items-center gap-2 ${isResolved ? 'text-emerald-400' : isPendingOrderReady ? 'text-blue-100' : 'text-white/60'}`}>
                             <Clock size={12} />
                             {new Date(req.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}
                             {isResolved ? ' · Atendido' : req.type === 'order_ready' ? ' · Retirar' : req.type === 'new_order' ? '' : req.message ? ' · ' + req.message : ''}
                           </p>
                           {location.secondary && (
                             <p className="mt-1 text-[9px] font-black uppercase tracking-[0.16em] text-white/65">
                               {location.compact}
                             </p>
                           )}
                           {isOrderActionable && (
                             <div className="mt-3">
                               <OrderItemDetails
                                 items={req.items}
                                 fallbackMessage={req.message}
                                 compact
                                 maxItems={req.type === 'new_order' ? req.items?.length : undefined}
                                 maxModifiers={req.type === 'new_order' ? Number.POSITIVE_INFINITY : undefined}
                               />
                               <div className="mt-1 flex items-center gap-1 text-[8px] font-black text-white/40 uppercase">
                                 Ver movimento completo <ChevronRight size={8} />
                               </div>
                             </div>
                           )}
                         </div>
                      </div>
                      <div className="pdv-request-controls flex items-center gap-2">
                        {!isResolved && <ElapsedTime since={req.createdAt} />}
                        {canClearResolvedRequests && isResolved && (
                          <button
                            type="button"
                            aria-label="Limpar solicitação"
                            onClick={(e) => {
                              e.stopPropagation();
                              clearServiceRequest(req.id);
                            }}
                            className="w-10 h-10 rounded-2xl flex items-center justify-center bg-white/10 text-white/70 border border-white/10 hover:bg-white hover:text-zinc-950 transition-all active:scale-90"
                            title="Limpar solicitação"
                          >
                            <X size={18} strokeWidth={4} />
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isResolved || !canResolveServiceRequests) return;
                            resolveService(req.id);
                          }}
                          disabled={!isResolved && !canResolveServiceRequests}
                          className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-2xl transition-all ${isResolved ? 'bg-emerald-500 text-white hover:scale-105' : isPendingOrderReady ? 'bg-white text-blue-700 hover:scale-110 active:scale-90' : 'bg-white text-rose-600 hover:scale-110 active:scale-90'} ${!isResolved && !canResolveServiceRequests ? 'opacity-50 cursor-not-allowed' : ''}`}
                          title={isResolved ? "Atendimento concluído" : "Dar Ciente"}
                        >
                          <Check size={24} strokeWidth={4} />
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          )}

        </div>
      </div>

      {/* SELECTED TABLE OVERLAY (Management) */}
      <ActionDialog
        isOpen={Boolean(onlinePaidTableId)}
        title="Esta mesa já foi paga pelo cliente"
        description={`Pagamento confirmado via ${getOnlinePaymentLabel(tables.find(table => table.id === onlinePaidTableId) || { payments: [] } as TableType)}. Não cobre novamente. Confira os itens e o valor recebido antes de dar baixa na mesa.`}
        confirmLabel="Sim, abrir conferência"
        cancelLabel="Agora não"
        confirmDisabled={!canCloseBill}
        onClose={() => setOnlinePaidTableId(null)}
        onConfirm={() => {
          const table = tables.find(item => item.id === onlinePaidTableId);
          if (!table || !canAccessTable(table) || !canCloseBill) return;
          if (!isOnlinePaidAwaitingConference(table, settings.serviceTax)) {
            addNotification('A conta mudou. Confira o saldo atualizado antes de dar baixa.', 'info');
            return;
          }
          setSelectedTable(table); setCurrentTableId(table.id);
          setOnlinePaidTableId(null); setOnlineConference(true); setShowCheckout(true);
        }}
      />
      <AnimatePresence>
        {selectedTable && managedTable && canAccessTable(managedTable) && (
          <motion.div 
            initial={{ x: 600 }}
            animate={{ x: 0 }}
            exit={{ x: 600 }}
            className="pdv-drawer fixed inset-y-0 right-0 w-full sm:w-[500px] bg-[#0d0d0f] border-l border-white/10 z-[300] shadow-2xl p-4 sm:p-7 lg:p-9 flex flex-col"
          >
            <div className="pdv-table-heading flex shrink-0 justify-between items-center mb-4">
              <h2 className="text-4xl sm:text-5xl font-black italic tracking-tighter">Mesa <span className="text-primary">{selectedTable.number}</span></h2>
              <TableNicknameEditor key={managedTable.id} table={managedTable} canEdit={can(currentSeller, 'updateTableStatus', permissionOverrides, userPermissionOverrides)} />
              <button type="button" aria-label="Fechar mesa" onClick={() => setSelectedTable(null)} className="p-4 glass rounded-2xl hover:text-rose-500 transition-all"><X size={24}/></button>
            </div>


            {isComandaMode && managedTable.number >= 1 && managedTable.number <= 50 && !managedTable.customerTab && (
              <div className="mb-5 shrink-0 rounded-2xl border border-primary/25 bg-primary/5 p-3">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-bold">
                  <span>Manter em modo mesa tradicional</span>
                  <input type="checkbox" role="switch" checked={managedTable.qrFlowOverride === 'mesa'}
                    onChange={event => void saveTraditionalTableMode(managedTable, event.target.checked)}
                    disabled={isSavingTableMode || !can(currentSeller, 'updateTableStatus', permissionOverrides, userPermissionOverrides)}
                    className="h-6 w-6 shrink-0 cursor-pointer accent-violet-500 disabled:opacity-40" />
                </label>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                  {isSavingTableMode ? 'Salvando…' : managedTable.qrFlowOverride === 'mesa'
                    ? 'O QR desta mesa abre a conta tradicional. A preferência continua após o fechamento.'
                    : managedTable.qrFlowOverride === 'mesa_until_close'
                      ? 'Esta conta continua tradicional até fechar. Depois, o QR volta ao modo comanda.'
                      : 'O QR desta mesa segue o modo comanda.'}
                </p>
              </div>
            )}

            {managedTable?.status === 'available' ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center px-4 sm:px-12">
                <div className="w-24 h-24 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500 mb-8 animate-pulse">
                  <PlusCircle size={48} />
                </div>
                <h3 className="text-2xl font-black italic tracking-tight mb-4">Mesa disponível</h3>
                <p className="text-zinc-500 text-sm font-medium mb-12">{isComandaMode && managedTable.number <= 50 && !managedTable.qrFlowOverride
                  ? 'Ative a chave acima para abrir uma conta tradicional nesta mesa.'
                  : 'Inicie um novo atendimento para adicionar itens e gerenciar esta mesa.'}</p>
                <button 
                  onClick={() => canOpenTable && canAddItems && openProductMenu()}
                  disabled={!canOpenTable || !canAddItems || (isComandaMode && managedTable.number <= 50 && !managedTable.qrFlowOverride)}
                  className={`w-full btn-beco py-8 text-xl font-black rounded-3xl ${
                    canOpenTable && canAddItems && !(isComandaMode && managedTable.number <= 50 && !managedTable.qrFlowOverride)
                      ? 'btn-beco-purple'
                      : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                  }`}
                >
                  ABRIR ATENDIMENTO
                </button>
              </div>
            ) : (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="pdv-lines flex-1 overflow-y-auto custom-scrollbar">
                  <h4 className="text-zinc-400">Pedidos ativos <span>{managedTable.orders.length}</span></h4>
                  {(managedTable?.orders || []).map(o => (
                    <TableOrderItemCard
                      key={o.id}
                      item={o}
                      canCancel={canCancelTableItem}
                      canRepeat={canAddItems}
                      expanded={expandedOrderItemId === o.id}
                      onView={() => setSelectedOrderItemDetails(o)}
                      onToggle={() => setExpandedOrderItemId(expandedOrderItemId === o.id ? null : o.id)}
                      onRepeat={() => setRepeatItemDialog({
                        orderId: `order_${createId()}`, lineId: createId(),
                        item: o,
                        tableId: managedTable?.id || selectedTable.id,
                        tableNumber: selectedTable.number,
                      })}
                      onCancel={(mode, modifier) => {
                        setCancelReasonCode('');
                        setCancelReasonNotes('');
                        setCancelItemDialog({ item: o, mode, modifier, tableId: managedTable?.id || selectedTable.id, tableNumber: selectedTable.number });
                      }}
                    />
                  ))}
                </div>

                <div className="pdv-settle">
                  <div className="pdv-settle-total">
                    <div>
                      <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">Total da mesa</span>
                      <p className="text-4xl sm:text-5xl font-black italic tracking-tighter text-emerald-400">
                        {formatCurrency(getOrderItemsTotal(managedTable?.orders || []))}
                      </p>
                    </div>
                    <div className="flex w-[142px] flex-col gap-2">
                      <div className="grid grid-cols-[44px_1fr] gap-2">
                        <button
                          type="button"
                          aria-label="Imprimir conta aberta"
                          onClick={() => handlePrintOpenTableReceipt(managedTable)}
                          className="glass flex h-11 items-center justify-center rounded-xl text-emerald-300 transition-all hover:bg-emerald-500/10"
                          title="Imprimir conta aberta"
                        >
                          <Printer size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => canCloseBill && setShowCheckout(true)}
                          disabled={!canCloseBill}
                          className={`glass h-11 rounded-xl border-white/10 px-2 font-black text-[8px] uppercase tracking-widest ${
                            canCloseBill
                              ? 'text-emerald-200 hover:bg-emerald-500/10'
                              : 'text-zinc-600 opacity-50 cursor-not-allowed'
                          }`}
                        >
                          CPF/CNPJ
                        </button>
                      </div>
                      <button
                        onClick={() => canCloseBill && setShowCheckout(true)}
                        disabled={!canCloseBill}
                        className={`glass h-14 rounded-2xl border-amber-500/20 px-4 font-black text-[9px] uppercase tracking-widest ${
                          canCloseBill
                            ? 'text-amber-400 hover:bg-amber-500/10'
                            : 'text-zinc-600 opacity-50 cursor-not-allowed'
                        }`}
                      >
                        Solicitar conta
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <button 
                      onClick={() => canAddItems && openProductMenu()}
                      disabled={!canAddItems}
                      className={`btn-beco py-6 rounded-2xl font-black text-sm ${
                        canAddItems
                          ? 'bg-zinc-800 hover:bg-zinc-700'
                          : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                      }`}
                    >
                      <Plus size={18}/> Adicionar itens
                    </button>
                    {getOrderItemsTotal(managedTable?.orders || []) > 0 && (
                      <button
                        onClick={() => canCloseBill && setShowCheckout(true)}
                        disabled={!canCloseBill}
                        className={`btn-beco py-6 rounded-2xl font-black text-sm ${
                          canCloseBill
                            ? 'btn-beco-purple'
                            : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                        }`}
                      >
                        <ReceiptText size={18}/> Finalizar conta
                      </button>
                    )}
                    {isSuperAdmin && (managedTable.orders.length > 0 || managedTable.customerTab || managedTable.payments?.length) ? (
                      <CancelTableButton table={managedTable} onCancelled={() => setSelectedTable(null)} />
                    ) : isSuperAdmin && (
                      <button
                        type="button"
                        onClick={async () => {
                          const confirmed = window.confirm(`Liberar a Mesa ${managedTable.number}? O sistema só permitirá se não houver pedidos, pagamentos ou comandas pendentes.`);
                          if (!confirmed) return;
                          try {
                            await OpsApi.clearTable(managedTable.id, true);
                            await syncData({ includeCatalog: false });
                            addNotification('Mesa vazia liberada.', 'info');
                            setSelectedTable(null);
                          } catch (error) {
                            addNotification(error instanceof Error ? error.message : 'Não foi possível limpar a mesa.', 'error');
                          }
                        }}
                        className="btn-beco py-6 rounded-2xl font-black text-sm bg-rose-500/20 text-rose-400 hover:bg-rose-500/30 sm:col-span-2"
                      >
                        LIBERAR MESA VAZIA
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* The backdrop also absorbs rapid clicks while the busy catalog is inert. */}
      {showProductMenu && selectedTable && managedTable && canAccessTable(managedTable) && (
        <div aria-hidden="true" className="fixed inset-0 z-[499] bg-black/60" />
      )}
      {/* PRODUCT SELECTION OVERLAY */}
      <AnimatePresence>
        {showProductMenu && selectedTable && managedTable && canAccessTable(managedTable) && (
          <motion.div 
            initial={{ opacity: 0, scale: 1.1 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.1 }}
            aria-busy={isSendingOrder} inert={isSendingOrder || undefined} className="pdv-catalog !fixed inset-0 z-[500] glass-card m-0 sm:m-6 xl:m-12 bg-transparent/95 border-white/10 flex flex-col overflow-hidden p-4 sm:p-8 xl:p-12"
          >
            <TableProductSearchHeader
              tableNumber={selectedTable.number}
              query={productSearch}
              onQueryChange={setProductSearch}
              onClose={() => setShowProductMenu(false)}
            />

            <div className="pdv-products flex-1 flex flex-col lg:flex-row gap-4 lg:gap-8 overflow-hidden min-h-0">
               {/* CATEGORIES */}
               <div className="w-full lg:w-64 flex lg:flex-col gap-3 overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto pb-2 lg:pb-0 lg:pr-2 custom-scrollbar shrink-0">
                  {pdvCategories.map(cat => (
                    <button 
                      key={cat.id}
                      onClick={() => { setActiveCategory(cat.id); setProductSearch(''); }}
                      className={`px-5 py-4 lg:p-6 rounded-3xl font-black text-left uppercase text-xs tracking-widest transition-all whitespace-nowrap lg:whitespace-normal ${
                        activeCategory === cat.id 
                          ? 'bg-primary text-white shadow-2xl shadow-primary/20 border border-primary' 
                          : 'bg-[#121214] border border-white/10 text-zinc-400 hover:text-white hover:bg-[#1a1a1e]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
               </div>

               <div className="min-w-0 flex-1 overflow-y-auto lg:pr-4 custom-scrollbar min-h-0">
                  {productSearch.trim() && (
                    <p className="mb-3 text-xs font-bold text-zinc-400">{visiblePdvProducts.length} resultado(s) em todas as categorias</p>
                  )}
                  {visiblePdvProducts.length === 0 && (
                    <p className="rounded-2xl border border-white/10 bg-[#121214] p-6 text-sm font-bold text-zinc-400">Nenhum produto encontrado.</p>
                  )}
                  <div className="mx-auto grid min-w-0 w-full grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                    {visiblePdvProducts.map(product => (
                      <motion.button
                        key={product.id}
                        onClick={() => {
                          if (!canAddOrderItem) return;
                          if (product.modifierGroups?.length) {
                            setSelectedProduct(product);
                            return;
                          }

                          addToCart(product, 1, []);
                          addAuditLog({
                            action: 'item_added',
                            details: { product_name: product.name, price: product.price },
                            table_number: selectedTable.number.toString(),
                            origin: 'pdv'
                          });
                        }}
                        disabled={!canAddOrderItem}
                        className={`pdv-product min-w-0 w-full bg-[#121214] border border-white/10 rounded-3xl p-3 sm:p-4 flex items-center gap-3 group relative overflow-hidden text-left transition-all shadow-lg ${
                          canAddOrderItem
                            ? 'hover:bg-[#1a1a1e]'
                            : 'opacity-40 grayscale cursor-not-allowed'
                        }`}
                      >
                         <div className="relative order-2 h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 sm:h-24 sm:w-24">
                           <img
                             data-product-image={/suco/i.test(product.name) ? 'juice' : undefined} src={getImageSrc(product.image)}
                             alt={product.name}
                             onError={applyImageFallback}
                             className="h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
                           />
                           <span className="absolute bottom-1.5 right-1.5 flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-black shadow-lg shadow-black/30">
                             {product.modifierGroups?.length ? <Sparkles size={17} /> : <Plus size={18} strokeWidth={3} />}
                           </span>
                         </div>
                         <div className="flex min-w-0 flex-1 flex-col self-stretch py-0.5">
                           <h4 className="line-clamp-2 break-words text-base font-bold italic leading-tight tracking-tight text-white sm:text-lg">{product.name}</h4>
                           <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                             <span className="text-[9px] font-black uppercase text-zinc-500 tracking-widest">
                               {pdvCategories.find(category => category.id === getPdvProductCategoryId(product, pdvCategoriesById))?.label}
                             </span>
                             <span className={`text-[9px] font-black uppercase tracking-widest ${
                               product.modifierGroups?.length ? 'text-primary' : 'text-zinc-600'
                             }`}>
                               {getModifierGroupsLabel(product)}
                             </span>
                           </div>
                           <span className="pt-2 text-base font-black italic tracking-tighter text-emerald-400 whitespace-nowrap sm:text-lg">{formatCurrency(product.price)}</span>
                         </div>
                      </motion.button>
                    ))}
                  </div>
               </div>
            </div>

            {cart.length > 0 && (
              <div className="pdv-review mt-4 sm:mt-6 rounded-[2rem] border border-white/10 bg-black/35 overflow-hidden shrink-0">
                <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-white/10">
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.28em] text-primary">Pedido antes de enviar</p>
                    <p className="text-[11px] font-bold text-zinc-500">Toque em +, - ou lixeira para corrigir sem refazer o lançamento.</p>
                  </div>
                  <span className="text-xs font-black uppercase tracking-widest text-zinc-400 whitespace-nowrap">
                    {cart.reduce((acc, item) => acc + item.quantity, 0)} un.
                  </span>
                </div>

                <div className="max-h-40 sm:max-h-48 overflow-y-auto custom-scrollbar divide-y divide-white/5">
                  {cart.map((item) => (
                    <div key={item.id} className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 sm:px-6 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm sm:text-base font-black italic tracking-tight text-white truncate">{item.name}</p>
                        {item.selectedModifiers?.length > 0 && (
                          <p className="text-[10px] font-bold uppercase tracking-widest text-primary truncate">
                            {item.selectedModifiers.map(modifier => modifier.name).join(', ')}
                          </p>
                        )}
                        {item.notes && (
                          <p className="text-[10px] font-bold text-zinc-500 truncate">{item.notes}</p>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className="flex items-center rounded-2xl border border-white/10 bg-[#121214] p-1">
                          <button
                            type="button"
                            onClick={() => updateCartItemQuantity(item.id, item.quantity - 1)}
                            className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-300 hover:bg-white/10 hover:text-white transition-colors"
                            aria-label={`Diminuir ${item.name}`}
                          >
                            <Minus size={16} />
                          </button>
                          <span className="w-10 text-center text-sm font-black text-white">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateCartItemQuantity(item.id, item.quantity + 1)}
                            className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-300 hover:bg-white/10 hover:text-white transition-colors"
                            aria-label={`Aumentar ${item.name}`}
                          >
                            <Plus size={16} />
                          </button>
                        </div>

                        <span className="w-24 text-right text-sm sm:text-base font-black italic text-emerald-400">
                          {formatCurrency(getOrderItemTotal(item))}
                        </span>

                        <button
                          type="button"
                          onClick={() => removeFromCart(item.id)}
                          className="w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-300 hover:bg-rose-500 hover:text-white transition-colors flex items-center justify-center"
                          aria-label={`Remover ${item.name}`}
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <TableDispatchFooter
              cart={cart}
              kitchen={sendToKitchenStation}
              bar={sendToBarStation}
              onKitchenChange={setSendToKitchenStation}
              onBarChange={setSendToBarStation}
              isSending={isSendingOrder}
              canSend={canSendOrderToProduction}
              onCancel={() => setShowProductMenu(false)}
              onConfirm={async () => {
                if (!cart.length || isSendingOrder) return;
                setIsSendingOrder(true);
                try {
                  await sendToKitchen(selectedTable.id, 'pdv', currentSeller?.id || 'sistema', undefined, {
                    kitchen: sendToKitchenStation, bar: sendToBarStation,
                  });
                  if (!useStore.getState().currentSeller) return;
                  addAuditLog({
                    action: 'item_added',
                    details: { items_count: cart.length, send_to_kitchen: sendToKitchenStation, send_to_bar: sendToBarStation },
                    table_number: selectedTable.number.toString(),
                    origin: 'pdv',
                  });
                  setShowProductMenu(false);
                } catch (error) {
                  console.error('Erro ao registrar pedido da mesa:', error);
                  // sendToKitchen already displays the error. Keep the cart open for a safe retry.
                } finally {
                  setIsSendingOrder(false);
                }
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showCounterSale && (
          <CounterSaleModal
            onClose={() => setShowCounterSale(false)}
            canAddOrderItem={canAddOrderItem}
            canSellUnavailableProduct={canSellUnavailableProduct}
            canChangeItemQuantity={can(currentSeller, 'changeItemQuantity', permissionOverrides, userPermissionOverrides)}
            canEditItemNotes={can(currentSeller, 'editItemNotes', permissionOverrides, userPermissionOverrides)}
            canLaunchPayment={canLaunchPayment}
            canChangePaymentMethod={can(currentSeller, 'changePaymentMethod', permissionOverrides, userPermissionOverrides)}
            canSplitPayment={can(currentSeller, 'splitPayment', permissionOverrides, userPermissionOverrides)}
            canCloseBill={canCloseBill}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showSalesBreakdown && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-xl flex items-center justify-center p-3 sm:p-6"
          >
            <motion.div
              initial={{ scale: 0.96, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.96, y: 20 }}
              className="glass-card w-full max-w-3xl border-emerald-400/20 p-5 sm:p-8 shadow-2xl shadow-black/40"
            >
              <div className="flex items-start justify-between gap-6 mb-7">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.24em] text-emerald-300 mb-2">Vendas de hoje</p>
                  <h3 className="text-3xl sm:text-4xl font-black tracking-tight">Resumo por pagamento</h3>
                  <p className="mt-2 text-xs sm:text-sm font-bold text-zinc-500">
                    {todayBills.length} mesa(s) fechada(s) hoje, separadas por forma lançada no PDV.
                  </p>
                </div>
                <button type="button" aria-label="Fechar resumo de vendas" onClick={() => setShowSalesBreakdown(false)} className="glass p-3 rounded-2xl text-zinc-400 hover:text-white">
                  <X size={22} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                {salesBreakdownItems.map((item) => {
                  const data = salesBreakdown[item.method];
                  const percent = totalTodayByPayments > 0 ? (data.total / totalTodayByPayments) * 100 : 0;
                  return (
                    <div key={item.method} className={`rounded-3xl border ${item.border} ${item.bg} p-5`}>
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-zinc-500">{item.label}</p>
                          <p className={`mt-2 text-2xl sm:text-3xl font-black ${item.tone}`}>{formatCurrency(data.total)}</p>
                        </div>
                        <div className="rounded-2xl bg-black/25 border border-white/10 px-3 py-2 text-right">
                          <p className="text-[9px] font-black uppercase tracking-widest text-zinc-500">Lanç.</p>
                          <p className="text-lg font-black text-white">{data.count}</p>
                        </div>
                      </div>
                      <div className="mt-5 h-2 rounded-full bg-white/10 overflow-hidden">
                        <div className={`h-full rounded-full ${item.method === 'cash' ? 'bg-emerald-300' : item.method === 'pix' ? 'bg-amber-300' : item.method === 'debit' ? 'bg-sky-300' : 'bg-violet-300'}`} style={{ width: `${Math.min(percent, 100)}%` }} />
                      </div>
                      <p className="mt-2 text-[10px] font-black uppercase tracking-widest text-zinc-600">
                        {percent.toFixed(1)}% dos pagamentos lançados
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 rounded-3xl border border-white/10 bg-white/[0.04] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.22em] text-zinc-500">Total fechado</p>
                  <p className="text-2xl font-black text-white">{formatCurrency(totalToday)}</p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[10px] font-black uppercase tracking-[0.22em] text-zinc-500">Total lançado por pagamento</p>
                  <p className="text-2xl font-black text-emerald-300">{formatCurrency(totalTodayByPayments)}</p>
                </div>
              </div>

              {Math.abs(totalToday - totalTodayByPayments) > 0.01 && (
                <div className="mt-4 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-5 py-4 text-xs font-black uppercase tracking-widest text-amber-200">
                  Atenção: total fechado e total por pagamentos têm diferença de {formatCurrency(totalToday - totalTodayByPayments)}.
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CHECKOUT MODAL */}
      <AnimatePresence>
        {selectedProduct && (
          <ProductModal
            product={selectedProduct}
            onClose={() => setSelectedProduct(null)}
            canChangeItemQuantity={can(currentSeller, 'changeItemQuantity', permissionOverrides, userPermissionOverrides)}
            canEditItemNotes={can(currentSeller, 'editItemNotes', permissionOverrides, userPermissionOverrides)}
          />
        )}
      </AnimatePresence>

      <CashRegisterDialog
        mode={cashDialog}
        cashState={cashState}
        cashValue={cashValue}
        setCashValue={setCashValue}
        cashCount={cashCount}
        setCashCount={setCashCount}
        confirmationPin={cashConfirmationPin}
        setConfirmationPin={setCashConfirmationPin}
        notes={cashNotes}
        setNotes={setCashNotes}
        error={cashError}
        submitting={isCashSubmitting}
        onClose={() => setCashDialog(null)}
        onSubmit={() => void submitCashDialog()}
      />

      <AnimatePresence>
        {showQrModeTransitionDialog && (
          <ActionDialog
            isOpen
            title="Ativar modo comanda?"
            description={`${physicalTablesPendingTransition.length} mesa(s) continuarão funcionando normalmente até o fechamento: ${physicalTablesPendingTransition.join(', ')}. Os demais QRs passarão a abrir comandas.`}
            cancelLabel="Manter modo mesa"
            confirmLabel="Ativar modo comanda"
            confirmDisabled={isSwitchingQrMode}
            onClose={() => setShowQrModeTransitionDialog(false)}
            onConfirm={async () => {
              await continueQrModeSwitch();
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showQrModePinDialog && (
          <ActionDialog
            isOpen
            title=""
            confirmLabel="Confirmar"
            input={{
              label: 'PIN',
              placeholder: '****',
              type: 'password',
              inputMode: 'numeric',
            }}
            confirmDisabled={isSwitchingQrMode}
            onClose={() => setShowQrModePinDialog(false)}
            onConfirm={async (value) => {
              await submitQrModeSwitch(value);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {repeatItemDialog && (
          <ActionDialog
            isOpen
            title="Adicionar o mesmo item?"
            description={`Uma nova unidade será lançada agora na Mesa ${repeatItemDialog.tableNumber}, mantendo as mesmas opções e observações.`}
            cancelLabel="Voltar"
            confirmLabel="Adicionar 1 igual"
            onClose={() => setRepeatItemDialog(null)}
            onConfirm={async () => {
              const source = repeatItemDialog.item;
              const { orderId, lineId } = repeatItemDialog;
              const repeatedItem: OrderItem = {
                ...source,
                id: lineId,
                orderId,
                quantity: 1,
                selectedModifiers: (source.selectedModifiers || []).map(modifier => ({ ...modifier })),
                orderedAt: new Date(),
                status: 'pending',
              };

              try {
                const reply = await OperationalApi.sendToKitchen({
                  orderId,
                  tableId: repeatItemDialog.tableId,
                  total: getOrderItemTotal(repeatedItem),
                  origin: 'pdv',
                  sellerId: currentSeller?.id || null,
                  clientRequestId: orderId,
                  items: [repeatedItem],
                  dispatchTargets: { kitchen: true, bar: true },
                });
                await syncData({ includeCatalog: false });
                if (reply.duplicate) {
                  addNotification('Repetição já registrada. Confira a mesa.', 'info');
                  return;
                }
                await addAuditLog({
                  action: 'item_repeated',
                  details: { source_item_id: source.id, product_id: source.productId, quantity: 1 },
                  table_number: String(repeatItemDialog.tableNumber),
                  origin: 'pdv',
                });
                addNotification(`1x ${source.name} adicionado novamente.`, 'order', repeatItemDialog.tableId);
              } catch (error) {
                const message = (error as { status?: number })?.status && error instanceof Error
                  ? error.message
                  : 'Sem confirmação. Confira a mesa ou tente novamente nesta janela.';
                addNotification(message, 'error');
                throw error;
              }
            }}
          >
            <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-base font-black text-white">1x {repeatItemDialog.item.name}</p>
                  {(repeatItemDialog.item.selectedModifiers || []).length > 0 && (
                    <p className="mt-1 text-xs font-bold text-violet-200">
                      {(repeatItemDialog.item.selectedModifiers || []).map(modifier => `+ ${modifier.name}`).join(' · ')}
                    </p>
                  )}
                  {repeatItemDialog.item.notes && <p className="mt-2 text-xs font-bold text-amber-100">{repeatItemDialog.item.notes}</p>}
                </div>
                <p className="shrink-0 text-sm font-black text-emerald-300">{formatCurrency(getOrderItemTotal({ ...repeatItemDialog.item, quantity: 1 }))}</p>
              </div>
            </div>
          </ActionDialog>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedOrderItemDetails && selectedTable && (
          <TableOrderDetailsDialog
            item={selectedOrderItemDetails}
            tableNumber={selectedTable.number}
            onClose={() => setSelectedOrderItemDetails(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {cancelItemDialog && (
          <ActionDialog
            isOpen
            tone="danger"
            title={cancelItemDialog.mode === 'product' ? 'Cancelar só o item?' : cancelItemDialog.mode === 'modifier' ? 'Remover só o adicional?' : cancelItemDialog.item.selectedModifiers?.length ? 'Cancelar item e adicionais?' : 'Cancelar item?'}
            description={cancelItemDialog.mode === 'product'
              ? `Cancelar ${cancelItemDialog.item.quantity}x ${cancelItemDialog.item.name} e manter ${cancelItemDialog.modifier?.name} como item próprio na Mesa ${cancelItemDialog.tableNumber}, pelo preço original.`
              : cancelItemDialog.mode === 'modifier'
              ? `Remover ${cancelItemDialog.item.quantity}x +${cancelItemDialog.modifier.name} de ${cancelItemDialog.item.name} na Mesa ${cancelItemDialog.tableNumber}. O prato permanece e o total será recalculado.`
              : `Mesa ${cancelItemDialog.tableNumber} · ${cancelItemDialog.item.quantity}× ${cancelItemDialog.item.name}${cancelItemDialog.item.selectedModifiers?.length ? " e adicionais" : ""} · ${formatCurrency(getOrderItemTotal(cancelItemDialog.item))}`}
            cancelLabel="Voltar"
            confirmLabel={cancelItemDialog.mode === 'product' ? 'Manter adicional' : cancelItemDialog.mode === 'modifier' ? 'Remover adicional' : 'Confirmar cancelamento'}
            confirmDisabled={!cancelReasonCode || (!canOmitCancellationNotes(currentSeller) && cancelReasonNotes.trim().length < 3)}
            onClose={() => {
              setCancelItemDialog(null);
              setCancelReasonCode('');
              setCancelReasonNotes('');
            }}
            onConfirm={async () => {
              const reason = CANCEL_REASONS.find(item => item.code === cancelReasonCode);
              if (cancelItemDialog.mode === 'product' && cancelItemDialog.modifier) {
                await removeOrderItemProduct(cancelItemDialog.item.id, cancelItemDialog.modifier.id, {
                  tableId: cancelItemDialog.tableId, tableNumber: cancelItemDialog.tableNumber,
                  reasonCode: reason?.code, reasonLabel: reason?.label, reasonNotes: cancelReasonNotes.trim(),
                });
                setExpandedOrderItemId(null);
                return;
              }
              if (cancelItemDialog.mode === 'modifier' && cancelItemDialog.modifier) {
                await removeOrderItemModifier(cancelItemDialog.item.id, cancelItemDialog.modifier.id, {
                  tableId: cancelItemDialog.tableId,
                  tableNumber: cancelItemDialog.tableNumber,
                  reasonCode: reason?.code,
                  reasonLabel: reason?.label,
                  reasonNotes: cancelReasonNotes.trim(),
                });
                setExpandedOrderItemId(null);
                return;
              }
              await removeOrderItem(cancelItemDialog.item.id, {
                tableId: cancelItemDialog.tableId,
                tableNumber: cancelItemDialog.tableNumber,
                itemName: cancelItemDialog.item.name,
                quantity: cancelItemDialog.item.quantity,
                sellerName: currentSeller?.name,
                sellerPermission: currentSeller?.permission,
                reasonCode: reason?.code,
                reasonLabel: reason?.label,
                reasonNotes: cancelReasonNotes.trim()
              });
              try {
                await addAuditLog({
                  action: 'item_cancelled',
                  details: {
                    product_name: cancelItemDialog.item.name,
                    quantity: cancelItemDialog.item.quantity,
                    reason_code: reason?.code,
                    reason_label: reason?.label,
                    reason_notes: cancelReasonNotes.trim(),
                  },
                  table_number: cancelItemDialog.tableNumber.toString(),
                  origin: 'pdv'
                });
              } catch (error) {
                console.warn('Item removido, mas auditoria falhou:', error);
              }
              setExpandedOrderItemId(null);
            }}
          >
            <CancellationReasonPicker code={cancelReasonCode} notes={cancelReasonNotes}
              onCode={setCancelReasonCode} onNotes={setCancelReasonNotes} notesRequired={!canOmitCancellationNotes(currentSeller)} />
          </ActionDialog>
        )}
      </AnimatePresence>

      <>
        {showCheckout && selectedTable && managedTable && canAccessTable(managedTable) && (
          <CheckoutModal 
            key={`${managedTable.id}:${managedTable.qrSessionRevision || 1}:${currentSeller?.id || ''}`}
            table={managedTable || selectedTable} 
            onlineConference={onlineConference}
            onClose={() => {
              setShowCheckout(false);
              setOnlineConference(false);
              setSelectedTable(null);
            }} 
          />
        )}
      </>

      {/* MODAL DE DETALHES DA SOLICITAÇÃO */}
      <AnimatePresence>
        {selectedRequestForDetails && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[1000] bg-black/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-8"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }}
              className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] bg-[#111115] rounded-[2rem] sm:rounded-[3rem] border border-white/10 shadow-2xl overflow-hidden flex flex-col"
            >
              <div className={`p-5 sm:p-10 border-b border-white/5 flex justify-between items-center ${
                selectedRequestForDetails.status === 'resolved'
                  ? 'bg-emerald-600'
                  : selectedRequestForDetails.type === 'new_order'
                    ? 'bg-indigo-600'
                    : 'bg-rose-600'
              }`}>
                <div>
                  <h2 className="text-3xl sm:text-4xl font-black italic tracking-tighter text-white">
                    {getOrderLocation(selectedRequestForDetails).primary}
                  </h2>
                  {getOrderLocation(selectedRequestForDetails).secondary && (
                    <p className="mt-1 text-xs font-black uppercase tracking-[0.18em] text-white/70">
                      {getOrderLocation(selectedRequestForDetails).secondary}
                    </p>
                  )}
                  <p className="text-white/80 font-black uppercase tracking-widest text-[10px] mt-1 flex items-center gap-2">
                    <Clock size={12} /> {new Date(selectedRequestForDetails.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} • {selectedRequestForDetails.status === 'resolved' ? 'Atendimento concluído' : 'Aguardando atendimento'}
                  </p>
                </div>
                <button type="button" aria-label="Fechar solicitação" onClick={() => setSelectedRequestForDetails(null)} className="p-4 bg-white/20 rounded-full text-white hover:bg-white/30 transition-all">
                  <X size={28} />
                </button>
              </div>

              <div className="p-5 sm:p-10 overflow-y-auto custom-scrollbar">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                  <div className="bg-white/5 rounded-3xl p-5 border border-white/5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-2">Movimento</p>
                    <p className="text-xl font-black text-white uppercase">
                      {selectedRequestForDetails.type === 'waiter' ? 'Chamar Garçom' :
                       selectedRequestForDetails.type === 'bill' ? 'Pedido de Conta' :
                       selectedRequestForDetails.type === 'glass' ? 'Copo Extra' :
                       selectedRequestForDetails.type === 'cutlery' ? 'Pedir Talher' :
                       selectedRequestForDetails.type === 'order_ready' ? 'Pedido Pronto' :
                       selectedRequestForDetails.type === 'new_order' ? 'Novo Pedido' :
                       selectedRequestForDetails.type}
                    </p>
                  </div>
                  <div className="bg-white/5 rounded-3xl p-5 border border-white/5">
                    <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-2">Status</p>
                    <p className={`text-xl font-black uppercase ${selectedRequestForDetails.status === 'resolved' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {selectedRequestForDetails.status === 'resolved' ? 'Atendido' : 'Pendente'}
                    </p>
                  </div>
                </div>

                <div className="border-t border-white/10 pt-6">
                   <h3 className="text-xs font-black uppercase tracking-widest text-zinc-500 mb-5">
                     {selectedRequestForDetails.type === 'new_order'
                       ? 'Itens do pedido'
                       : selectedRequestForDetails.type === 'order_ready'
                         ? 'Itens prontos para entrega'
                         : 'Mensagem da solicitação'}
                   </h3>
                   {selectedRequestForDetails.type === 'new_order' || selectedRequestForDetails.type === 'order_ready' ? (
                     <OrderItemDetails
                       items={selectedRequestForDetails.items}
                       fallbackMessage={selectedRequestForDetails.message}
                     />
                   ) : (
                     <p className="text-xl sm:text-3xl font-black text-white leading-relaxed">
                       {selectedRequestForDetails.message || 'Sem observação adicional.'}
                     </p>
                   )}
                </div>

                <div className="grid grid-cols-1 gap-4 mt-10">
                  <button 
                    onClick={() => {
                      if (selectedRequestForDetails.status === 'resolved') {
                        setSelectedRequestForDetails(null);
                        return;
                      }
                      if (!canResolveServiceRequests) return;
                      resolveService(selectedRequestForDetails.id);
                      setSelectedRequestForDetails(null);
                    }}
                    disabled={selectedRequestForDetails.status !== 'resolved' && !canResolveServiceRequests}
                    className={`w-full py-5 sm:py-8 text-white rounded-[2rem] text-lg sm:text-2xl font-black uppercase tracking-widest shadow-xl active:scale-95 transition-all flex items-center justify-center gap-4 ${
                      selectedRequestForDetails.status === 'resolved'
                        ? 'bg-rose-500 shadow-rose-500/20'
                        : canResolveServiceRequests
                          ? 'bg-emerald-500 shadow-emerald-500/20'
                          : 'bg-zinc-700 text-zinc-400 cursor-not-allowed'
                    }`}
                  >
                    <Check size={32} strokeWidth={4} /> {selectedRequestForDetails.status === 'resolved' ? 'Atendimento Concluído' : 'Dar Ciente'}
                  </button>
                  {canClearResolvedRequests && selectedRequestForDetails.status === 'resolved' && (
                    <button
                      onClick={() => {
                        clearServiceRequest(selectedRequestForDetails.id);
                        setSelectedRequestForDetails(null);
                      }}
                      className="w-full py-6 text-white/80 rounded-[2rem] text-xl font-black uppercase tracking-widest border border-white/10 bg-white/5 hover:bg-white hover:text-zinc-950 active:scale-95 transition-all flex items-center justify-center gap-4"
                    >
                      <X size={28} strokeWidth={4} /> Limpar Solicitação
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <ReceiptPrintModal
        data={receiptPreview}
        onClose={() => setReceiptPreview(null)}
      />
    </div>
  );
}
