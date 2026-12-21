import React, { useState, useEffect, useMemo, useRef } from 'react';
import { VisitItem, ClosingRecord, ShopSettings, SalonUser, GiftCardPurchaseItem } from './types';
import { salonApi } from './api/salonApi';
import { StaffLoginModal } from './components/StaffLoginModal';
import { calculateSalesTotals } from './reporting';
import { motion, useReducedMotion } from 'motion/react';
import {
  TrendingUp,
  MapPin,
  Clock,
  Check,
  AlertCircle,
  Lock,
  LogOut,
  Download,
  Copy,
  Receipt,
  Star,
  ShieldCheck,
  ArrowRight,
  Sparkles,
  BarChart3,
  Calendar,
  Printer,
  RefreshCw,
  Users,
  Trash2,
  Settings as SettingsIcon
} from 'lucide-react';

const CARD_FEE = 1;

function dayStr(d?: Date): string {
  d = d || new Date();
  const m = d.getMonth() + 1;
  const x = d.getDate();
  return `${d.getFullYear()}-${m < 10 ? '0' : ''}${m}-${x < 10 ? '0' : ''}${x}`;
}

function addDays(s: string, n: number): string {
  const d = new Date(s + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return dayStr(d);
}

function addMonths(s: string, n: number): string {
  const [year, month, day] = s.split('-').map(Number);
  const targetMonth = month - 1 + n;
  const targetYear = year + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  const targetDay = Math.min(day, new Date(targetYear, normalizedMonth + 1, 0).getDate());
  return dayStr(new Date(targetYear, normalizedMonth, targetDay));
}

function longDay(s: string): string {
  const d = new Date(s + 'T00:00:00');
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function waitMin(ts: number): number {
  return Math.max(0, Math.round((Date.now() - ts) / 60000));
}

function clock(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatUsPhone(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 10);
  if (digits.length <= 3) return digits ? `(${digits}` : '';
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

function getPreferredLocation(): number | null {
  try {
    const saved = window.localStorage.getItem('pbl-default-location');
    return saved === '0' || saved === '1' ? Number(saved) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const prefersReducedMotion = useReducedMotion();
  const [loc, setLoc] = useState<number>(() => getPreferredLocation() ?? 0); // 0 = Battle Creek, 1 = Jackson
  const [saveDefaultLocation, setSaveDefaultLocation] = useState(() => getPreferredLocation() !== null);
  const [tab, setTab] = useState<'checkin' | 'queue' | 'analytics' | 'report' | 'owner' | 'settings'>('checkin');
  const [currentUser, setCurrentUser] = useState<SalonUser | null>(null);

  // Modals & Toasts
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimeoutRef = useRef<any>(null);

  // MongoDB status
  const [mongoStatus, setMongoStatus] = useState<string>('connecting');
  const [mongoReadyState, setMongoReadyState] = useState<number>(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Settings
  const [settings, setSettings] = useState<ShopSettings>({
    locations: ['Battle Creek', 'Jackson'],
    currency: '$',
    staff: ['Sarah Jenkins', 'Emily Davis', 'Maya Lin'],
    services: [
      { n: 'Eyebrows', p: 14 },
      { n: 'Upper lip', p: 7 },
      { n: 'Chin', p: 7 },
      { n: 'Forehead', p: 7 },
      { n: 'Sideburns', p: 7 },
      { n: 'Full face', p: 40 },
      { n: 'Full face no eyebrows', p: 28 },
      { n: 'Cheeks', p: 10 }
     
    ]
  });
  const [pricingLocked, setPricingLocked] = useState(true);

  // Data states
  const today = useMemo(() => dayStr(), []);
  const [visits, setVisits] = useState<VisitItem[]>([]);
  const [weekVisits, setWeekVisits] = useState<VisitItem[]>([]);
  const [monthVisits, setMonthVisits] = useState<VisitItem[]>([]);
  const [analyticsVisits, setAnalyticsVisits] = useState<VisitItem[]>([]);
  const [analyticsPeriod, setAnalyticsPeriod] = useState<'today' | 'last7' | 'month' | 'last30' | 'custom'>('today');
  const [analyticsLocation, setAnalyticsLocation] = useState<'all' | '0' | '1'>('all');
  const [customFrom, setCustomFrom] = useState(`${today.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState(today);
  const [closings, setClosings] = useState<ClosingRecord[]>([]);

  // Check-in Form state
  const [ciName, setCiName] = useState<string>('');
  const [ciPhone, setCiPhone] = useState<string>('');
  const [ciTransactionType, setCiTransactionType] = useState<'service' | 'gift-card'>('service');
  const [ciGiftRecipientName, setCiGiftRecipientName] = useState<string>('');
  const [ciSel, setCiSel] = useState<Record<string, boolean>>({});
  const [ciNote, setCiNote] = useState<string>('');
  const [isCheckingIn, setIsCheckingIn] = useState<boolean>(false);

  // Queue Billing Drawer state
  const [openVisitId, setOpenVisitId] = useState<string | null>(null);
  const [updatingVisitId, setUpdatingVisitId] = useState<string | null>(null);
  const [cancelingVisitId, setCancelingVisitId] = useState<string | null>(null);
  const [cancellationReason, setCancellationReason] = useState('');
  const [drafts, setDrafts] = useState<Record<string, {
    pay: 'cash' | 'card';
    tip: number | '';
    giftCardCode: string;
    giftCardBalance: number | null;
  }>>({});
  const [giftCardPurchases, setGiftCardPurchases] = useState<GiftCardPurchaseItem[]>([]);
  const [redeemableGiftCards, setRedeemableGiftCards] = useState<GiftCardPurchaseItem[]>([]);
  const [overviewGiftCardPurchases, setOverviewGiftCardPurchases] = useState<GiftCardPurchaseItem[]>([]);
  const [reportGiftCardPurchases, setReportGiftCardPurchases] = useState<GiftCardPurchaseItem[]>([]);
  const [analyticsGiftCardPurchases, setAnalyticsGiftCardPurchases] = useState<GiftCardPurchaseItem[]>([]);
  const [giftCardPaymentMethods, setGiftCardPaymentMethods] = useState<Record<string, '' | 'cash' | 'card'>>({});
  const [activatingGiftCardId, setActivatingGiftCardId] = useState<string | null>(null);
  const [validatingGiftCardId, setValidatingGiftCardId] = useState<string | null>(null);
  const [serviceAddOpenVisitId, setServiceAddOpenVisitId] = useState<string | null>(null);
  const [serviceAddDrafts, setServiceAddDrafts] = useState<Record<string, string[]>>({});

  // Closing Report state
  const [reportFrom, setReportFrom] = useState<string>(today);
  const [reportDate, setReportDate] = useState<string>(today);
  const [reportLocs, setReportLocs] = useState<number[]>([0]);
  const [reportVisitsForDate, setReportVisitsForDate] = useState<VisitItem[]>([]);
  const [reportSearch, setReportSearch] = useState('');
  const [countedDrawer, setCountedDrawer] = useState<string>('');
  const [isClosingDay, setIsClosingDay] = useState<boolean>(false);
  const [confirmReopen, setConfirmReopen] = useState<boolean>(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteModalStep, setDeleteModalStep] = useState<'range' | 'confirm'>('range');
  const [deleteRangeFrom, setDeleteRangeFrom] = useState<string>(today);
  const [deleteRangeTo, setDeleteRangeTo] = useState<string>(today);
  const [deleteRangeLocations, setDeleteRangeLocations] = useState<number[]>([0]);
  const [deletePreviewVisits, setDeletePreviewVisits] = useState<VisitItem[]>([]);
  const [isPreparingDeletion, setIsPreparingDeletion] = useState(false);
  const [isDeletingRange, setIsDeletingRange] = useState(false);

  // Settings edit state
  const [staffText, setStaffText] = useState<string>('');
  const staffTextDirtyRef = useRef(false);
  const [isSavingStaff, setIsSavingStaff] = useState(false);
  const [serviceNameDraft, setServiceNameDraft] = useState('');
  const [servicePriceDraft, setServicePriceDraft] = useState('');
  const [servicePriceDrafts, setServicePriceDrafts] = useState<Record<string, string>>({});
  const [servicePriceLocation, setServicePriceLocation] = useState(0);
  const [deletingServiceName, setDeletingServiceName] = useState<string | null>(null);

  useEffect(() => {
    if (pricingLocked) {
      setServicePriceDrafts({});
      setDeletingServiceName(null);
    }
  }, [pricingLocked]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => setToastMsg(null), 3200);
  };

  const handleLogout = async () => {
    try {
      await salonApi.logout();
      setCurrentUser(null);
      setTab('checkin');
      setOpenVisitId(null);
      setVisits([]);
      setWeekVisits([]);
      setMonthVisits([]);
      setAnalyticsVisits([]);
      setOverviewGiftCardPurchases([]);
      setRedeemableGiftCards([]);
      setAnalyticsGiftCardPurchases([]);
      setReportGiftCardPurchases([]);
    } catch (err) {
      console.error('[App] Sign out failed', err);
      showToast('Could not sign out. Please try again.');
    }
  };

  const money = (n: number | string | undefined): string => {
    const val = Math.round((Number(n) || 0) * 100) / 100;
    return settings.currency + val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const visitCardFee = (visit: VisitItem): number => {
    if (visit.pay === 'gift-card' ? visit.tipPay !== 'card' : visit.pay !== 'card' && visit.pay !== 'credit') return 0;
    const recordedFee = Number(visit.cardFee);
    return Number.isFinite(recordedFee) && recordedFee > 0 ? recordedFee : CARD_FEE;
  };
  const visitCollectedTotal = (visit: VisitItem): number =>
    (Number(visit.amount) || 0) + visitCardFee(visit) + (Number(visit.tip) || 0);
  const visitPaymentLabel = (visit: VisitItem): string =>
    visit.pay === 'gift-card' ? 'Gift card' : visit.pay || 'Unpaid';

  const locName = (i: number): string => settings.locations[i] || (i === 1 ? 'Jackson' : 'Battle Creek');
  const servicePrice = (service: ShopSettings['services'][number], location: number): number =>
    service.locationPrices?.[String(location)] ?? service.p;
  const selectLocation = (location: number) => {
    setLoc(location);
    if (!currentUser && saveDefaultLocation) {
      try {
        window.localStorage.setItem('pbl-default-location', String(location));
      } catch {
        showToast('Could not save your default location in this browser.');
      }
    }
    setReportLocs([location]);
    setServicePriceLocation(location);
    setAnalyticsLocation(location === 0 ? '0' : '1');
    setOpenVisitId(null);
  };

  const handleSaveDefaultLocation = (checked: boolean) => {
    try {
      if (checked) window.localStorage.setItem('pbl-default-location', String(loc));
      else window.localStorage.removeItem('pbl-default-location');
      setSaveDefaultLocation(checked);
    } catch {
      showToast('Could not update your default location in this browser.');
    }
  };

  // Load initial data & connect with MongoDB
  const loadData = async (): Promise<boolean> => {
    try {
      const health = await salonApi.checkHealth();
      setMongoStatus(health.mongodb?.status || 'demo-memory-mode');
      setMongoReadyState(health.mongodb?.readyState || 0);

      const s = await salonApi.fetchSettings();
      if (s) {
        setSettings(s.settings);
        setPricingLocked(s.pricingLocked);
        if (!staffTextDirtyRef.current) setStaffText(s.settings.staff.join('\n'));
      } else {
        setPricingLocked(true);
      }

      if (currentUser) {
        const todayVs = await salonApi.fetchVisits({ date: today });
        setVisits(todayVs);
        const fromDate = addDays(today, -6);
        const weekVs = await salonApi.fetchVisits({ from: fromDate, to: today });
        setWeekVisits(weekVs);
        const monthStart = `${today.slice(0, 7)}-01`;
        const [monthVs, overviewGiftCards] = await Promise.all([
          salonApi.fetchVisits({ from: monthStart, to: today }),
          salonApi.fetchGiftCardPurchases({ from: monthStart, to: today })
        ]);
        setMonthVisits(monthVs);
        setOverviewGiftCardPurchases(overviewGiftCards);
        setClosings(currentUser.role === 'SUPER_ADMIN' ? await salonApi.fetchClosings() : []);
        setGiftCardPurchases(await salonApi.fetchGiftCardPurchases());
        setRedeemableGiftCards(currentUser.role === 'SUPER_ADMIN'
          ? await salonApi.fetchGiftCardPurchases({ redeemableOnly: true })
          : []);
      } else {
        setVisits([]);
        setWeekVisits([]);
        setMonthVisits([]);
        setClosings([]);
        setGiftCardPurchases([]);
        setRedeemableGiftCards([]);
        setOverviewGiftCardPurchases([]);
      }
      return health.mongodb?.readyState === 1 && s !== null;
    } catch (err) {
      console.warn('[App] Load data failed', err);
      return false;
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 10000);
    return () => clearInterval(interval);
  }, [today, currentUser, loc]);

  useEffect(() => {
    salonApi.fetchSession().then(user => {
      if (!user) return;
      setCurrentUser(user);
      if (user.assignedLocationId === 'loc-0') setLoc(0);
      if (user.assignedLocationId === 'loc-1') setLoc(1);
      setTab(user.role === 'SUPER_ADMIN' ? 'owner' : 'queue');
    });
  }, []);

  const operatorDataStart = useMemo(() => addMonths(today, -2), [today]);
  const analyticsDateRange = useMemo(() => {
    switch (analyticsPeriod) {
      case 'today':
        return { from: today, to: today, label: 'Today' };
      case 'last7':
        return { from: addDays(today, -6), to: today, label: 'Last 7 days' };
      case 'last30':
        return { from: addDays(today, -29), to: today, label: 'Last 30 days' };
      case 'custom': {
        const from = currentUser?.role === 'LOCATION_OPERATOR' && customFrom < operatorDataStart
          ? operatorDataStart
          : customFrom;
        return { from, to: customTo, label: `${from} to ${customTo}` };
      }
      case 'month':
      default:
        return { from: `${today.slice(0, 7)}-01`, to: today, label: 'Month to date' };
    }
  }, [analyticsPeriod, customFrom, customTo, currentUser?.role, operatorDataStart, today]);

  const handleRefreshData = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      if (analyticsDateRange.from > analyticsDateRange.to) {
        showToast('Choose a valid analytics date range before refreshing.');
        return;
      }

      const analyticsRequest = salonApi.fetchVisits(
        { from: analyticsDateRange.from, to: analyticsDateRange.to },
        { strict: true }
      );
      const analyticsGiftCardRequest = salonApi.fetchGiftCardPurchases({
        from: analyticsDateRange.from,
        to: analyticsDateRange.to
      });
      const reportRequest = currentUser?.role === 'SUPER_ADMIN'
        ? reportFrom <= reportDate
          ? Promise.all([
              salonApi.fetchVisits({ from: reportFrom, to: reportDate }, { strict: true }),
              salonApi.fetchGiftCardPurchases({ from: reportFrom, to: reportDate })
            ])
          : Promise.resolve([[], []] as [VisitItem[], GiftCardPurchaseItem[]])
        : Promise.resolve(null);
      const [baseDataLoaded, analyticsResults, analyticsGiftCardResults, reportResults] = await Promise.all([
        loadData(),
        analyticsRequest,
        analyticsGiftCardRequest,
        reportRequest
      ]);

      setAnalyticsVisits(analyticsResults);
      setAnalyticsGiftCardPurchases(analyticsGiftCardResults);
      if (reportResults) {
        setReportVisitsForDate(reportResults[0]);
        setReportGiftCardPurchases(reportResults[1]);
      }

      if (!baseDataLoaded) {
        showToast('Some data could not be refreshed. Check the connection and try again.');
        return;
      }
      showToast('Latest data refreshed.');
    } catch (err) {
      console.error('[App] Manual data refresh failed', err);
      showToast('Could not refresh latest data. Check the connection and try again.');
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (!currentUser || analyticsDateRange.from > analyticsDateRange.to) {
      setAnalyticsVisits([]);
      setAnalyticsGiftCardPurchases([]);
      return;
    }

    let active = true;
    const refreshAnalytics = async () => {
      const results = await salonApi.fetchVisits({
        from: analyticsDateRange.from,
        to: analyticsDateRange.to
      });
      const giftCardResults = await salonApi.fetchGiftCardPurchases({
        from: analyticsDateRange.from,
        to: analyticsDateRange.to
      });
      if (active) {
        setAnalyticsVisits(results);
        setAnalyticsGiftCardPurchases(giftCardResults);
      }
    };

    refreshAnalytics();
    const interval = setInterval(refreshAnalytics, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [currentUser, analyticsDateRange]);

  // Current studio's visits
  const currentStudioVisits = useMemo(() => {
    return visits.filter(v => v.loc === loc).sort((a, b) => a.ts - b.ts);
  }, [visits, loc]);

  const waitingCount = useMemo(() => {
    return currentStudioVisits.filter(v => v.status === 'waiting').length;
  }, [currentStudioVisits]);
  const inServiceCount = useMemo(
    () => currentStudioVisits.filter(visit => visit.status === 'in_service').length,
    [currentStudioVisits]
  );
  const activeOrders = useMemo(
    () => currentStudioVisits
      .filter(visit => visit.status === 'waiting' || visit.status === 'in_service')
      .sort((a, b) => a.ts - b.ts),
    [currentStudioVisits]
  );
  const cancelledOrders = useMemo(
    () => currentStudioVisits
      .filter(visit => visit.status === 'cancelled')
      .sort((a, b) => b.ts - a.ts),
    [currentStudioVisits]
  );

  useEffect(() => {
    if (currentUser?.role !== 'SUPER_ADMIN' || reportFrom > reportDate) {
      setReportVisitsForDate([]);
      setReportGiftCardPurchases([]);
      return;
    }

    let active = true;
    const loadReportData = async () => {
      const [visitsResult, giftCardResult] = await Promise.all([
        salonApi.fetchVisits({ from: reportFrom, to: reportDate }),
        salonApi.fetchGiftCardPurchases({ from: reportFrom, to: reportDate })
      ]);
      if (active) {
        setReportVisitsForDate(visitsResult);
        setReportGiftCardPurchases(giftCardResult);
      }
    };

    loadReportData();
    return () => {
      active = false;
    };
  }, [currentUser, reportFrom, reportDate]);

  const reportLocationLabel = useMemo(
    () => reportLocs.map(location => locName(location)).join(' + '),
    [reportLocs, settings.locations]
  );
  const reportVisits = useMemo(
    () => reportVisitsForDate.filter(visit => reportLocs.includes(visit.loc)).sort((a, b) => a.ts - b.ts),
    [reportVisitsForDate, reportLocs]
  );
  const reportGiftCardSales = useMemo(
    () => reportGiftCardPurchases.filter(purchase => reportLocs.includes(purchase.loc)),
    [reportGiftCardPurchases, reportLocs]
  );
  const filteredReportVisits = useMemo(() => {
    const query = reportSearch.trim().toLocaleLowerCase();
    if (!query) return reportVisits;
    return reportVisits.filter(visit =>
      [visit.name, visit.phone, visit.services.join(' '), visit.employee]
        .some(value => value.toLocaleLowerCase().includes(query))
    );
  }, [reportSearch, reportVisits]);
  const filteredReportGiftCardSales = useMemo(() => {
    const query = reportSearch.trim().toLocaleLowerCase();
    if (!query) return reportGiftCardSales;
    return reportGiftCardSales.filter(purchase =>
      [purchase.buyerName, purchase.buyerPhone, purchase.recipientName, purchase.services.join(' ')]
        .some(value => value.toLocaleLowerCase().includes(query))
    );
  }, [reportSearch, reportGiftCardSales]);
  const reportRangeValid = reportFrom <= reportDate;

  // Stats calculation
  const computeStats = (vs: VisitItem[], purchases: GiftCardPurchaseItem[] = []) => {
    const salesTotals = calculateSalesTotals(vs, purchases);
    let cash = 0;
    let credit = 0;
    let tips = 0;
    let cardFees = 0;
    let tipCash = 0;
    let tipCredit = 0;
    let cashTotal = 0;
    let creditTotal = 0;
    let waiting = 0;
    let cancelled = 0;
    let inService = 0;
    let countDone = 0;
    const by: Record<string, { n: number; sales: number; tips: number }> = {};

    vs.forEach(v => {
      if (v.status === 'waiting') waiting++;
      else if (v.status === 'in_service') inService++;
      else if (v.status === 'cancelled') cancelled++;
      else if (v.status === 'done') {
        countDone++;
        const a = Number(v.amount) || 0;
        const fee = visitCardFee(v);
        const t = Number(v.tip) || 0;
        const giftCardAmount = Math.min(a, Math.max(0, Number(v.giftCardAmount) || (v.pay === 'gift-card' ? a : 0)));
        const remainingServiceAmount = a - giftCardAmount;
        const tipPaymentMethod = v.tipPay || (v.pay === 'gift-card' ? 'cash' : v.pay);
        tips += t;
        cardFees += fee;
        if (tipPaymentMethod === 'cash') {
          cash += remainingServiceAmount;
          tipCash += t;
          cashTotal += remainingServiceAmount + t;
        } else {
          credit += remainingServiceAmount + fee;
          tipCredit += t;
          creditTotal += remainingServiceAmount + fee + t;
        }
        const emp = v.employee || 'Unassigned';
        if (!by[emp]) by[emp] = { n: 0, sales: 0, tips: 0 };
        by[emp].n++;
        by[emp].sales += a - giftCardAmount;
        by[emp].tips += t;
      }
    });

    purchases.forEach(purchase => {
      if (
        (purchase.status !== 'active' && purchase.status !== 'redeemed') ||
        !purchase.paidDate ||
        !purchase.paymentMethod
      ) return;
      const amount = Number(purchase.amount) || 0;
      const fee = Number(purchase.cardFee) || 0;
      cardFees += fee;
      if (purchase.paymentMethod === 'cash') {
        cash += amount;
        cashTotal += amount;
      } else {
        credit += amount + fee;
        creditTotal += amount + fee;
      }
    });

    return {
      n: countDone,
      sales: salesTotals.sales,
      giftCardSales: salesTotals.giftCardSales,
      cash,
      credit,
      cardFees,
      tips,
      giftCardRedemptions: salesTotals.giftCardRedemptions,
      tipCash,
      tipCredit,
      cashTotal,
      creditTotal,
      collectedTotal: cashTotal + creditTotal,
      waiting,
      inService,
      cancelled,
      by
    };
  };

  const reportStats = useMemo(
    () => computeStats(filteredReportVisits, filteredReportGiftCardSales),
    [filteredReportVisits, filteredReportGiftCardSales]
  );
  const selectedClosings = useMemo(
    () => reportLocs.map(location => closings.find(closing => closing.id === `${location}_${reportDate}`) || null),
    [closings, reportDate, reportLocs]
  );
  const currentClosing = useMemo(() => {
    if (reportLocs.length !== 1) return null;
    const key = `${reportLocs[0]}_${reportDate}`;
    return closings.find(c => c.id === key) || null;
  }, [closings, reportLocs, reportDate]);

  // Service toggle in check-in
  const toggleSvc = (name: string) => {
    setCiSel(prev => {
      const copy = { ...prev };
      if (copy[name]) delete copy[name];
      else copy[name] = true;
      return copy;
    });
  };

  // Submit Check-in (Pushes to MongoDB)
  const handleCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = ciName.trim();
    const selectedSvcs = Object.keys(ciSel);

    if (!name) {
      showToast('Please enter your name.');
      return;
    }
    if (ciPhone.trim() && !/^[2-9]\d{2}[2-9]\d{6}$/.test(ciPhone.replace(/\D/g, ''))) {
      showToast('Enter a valid 10-digit US phone number.');
      return;
    }
    if (!selectedSvcs.length) {
      showToast('Please choose at least one service.');
      return;
    }

    setIsCheckingIn(true);
    const result = ciTransactionType === 'gift-card'
      ? await salonApi.createGiftCardPurchase({
          loc,
          name,
          phone: ciPhone.trim(),
          recipientName: ciGiftRecipientName.trim(),
          services: selectedSvcs,
          note: ciNote.trim()
        })
      : await salonApi.createVisit({
          loc,
          date: today,
          name,
          phone: ciPhone.trim(),
          services: selectedSvcs,
          note: ciNote.trim()
        });

    setIsCheckingIn(false);
    if ('visit' in result) {
      setVisits(prev => [...prev, result.visit]);
      setCiName('');
      setCiPhone('');
      setCiSel({});
      setCiNote('');
      showToast(`Thanks ${name}, your order is saved. Please wait for the operator to call you.`);
    } else if ('success' in result) {
      setCiName('');
      setCiPhone('');
      setCiGiftRecipientName('');
      setCiSel({});
      setCiNote('');
      setCiTransactionType('service');
      showToast('Your gift-card request is saved separately from the service queue. Our team will follow up.');
    } else {
      showToast(result.error);
    }
  };

  // Open billing for a customer
  const handleOpenBilling = (v: VisitItem) => {
    setDrafts(prev => ({
      ...prev,
      [v.id]: {
        pay: v.pay === 'card' ? 'card' : 'cash',
        tip: v.tip || 0,
        giftCardCode: '',
        giftCardBalance: null
      }
    }));
    setOpenVisitId(v.id);
  };

  // Save Billing & Mark Done (Pushes to MongoDB)
  const handleSaveBilling = async (vId: string) => {
    const draft = drafts[vId];
    const visit = visits.find(item => item.id === vId);
    if (!draft || !visit || updatingVisitId) return;

    const tip = parseFloat(String(draft.tip)) || 0;

    if (!Number.isFinite(tip) || tip < 0) {
      showToast('Please enter a valid tip amount.');
      return;
    }
    const giftCardCode = draft.giftCardCode.trim().toUpperCase();
    if (giftCardCode && draft.giftCardBalance === null) {
      showToast('Validate the gift-card code before completing checkout.');
      return;
    }
    if (giftCardCode && (draft.giftCardBalance || 0) < visit.amount) {
      showToast('The gift-card balance must cover the full service total.');
      return;
    }

    const updates = {
      status: 'done',
      pay: draft.pay,
      tip: Math.round(tip * 100) / 100,
      ...(giftCardCode ? { giftCardCode } : {})
    } as const;

    setUpdatingVisitId(vId);
    try {
      const updated = await salonApi.updateVisit(vId, updates);
      if (updated) {
        setVisits(prev => prev.map(item => (item.id === vId ? updated : item)));
        if (currentUser?.role === 'SUPER_ADMIN') {
          setRedeemableGiftCards(await salonApi.fetchGiftCardPurchases({ redeemableOnly: true }));
        }
        setOpenVisitId(null);
        showToast('Client visit completed and recorded.');
      } else {
        showToast('Checkout was not saved. Please try again.');
      }
    } finally {
      setUpdatingVisitId(null);
    }
  };

  const handleValidateGiftCard = async (visit: VisitItem) => {
    const draft = drafts[visit.id];
    const code = draft?.giftCardCode.trim();
    if (!draft || !code) {
      showToast('Enter the gift-card code first.');
      return;
    }

    setValidatingGiftCardId(visit.id);
    try {
      const result = await salonApi.validateGiftCard(code);
      if ('giftCard' in result) {
        setDrafts(previous => ({
          ...previous,
          [visit.id]: {
            ...previous[visit.id],
            giftCardCode: result.giftCard.giftCode,
            giftCardBalance: result.giftCard.balanceAmount
          }
        }));
        showToast(
          result.giftCard.balanceAmount >= visit.amount
            ? `Gift card validated. Remaining balance: ${money(result.giftCard.balanceAmount)}.`
            : `Gift card balance ${money(result.giftCard.balanceAmount)} is below the service total ${money(visit.amount)}.`
        );
      } else {
        setDrafts(previous => ({
          ...previous,
          [visit.id]: { ...previous[visit.id], giftCardBalance: null }
        }));
        showToast(result.error);
      }
    } finally {
      setValidatingGiftCardId(null);
    }
  };

  const handleActivateGiftCard = async (purchase: GiftCardPurchaseItem) => {
    if (activatingGiftCardId) return;
    const paymentMethod = giftCardPaymentMethods[purchase.id];
    if (!paymentMethod) {
      showToast('Choose cash or card before confirming gift-card payment.');
      return;
    }
    setActivatingGiftCardId(purchase.id);
    try {
      const result = await salonApi.activateGiftCardPurchase(purchase.id, paymentMethod);
      if ('giftCard' in result) {
        const paidGiftCard = result.giftCard;
        const upsertPurchase = (purchases: GiftCardPurchaseItem[]) =>
          purchases.some(item => item.id === paidGiftCard.id)
            ? purchases.map(item => item.id === paidGiftCard.id ? paidGiftCard : item)
            : [paidGiftCard, ...purchases];

        setGiftCardPurchases(previous => previous.map(item =>
          item.id === purchase.id ? paidGiftCard : item
        ));
        setRedeemableGiftCards(previous => paidGiftCard.balanceAmount > 0
          ? previous.some(item => item.id === paidGiftCard.id)
            ? previous.map(item => item.id === paidGiftCard.id ? paidGiftCard : item)
            : [paidGiftCard, ...previous]
          : previous.filter(item => item.id !== paidGiftCard.id));
        if (
          paidGiftCard.paidDate &&
          paidGiftCard.paidDate >= `${today.slice(0, 7)}-01` &&
          paidGiftCard.paidDate <= today
        ) {
          setOverviewGiftCardPurchases(upsertPurchase);
        }
        if (
          paidGiftCard.paidDate &&
          paidGiftCard.paidDate >= analyticsDateRange.from &&
          paidGiftCard.paidDate <= analyticsDateRange.to
        ) {
          setAnalyticsGiftCardPurchases(upsertPurchase);
        }
        if (
          currentUser?.role === 'SUPER_ADMIN' &&
          paidGiftCard.paidDate &&
          paidGiftCard.paidDate >= reportFrom &&
          paidGiftCard.paidDate <= reportDate
        ) {
          setReportGiftCardPurchases(upsertPurchase);
        }
        showToast('Payment recorded and gift card activated. Share the code with the purchaser.');
      } else {
        showToast(result.error);
      }
    } finally {
      setActivatingGiftCardId(null);
    }
  };

  const handleCopyGiftCardCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast('Gift-card code copied.');
    } catch (err) {
      console.error('[App] Copy gift-card code failed', err);
      showToast('Could not copy the gift-card code. Please copy it manually.');
    }
  };

  const handleCancelVisit = async (visitId: string) => {
    const reason = cancellationReason.trim();
    if (!reason) {
      showToast('Enter a reason for cancelling this order.');
      return;
    }
    if (updatingVisitId) return;

    setUpdatingVisitId(visitId);
    try {
      const updated = await salonApi.updateVisit(visitId, { status: 'cancelled', cancellationReason: reason });
      if (updated) {
        setVisits(previous => previous.map(visit => visit.id === visitId ? updated : visit));
        setCancelingVisitId(null);
        setCancellationReason('');
        showToast('Order cancelled and reason recorded.');
      } else {
        showToast('Cancellation was not saved. Refresh and try again.');
      }
    } finally {
      setUpdatingVisitId(null);
    }
  };

  const handleStartService = async (visitId: string) => {
    if (updatingVisitId) return;
    setUpdatingVisitId(visitId);
    try {
      const updated = await salonApi.updateVisit(visitId, { status: 'in_service' });
      if (updated) {
        setVisits(previous => previous.map(visit => visit.id === visitId ? updated : visit));
        showToast('Service started. Checkout is now available when finished.');
      } else {
        showToast('Could not start service. Refresh and try again.');
      }
    } finally {
      setUpdatingVisitId(null);
    }
  };

  const toggleAdditionalService = (visitId: string, serviceName: string) => {
    setServiceAddDrafts(current => {
      const selected = current[visitId] || [];
      return {
        ...current,
        [visitId]: selected.includes(serviceName)
          ? selected.filter(name => name !== serviceName)
          : [...selected, serviceName]
      };
    });
  };

  const handleAddServices = async (visitId: string) => {
    const servicesToAdd = serviceAddDrafts[visitId] || [];
    if (servicesToAdd.length === 0 || updatingVisitId) return;

    setUpdatingVisitId(visitId);
    try {
      const updated = await salonApi.updateVisit(visitId, { servicesToAdd });
      if (!updated) {
        showToast('Additional services were not saved. Refresh the queue and try again.');
        return;
      }
      setVisits(previous => previous.map(visit => visit.id === visitId ? updated : visit));
      setServiceAddDrafts(previous => ({ ...previous, [visitId]: [] }));
      setServiceAddOpenVisitId(null);
      showToast('Additional services added to the order.');
    } finally {
      setUpdatingVisitId(null);
    }
  };

  // Close Day (Pushes to MongoDB)
  const handleCloseDay = async () => {
    if (reportLocs.length !== 1 || reportFrom !== reportDate) {
      showToast('Select one location and a single date to close its day.');
      return;
    }
    setIsClosingDay(true);
    const counted = countedDrawer ? parseFloat(countedDrawer) : null;
    const reportLoc = reportLocs[0];
    const key = `${reportLoc}_${reportDate}`;
    const expected = Math.round((reportStats.cash + reportStats.tipCash) * 100) / 100;

    const doc: ClosingRecord = {
      id: key,
      loc: reportLoc,
      date: reportDate,
      customers: reportStats.n,
      sales: Math.round(reportStats.sales * 100) / 100,
      giftCardSales: Math.round(reportStats.giftCardSales * 100) / 100,
      cash: Math.round(reportStats.cash * 100) / 100,
      credit: Math.round(reportStats.credit * 100) / 100,
      tips: Math.round(reportStats.tips * 100) / 100,
      tipCash: Math.round(reportStats.tipCash * 100) / 100,
      tipCredit: Math.round(reportStats.tipCredit * 100) / 100,
      giftCardRedemptions: Math.round(reportStats.giftCardRedemptions * 100) / 100,
      expected,
      counted,
      closedTs: Date.now()
    };

    const res = await salonApi.saveClosing(doc);
    setIsClosingDay(false);
    if (res) {
      setClosings(prev => [res, ...prev.filter(c => c.id !== key)]);
      showToast(`Day closed for ${locName(reportLoc)}. Reconciled in database.`);
    }
  };

  // Reopen Day
  const handleReopenDay = async () => {
    if (reportLocs.length !== 1 || reportFrom !== reportDate) {
      showToast('Select one location and a single date to reopen its day.');
      return;
    }
    const reportLoc = reportLocs[0];
    const key = `${reportLoc}_${reportDate}`;
    const ok = await salonApi.reopenClosing(key);
    if (ok) {
      setClosings(prev => prev.filter(c => c.id !== key));
      setConfirmReopen(false);
      showToast('Day reopened.');
    }
  };

  const persistSettings = async (updated: ShopSettings): Promise<boolean> => {
    const result = await salonApi.saveSettings(updated);
    if (!result.success) {
      setPricingLocked(true);
      showToast(result.error || 'Could not save settings. Check the server and MongoDB, then try again.');
      return false;
    }
    setSettings(updated);
    setPricingLocked(result.pricingLocked ?? false);
    return true;
  };

  // Save staff settings
  const handleSaveSettings = async () => {
    const staff = staffText.split('\n').map(s => s.trim()).filter(Boolean);
    const updated: ShopSettings = {
      locations: settings.locations,
      currency: settings.currency,
      staff,
      services: settings.services
    };

    setIsSavingStaff(true);
    try {
      if (await persistSettings(updated)) {
        staffTextDirtyRef.current = false;
        setStaffText(staff.join('\n'));
        showToast('Staff settings saved successfully.');
      }
    } finally {
      setIsSavingStaff(false);
    }
  };

  const handleSaveService = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pricingLocked) {
      showToast('Complete or cancel all open orders before changing services or prices.');
      return;
    }
    const name = serviceNameDraft.trim();
    const price = Number(servicePriceDraft);
    if (!name || !Number.isFinite(price) || price < 0) {
      showToast('Enter a service name and a valid non-negative price.');
      return;
    }
    const duplicate = settings.services.some(service =>
      service.n.toLocaleLowerCase() === name.toLocaleLowerCase()
    );
    if (duplicate) {
      showToast('A service with that name already exists.');
      return;
    }
    const services = [...settings.services, { n: name, p: Math.round(price * 100) / 100 }];
    if (await persistSettings({ ...settings, services })) {
      setServiceNameDraft('');
      setServicePriceDraft('');
      showToast('Service added.');
    }
  };

  const handleSaveServicePrice = async (name: string) => {
    if (pricingLocked) {
      showToast('Complete or cancel all open orders before changing service prices.');
      return;
    }
    const draftKey = `${servicePriceLocation}:${name}`;
    const draft = servicePriceDrafts[draftKey];
    if (draft === undefined) return;
    const price = Number(draft);
    if (!draft.trim() || !Number.isFinite(price) || price < 0) {
      showToast('Enter a valid non-negative service price.');
      return;
    }

    const result = await salonApi.saveServicePrice(name, servicePriceLocation, price);
    if (!result.success || !result.settings) {
      setPricingLocked(result.pricingLocked ?? true);
      showToast(result.error || `Could not save ${name} price for ${locName(servicePriceLocation)}.`);
      return;
    }
    setSettings(result.settings);
    setPricingLocked(result.pricingLocked ?? false);
    setServicePriceDrafts(current => {
      const next = { ...current };
      delete next[draftKey];
      return next;
    });
    setDeletingServiceName(null);
    showToast(`${name} price saved for ${locName(servicePriceLocation)} only.`);
  };

  const handleUpdateDefaultGlobally = async () => {
    if (pricingLocked) {
      showToast('Complete or cancel all open orders before changing service prices.');
      return;
    }
    if (!settings.services.some(service => Object.keys(service.locationPrices || {}).length > 0)) return;

    const services = settings.services.map(service => ({
      ...service,
      p: Math.round(servicePrice(service, servicePriceLocation) * 100) / 100,
      locationPrices: {}
    }));
    if (await persistSettings({ ...settings, services })) {
      setServicePriceDrafts({});
      showToast(`Default prices updated globally using ${locName(servicePriceLocation)} prices.`);
    }
  };

  const handleDeleteService = async (name: string) => {
    if (pricingLocked) {
      showToast('Complete or cancel all open orders before changing services or prices.');
      return;
    }
    if (settings.services.length <= 1) {
      showToast('Keep at least one service available.');
      return;
    }
    if (deletingServiceName !== name) {
      setDeletingServiceName(name);
      return;
    }
    const services = settings.services.filter(service => service.n !== name);
    if (await persistSettings({ ...settings, services })) {
      setServicePriceDrafts(current => {
        return Object.fromEntries(
          Object.entries(current).filter(([key]) => !key.endsWith(`:${name}`))
        );
      });
      setCiSel(selected => {
        const next = { ...selected };
        delete next[name];
        return next;
      });
      setDeletingServiceName(null);
      showToast('Service deleted. Existing orders are unchanged.');
    }
  };

  // Till Slip Text Copy
  const handleCopySlip = () => {
    const st = reportStats;
    const cl = currentClosing;
    const lines = [
      `${reportLocationLabel} - ${reportFrom} through ${reportDate}`,
      `Customers served: ${st.n}`,
      `Total sales: ${money(st.sales)}`,
      `Gift-card sales: ${money(st.giftCardSales)}`,
      `Cash sales: ${money(st.cash)}`,
      `Card sales: ${money(st.credit)}`,
      `Gift-card redemptions: ${money(st.giftCardRedemptions)}`,
      `Cash total: ${money(st.cashTotal)}`,
      `Credit total: ${money(st.creditTotal)}`,
      `Total collected: ${money(st.collectedTotal)}`,
      `Card fees: ${money(st.cardFees)}`,
      `Tips: ${money(st.tips)} (cash ${money(st.tipCash)}, card ${money(st.tipCredit)})`,
      ...Object.keys(st.by).map(k => `  ${k}: ${st.by[k].n} clients, ${money(st.by[k].sales)}, tips ${money(st.by[k].tips)}`),
      'Client records:',
      ...filteredReportVisits.map(visit =>
        `  ${visit.date} · ${visit.name} · ${visit.phone || 'No phone'} · ${visit.services.join(', ')} · ${money(visit.amount)} · tip ${money(visit.tip)} · ${visitPaymentLabel(visit)} · ${visit.status}${visit.status === 'done' ? ` · collected ${money(visitCollectedTotal(visit))}` : ''}${visit.status === 'cancelled' ? ` · Reason: ${visit.cancellationReason || 'Not recorded'}` : ''}`
      ),
      'Gift-card purchases:',
      ...filteredReportGiftCardSales.map(purchase =>
        `  ${purchase.paidDate} · ${purchase.buyerName} · ${purchase.services.join(', ')} · ${money(purchase.amount)} · ${purchase.paymentMethod} · paid`
      ),
      cl && cl.counted != null ? `Cash counted: ${money(cl.counted)} (expected ${money(st.cash + st.tipCash)})` : ''
    ].filter(Boolean);

    navigator.clipboard.writeText(lines.join('\n'));
    showToast('Till summary copied to clipboard.');
  };

  const handleExportReportCsv = () => {
    const csvValue = (value: string | number) => {
      const text = String(value);
      const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = [
      ['Date', 'Time', 'Location', 'Customer', 'Phone', 'Services', 'Amount', 'Tip', 'Payment method', 'Card fee', 'Collected total', 'Employee', 'Status'],
      ...filteredReportVisits.map(visit => [
        visit.date,
        new Date(visit.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
        locName(visit.loc),
        visit.name,
        visit.phone,
        visit.services.join(', '),
        visit.amount,
        visit.tip,
        visitPaymentLabel(visit),
        visitCardFee(visit),
        visit.status === 'done' ? visitCollectedTotal(visit) : '',
        visit.employee,
        visit.status
      ]),
      ...filteredReportGiftCardSales.map(purchase => [
        purchase.paidDate || '',
        purchase.activatedAt
          ? new Date(purchase.activatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
          : '',
        locName(purchase.loc),
        purchase.buyerName,
        purchase.buyerPhone,
        `Gift card: ${purchase.services.join(', ')}`,
        purchase.amount,
        '',
        purchase.paymentMethod || '',
        0,
        purchase.amount,
        purchase.activatedBy || '',
        'paid'
      ])
    ];
    const csv = `\uFEFF${rows.map(row => row.map(csvValue).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `perfect-browlines-report-${reportFrom}-to-${reportDate}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleOpenDeleteRange = () => {
    setDeleteRangeFrom(reportFrom);
    setDeleteRangeTo(reportDate);
    setDeleteRangeLocations([...reportLocs]);
    setDeletePreviewVisits([]);
    setDeleteModalStep('range');
    setIsDeleteModalOpen(true);
  };

  const handleReviewDeletion = async () => {
    if (
      currentUser?.role !== 'SUPER_ADMIN' ||
      deleteRangeFrom > deleteRangeTo ||
      deleteRangeLocations.length === 0 ||
      isPreparingDeletion
    ) return;

    setIsPreparingDeletion(true);
    try {
      const visitsInRange = await salonApi.fetchVisits(
        { from: deleteRangeFrom, to: deleteRangeTo },
        { strict: true }
      );
      setDeletePreviewVisits(visitsInRange.filter(visit => deleteRangeLocations.includes(visit.loc)));
      setDeleteModalStep('confirm');
    } catch (err) {
      console.error('[App] Could not prepare report range deletion', err);
      showToast('Could not load records for this range. No records were deleted.');
    } finally {
      setIsPreparingDeletion(false);
    }
  };

  const handleDeleteReportRange = async () => {
    if (
      currentUser?.role !== 'SUPER_ADMIN' ||
      deleteRangeFrom > deleteRangeTo ||
      deleteRangeLocations.length === 0 ||
      deleteModalStep !== 'confirm' ||
      isDeletingRange
    ) return;

    setIsDeletingRange(true);
    try {
      const result = await salonApi.deleteVisitRange({
        from: deleteRangeFrom,
        to: deleteRangeTo,
        locations: deleteRangeLocations
      });
      if (!result.success) {
        showToast(result.error || 'Records could not be deleted.');
        return;
      }
      setIsDeleteModalOpen(false);
      setReportSearch('');
      try {
        await Promise.all([
          loadData(),
          salonApi.fetchVisits({ from: reportFrom, to: reportDate }, { strict: true })
            .then(setReportVisitsForDate)
        ]);
      } catch (err) {
        console.error('[App] Report refresh after deletion failed', err);
        showToast('Records were deleted, but the report could not be refreshed. Use Refresh to reload.');
        return;
      }
      showToast(
        `Deleted ${result.deletedVisits || 0} visit record(s) and ${result.deletedClosings || 0} day-closing record(s).`
      );
    } catch (err) {
      console.error('[App] Report range deletion failed', err);
      showToast('Could not delete records. Check the connection and try again.');
    } finally {
      setIsDeletingRange(false);
    }
  };

  // Overall Today Stats
  const todayGiftCardSales = useMemo(
    () => overviewGiftCardPurchases.filter(purchase => purchase.paidDate === today),
    [overviewGiftCardPurchases, today]
  );
  const todayAllStats = useMemo(
    () => computeStats(visits, todayGiftCardSales),
    [visits, todayGiftCardSales]
  );
  const periodInsights = useMemo(() => {
    const periods = [
      { period: 'Daily', range: 'Today', from: today, to: today, records: visits },
      { period: 'Weekly', range: 'Last 7 days', from: addDays(today, -6), to: today, records: weekVisits },
      { period: 'Monthly', range: 'Month to date', from: `${today.slice(0, 7)}-01`, to: today, records: monthVisits }
    ];
    return periods.flatMap(({ period, range, from, to, records }) => {
      const purchases = overviewGiftCardPurchases.filter(purchase =>
        Boolean(purchase.paidDate && purchase.paidDate >= from && purchase.paidDate <= to)
      );
      const scopes = [
        {
          location: locName(0),
          visits: records.filter(visit => visit.loc === 0),
          purchases: purchases.filter(purchase => purchase.loc === 0)
        },
        {
          location: locName(1),
          visits: records.filter(visit => visit.loc === 1),
          purchases: purchases.filter(purchase => purchase.loc === 1)
        },
        { location: 'All locations', visits: records, purchases }
      ];
      return scopes.map(scope => ({
        period,
        range,
        location: scope.location,
        orders: scope.visits.length,
        ...computeStats(scope.visits, scope.purchases)
      }));
    });
  }, [visits, weekVisits, monthVisits, overviewGiftCardPurchases, settings.locations, today]);
  const analyticsScopedVisits = useMemo(
    () => analyticsLocation === 'all'
      ? analyticsVisits
      : analyticsVisits.filter(visit => visit.loc === Number(analyticsLocation)),
    [analyticsVisits, analyticsLocation]
  );
  const analyticsScopedGiftCardSales = useMemo(
    () => analyticsLocation === 'all'
      ? analyticsGiftCardPurchases
      : analyticsGiftCardPurchases.filter(purchase => purchase.loc === Number(analyticsLocation)),
    [analyticsGiftCardPurchases, analyticsLocation]
  );
  const analyticsAllStats = useMemo(
    () => computeStats(analyticsVisits, analyticsGiftCardPurchases),
    [analyticsVisits, analyticsGiftCardPurchases]
  );
  const analyticsStats = useMemo(
    () => computeStats(analyticsScopedVisits, analyticsScopedGiftCardSales),
    [analyticsScopedVisits, analyticsScopedGiftCardSales]
  );
  const analyticsLocationStats = useMemo(() => settings.locations
    .map((name, location) => {
      const locationVisits = analyticsVisits.filter(visit => visit.loc === location);
      const locationGiftCardSales = analyticsGiftCardPurchases.filter(purchase => purchase.loc === location);
      return {
        location,
        name,
        orders: locationVisits.length,
        ...computeStats(locationVisits, locationGiftCardSales)
      };
    })
    .filter(location => analyticsLocation === 'all' || location.location === Number(analyticsLocation)),
  [analyticsVisits, analyticsGiftCardPurchases, analyticsLocation, settings.locations]);
  const analyticsStaffStats = useMemo(
    () => Object.entries(analyticsStats.by).sort(([, a], [, b]) => b.sales - a.sales),
    [analyticsStats]
  );
  const operatorAnalyticsVisits = useMemo(
    () => analyticsVisits.filter(visit => visit.loc === loc && visit.employee === currentUser?.fullName),
    [analyticsVisits, currentUser?.fullName, loc]
  );
  const operatorAnalyticsGiftCardSales = useMemo(
    () => analyticsGiftCardPurchases.filter(purchase =>
      purchase.loc === loc && purchase.activatedBy === currentUser?.fullName
    ),
    [analyticsGiftCardPurchases, currentUser?.fullName, loc]
  );
  const operatorAnalyticsStats = useMemo(
    () => computeStats(operatorAnalyticsVisits, operatorAnalyticsGiftCardSales),
    [operatorAnalyticsVisits, operatorAnalyticsGiftCardSales]
  );
  const overviewPnl = useMemo(() => {
    const completedVisits = weekVisits.filter(visit => visit.status === 'done');
    const grossSales = computeStats(
      completedVisits,
      overviewGiftCardPurchases.filter(purchase =>
        purchase.paidDate && purchase.paidDate >= addDays(today, -6) && purchase.paidDate <= today
      )
    ).sales;
    const operatingCostEstimate = Math.round(grossSales * 0.15 * 100) / 100;
    return {
      grossSales,
      completedCount: completedVisits.length,
      operatingCostEstimate
    };
  }, [weekVisits, overviewGiftCardPurchases, today]);
  const adminTabs = [
    { id: 'owner', label: 'Overview', Icon: TrendingUp },
    { id: 'analytics', label: 'Analytics', Icon: BarChart3 },
    { id: 'report', label: 'Reports', Icon: Receipt },
    { id: 'settings', label: 'Settings', Icon: SettingsIcon }
  ] as const;
  const canExportCurrentView = currentUser && (
    (currentUser.role === 'SUPER_ADMIN' && (tab === 'owner' || tab === 'analytics' || tab === 'report')) ||
    (currentUser.role === 'LOCATION_OPERATOR' && tab === 'analytics')
  );
  const printTitle = tab === 'report'
    ? `Reports · ${reportLocationLabel} · ${reportFrom} to ${reportDate}`
    : tab === 'analytics'
      ? `${currentUser?.role === 'SUPER_ADMIN' ? 'Business analytics' : 'Operator earnings'} · ${analyticsDateRange.label} · ${
          currentUser?.role === 'SUPER_ADMIN'
            ? analyticsLocation === 'all' ? 'All locations' : locName(Number(analyticsLocation))
            : locName(loc)
        }`
      : `Business overview · Last 7 days`;

  return (
    <div className="app-shell min-h-screen bg-[#F2F4F6] text-[#16202A] font-sans antialiased pb-20 selection:bg-[#B3315A]/20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 space-y-4">
        {/* TOP HEADER & STUDIO SWITCHER */}
        <header className="app-header flex flex-wrap items-center justify-between gap-3 bg-white border border-[#D9DFE5] rounded-xl p-4 sm:p-5 shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight font-serif text-[#16202A]">
                Perfect <span className="text-[#B3315A] italic">Browlines</span>
              </h1>
            </div>
            <p className="text-[11px] uppercase tracking-widest text-[#5B6875] font-semibold mt-0.5">
              The Eyebrow Threading Spa · Michigan
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Location Switcher */}
            {currentUser?.role !== 'LOCATION_OPERATOR' && <div className="inline-flex bg-[#E9EDF1] p-1 rounded-lg border border-[#D9DFE5]">
              <button
                type="button"
                onClick={() => selectLocation(0)}
                className={`relative px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  loc === 0
                    ? 'text-white shadow-xs font-bold'
                    : 'text-[#5B6875] hover:text-[#B3315A]'
                }`}
              >
                {loc === 0 && (
                  <motion.span
                    layoutId="active-location"
                    aria-hidden="true"
                    className="absolute inset-0 rounded-md bg-[#B3315A]"
                    transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 36 }}
                  />
                )}
                <span className="relative z-10">{locName(0)}</span>
              </button>
              <button
                type="button"
                onClick={() => selectLocation(1)}
                className={`relative px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  loc === 1
                    ? 'text-white shadow-xs font-bold'
                    : 'text-[#5B6875] hover:text-[#B3315A]'
                }`}
              >
                {loc === 1 && (
                  <motion.span
                    layoutId="active-location"
                    aria-hidden="true"
                    className="absolute inset-0 rounded-md bg-[#B3315A]"
                    transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 36 }}
                  />
                )}
                <span className="relative z-10">{locName(1)}</span>
              </button>
            </div>}
          </div>
        </header>

        {/* TABS NAVIGATION */}
        {currentUser && (
          <nav className="app-navigation flex flex-wrap items-center gap-1.5 pb-1 text-sm font-semibold">
            {currentUser?.role === 'LOCATION_OPERATOR' && <button
              type="button"
              onClick={() => {
                setTab('queue');
                setOpenVisitId(null);
              }}
              className={`px-4 py-2 rounded-lg transition-all cursor-pointer flex items-center gap-2 ${
                tab === 'queue'
                  ? 'bg-[#B3315A] text-white shadow-xs'
                  : 'bg-white text-[#5B6875] border border-[#D9DFE5] hover:text-[#16202A] hover:border-[#B3315A]/40'
              }`}
            >
              <span>Queue</span>
              {activeOrders.length > 0 && (
                <span className={`px-2 py-0.5 text-xs font-bold rounded-full transition-colors ${
                  tab === 'queue' ? 'bg-white text-[#B3315A]' : 'bg-[#B3315A] text-white'
                }`}>
                  {activeOrders.length}
                </span>
              )}
            </button>}
            {currentUser?.role === 'LOCATION_OPERATOR' && <button
              type="button"
              onClick={() => {
                setTab('analytics');
                setOpenVisitId(null);
              }}
              className={`px-4 py-2 rounded-lg transition-all cursor-pointer flex items-center gap-2 ${
                tab === 'analytics'
                  ? 'bg-[#B3315A] text-white shadow-xs'
                  : 'bg-white text-[#5B6875] border border-[#D9DFE5] hover:text-[#16202A] hover:border-[#B3315A]/40'
              }`}
            >
              <BarChart3 className={`w-4 h-4 ${tab === 'analytics' ? 'text-white' : 'text-[#C5A880]'}`} />
              <span>Analytics</span>
            </button>}
            {currentUser?.role === 'SUPER_ADMIN' && adminTabs.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => {
                  setTab(id);
                  setOpenVisitId(null);
                }}
                className={`px-4 py-2 rounded-lg transition-all cursor-pointer flex items-center gap-2 ${
                  tab === id
                    ? 'bg-[#B3315A] text-white shadow-xs'
                    : 'bg-white text-[#5B6875] border border-[#D9DFE5] hover:text-[#16202A] hover:border-[#B3315A]/40'
                }`}
              >
                <Icon className={`w-4 h-4 ${tab === id ? 'text-white' : 'text-[#C5A880]'}`} />
                <span>{label}</span>
              </button>
            ))}
            {canExportCurrentView && (
              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#D9DFE5] bg-white text-[#5B6875] hover:border-[#B3315A]/50 hover:text-[#B3315A] cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Export PDF
                </button>
                {currentUser?.role === 'SUPER_ADMIN' && tab === 'report' && (
                  <button
                    type="button"
                    onClick={handleOpenDeleteRange}
                    className="group inline-flex items-center gap-2 rounded-lg border border-rose-800 bg-gradient-to-r from-rose-800 to-[#B3315A] px-4 py-2 text-sm font-bold text-white shadow-md shadow-rose-900/20 transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-rose-900/25 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-300 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4 transition-transform group-hover:scale-110" />
                    Delete records
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={handleRefreshData}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#D9DFE5] bg-white text-[#5B6875] hover:border-[#B3315A]/50 hover:text-[#B3315A] disabled:opacity-60 cursor-pointer"
              aria-label="Refresh latest data"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              {isRefreshing ? 'Refreshing' : 'Refresh'}
            </button>
          </nav>
        )}

        {/* =================================================================== */}
        {/* VIEW 1: CHECK-IN (LANDING SCREEN) */}
        {/* =================================================================== */}
        <motion.div
          className="print-content"
          key={loc}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
        >
        {canExportCurrentView && (
          <div className="print-only hidden pb-4">
            <h1 className="text-xl font-bold text-[#16202A]">Perfect Browlines</h1>
            <p className="text-sm font-semibold text-[#5B6875]">{printTitle}</p>
            <p className="text-xs text-[#7A8692]">Prepared for {currentUser.fullName} · Generated {longDay(today)}</p>
          </div>
        )}
        {!currentUser && tab === 'checkin' && (
          <div className="space-y-6">
            {/* Check-in Form Card */}
            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 sm:p-8 space-y-6 shadow-xs">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-[#B3315A] font-bold">
                  {locName(loc)} Studio
                </p>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-[#16202A] tracking-tight mt-1">
                  Welcome. Tell us what you need.
                </h2>
              </div>

              <label className="inline-flex items-center gap-2 text-sm font-medium text-[#5B6875] cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveDefaultLocation}
                  onChange={event => handleSaveDefaultLocation(event.target.checked)}
                  className="h-4 w-4 accent-[#B3315A]"
                />
                Make {locName(loc)} my default location for future check-ins
              </label>

              <form onSubmit={handleCheckin} className="space-y-5">
                <fieldset className="space-y-2">
                  <legend className="block text-xs font-bold uppercase tracking-wider text-[#5B6875]">
                    What would you like to do?
                  </legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {([
                      { value: 'service', label: 'Book a service' },
                      { value: 'gift-card', label: 'Purchase a service gift card' }
                    ] as const).map(option => (
                      <label
                        key={option.value}
                        className={`flex items-center gap-2 rounded-lg border p-3 text-sm font-semibold cursor-pointer transition-colors ${
                          ciTransactionType === option.value
                            ? 'border-[#B3315A] bg-rose-50 text-[#16202A]'
                            : 'border-[#D9DFE5] bg-white text-[#5B6875] hover:border-rose-200'
                        }`}
                      >
                        <input
                          type="radio"
                          name="transaction-type"
                          value={option.value}
                          checked={ciTransactionType === option.value}
                          onChange={() => setCiTransactionType(option.value)}
                          className="h-4 w-4 accent-[#B3315A]"
                        />
                        {option.label}
                      </label>
                    ))}
                  </div>
                </fieldset>

                {/* Name */}
                <div className="space-y-1.5">
                  <label htmlFor="name-input" className="block text-xs font-bold uppercase tracking-wider text-[#5B6875]">
                    Your name
                  </label>
                  <input
                    id="name-input"
                    type="text"
                    required
                    value={ciName}
                    onChange={e => setCiName(e.target.value)}
                    placeholder="First name is fine"
                    className="w-full px-4 py-3 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-medium text-[#16202A] focus:outline-none focus:ring-2 focus:ring-[#B3315A]/30 focus:border-[#B3315A]"
                  />
                </div>

                {ciTransactionType === 'gift-card' && (
                  <div className="space-y-1.5">
                    <label htmlFor="gift-recipient-input" className="block text-xs font-bold uppercase tracking-wider text-[#5B6875]">
                      Recipient name (optional)
                    </label>
                    <input
                      id="gift-recipient-input"
                      type="text"
                      maxLength={100}
                      value={ciGiftRecipientName}
                      onChange={event => setCiGiftRecipientName(event.target.value)}
                      placeholder="Who is this gift for?"
                      className="w-full px-4 py-3 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-medium text-[#16202A] focus:outline-none focus:ring-2 focus:ring-[#B3315A]/30 focus:border-[#B3315A]"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="phone-input" className="block text-xs font-bold uppercase tracking-wider text-[#5B6875]">
                    Phone number (optional)
                  </label>
                  <input
                    id="phone-input"
                    type="tel"
                    autoComplete="tel"
                    inputMode="tel"
                    maxLength={14}
                    pattern="\([2-9][0-9]{2}\) [2-9][0-9]{2}-[0-9]{4}"
                    title="Enter a valid 10-digit US phone number."
                    value={ciPhone}
                    onChange={e => setCiPhone(formatUsPhone(e.target.value))}
                    placeholder="(269) 555-0123"
                    className="w-full px-4 py-3 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-medium text-[#16202A] focus:outline-none focus:ring-2 focus:ring-[#B3315A]/30 focus:border-[#B3315A]"
                  />
                  <p className="text-[11px] text-[#7A8692]">Optional. If provided, enter a valid 10-digit US number.</p>
                </div>

                {/* Service Chips */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#5B6875]">
                    {ciTransactionType === 'gift-card'
                      ? 'Gift card services (pick one or more)'
                      : 'Services (pick one or more)'}
                  </label>
                  <div className="flex flex-wrap gap-2.5">
                    {settings.services.map(s => {
                      const isSelected = !!ciSel[s.n];
                      return (
                        <button
                          key={s.n}
                          type="button"
                          onClick={() => toggleSvc(s.n)}
                          className={`px-4 py-2.5 rounded-lg border text-sm font-semibold transition-all cursor-pointer flex items-baseline gap-2 ${
                            isSelected
                              ? 'bg-[#B3315A] border-[#B3315A] text-white shadow-xs'
                              : 'bg-[#F2F4F6] border-[#D9DFE5] text-[#16202A] hover:border-[#B3315A]/50'
                          }`}
                        >
                          <span>{s.n}</span>
                          <span className={`text-xs font-mono ${isSelected ? 'text-white/95 font-bold' : 'text-[#5B6875]'}`}>
                            {money(servicePrice(s, loc))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[#D9DFE5] pt-3 text-sm">
                  <span className="font-semibold text-[#5B6875]">
                    {ciTransactionType === 'gift-card' ? 'Gift card value' : 'Order total'}
                  </span>
                  <span className="font-bold text-[#16202A]">
                    {money(settings.services.filter(service => ciSel[service.n]).reduce((total, service) => total + servicePrice(service, loc), 0))}
                  </span>
                </div>

                {ciTransactionType === 'gift-card' && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    Gift-card requests are saved separately and will not appear in the service queue. Our team will follow up to complete the purchase.
                  </p>
                )}

                {/* Optional Note */}
                <div className="space-y-1.5">
                  <label htmlFor="note-input" className="block text-xs font-bold uppercase tracking-wider text-[#5B6875]">
                    Anything else we should know? (optional)
                  </label>
                  <input
                    id="note-input"
                    type="text"
                    value={ciNote}
                    onChange={e => setCiNote(e.target.value)}
                    placeholder="Sensitive skin, short on time..."
                    className="w-full px-4 py-2.5 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm text-[#16202A] focus:outline-none focus:ring-2 focus:ring-[#B3315A]/30 focus:border-[#B3315A]"
                  />
                </div>

                {/* Check In Action Button */}
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="submit"
                    disabled={isCheckingIn}
                    className="px-8 py-3.5 bg-[#B3315A] hover:bg-[#9B254A] text-white text-base font-bold rounded-lg shadow-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isCheckingIn
                      ? (ciTransactionType === 'gift-card' ? 'Saving gift-card request...' : 'Placing order...')
                      : (ciTransactionType === 'gift-card' ? 'Submit gift-card request' : 'Place order & check in')}
                  </button>
                </div>
              </form>
            </section>

            {/* WHY THREADING VS WAXING (Educational Guide directly on landing) */}
            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 sm:p-8 space-y-6 shadow-xs">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-[#5B6875] font-bold">
                  Why Threading
                </p>
                <h2 className="text-2xl font-serif font-bold text-[#16202A] tracking-tight mt-1">
                  Threading vs Waxing
                </h2>
                <p className="text-sm text-[#5B6875] mt-2 leading-relaxed max-w-2xl">
                  Threading uses a single twisted organic cotton thread to lift hair out at the root. There is no wax, no resin, and no heat, so nothing sticky or chemical touches your skin.
                </p>
              </div>

              {/* 3 Perks */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 bg-[#F2F4F6] rounded-lg space-y-1">
                  <h3 className="font-bold text-sm text-[#16202A]">A natural process</h3>
                  <p className="text-xs text-[#5B6875] leading-relaxed">
                    Just cotton thread and a certified stylist's hand. No additives or harsh chemical resins.
                  </p>
                </div>
                <div className="p-4 bg-[#F2F4F6] rounded-lg space-y-1">
                  <h3 className="font-bold text-sm text-[#16202A]">Gentler on skin</h3>
                  <p className="text-xs text-[#5B6875] leading-relaxed">
                    Thread works on the hair alone rather than pulling skin. Great for sensitive skin or retinoid users.
                  </p>
                </div>
                <div className="p-4 bg-[#F2F4F6] rounded-lg space-y-1">
                  <h3 className="font-bold text-sm text-[#16202A]">Precise shaping</h3>
                  <p className="text-xs text-[#5B6875] leading-relaxed">
                    Fine and short hairs are lifted line by line for clean, crisp arch symmetry.
                  </p>
                </div>
              </div>

              {/* Comparison Table */}
              <div className="overflow-x-auto border border-[#D9DFE5] rounded-lg">
                <table className="complete-grid w-full text-left text-xs">
                  <thead className="bg-[#F2F4F6] border-b border-[#D9DFE5] text-[#5B6875] uppercase font-bold tracking-wider">
                    <tr>
                      <th className="py-2.5 px-4">Feature</th>
                      <th className="py-2.5 px-4 text-[#B3315A] font-extrabold">Threading</th>
                      <th className="py-2.5 px-4">Waxing</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9DFE5]">
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-[#16202A]">What touches your skin</td>
                      <td className="py-2.5 px-4 font-bold text-[#B3315A]">Organic cotton thread only</td>
                      <td className="py-2.5 px-4 text-[#5B6875]">Heated wax or chemical resin</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-[#16202A]">Heat</td>
                      <td className="py-2.5 px-4 font-bold text-[#B3315A]">None</td>
                      <td className="py-2.5 px-4 text-[#5B6875]">Warm wax with burn hazard</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-[#16202A]">Pulls on the skin</td>
                      <td className="py-2.5 px-4 font-bold text-[#B3315A]">None; lifts hair from root</td>
                      <td className="py-2.5 px-4 text-[#5B6875]">Grips and stretches skin</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-[#16202A]">Short &amp; fine hairs</td>
                      <td className="py-2.5 px-4 font-bold text-[#B3315A]">Removed easily</td>
                      <td className="py-2.5 px-4 text-[#5B6875]">Requires longer hair growth</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-[#16202A]">Arch Precision</td>
                      <td className="py-2.5 px-4 font-bold text-[#B3315A]">Line by line definition</td>
                      <td className="py-2.5 px-4 text-[#5B6875]">Difficult on small areas</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-4 font-semibold text-[#16202A]">Results last</td>
                      <td className="py-2.5 px-4 font-bold text-[#B3315A]">3 to 5 weeks</td>
                      <td className="py-2.5 px-4 text-[#5B6875]">3 to 4 weeks</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* =================================================================== */}
        {/* VIEW 2: QUEUE & SERVE/BILL */}
        {/* =================================================================== */}
        {tab === 'queue' && currentUser?.role === 'LOCATION_OPERATOR' && (
          <div className="space-y-6">
            {/* Active Orders */}
            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between border-b border-[#D9DFE5] pb-3">
                <h2 className="text-xl font-bold font-serif text-[#16202A]">
                  Active orders at {locName(loc)}
                </h2>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#E9EDF1] text-[#5B6875]">
                  {waitingCount} waiting · {inServiceCount} in service
                </span>
              </div>

              {activeOrders.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#5B6875] border border-dashed border-[#D9DFE5] rounded-lg">
                  No active orders. New check-ins will appear here.
                </div>
              ) : (
                <div className="space-y-3">
                  {activeOrders.map((v, i) => {
                    const isOpen = openVisitId === v.id;
                    const draft = drafts[v.id] || {
                      pay: 'cash' as const,
                      tip: 0 as const,
                      giftCardCode: '',
                      giftCardBalance: null
                    };
                    const isInService = v.status === 'in_service';

                    return (
                      <article
                        key={v.id}
                        className={`border rounded-lg p-4 transition-all bg-white ${
                          isOpen ? 'border-[#B3315A] ring-1 ring-[#B3315A]' : isInService ? 'border-teal-200' : 'border-[#D9DFE5]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 font-mono text-xs font-bold bg-[#E9EDF1] text-[#16202A] rounded">
                              #{i + 1}
                            </span>
                            <span className="font-bold text-base text-[#16202A]">{v.name}</span>
                            <span className="text-xs text-[#5B6875]">{v.phone}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {isInService && (
                              <span className="px-2 py-1 rounded-full bg-teal-50 text-teal-800 font-bold">
                                Service in progress
                              </span>
                            )}
                            <span className="text-[#5B6875] font-mono">
                              {isInService
                                ? `Started ${clock(v.serviceStartedTs || v.ts)}`
                                : `Checked in ${clock(v.ts)} · waiting ${waitMin(v.ts)} min`}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {v.services.map(s => (
                            <span key={s} className="px-2 py-0.5 bg-[#E9EDF1] text-[#16202A] text-xs font-semibold rounded">
                              {s}
                            </span>
                          ))}
                        </div>
                        <p className="text-sm font-bold text-[#16202A] mt-2">Order total: {money(v.amount)}</p>

                        {serviceAddOpenVisitId === v.id ? (
                          <div className="mt-3 rounded-lg border border-[#D9DFE5] bg-[#F8F9FA] p-3 space-y-3">
                            <p className="text-xs font-bold text-[#16202A]">Add services to this order</p>
                            <div className="flex flex-wrap gap-2">
                              {settings.services.filter(service => !v.services.includes(service.n)).map(service => (
                                <label
                                  key={service.n}
                                  className="inline-flex items-center gap-2 rounded-md border border-[#D9DFE5] bg-white px-2.5 py-2 text-xs font-medium cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={(serviceAddDrafts[v.id] || []).includes(service.n)}
                                    onChange={() => toggleAdditionalService(v.id, service.n)}
                                    className="accent-[#B3315A]"
                                  />
                                  {service.n} · {money(servicePrice(service, loc))}
                                </label>
                              ))}
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setServiceAddOpenVisitId(null)}
                                className="px-3 py-1.5 bg-white border border-[#D9DFE5] text-[#5B6875] text-xs font-semibold rounded cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAddServices(v.id)}
                                disabled={updatingVisitId === v.id || !(serviceAddDrafts[v.id] || []).length}
                                className="px-3 py-1.5 bg-[#0E7C7B] text-white text-xs font-bold rounded disabled:opacity-50 cursor-pointer"
                              >
                                {updatingVisitId === v.id ? 'Saving...' : 'Add selected services'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          settings.services.some(service => !v.services.includes(service.n)) && (
                            <button
                              type="button"
                              onClick={() => setServiceAddOpenVisitId(v.id)}
                              className="mt-2 px-3 py-1.5 bg-white border border-[#D9DFE5] text-[#5B6875] text-xs font-semibold rounded hover:border-[#B3315A]/50 cursor-pointer"
                            >
                              Add service
                            </button>
                          )
                        )}

                        {v.note && (
                          <p className="text-xs text-[#5B6875] mt-1.5 italic">Note: {v.note}</p>
                        )}

                        {/* Inline Billing Form */}
                        {cancelingVisitId === v.id ? (
                          <div className="mt-4 pt-4 border-t border-dashed border-rose-200 space-y-3">
                            <label htmlFor={`cancel-reason-${v.id}`} className="block text-xs font-bold text-rose-800">
                              Reason for cancellation (required)
                            </label>
                            <textarea
                              id={`cancel-reason-${v.id}`}
                              value={cancellationReason}
                              maxLength={500}
                              onChange={event => setCancellationReason(event.target.value)}
                              placeholder="For example: customer was not present"
                              rows={2}
                              className="w-full p-2 bg-white border border-rose-200 rounded text-sm"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelingVisitId(null);
                                  setCancellationReason('');
                                }}
                                className="px-3 py-2 bg-white border border-[#D9DFE5] text-[#5B6875] text-xs font-semibold rounded cursor-pointer"
                              >
                                Back
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelVisit(v.id)}
                                disabled={updatingVisitId === v.id || !cancellationReason.trim()}
                                className="px-4 py-2 bg-rose-700 text-white text-xs font-bold rounded disabled:opacity-60 cursor-pointer"
                              >
                                {updatingVisitId === v.id ? 'Cancelling...' : 'Confirm cancellation'}
                              </button>
                            </div>
                          </div>
                        ) : isOpen && isInService ? (
                          <div className="mt-4 pt-4 border-t border-dashed border-[#D9DFE5] space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <span className="block text-xs font-bold text-[#5B6875] mb-1">Service total</span>
                                <p className="p-2 text-sm font-mono font-bold">{money(v.amount)}</p>
                              </div>

                              {/* Payment Method */}
                              <div>
                                <label className="block text-xs font-bold text-[#5B6875] mb-1">
                                  {draft.giftCardCode ? 'Payment for tip / card fee' : 'Payment method (customer choice)'}
                                </label>
                                <div className="flex gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setDrafts(prev => ({ ...prev, [v.id]: { ...draft, pay: 'cash' } }))}
                                    className={`flex-1 py-2 text-xs font-bold rounded border cursor-pointer ${
                                      draft.pay === 'cash' ? 'bg-[#0E7C7B] text-white border-[#0E7C7B]' : 'bg-[#F2F4F6] border-[#D9DFE5]'
                                    }`}
                                  >
                                    Cash
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDrafts(prev => ({ ...prev, [v.id]: { ...draft, pay: 'card' } }))}
                                    className={`flex-1 py-2 text-xs font-bold rounded border cursor-pointer ${
                                      draft.pay === 'card' ? 'bg-[#B3315A] text-white border-[#B3315A]' : 'bg-[#F2F4F6] border-[#D9DFE5]'
                                    }`}
                                  >
                                    Card
                                  </button>
                                </div>
                              </div>

                              {/* Tip */}
                              <div>
                                <label className="block text-xs font-bold text-[#5B6875] mb-1">Tip ($)</label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={draft.tip}
                                  onChange={e => setDrafts(prev => ({ ...prev, [v.id]: { ...draft, tip: e.target.value === '' ? '' : Number(e.target.value) } }))}
                                  placeholder="0.00"
                                  className="w-full p-2 bg-[#F2F4F6] border border-[#D9DFE5] rounded text-xs font-mono"
                                />
                              </div>
                            </div>

                            <div className="rounded-lg border border-[#D9DFE5] bg-[#F8F9FA] p-3 space-y-2">
                              <label htmlFor={`gift-card-code-${v.id}`} className="block text-xs font-bold text-[#5B6875]">
                                Gift card code (optional; must cover service total)
                              </label>
                              <div className="flex flex-col gap-2 sm:flex-row">
                                <input
                                  id={`gift-card-code-${v.id}`}
                                  type="text"
                                  autoComplete="off"
                                  maxLength={40}
                                  value={draft.giftCardCode}
                                  onChange={event => setDrafts(previous => ({
                                    ...previous,
                                    [v.id]: {
                                      ...draft,
                                      giftCardCode: event.target.value.toUpperCase(),
                                      giftCardBalance: null
                                    }
                                  }))}
                                  placeholder="PBL-..."
                                  className="min-w-0 flex-1 p-2 bg-white border border-[#D9DFE5] rounded text-sm font-mono uppercase"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleValidateGiftCard(v)}
                                  disabled={!draft.giftCardCode.trim() || validatingGiftCardId === v.id}
                                  className="px-3 py-2 bg-white border border-[#D9DFE5] text-[#16202A] text-xs font-semibold rounded disabled:opacity-50 cursor-pointer"
                                >
                                  {validatingGiftCardId === v.id ? 'Checking...' : 'Validate code'}
                                </button>
                              </div>
                              {draft.giftCardBalance !== null && (
                                <p className={`text-xs font-semibold ${
                                  draft.giftCardBalance >= v.amount ? 'text-emerald-800' : 'text-rose-700'
                                }`}>
                                  {draft.giftCardBalance >= v.amount
                                    ? `Validated balance: ${money(draft.giftCardBalance)}. Gift card covers the full service total.`
                                    : `Balance ${money(draft.giftCardBalance)} is below the full service total ${money(v.amount)}.`}
                                </p>
                              )}
                            </div>

                            <div className="space-y-1 text-sm">
                              {draft.giftCardBalance !== null && draft.giftCardBalance >= v.amount
                                ? <p className="text-emerald-800">Gift card applied: {money(v.amount)}</p>
                                : <p className="text-[#5B6875]">Service total: {money(v.amount)}</p>}
                              {draft.pay === 'card' && (
                                <p className="text-[#5B6875]">Card fee: {money(CARD_FEE)}</p>
                              )}
                              <p className="font-bold text-[#16202A]">
                                Final bill: {money(
                                  (draft.giftCardBalance !== null && draft.giftCardBalance >= v.amount ? 0 : v.amount) +
                                  (draft.pay === 'card' ? CARD_FEE : 0) +
                                  (Number(draft.tip) || 0)
                                )}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => handleSaveBilling(v.id)}
                                disabled={
                                  updatingVisitId === v.id ||
                                  (!!draft.giftCardCode.trim() &&
                                    (draft.giftCardBalance === null || draft.giftCardBalance < v.amount))
                                }
                                className="px-4 py-2 bg-[#B3315A] text-white text-xs font-bold rounded shadow-xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                              >
                                {updatingVisitId === v.id ? 'Saving...' : 'Complete checkout'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setOpenVisitId(null)}
                                className="px-3 py-2 bg-white border border-[#D9DFE5] text-[#5B6875] text-xs font-semibold rounded cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[#D9DFE5]/50">
                            <span className="text-xs text-[#5B6875]">
                              {v.employee ? `Operator: ${v.employee}` : ''}
                            </span>
                            <div className="flex items-center gap-2 ml-auto">
                              {!isInService ? (
                                <button
                                  type="button"
                                  onClick={() => handleStartService(v.id)}
                                  disabled={updatingVisitId === v.id}
                                  className="px-3.5 py-1.5 bg-teal-700 text-white text-xs font-bold rounded shadow-xs hover:bg-teal-800 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  {updatingVisitId === v.id ? 'Starting...' : 'Start service'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenBilling(v)}
                                  className="px-3.5 py-1.5 bg-[#B3315A] text-white text-xs font-bold rounded shadow-xs hover:bg-[#9B254A] cursor-pointer"
                                >
                                  Complete checkout
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenVisitId(null);
                                  setCancelingVisitId(v.id);
                                  setCancellationReason('');
                                }}
                                disabled={updatingVisitId === v.id}
                                className="px-3.5 py-1.5 bg-white text-rose-700 text-xs font-bold rounded border border-rose-200 hover:bg-rose-50 disabled:opacity-60 cursor-pointer"
                              >
                                Cancel order
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Cancelled Orders History */}
            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between border-b border-[#D9DFE5] pb-3">
                <h3 className="text-lg font-bold font-serif text-[#16202A]">
                  Cancelled Orders Today at {locName(loc)}
                </h3>
                <span className="text-xs text-rose-700 font-semibold">
                  {cancelledOrders.length} cancelled
                </span>
              </div>
              {cancelledOrders.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5B6875] border border-dashed border-[#D9DFE5] rounded-lg">
                  No cancelled orders today.
                </div>
              ) : (
                <div className="space-y-2">
                  {cancelledOrders.map(visit => (
                    <article key={visit.id} className="p-3 bg-rose-50 rounded-lg text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <strong className="text-sm text-[#16202A]">{visit.name}</strong>
                          <span className="ml-2 font-mono text-[#5B6875]">{visit.phone || 'No phone provided'}</span>
                        </div>
                        <span className="font-mono text-[#5B6875]">{clock(visit.ts)}</span>
                      </div>
                      <p className="mt-1 text-[#5B6875]">{visit.services.join(', ')}</p>
                      <p className="mt-1 font-semibold text-rose-800">
                        Reason: {visit.cancellationReason || 'No reason recorded'}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 space-y-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9DFE5] pb-3">
                <h3 className="text-lg font-bold font-serif text-[#16202A]">Gift card requests at {locName(loc)}</h3>
                <span className="text-xs text-[#5B6875] font-semibold">
                  {giftCardPurchases.filter(purchase => purchase.status === 'pending_payment').length} awaiting payment
                </span>
              </div>
              {giftCardPurchases.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5B6875] border border-dashed border-[#D9DFE5] rounded-lg">
                  No gift-card requests yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {giftCardPurchases.map(purchase => {
                    const paymentMethod = giftCardPaymentMethods[purchase.id] || '';
                    const cardFee = paymentMethod === 'card' ? CARD_FEE : 0;
                    const isPending = purchase.status === 'pending_payment';
                    return (
                      <article key={purchase.id} className="rounded-lg border border-[#D9DFE5] bg-[#F8F9FA] p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-sm text-[#16202A]">{purchase.buyerName}</p>
                            <p className="text-xs text-[#5B6875]">
                              {purchase.buyerPhone || 'No phone provided'}
                              {purchase.recipientName ? ` · For ${purchase.recipientName}` : ''}
                              {` · ${locName(purchase.loc)} · Requested ${purchase.date}`}
                              {purchase.paidDate ? ` · Paid ${purchase.paidDate}` : ''}
                            </p>
                          </div>
                          <span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${
                            isPending
                              ? 'bg-amber-100 text-amber-900'
                              : purchase.status === 'active'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-[#E9EDF1] text-[#5B6875]'
                          }`}>
                            {isPending ? 'Awaiting payment' : purchase.status}
                          </span>
                        </div>
                        <p className="text-xs text-[#5B6875]">
                          Services: <span className="font-semibold text-[#16202A]">{purchase.services.join(', ')}</span>
                          {' · '}Gift-card value: <span className="font-mono font-bold text-[#16202A]">{money(purchase.amount)}</span>
                        </p>
                        {purchase.note && <p className="text-xs text-[#5B6875]">Note: {purchase.note}</p>}

                        {isPending ? (
                          <div className="flex flex-wrap items-center gap-2 border-t border-[#D9DFE5] pt-3">
                            <label htmlFor={`gift-card-payment-${purchase.id}`} className="text-xs font-semibold text-[#5B6875]">
                              Payment received by
                            </label>
                            <select
                              id={`gift-card-payment-${purchase.id}`}
                              value={paymentMethod}
                              onChange={event => setGiftCardPaymentMethods(previous => ({
                                ...previous,
                                [purchase.id]: event.target.value as '' | 'cash' | 'card'
                              }))}
                              className="rounded border border-[#D9DFE5] bg-white px-2.5 py-2 text-xs font-semibold"
                            >
                              <option value="" disabled>Choose payment method</option>
                              <option value="cash">Cash</option>
                              <option value="card">Card</option>
                            </select>
                            <span className="text-xs text-[#5B6875]">
                              Amount due: <strong className="text-[#16202A]">{money(purchase.amount + cardFee)}</strong>
                              {cardFee > 0 && ` (includes ${money(cardFee)} card fee)`}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleActivateGiftCard(purchase)}
                              disabled={!paymentMethod || activatingGiftCardId === purchase.id}
                              className="ml-auto rounded bg-[#0E7C7B] px-3 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
                            >
                              {activatingGiftCardId === purchase.id ? 'Activating...' : 'Confirm payment & activate'}
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D9DFE5] pt-3">
                            <div>
                              <p className="text-xs font-bold text-[#16202A]">
                                Code: <span className="font-mono tracking-wider">{purchase.giftCode || 'Unavailable'}</span>
                              </p>
                              <p className="text-[11px] text-[#5B6875]">
                                Remaining balance {money(purchase.balanceAmount)} · Paid by {purchase.paymentMethod || '—'}
                              </p>
                            </div>
                            {purchase.giftCode && (
                              <button
                                type="button"
                                onClick={() => handleCopyGiftCardCode(purchase.giftCode!)}
                                className="rounded border border-[#D9DFE5] bg-white px-3 py-2 text-xs font-semibold text-[#16202A] hover:border-[#B3315A]/50 cursor-pointer"
                              >
                                Copy code to share
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Served Today List */}
            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between border-b border-[#D9DFE5] pb-3">
                <h3 className="text-lg font-bold font-serif text-[#16202A]">
                  Served Today at {locName(loc)}
                </h3>
                <span className="text-xs text-[#5B6875] font-semibold">
                  {currentStudioVisits.filter(v => v.status === 'done').length} finished
                </span>
              </div>

              {currentStudioVisits.filter(v => v.status === 'done').length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5B6875] border border-dashed border-[#D9DFE5] rounded-lg">
                  Completed checkouts will appear here.
                </div>
              ) : (
                <div className="space-y-2">
                  {currentStudioVisits.filter(v => v.status === 'done').map((v, i) => (
                    <div key={v.id} className="p-3 bg-[#F2F4F6] rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-mono font-bold text-[#5B6875] mr-2">#{i + 1}</span>
                        <strong className="text-[#16202A] text-sm">{v.name}</strong>
                        <span className="text-[#5B6875] ml-2 font-mono">by {v.employee || 'Staff'}</span>
                        <div className="text-[11px] text-[#5B6875] mt-0.5">
                          {v.services.join(', ')}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          v.pay === 'gift-card'
                            ? 'bg-violet-100 text-violet-800'
                            : v.pay === 'cash'
                              ? 'bg-teal-100 text-teal-800'
                              : 'bg-rose-100 text-[#B3315A]'
                        }`}>
                          {visitPaymentLabel(v)}
                        </span>
                        <span className="font-bold font-mono text-sm">{money(v.amount + visitCardFee(v))}</span>
                        {v.tip > 0 && (
                          <span className="text-[#5B6875] font-mono text-[11px]">+ {money(v.tip)} tip</span>
                        )}
                        <span className="font-bold font-mono text-sm text-[#B3315A]">
                          Total: {money(visitCollectedTotal(v))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'analytics' && currentUser?.role === 'LOCATION_OPERATOR' && (
          <div className="space-y-5">
            <section className="print-hidden bg-white border border-[#D9DFE5] rounded-xl p-5 sm:p-6 shadow-xs space-y-4">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-[#B3315A] font-bold">My performance</p>
                <h2 className="text-2xl font-bold font-serif text-[#16202A] mt-1">
                  {currentUser.fullName} · {locName(loc)}
                </h2>
                <p className="text-xs text-[#5B6875] mt-1">
                  {analyticsDateRange.label} · Tips are based on your completed visits.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {([
                  { value: 'today', label: 'Today' },
                  { value: 'last7', label: 'Last 7 days' },
                  { value: 'last30', label: 'Last 30 days' },
                  { value: 'month', label: 'Month to date' },
                  { value: 'custom', label: 'Custom range' }
                ] as const).map(preset => (
                  <button
                    key={preset.value}
                    type="button"
                    aria-pressed={analyticsPeriod === preset.value}
                    onClick={() => setAnalyticsPeriod(preset.value)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      analyticsPeriod === preset.value
                        ? 'bg-[#B3315A] text-white border-[#B3315A]'
                        : 'bg-white text-[#5B6875] border-[#D9DFE5] hover:border-[#B3315A]/50'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {analyticsPeriod === 'custom' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
                  <div>
                    <label htmlFor="operator-analytics-from" className="block text-xs font-bold text-[#5B6875] mb-1">From</label>
                    <input
                      id="operator-analytics-from"
                      type="date"
                      value={customFrom}
                      min={currentUser.role === 'LOCATION_OPERATOR' ? operatorDataStart : undefined}
                      max={today}
                      onChange={event => setCustomFrom(
                        currentUser.role === 'LOCATION_OPERATOR'
                          ? event.target.value < operatorDataStart ? operatorDataStart : event.target.value
                          : event.target.value
                      )}
                      className="w-full px-3 py-2 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="operator-analytics-to" className="block text-xs font-bold text-[#5B6875] mb-1">To</label>
                    <input
                      id="operator-analytics-to"
                      type="date"
                      value={customTo}
                      max={today}
                      onChange={event => setCustomTo(event.target.value)}
                      className="w-full px-3 py-2 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-mono"
                    />
                  </div>
                </div>
              )}
              {analyticsPeriod === 'custom' && analyticsDateRange.from > analyticsDateRange.to && (
                <p role="alert" className="text-xs font-semibold text-rose-700">
                  The start date must be on or before the end date.
                </p>
              )}
            </section>

            {analyticsDateRange.from <= analyticsDateRange.to && (
              <>
                <section className="mx-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    { label: 'Completed visits', value: operatorAnalyticsStats.n, accent: 'text-[#16202A]' },
                    { label: 'Sales', value: money(operatorAnalyticsStats.sales), accent: 'text-[#B3315A]' },
                    { label: 'Gift-card sales', value: money(operatorAnalyticsStats.giftCardSales), accent: 'text-violet-800' },
                    { label: 'Cash total', value: money(operatorAnalyticsStats.cashTotal), accent: 'text-teal-800' },
                    { label: 'Credit total', value: money(operatorAnalyticsStats.creditTotal), accent: 'text-[#B3315A]' },
                    { label: 'Gift cards redeemed', value: money(operatorAnalyticsStats.giftCardRedemptions), accent: 'text-violet-800' },
                    { label: 'Total collected', value: money(operatorAnalyticsStats.collectedTotal), accent: 'text-[#16202A]' }
                  ].map(metric => (
                    <div key={metric.label} className="bg-white border border-[#D9DFE5] rounded-xl p-4 text-center shadow-xs">
                      <span className="block text-[10px] uppercase tracking-wider text-[#5B6875] font-bold">{metric.label}</span>
                      <span className={`block mt-1 text-2xl font-extrabold font-mono ${metric.accent}`}>{metric.value}</span>
                    </div>
                  ))}
                </section>
                <section className="bg-white border border-[#D9DFE5] rounded-xl p-5 shadow-xs space-y-3">
                  <div>
                    <h3 className="font-bold text-base text-[#16202A]">Orders you completed</h3>
                    <p className="text-xs text-[#5B6875] mt-1">
                      Completed orders checked out under your operator account during {analyticsDateRange.label.toLowerCase()}.
                    </p>
                  </div>
                  {operatorAnalyticsVisits.filter(visit => visit.status === 'done').length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[#D9DFE5] p-6 text-center text-sm text-[#5B6875]">
                      No completed orders in this date range.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="complete-grid w-full min-w-[720px] text-xs">
                        <thead>
                          <tr className="border-b border-[#D9DFE5] text-[#5B6875] uppercase tracking-wide">
                            <th className="py-2 pr-3">Date &amp; time</th>
                            <th className="py-2 px-2">Client</th>
                            <th className="py-2 px-2">Phone</th>
                            <th className="py-2 px-2">Services</th>
                            <th className="py-2 px-2 text-right">Service total</th>
                            <th className="py-2 px-2 text-right">Tip</th>
                            <th className="py-2 px-2 text-right">Payment</th>
                            <th className="py-2 pl-2 text-right">Collected total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E9EDF1]">
                          {operatorAnalyticsVisits
                            .filter(visit => visit.status === 'done')
                            .sort((a, b) => b.ts - a.ts)
                            .map(visit => (
                              <tr key={visit.id}>
                                <td className="py-3 pr-3 whitespace-nowrap">
                                  <span className="font-semibold text-[#16202A]">{visit.date}</span>
                                  <span className="block text-[10px] text-[#7A8692]">{clock(visit.ts)}</span>
                                </td>
                                <td className="py-3 px-2 font-semibold text-[#16202A]">{visit.name}</td>
                                <td className="py-3 px-2 text-[#5B6875]">{visit.phone || '—'}</td>
                                <td className="py-3 px-2 text-[#5B6875]">{visit.services.join(', ')}</td>
                                <td className="py-3 px-2 text-right font-mono">{money(visit.amount)}</td>
                                <td className="py-3 px-2 text-right font-mono text-teal-800">{money(visit.tip)}</td>
                                <td className="py-3 px-2 text-right capitalize text-[#5B6875]">{visitPaymentLabel(visit)}</td>
                                <td className="py-3 pl-2 text-right font-mono font-semibold text-[#16202A]">
                                  {money(visitCollectedTotal(visit))}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* VIEW 3: ADMIN ANALYTICS */}
        {/* =================================================================== */}
        {tab === 'analytics' && currentUser?.role === 'SUPER_ADMIN' && (
          <div className="space-y-5">
            <section className="print-hidden bg-white border border-[#D9DFE5] rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-widest text-[#B3315A] font-bold">Business snapshot</p>
                  <h2 className="text-2xl font-bold font-serif text-[#16202A] mt-1">Analytics at a glance</h2>
                  <p className="text-xs text-[#5B6875] mt-1">
                    {analyticsDateRange.label} · {analyticsLocation === 'all' ? 'All locations' : locName(Number(analyticsLocation))}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F2F4F6] text-[11px] font-semibold text-[#5B6875]">
                  <Calendar className="w-3.5 h-3.5" />
                  {analyticsDateRange.from} — {analyticsDateRange.to}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {([
                  { value: 'today', label: 'Today' },
                  { value: 'last7', label: 'Last 7 days' },
                  { value: 'last30', label: 'Last 30 days' },
                  { value: 'month', label: 'Month to date' },
                  { value: 'custom', label: 'Custom range' }
                ] as const).map(preset => (
                  <button
                    key={preset.value}
                    type="button"
                    aria-pressed={analyticsPeriod === preset.value}
                    onClick={() => setAnalyticsPeriod(preset.value)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      analyticsPeriod === preset.value
                        ? 'bg-[#B3315A] text-white border-[#B3315A]'
                        : 'bg-white text-[#5B6875] border-[#D9DFE5] hover:border-[#B3315A]/50'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label htmlFor="analytics-location" className="block text-xs font-bold text-[#5B6875] mb-1.5">Location</label>
                  <select
                    id="analytics-location"
                    value={analyticsLocation}
                    onChange={event => setAnalyticsLocation(event.target.value as 'all' | '0' | '1')}
                    className="w-full px-3 py-2 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-semibold"
                  >
                    <option value="all">All locations</option>
                    {settings.locations.map((name, index) => (
                      <option key={name} value={index}>{name}</option>
                    ))}
                  </select>
                </div>
                {analyticsPeriod === 'custom' && (
                  <>
                    <div>
                      <label htmlFor="analytics-from" className="block text-xs font-bold text-[#5B6875] mb-1.5">From</label>
                      <input
                        id="analytics-from"
                        type="date"
                        value={customFrom}
                        max={today}
                        onChange={event => setCustomFrom(event.target.value)}
                        className="w-full px-3 py-2 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="analytics-to" className="block text-xs font-bold text-[#5B6875] mb-1.5">To</label>
                      <input
                        id="analytics-to"
                        type="date"
                        value={customTo}
                        max={today}
                        onChange={event => setCustomTo(event.target.value)}
                        className="w-full px-3 py-2 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-mono"
                      />
                    </div>
                  </>
                )}
              </div>
              {analyticsPeriod === 'custom' && analyticsDateRange.from > analyticsDateRange.to && (
                <p role="alert" className="text-xs font-semibold text-rose-700">
                  The start date must be on or before the end date.
                </p>
              )}
            </section>

            {analyticsDateRange.from <= analyticsDateRange.to && (
              <>
                <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: 'Total visits', value: analyticsScopedVisits.length, accent: 'text-[#16202A]' },
                    { label: 'Clients served', value: analyticsStats.n, accent: 'text-[#16202A]' },
                    { label: 'Total sales', value: money(analyticsStats.sales), accent: 'text-[#B3315A]' },
                    { label: 'Gift-card sales', value: money(analyticsStats.giftCardSales), accent: 'text-violet-800' },
                    { label: 'Cash total', value: money(analyticsStats.cashTotal), accent: 'text-teal-800' },
                    { label: 'Credit total', value: money(analyticsStats.creditTotal), accent: 'text-[#B3315A]' },
                    { label: 'Gift cards redeemed', value: money(analyticsStats.giftCardRedemptions), accent: 'text-violet-800' },
                    { label: 'Total collected', value: money(analyticsStats.collectedTotal), accent: 'text-[#16202A]' },
                    { label: 'Tips collected', value: money(analyticsStats.tips), accent: 'text-teal-800' },
                    { label: 'Open orders', value: analyticsStats.waiting + analyticsStats.inService, accent: 'text-amber-700' }
                  ].map(metric => (
                    <div key={metric.label} className="flex min-h-24 min-w-0 flex-col justify-between overflow-hidden bg-white border border-[#D9DFE5] rounded-xl p-4 text-center shadow-xs">
                      <span className="block text-[10px] uppercase tracking-wider text-[#5B6875] font-bold">{metric.label}</span>
                      <span className={`block mt-2 min-w-0 break-words text-lg sm:text-xl xl:text-2xl leading-tight font-extrabold font-mono tabular-nums ${metric.accent}`}>{metric.value}</span>
                    </div>
                  ))}
                </section>
                <section className="bg-white border border-[#D9DFE5] rounded-xl p-5 sm:p-6 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9DFE5] pb-3">
                    <div>
                      <h3 className="font-bold text-base text-[#16202A]">Location performance</h3>
                      <p className="text-xs text-[#5B6875] mt-1">Compare completed sales, tips, and visit status for the selected period.</p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#5B6875]">{analyticsDateRange.label}</span>
                  </div>
                  {analyticsLocationStats.length === 0 ? (
                    <p className="py-6 text-center text-sm text-[#5B6875]">No visits found for this location and date range.</p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 items-stretch gap-3">
                      {analyticsLocationStats.map(location => {
                        const grossTotal = location.cash + location.credit;
                        const allLocationsGrossTotal = analyticsAllStats.cash + analyticsAllStats.credit;
                        const salesShare = allLocationsGrossTotal > 0
                          ? Math.round((grossTotal / allLocationsGrossTotal) * 100)
                          : 0;
                        return (
                          <article key={location.location} className="flex h-full flex-col rounded-xl border border-[#D9DFE5] p-4 space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <h4 className="font-bold text-[#16202A]">{location.name}</h4>
                                <p className="text-xs text-[#5B6875] mt-0.5">{location.orders} total visits</p>
                              </div>
                              <MapPin className="w-4 h-4 text-[#B3315A]" />
                            </div>
                            <div>
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-semibold text-[#5B6875]">Total sales</span>
                                {analyticsLocation === 'all' && (
                                  <span className="text-[11px] font-semibold text-[#5B6875]">{salesShare}% of sales</span>
                                )}
                              </div>
                              <div className="text-2xl font-extrabold font-mono text-[#B3315A]">{money(grossTotal)}</div>
                              <div className="h-1.5 mt-2 rounded-full bg-[#F2F4F6] overflow-hidden">
                                <div className="h-full rounded-full bg-[#B3315A]" style={{ width: `${salesShare}%` }} />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[#E9EDF1] pt-3 text-xs">
                              <div className="flex justify-between gap-2"><span className="text-[#5B6875]">Card transactions fee total</span><strong>{money(location.cardFees)}</strong></div>
                              <div className="flex justify-between gap-2"><span className="text-[#5B6875]">Clients served</span><strong>{location.n}</strong></div>
                              <div className="flex justify-between gap-2"><span className="text-[#5B6875]">Waiting</span><strong>{location.waiting}</strong></div>
                              <div className="flex justify-between gap-2"><span className="text-[#5B6875]">Tips</span><strong>{money(location.tips)}</strong></div>
                              <div className="flex justify-between gap-2"><span className="text-[#5B6875]">Cancelled</span><strong>{location.cancelled}</strong></div>
                              <div className="flex justify-between gap-2"><span className="text-[#5B6875]">Cash sales</span><strong>{money(location.cash)}</strong></div>
                              <div className="flex justify-between gap-2"><span className="text-[#5B6875]">Card sales</span><strong>{money(location.credit)}</strong></div>
                              <div className="flex justify-between gap-2"><span className="text-[#5B6875]">Gift cards redeemed</span><strong>{money(location.giftCardRedemptions)}</strong></div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="bg-white border border-[#D9DFE5] rounded-xl p-5 sm:p-6 shadow-xs space-y-3">
                  <div className="border-b border-[#D9DFE5] pb-3">
                    <h3 className="font-bold text-base text-[#16202A]">Staff performance</h3>
                    <p className="text-xs text-[#5B6875] mt-1">Completed visits and sales for the current location and date filters.</p>
                  </div>
                  {analyticsStaffStats.length === 0 ? (
                    <p className="py-5 text-center text-sm text-[#5B6875]">No completed visits in this period.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="complete-grid w-full min-w-[480px] text-xs">
                        <thead>
                          <tr className="border-b border-[#D9DFE5] text-[#5B6875] uppercase tracking-wide">
                            <th className="py-2 pr-3">Staff member</th>
                            <th className="py-2 px-2 text-right">Clients</th>
                            <th className="py-2 px-2 text-right">Service sales</th>
                            <th className="py-2 pl-2 text-right">Tips</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E9EDF1]">
                          {analyticsStaffStats.map(([name, stats]) => (
                            <tr key={name}>
                              <td className="py-3 pr-3 font-semibold text-[#16202A]">{name}</td>
                              <td className="py-3 px-2 text-right font-mono">{stats.n}</td>
                              <td className="py-3 px-2 text-right font-mono font-semibold">{money(stats.sales)}</td>
                              <td className="py-3 pl-2 text-right font-mono">{money(stats.tips)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

              </>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* VIEW 4: CLOSING REPORT (TILL SLIP) */}
        {/* =================================================================== */}
        {tab === 'report' && currentUser?.role === 'SUPER_ADMIN' && (
          <div className="space-y-6">
            {/* Filter Bar */}
            <div className="print-hidden p-4 bg-white border border-[#D9DFE5] rounded-xl flex flex-wrap items-end gap-3 shadow-xs">
              <div>
                <label htmlFor="report-from" className="block text-xs font-bold text-[#5B6875] mb-1">From</label>
                <input
                  id="report-from"
                  type="date"
                  value={reportFrom}
                  max={today}
                  onChange={event => {
                    setReportFrom(event.target.value);
                    setCountedDrawer('');
                    setConfirmReopen(false);
                  }}
                  className="px-3 py-1.5 bg-[#F2F4F6] border border-[#D9DFE5] rounded text-xs font-mono font-bold"
                />
              </div>
              <div>
                <label htmlFor="report-to" className="block text-xs font-bold text-[#5B6875] mb-1">To</label>
                <input
                  id="report-to"
                  type="date"
                  value={reportDate}
                  max={today}
                  onChange={e => {
                    setReportDate(e.target.value);
                    setCountedDrawer('');
                    setConfirmReopen(false);
                  }}
                  className="px-3 py-1.5 bg-[#F2F4F6] border border-[#D9DFE5] rounded text-xs font-mono font-bold"
                />
              </div>

              <fieldset className="min-w-[220px]">
                <legend className="block text-xs font-bold text-[#5B6875] mb-1">Locations</legend>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {settings.locations.map((name, location) => (
                    <label key={name} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16202A] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={reportLocs.includes(location)}
                        onChange={() => {
                          setReportLocs(current => {
                            if (current.includes(location)) {
                              return current.length > 1 ? current.filter(item => item !== location) : current;
                            }
                            return [...current, location].sort((a, b) => a - b);
                          });
                          setCountedDrawer('');
                          setConfirmReopen(false);
                        }}
                        className="accent-[#B3315A]"
                      />
                      {name}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="min-w-[220px] flex-1">
                <label htmlFor="report-search" className="block text-xs font-bold text-[#5B6875] mb-1">Find customer</label>
                <input
                  id="report-search"
                  type="search"
                  value={reportSearch}
                  onChange={event => setReportSearch(event.target.value)}
                  placeholder="Name, phone, service, or employee"
                  className="w-full px-3 py-1.5 bg-[#F2F4F6] border border-[#D9DFE5] rounded text-xs"
                />
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {reportFrom === reportDate && (
                  <span className={`px-3 py-1 rounded text-xs font-bold ${
                    selectedClosings.every(Boolean) ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                  }`}>
                    {selectedClosings.filter(Boolean).length} of {selectedClosings.length} {selectedClosings.length === 1 ? 'location closed' : 'locations closed'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleExportReportCsv}
                  disabled={!reportRangeValid}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#D9DFE5] bg-white text-xs font-semibold text-[#5B6875] hover:border-[#B3315A]/50 disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Excel
                </button>
              </div>
            </div>

            {!reportRangeValid && (
              <p role="alert" className="text-sm font-semibold text-rose-700">
                The start date must be on or before the end date.
              </p>
            )}

            <div className="print-closing-layout grid grid-cols-1 md:grid-cols-2 items-stretch gap-4">
              {/* Authentic Till Slip Receipt */}
              <section className="slip h-full min-w-0 shadow-sm space-y-2">
                <div className="text-center font-bold text-base tracking-wide uppercase">
                  {reportLocationLabel}
                </div>
                <div className="text-center text-xs text-[#5B6875]">
                  {reportFrom === reportDate ? longDay(reportDate) : `${reportFrom} — ${reportDate}`}
                </div>
                <div className="border-t-2 border-dashed border-[#D9DFE5] my-2" />

                <div className="ln text-xs">
                  <span>Customers served</span>
                  <span className="dots" />
                  <span className="font-bold font-mono">{reportStats.n}</span>
                </div>

                <div className="ln font-bold text-base py-1">
                  <span>Total sales</span>
                  <span className="dots" />
                  <span className="font-mono text-[#B3315A]">{money(reportStats.sales)}</span>
                </div>

                <div className="ln text-xs text-[#5B6875] pl-3">
                  <span>Gift-card sales</span>
                  <span className="dots" />
                  <span className="font-mono">{money(reportStats.giftCardSales)}</span>
                </div>

                <div className="ln text-xs text-[#5B6875] pl-3">
                  <span>Cash sales</span>
                  <span className="dots" />
                  <span className="font-mono">{money(reportStats.cash)}</span>
                </div>

                <div className="ln text-xs text-[#5B6875] pl-3">
                  <span>Card sales</span>
                  <span className="dots" />
                  <span className="font-mono">{money(reportStats.credit)}</span>
                </div>

                <div className="ln text-xs text-violet-800 pl-3">
                  <span>Gift cards redeemed</span>
                  <span className="dots" />
                  <span className="font-mono">{money(reportStats.giftCardRedemptions)}</span>
                </div>

                <div className="ln text-xs text-[#5B6875] pl-3">
                  <span>Card fees included</span>
                  <span className="dots" />
                  <span className="font-mono">{money(reportStats.cardFees)}</span>
                </div>

                <div className="border-t-2 border-dashed border-[#D9DFE5] my-2" />

                <div className="ln text-xs font-bold">
                  <span>Tips collected</span>
                  <span className="dots" />
                  <span className="font-mono">{money(reportStats.tips)}</span>
                </div>

                <div className="ln text-xs text-[#5B6875] pl-3">
                  <span>In cash</span>
                  <span className="dots" />
                  <span className="font-mono">{money(reportStats.tipCash)}</span>
                </div>

                <div className="ln text-xs text-[#5B6875] pl-3">
                  <span>On card</span>
                  <span className="dots" />
                  <span className="font-mono">{money(reportStats.tipCredit)}</span>
                </div>

                {reportStats.waiting > 0 && (
                  <>
                    <div className="border-t-2 border-dashed border-[#D9DFE5] my-2" />
                    <div className="ln text-xs text-amber-800">
                      <span>Still waiting in queue</span>
                      <span className="dots" />
                      <span className="font-bold">{reportStats.waiting}</span>
                    </div>
                  </>
                )}
              </section>

              <div className="flex min-w-0 flex-col gap-4">
                <section className="min-w-0 bg-white border border-[#D9DFE5] rounded-xl p-5 shadow-xs space-y-3">
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-[#16202A]">Client records</h3>
                    <p className="text-xs text-[#5B6875] mt-1">
                      Orders from {reportFrom} through {reportDate} at {reportLocationLabel}, including cancellations.
                    </p>
                  </div>
                  {filteredReportVisits.length === 0 ? (
                    <p className="text-xs text-[#5B6875]">
                      {reportVisits.length > 0 ? 'No records match this customer search.' : 'No client records in this range.'}
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="complete-grid w-full min-w-[1160px] text-xs">
                        <thead>
                          <tr className="border-b border-[#D9DFE5] text-left text-[#5B6875] uppercase tracking-wide">
                            <th className="py-2 pr-3">Date</th>
                            <th className="py-2 px-2">Location</th>
                            <th className="py-2 pr-3">Client</th>
                            <th className="py-2 px-2">Phone</th>
                            <th className="py-2 px-2">Services</th>
                            <th className="py-2 px-2 text-right">Amount</th>
                            <th className="py-2 px-2 text-right">Tip</th>
                            <th className="py-2 px-2">Payment</th>
                            <th className="py-2 px-2 text-right">Collected total</th>
                            <th className="py-2 px-2">Employee</th>
                            <th className="py-2 px-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E9EDF1]">
                          {filteredReportVisits.map(visit => (
                            <tr key={visit.id}>
                              <td className="py-2 pr-3 whitespace-nowrap">{visit.date} · {clock(visit.ts)}</td>
                              <td className="py-2 px-2">{locName(visit.loc)}</td>
                              <td className="py-2 pr-3 font-semibold text-[#16202A]">{visit.name}</td>
                              <td className="py-2 px-2 text-[#5B6875]">{visit.phone || '—'}</td>
                              <td className="py-2 px-2">{visit.services.join(', ')}</td>
                              <td className="py-2 px-2 text-right font-mono">{money(visit.amount)}</td>
                              <td className="py-2 px-2 text-right font-mono">{money(visit.tip)}</td>
                              <td className="py-2 px-2 capitalize">{visitPaymentLabel(visit)}</td>
                              <td className="py-2 px-2 text-right font-mono font-semibold">
                                {visit.status === 'done' ? money(visitCollectedTotal(visit)) : '—'}
                              </td>
                              <td className="py-2 px-2">{visit.employee || '—'}</td>
                              <td className="py-2 px-2 capitalize text-[#5B6875]">{visit.status.replace('_', ' ')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="min-w-0 bg-white border border-[#D9DFE5] rounded-xl p-5 shadow-xs space-y-3">
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-[#16202A]">Gift-card purchases</h3>
                    <p className="text-xs text-[#5B6875] mt-1">
                      Paid gift cards are reported on their payment date, not when redeemed for a service.
                    </p>
                  </div>
                  {filteredReportGiftCardSales.length === 0 ? (
                    <p className="text-xs text-[#5B6875]">
                      {reportGiftCardSales.length > 0 ? 'No purchases match this customer search.' : 'No paid gift-card purchases in this range.'}
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="complete-grid w-full min-w-[680px] text-xs">
                        <thead>
                          <tr className="border-b border-[#D9DFE5] text-left text-[#5B6875] uppercase tracking-wide">
                            <th className="py-2 pr-3">Paid date</th>
                            <th className="py-2 px-2">Location</th>
                            <th className="py-2 px-2">Buyer</th>
                            <th className="py-2 px-2">Services</th>
                            <th className="py-2 px-2">Payment</th>
                            <th className="py-2 px-2 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E9EDF1]">
                          {filteredReportGiftCardSales.map(purchase => (
                            <tr key={purchase.id}>
                              <td className="py-2 pr-3 whitespace-nowrap">{purchase.paidDate}</td>
                              <td className="py-2 px-2">{locName(purchase.loc)}</td>
                              <td className="py-2 px-2 font-semibold text-[#16202A]">{purchase.buyerName}</td>
                              <td className="py-2 px-2">{purchase.services.join(', ')}</td>
                              <td className="py-2 px-2 capitalize">{purchase.paymentMethod}</td>
                              <td className="py-2 px-2 text-right font-mono font-semibold">{money(purchase.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Employee Breakdown Table */}
                <section className="min-w-0 bg-white border border-[#D9DFE5] rounded-xl p-5 shadow-xs space-y-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[#16202A]">
                    By Employee
                  </h3>
                  {Object.keys(reportStats.by).length === 0 ? (
                    <p className="text-xs text-[#5B6875]">No finished treatments for this date.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="complete-grid w-full text-xs">
                        <thead>
                          <tr className="border-b border-[#D9DFE5] text-[#5B6875] font-bold">
                            <th className="py-2">Employee</th>
                            <th className="py-2 text-right">Clients</th>
                            <th className="py-2 text-right">Sales</th>
                            <th className="py-2 text-right">Tips</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D9DFE5]">
                          {Object.keys(reportStats.by).map(emp => {
                            const b = reportStats.by[emp];
                            return (
                              <tr key={emp}>
                                <td className="py-2 font-semibold text-[#16202A]">{emp}</td>
                                <td className="py-2 text-right font-mono">{b.n}</td>
                                <td className="py-2 text-right font-mono font-bold">{money(b.sales)}</td>
                                <td className="py-2 text-right font-mono text-[#5B6875]">{money(b.tips)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Close the Day Drawer Section */}
                <section className="min-w-0 bg-white border border-[#D9DFE5] rounded-xl p-5 shadow-xs space-y-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[#16202A]">
                    Close the Day
                  </h3>

                  {!reportRangeValid ? (
                    <p className="text-xs text-rose-700">Choose a valid date range first.</p>
                  ) : reportFrom !== reportDate ? (
                    <p className="text-xs text-[#5B6875]">
                      Daily closing and reconciliation are available when the report covers a single date.
                    </p>
                  ) : reportLocs.length > 1 ? (
                    <div className="space-y-3">
                      <p className="text-xs text-[#5B6875]">
                        This report combines multiple locations. Select one location above to close or reopen its day.
                      </p>
                      <ul className="space-y-1.5 text-xs">
                        {reportLocs.map((location, index) => {
                          const closing = selectedClosings[index];
                          return (
                            <li key={location} className="flex items-center justify-between gap-3">
                              <span>{locName(location)}</span>
                              <span className={closing ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                                {closing ? `Closed ${clock(closing.closedTs)}` : 'Open'}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                      <button
                        type="button"
                        onClick={handleCopySlip}
                        className="px-3 py-2 bg-white border border-[#D9DFE5] text-xs font-semibold rounded hover:bg-[#F2F4F6] flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy combined summary</span>
                      </button>
                    </div>
                  ) : currentClosing ? (
                    <div className="space-y-3">
                      <p className="text-xs text-[#5B6875]">
                        Closed at {clock(currentClosing.closedTs)}. Totals saved to database: {money(currentClosing.sales)} from {currentClosing.customers} clients.
                      </p>
                      {currentClosing.counted != null && (
                        <p className="text-xs font-mono">
                          Cash counted: {money(currentClosing.counted)} against {money(currentClosing.expected)} expected:{' '}
                          <strong className={Math.abs((currentClosing.counted || 0) - (currentClosing.expected || 0)) < 0.01 ? 'text-emerald-700' : 'text-rose-700'}>
                            {Math.abs((currentClosing.counted || 0) - (currentClosing.expected || 0)) < 0.01
                              ? 'matches'
                              : `${(currentClosing.counted || 0) > (currentClosing.expected || 0) ? 'over by' : 'short by'} ${money(Math.abs((currentClosing.counted || 0) - (currentClosing.expected || 0)))}`}
                          </strong>
                        </p>
                      )}

                      {confirmReopen ? (
                        <div className="flex gap-2 pt-2">
                          <button
                            type="button"
                            onClick={handleReopenDay}
                            className="px-3 py-1.5 bg-red-600 text-white text-xs font-bold rounded cursor-pointer"
                          >
                            Yes, Reopen Day
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmReopen(false)}
                            className="px-3 py-1.5 bg-white border border-[#D9DFE5] text-xs font-semibold rounded cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmReopen(true)}
                          className="px-3 py-1.5 bg-white border border-[#D9DFE5] text-xs font-semibold rounded hover:bg-[#F2F4F6] cursor-pointer"
                        >
                          Reopen day
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <label className="block text-xs font-bold text-[#5B6875]">
                          Cash counted in the drawer (optional)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={countedDrawer}
                          onChange={e => setCountedDrawer(e.target.value)}
                          placeholder={money(reportStats.cash + reportStats.tipCash)}
                          className="w-full p-2 bg-[#F2F4F6] border border-[#D9DFE5] rounded text-xs font-mono font-bold"
                        />
                        <p className="text-[11px] text-[#5B6875]">
                          Expected in drawer: {money(reportStats.cash + reportStats.tipCash)} (cash sales + cash tips).
                        </p>
                      </div>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleCloseDay}
                          disabled={isClosingDay}
                          className="px-4 py-2 bg-[#B3315A] hover:bg-[#9B254A] text-white text-xs font-bold rounded cursor-pointer disabled:opacity-50"
                        >
                          {isClosingDay ? 'Saving...' : 'Close day'}
                        </button>
                        <button
                          type="button"
                          onClick={handleCopySlip}
                          className="px-3 py-2 bg-white border border-[#D9DFE5] text-xs font-semibold rounded hover:bg-[#F2F4F6] flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy summary</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>

              </div>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* VIEW 4: OWNER / EXECUTIVE ADMIN (VISUAL BARS, P&L, SLAs, NPS, AUDIT) */}
        {/* =================================================================== */}
        {tab === 'owner' && currentUser?.role === 'SUPER_ADMIN' && (
          <div className="space-y-6">
            {/* Top Consolidated Metrics */}
            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[#D9DFE5] pb-3">
                <h2 className="text-xl font-bold font-serif text-[#16202A]">
                  Today Across Both Michigan Studios
                </h2>
                <span className="text-xs text-[#5B6875] font-mono">{longDay(today)}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="flex min-h-24 flex-col justify-between p-4 bg-[#F2F4F6] rounded-lg text-center">
                  <span className="text-[10px] uppercase tracking-wider text-[#5B6875] font-bold block">Clients Served</span>
                  <span className="text-3xl font-extrabold text-[#16202A] font-mono tabular-nums">{todayAllStats.n}</span>
                </div>
                <div className="flex min-h-24 flex-col justify-between p-4 bg-[#F2F4F6] rounded-lg text-center">
                  <span className="text-[10px] uppercase tracking-wider text-[#5B6875] font-bold block">Total Sales</span>
                  <span className="text-3xl font-extrabold text-[#B3315A] font-mono tabular-nums">{money(todayAllStats.sales)}</span>
                </div>
                <div className="flex min-h-24 flex-col justify-between p-4 bg-[#F2F4F6] rounded-lg text-center">
                  <span className="text-[10px] uppercase tracking-wider text-[#5B6875] font-bold block">Specialist Tips</span>
                  <span className="text-3xl font-extrabold text-teal-800 font-mono tabular-nums">{money(todayAllStats.tips)}</span>
                </div>
              </div>
            </section>

            {/* Studio Cards (Battle Creek & Jackson) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[0, 1].map(l => {
                const locVs = visits.filter(v => v.loc === l);
                const locGiftCardSales = todayGiftCardSales.filter(purchase => purchase.loc === l);
                const s = computeStats(locVs, locGiftCardSales);
                const cl = closings.find(c => c.id === `${l}_${today}`);

                return (
                  <div key={l} className="bg-white border border-[#D9DFE5] rounded-xl p-5 shadow-xs space-y-3 border-t-4 border-t-[#B3315A]">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-base text-[#16202A]">{locName(l)} Studio</h3>
                      <span className={`px-2 py-0.5 text-[10px] font-bold rounded ${cl ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                        {cl ? 'Closed' : 'Open'}
                      </span>
                    </div>

                    <div className="text-2xl font-bold font-mono text-[#16202A]">{money(s.sales)}</div>

                    <div className="space-y-1 text-xs text-[#5B6875] border-t border-[#D9DFE5] pt-2">
                      <div className="flex justify-between">
                        <span>Clients served:</span>
                        <strong className="text-[#16202A] font-mono">{s.n}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Cash sales:</span>
                        <span className="font-mono">{money(s.cash)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Card sales:</span>
                        <span className="font-mono">{money(s.credit)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Tips:</span>
                        <span className="font-mono">{money(s.tips)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Waiting now:</span>
                        <span className="font-mono font-bold text-[#B3315A]">{s.waiting}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 shadow-xs space-y-4">
              <div className="border-b border-[#D9DFE5] pb-3">
                <h3 className="font-bold text-base text-[#16202A]">Today&apos;s client activity</h3>
                <p className="text-xs text-[#5B6875] mt-1">
                  Active orders, cancelled orders, and completed checkouts at both studios.
                </p>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {[0, 1].map(location => {
                  const locationVisits = visits.filter(visit => visit.loc === location);
                  const active = locationVisits
                    .filter(visit => visit.status === 'waiting' || visit.status === 'in_service')
                    .sort((a, b) => a.ts - b.ts);
                  const cancelled = locationVisits
                    .filter(visit => visit.status === 'cancelled')
                    .sort((a, b) => b.ts - a.ts);
                  const served = locationVisits
                    .filter(visit => visit.status === 'done')
                    .sort((a, b) => a.ts - b.ts);

                  return (
                    <div key={location} className="border border-[#D9DFE5] rounded-lg p-4 space-y-4">
                      <h4 className="font-bold text-sm text-[#16202A]">{locName(location)} Studio</h4>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h5 className="text-xs font-bold text-[#5B6875] uppercase">Active orders</h5>
                          <span className="text-[11px] text-[#5B6875]">{active.length}</span>
                        </div>
                        {active.length === 0 ? (
                          <p className="text-xs text-[#7A8692]">No active orders.</p>
                        ) : active.map(visit => (
                          <article key={visit.id} className="p-3 bg-[#F2F4F6] rounded-lg text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <strong className="text-sm text-[#16202A]">{visit.name}</strong>
                                <span className="ml-2 font-mono text-[#5B6875]">{visit.phone || 'No phone provided'}</span>
                              </div>
                              <span className="font-mono text-[#5B6875]">{clock(visit.ts)}</span>
                            </div>
                            <p className="mt-1 text-[#5B6875]">{visit.services.join(', ')}</p>
                            <span className={`inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              visit.status === 'in_service' ? 'bg-teal-100 text-teal-800' : 'bg-amber-100 text-amber-900'
                            }`}>
                              {visit.status === 'in_service' ? 'In service' : 'Waiting'}
                            </span>
                          </article>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h5 className="text-xs font-bold text-rose-700 uppercase">Cancelled orders</h5>
                          <span className="text-[11px] text-rose-700">{cancelled.length}</span>
                        </div>
                        {cancelled.length === 0 ? (
                          <p className="text-xs text-[#7A8692]">No cancelled orders today.</p>
                        ) : cancelled.map(visit => (
                          <article key={visit.id} className="p-3 bg-rose-50 rounded-lg text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <strong className="text-sm text-[#16202A]">{visit.name}</strong>
                                <span className="ml-2 font-mono text-[#5B6875]">{visit.phone || 'No phone provided'}</span>
                              </div>
                              <span className="font-mono text-[#5B6875]">{clock(visit.ts)}</span>
                            </div>
                            <p className="mt-1 text-[#5B6875]">{visit.services.join(', ')}</p>
                            <p className="mt-1 font-semibold text-rose-800">
                              Reason: {visit.cancellationReason || 'No reason recorded'}
                            </p>
                          </article>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h5 className="text-xs font-bold text-[#5B6875] uppercase">Served today</h5>
                          <span className="text-[11px] text-[#5B6875]">{served.length} finished</span>
                        </div>
                        {served.length === 0 ? (
                          <p className="text-xs text-[#7A8692]">No completed checkouts yet today.</p>
                        ) : served.map(visit => (
                          <article key={visit.id} className="p-3 bg-[#F2F4F6] rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div>
                              <strong className="text-sm text-[#16202A]">{visit.name}</strong>
                              <span className="ml-2 font-mono text-[#5B6875]">by {visit.employee || 'Staff'}</span>
                              <p className="mt-0.5 text-[11px] text-[#5B6875]">{visit.services.join(', ')}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                visit.pay === 'gift-card'
                                  ? 'bg-violet-100 text-violet-800'
                                  : visit.pay === 'cash'
                                    ? 'bg-teal-100 text-teal-800'
                                    : 'bg-rose-100 text-[#B3315A]'
                              }`}>
                                {visitPaymentLabel(visit)}
                              </span>
                              <span className="font-bold font-mono">{money(visit.amount + visitCardFee(visit))}</span>
                              {visit.tip > 0 && (
                                <span className="text-[#5B6875] font-mono">+ {money(visit.tip)} tip</span>
                              )}
                              <span className="font-bold font-mono text-[#B3315A]">
                                Total: {money(visitCollectedTotal(visit))}
                              </span>
                            </div>
                          </article>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 shadow-xs space-y-4">
              <div className="border-b border-[#D9DFE5] pb-3">
                <h3 className="font-bold text-base text-[#16202A]">Orders &amp; Revenue Insights</h3>
                <p className="text-xs text-[#5B6875] mt-1">
                  Daily, weekly, and month-to-date totals for each studio and both studios combined. Gift-card sales are counted when paid, not redeemed.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="complete-grid w-full min-w-[760px] text-xs">
                  <thead>
                    <tr className="border-b border-[#D9DFE5] text-[#5B6875] uppercase tracking-wide">
                      <th className="py-2 pr-3">Period</th>
                      <th className="py-2 pr-3">Location</th>
                      <th className="py-2 px-2 text-right">Orders</th>
                      <th className="py-2 px-2 text-right">Completed</th>
                      <th className="py-2 px-2 text-right">Open</th>
                      <th className="py-2 px-2 text-right">Cancelled</th>
                      <th className="py-2 px-2 text-right">Total sales</th>
                      <th className="py-2 px-2 text-right">Tips</th>
                      <th className="py-2 pl-2 text-right">Collected total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9EDF1]">
                    {periodInsights.map(insight => (
                      <tr key={`${insight.period}-${insight.location}`}>
                        <td className="py-2.5 pr-3">
                          <strong className="text-[#16202A]">{insight.period}</strong>
                          <span className="block text-[10px] text-[#7A8692]">{insight.range}</span>
                        </td>
                        <td className={`py-2.5 pr-3 ${insight.location === 'All locations' ? 'font-bold text-[#16202A]' : 'text-[#5B6875]'}`}>
                          {insight.location}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono">{insight.orders}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{insight.n}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{insight.waiting + insight.inService}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{insight.cancelled}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{money(insight.sales)}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{money(insight.tips)}</td>
                        <td className="py-2.5 pl-2 text-right font-mono font-bold text-[#B3315A]">
                          {money(insight.sales + insight.cardFees + insight.tips)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 shadow-xs space-y-4">
              <div className="border-b border-[#D9DFE5] pb-3">
                <h3 className="font-bold text-base text-[#16202A]">Weekly sales overview</h3>
                <p className="text-xs text-[#5B6875] mt-1">Service sales excluding gift-card redemptions, plus paid gift-card sales, and estimated operating costs for the last 7 days.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                <div className="flex min-h-28 flex-col justify-between p-4 bg-[#F2F4F6] rounded-lg text-center">
                  <span className="text-[10px] uppercase font-bold text-[#5B6875]">Total sales · last 7 days</span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#16202A]">{money(overviewPnl.grossSales)}</span>
                  <span className="text-[10px] text-[#5B6875]">{overviewPnl.completedCount} completed treatments</span>
                </div>
                <div className="flex min-h-28 flex-col justify-between p-4 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-center">
                  <span className="text-[10px] uppercase font-bold text-[#5B6875]">Operating-cost estimate · 15%</span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#5B6875]">{money(overviewPnl.operatingCostEstimate)}</span>
                  <span className="text-[10px] text-[#5B6875]">Estimate only</span>
                </div>
              </div>
            </section>

            {/* QUALITY SLAs & NPS (CALCULATED FROM MONGODB) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* SLAs */}
              <section className="bg-white border border-[#D9DFE5] rounded-xl p-5 shadow-xs space-y-3">
                <h3 className="font-bold text-sm uppercase text-[#16202A]">Operational SLAs</h3>
                {(() => {
                  const doneToday = visits.filter(v => v.status === 'done');
                  if (doneToday.length === 0) {
                    return (
                      <div className="p-4 text-center text-xs text-[#5B6875] border border-dashed border-[#D9DFE5] rounded-lg">
                        No treatments completed yet today. SLAs calculate live from MongoDB as tickets are finalized.
                      </div>
                    );
                  }

                  const waitTimes = doneToday.map(v => Math.max(0, Math.round(((v.doneTs || v.ts) - v.ts) / 60000)));
                  const avgWait = Math.round(waitTimes.reduce((a, b) => a + b, 0) / waitTimes.length);
                  const under15 = waitTimes.filter(w => w <= 15).length;
                  const under15Pct = Math.round((under15 / doneToday.length) * 100);

                  return (
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between items-center py-1 border-b border-[#D9DFE5]">
                        <span>Average Wait Time:</span>
                        <strong className="text-emerald-700 font-mono">{avgWait} mins</strong>
                      </div>
                      <div className="flex justify-between items-center py-1 border-b border-[#D9DFE5]">
                        <span>Turnaround (&le; 15 mins):</span>
                        <strong className="text-emerald-700 font-mono">{under15Pct}% On-Target</strong>
                      </div>
                      <div className="flex justify-between items-center py-1 border-b border-[#D9DFE5]">
                        <span>Treatments Completed Today:</span>
                        <strong className="text-emerald-700 font-mono">{doneToday.length}</strong>
                      </div>
                      <div className="flex justify-between items-center py-1">
                        <span>Zero Double-Booking:</span>
                        <strong className="text-emerald-700 font-mono">100% Guaranteed</strong>
                      </div>
                    </div>
                  );
                })()}
              </section>

              {/* NPS */}
              <section className="bg-white border border-[#D9DFE5] rounded-xl p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm uppercase text-[#16202A]">Client NPS Score</h3>
                  <span className="text-sm font-bold font-mono text-[#5B6875]">0 Reviews</span>
                </div>
                <p className="text-xs text-[#5B6875]">
                  No survey responses in MongoDB yet. Ratings and NPS calculate live upon customer review submission without synthetic padding.
                </p>
                <div className="w-full h-2 bg-[#E9EDF1] rounded-full overflow-hidden" />
                <div className="flex justify-between text-[10px] text-[#5B6875] font-semibold">
                  <span>0% Promoters</span>
                  <span>0% Passives</span>
                  <span>0% Detractors</span>
                </div>
              </section>
            </div>

            <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9DFE5] pb-3">
                <div>
                  <h3 className="font-bold text-base text-[#16202A]">Gift cards pending redemption</h3>
                  <p className="text-xs text-[#5B6875] mt-1">
                    Active gift cards with remaining balances, including their codes.
                  </p>
                </div>
                <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-bold text-violet-800">
                  {redeemableGiftCards.length} remaining
                </span>
              </div>
              {redeemableGiftCards.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#D9DFE5] p-5 text-center text-xs text-[#5B6875]">
                  No gift cards are currently awaiting redemption.
                </p>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                  {redeemableGiftCards.map(giftCard => (
                    <article key={giftCard.id} className="rounded-lg border border-[#D9DFE5] bg-[#F8F9FA] p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-sm text-[#16202A]">{giftCard.buyerName}</p>
                          <p className="text-xs text-[#5B6875]">
                            {giftCard.buyerPhone || 'No phone provided'}
                            {giftCard.recipientName ? ` · For ${giftCard.recipientName}` : ''}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-[#5B6875]">
                          {locName(giftCard.loc)} · Paid {giftCard.paidDate || 'date unavailable'}
                        </span>
                      </div>
                      <p className="text-xs text-[#5B6875]">{giftCard.services.join(', ')}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D9DFE5] pt-3">
                        <div>
                          <p className="font-mono text-sm font-bold tracking-wide text-[#16202A]">
                            {giftCard.giftCode || 'Code unavailable'}
                          </p>
                          <p className="text-xs text-[#5B6875]">
                            Remaining {money(giftCard.balanceAmount)} of {money(giftCard.amount)}
                          </p>
                        </div>
                        {giftCard.giftCode && (
                          <button
                            type="button"
                            onClick={() => handleCopyGiftCardCode(giftCard.giftCode!)}
                            className="rounded border border-[#D9DFE5] bg-white px-3 py-2 text-xs font-bold text-[#5B6875] hover:text-[#B3315A] cursor-pointer"
                          >
                            Copy code
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* =================================================================== */}
        {/* VIEW 5: SETTINGS (ADMIN ONLY) */}
        {/* =================================================================== */}
        {tab === 'settings' && currentUser?.role === 'SUPER_ADMIN' && (
          <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 shadow-xs space-y-5">
            <div>
              <h2 className="text-xl font-bold font-serif text-[#16202A]">Shop Settings</h2>
              <p className="text-xs text-[#5B6875]">These settings apply across both devices and both Michigan studios.</p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#5B6875] mb-1">
                  Employees (one name per line)
                </label>
                <textarea
                  rows={4}
                  value={staffText}
                  onChange={e => {
                    staffTextDirtyRef.current = true;
                    setStaffText(e.target.value);
                  }}
                  className="w-full p-3 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-xs font-medium"
                />
              </div>

              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={isSavingStaff}
                className="px-5 py-2.5 bg-[#B3315A] text-white text-xs font-bold rounded-lg cursor-pointer hover:bg-[#9B254A] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSavingStaff ? 'Saving…' : 'Save Staff Settings'}
              </button>
            </div>
          </section>
        )}

        {tab === 'settings' && currentUser?.role === 'SUPER_ADMIN' && (
          <section className="bg-white border border-[#D9DFE5] rounded-xl p-6 shadow-xs space-y-5">
            <div>
              <h2 className="text-xl font-bold font-serif text-[#16202A]">Services &amp; Prices</h2>
              <p className="text-xs text-[#5B6875] mt-1">
                Prices use the shared default until a location-specific price is saved. Changes apply to new orders at that location; existing orders keep their original price.
              </p>
            </div>
            {pricingLocked && (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
                Service and price changes are locked while any order is in progress. Complete or cancel all open orders at every location to unlock editing.
              </p>
            )}

            <div className="max-w-xs">
              <label htmlFor="service-price-location" className="block text-xs font-bold text-[#5B6875] mb-1">
                Edit prices for location
              </label>
              <select
                id="service-price-location"
                value={servicePriceLocation}
                onChange={event => {
                  setServicePriceLocation(Number(event.target.value));
                  setDeletingServiceName(null);
                }}
                className="w-full p-2.5 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-semibold"
              >
                {settings.locations.map((name, index) => (
                  <option key={name} value={index}>{name}</option>
                ))}
              </select>
            </div>

            <form onSubmit={handleSaveService} className="grid grid-cols-1 sm:grid-cols-[1fr_150px_auto] gap-3 items-end">
              <div>
                <label htmlFor="service-name" className="block text-xs font-bold text-[#5B6875] mb-1">Service name</label>
                <input
                  id="service-name"
                  required
                  maxLength={100}
                  disabled={pricingLocked}
                  value={serviceNameDraft}
                  onChange={event => setServiceNameDraft(event.target.value)}
                  placeholder="e.g. Eyebrow threading"
                  className="w-full p-2.5 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm"
                />
              </div>
              <div>
                <label htmlFor="service-price" className="block text-xs font-bold text-[#5B6875] mb-1">Default price ($)</label>
                <input
                  id="service-price"
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  disabled={pricingLocked}
                  value={servicePriceDraft}
                  onChange={event => setServicePriceDraft(event.target.value)}
                  placeholder="0.00"
                  className="w-full p-2.5 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={pricingLocked}
                className="px-4 py-2.5 bg-[#B3315A] text-white text-xs font-bold rounded-lg cursor-pointer hover:bg-[#9B254A] disabled:bg-[#E9EDF1] disabled:text-[#7A8692] disabled:cursor-not-allowed"
              >
                Add service
              </button>
            </form>

            <div className="divide-y divide-[#E9EDF1] border-y border-[#E9EDF1]">
              {settings.services.map(service => (
                <div key={service.n} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-semibold text-[#16202A]">{service.n}</p>
                    <p className="text-[11px] text-[#5B6875]">
                      {service.locationPrices?.[String(servicePriceLocation)] === undefined
                        ? `Using shared default at ${money(service.p)}`
                        : `Custom price for ${locName(servicePriceLocation)} only`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-xs text-[#5B6875]">
                      <span>{settings.currency}</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        disabled={pricingLocked}
                        aria-label={`${service.n} price for ${locName(servicePriceLocation)}`}
                        value={servicePriceDrafts[`${servicePriceLocation}:${service.n}`] ?? String(servicePrice(service, servicePriceLocation))}
                        onChange={event => {
                          setServicePriceDrafts(current => ({
                            ...current,
                            [`${servicePriceLocation}:${service.n}`]: event.target.value
                          }));
                          setDeletingServiceName(null);
                        }}
                        className="w-28 p-2 bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-sm font-mono text-[#16202A] disabled:bg-[#E9EDF1] disabled:text-[#7A8692]"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleSaveServicePrice(service.n)}
                      disabled={
                        pricingLocked ||
                        servicePriceDrafts[`${servicePriceLocation}:${service.n}`] === undefined ||
                        Number(servicePriceDrafts[`${servicePriceLocation}:${service.n}`]) === servicePrice(service, servicePriceLocation)
                      }
                      className="px-3 py-2 bg-[#B3315A] text-white rounded-lg text-xs font-semibold hover:bg-[#9B254A] disabled:bg-[#E9EDF1] disabled:text-[#7A8692] disabled:cursor-not-allowed cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteService(service.n)}
                      disabled={pricingLocked}
                      className={`px-3 py-1.5 border rounded text-xs font-semibold cursor-pointer disabled:bg-[#E9EDF1] disabled:border-[#E9EDF1] disabled:text-[#7A8692] disabled:cursor-not-allowed ${
                        deletingServiceName === service.n
                          ? 'bg-red-700 border-red-700 text-white'
                          : 'border-red-200 text-red-700 hover:bg-red-50'
                      }`}
                    >
                      {deletingServiceName === service.n ? 'Confirm delete' : 'Delete'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {settings.services.some(service => Object.keys(service.locationPrices || {}).length > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E9EDF1] pt-4">
                <p className="text-xs text-[#5B6875]">
                  Apply {locName(servicePriceLocation)} prices as the shared default for every location:
                </p>
                <button
                  type="button"
                  onClick={handleUpdateDefaultGlobally}
                  disabled={pricingLocked}
                  className="px-3 py-2 border border-[#D9DFE5] text-[#5B6875] rounded-lg text-xs font-semibold hover:border-[#B3315A]/50 cursor-pointer disabled:bg-[#E9EDF1] disabled:text-[#7A8692] disabled:cursor-not-allowed"
                >
                  Update default globally
                </button>
              </div>
            )}
          </section>
        )}
        </motion.div>

        {/* =================================================================== */}
        {/* FOOTER: ADMIN / STAFF SIGN-IN AT THE VERY LAST */}
        {/* =================================================================== */}
        <footer className="app-footer pt-8 border-t border-[#D9DFE5]/60 flex flex-col items-center justify-center gap-3 text-xs text-[#5B6875]">
          <div className="flex flex-wrap items-center justify-center gap-4">
            {!currentUser ? (
              <button
                type="button"
                onClick={() => setIsStaffModalOpen(true)}
                className="px-4 py-2 bg-white hover:bg-[#F2F4F6] border border-[#D9DFE5] rounded-lg text-xs font-semibold text-[#16202A] flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
              >
                <Lock className="w-3.5 h-3.5 text-[#B3315A]" />
                <span>Staff / Admin Sign In</span>
              </button>
            ) : (
              <div className="flex items-center gap-3 bg-white px-4 py-2 rounded-lg border border-[#D9DFE5] shadow-2xs">
                <span className="font-semibold text-[#16202A] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>{currentUser.fullName} ({currentUser.role === 'SUPER_ADMIN' ? 'HQ Admin' : locName(loc)})</span>
                </span>
                <span>·</span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-red-700 hover:underline cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>

          <p className="text-[11px] text-[#5B6875]">
            Served more than a decade in Battle Creek and Jackson area.
          </p>
          <p className="text-[11px] text-[#5B6875]">
            Perfect Browlines · 5775 Beckley Rd, Battle Creek, MI &amp; 1850 W Michigan Ave, Jackson, MI
          </p>
        </footer>
      </div>

      {/* MODALS */}
      {isDeleteModalOpen && currentUser?.role === 'SUPER_ADMIN' && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#111820]/70 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-range-title"
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_28px_90px_rgba(0,0,0,0.35)]"
          >
            <header className="relative overflow-hidden bg-gradient-to-br from-[#4A1225] via-rose-800 to-[#B3315A] px-6 py-6 text-white sm:px-8">
              <div className="absolute -right-7 -top-12 h-36 w-36 rounded-full border border-white/10" />
              <div className="relative flex items-start gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 shadow-inner">
                  <Trash2 className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-rose-100">
                    Admin · Permanent action
                  </p>
                  <h2 id="delete-range-title" className="mt-1 font-serif text-2xl font-bold">
                    {deleteModalStep === 'range' ? 'Choose records to delete' : 'Review before deletion'}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-white/75">
                    {deleteModalStep === 'range'
                      ? 'Choose a date range and location. You will review the matching records before anything is removed.'
                      : 'Confirm the exact scope below. Deleted visits and matching daily closings cannot be restored.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  aria-label="Close delete records dialog"
                  disabled={isDeletingRange}
                  className="relative rounded-lg p-2 text-white/75 transition hover:bg-white/10 hover:text-white disabled:opacity-50 cursor-pointer"
                >
                  <span className="text-xl leading-none">×</span>
                </button>
              </div>
              <div className="relative mt-5 flex items-center gap-2">
                <span className="h-1.5 flex-1 rounded-full bg-white/90" />
                <span className={`h-1.5 flex-1 rounded-full ${deleteModalStep === 'confirm' ? 'bg-white/90' : 'bg-white/25'}`} />
                <span className="ml-1 text-[10px] font-bold uppercase tracking-wider text-white/75">
                  {deleteModalStep === 'range' ? 'Step 1 of 2' : 'Step 2 of 2'}
                </span>
              </div>
            </header>

            {deleteModalStep === 'range' ? (
              <div className="space-y-5 p-6 sm:p-8">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="delete-range-from" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#5B6875]">
                      Start date
                    </label>
                    <input
                      id="delete-range-from"
                      type="date"
                      value={deleteRangeFrom}
                      max={today}
                      onChange={event => setDeleteRangeFrom(event.target.value)}
                      className="w-full rounded-lg border border-[#D9DFE5] bg-[#F8F9FA] px-3 py-2.5 text-sm font-semibold text-[#16202A] outline-none focus:border-rose-500 focus:ring-4 focus:ring-rose-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="delete-range-to" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#5B6875]">
                      End date
                    </label>
                    <input
                      id="delete-range-to"
                      type="date"
                      value={deleteRangeTo}
                      max={today}
                      onChange={event => setDeleteRangeTo(event.target.value)}
                      className="w-full rounded-lg border border-[#D9DFE5] bg-[#F8F9FA] px-3 py-2.5 text-sm font-semibold text-[#16202A] outline-none focus:border-rose-500 focus:ring-4 focus:ring-rose-100"
                    />
                  </div>
                </div>

                <fieldset>
                  <legend className="mb-2 block text-xs font-bold uppercase tracking-wide text-[#5B6875]">
                    Locations
                  </legend>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {settings.locations.map((name, location) => (
                      <label
                        key={name}
                        className={`flex items-center gap-3 rounded-lg border p-3 text-sm font-semibold transition-colors cursor-pointer ${
                          deleteRangeLocations.includes(location)
                            ? 'border-rose-300 bg-rose-50 text-rose-900'
                            : 'border-[#D9DFE5] bg-white text-[#5B6875] hover:border-rose-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={deleteRangeLocations.includes(location)}
                          onChange={() => setDeleteRangeLocations(current => {
                            if (current.includes(location)) {
                              return current.length > 1 ? current.filter(item => item !== location) : current;
                            }
                            return [...current, location].sort((a, b) => a - b);
                          })}
                          className="h-4 w-4 accent-rose-700"
                        />
                        {name}
                      </label>
                    ))}
                  </div>
                </fieldset>

                {deleteRangeFrom > deleteRangeTo && (
                  <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                    The start date must be on or before the end date.
                  </p>
                )}

                <div className="flex flex-col-reverse gap-2 border-t border-[#E9EDF1] pt-4 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setIsDeleteModalOpen(false)}
                    className="rounded-lg border border-[#D9DFE5] bg-white px-4 py-2.5 text-sm font-semibold text-[#5B6875] transition hover:bg-[#F2F4F6] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleReviewDeletion}
                    disabled={deleteRangeFrom > deleteRangeTo || deleteRangeLocations.length === 0 || isPreparingDeletion}
                    className="rounded-lg bg-gradient-to-r from-rose-800 to-[#B3315A] px-5 py-2.5 text-sm font-bold text-white shadow-md shadow-rose-900/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    {isPreparingDeletion ? 'Loading matching records...' : 'Review matching records'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-5 p-6 sm:p-8">
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-rose-950">
                        {deletePreviewVisits.length} visit record(s) match this selection
                      </p>
                      <p className="text-xs leading-relaxed text-rose-900/80">
                        All visit records and daily closing records for the selected dates and locations will be permanently deleted. Customer search filters are not applied.
                      </p>
                    </div>
                  </div>
                </div>

                <dl className="grid grid-cols-1 gap-3 rounded-xl border border-[#E9EDF1] bg-[#F8F9FA] p-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-[#7A8692]">Date range</dt>
                    <dd className="mt-1 font-semibold text-[#16202A]">{deleteRangeFrom} — {deleteRangeTo}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-[#7A8692]">Locations</dt>
                    <dd className="mt-1 font-semibold text-[#16202A]">
                      {deleteRangeLocations.map(location => locName(location)).join(', ')}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-col-reverse gap-2 border-t border-[#E9EDF1] pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    onClick={() => setDeleteModalStep('range')}
                    disabled={isDeletingRange}
                    className="rounded-lg border border-[#D9DFE5] bg-white px-4 py-2.5 text-sm font-semibold text-[#5B6875] transition hover:bg-[#F2F4F6] disabled:opacity-50 cursor-pointer"
                  >
                    Change date range
                  </button>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => setIsDeleteModalOpen(false)}
                      disabled={isDeletingRange}
                      className="rounded-lg border border-[#D9DFE5] bg-white px-4 py-2.5 text-sm font-semibold text-[#5B6875] transition hover:bg-[#F2F4F6] disabled:opacity-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteReportRange}
                      disabled={isDeletingRange}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-rose-800 px-5 py-2.5 text-sm font-bold text-white shadow-md shadow-rose-900/20 transition hover:bg-rose-900 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                      {isDeletingRange ? 'Deleting records...' : 'Confirm and delete'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <StaffLoginModal
        isOpen={isStaffModalOpen}
        onClose={() => setIsStaffModalOpen(false)}
        onSelectUser={u => {
          setCurrentUser(u);
          if (u.assignedLocationId === 'loc-0') setLoc(0);
          if (u.assignedLocationId === 'loc-1') setLoc(1);
          setTab(u.role === 'SUPER_ADMIN' ? 'owner' : 'queue');
          setIsStaffModalOpen(false);
          showToast(`Signed in as ${u.fullName}`);
        }}
      />

      {/* TOAST NOTIFICATION */}
      {toastMsg && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#16202A] text-white px-5 py-2.5 rounded-lg text-xs font-semibold shadow-xl flex items-center gap-2 animate-bounce">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
