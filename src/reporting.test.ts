import assert from 'node:assert/strict';
import test from 'node:test';
import type { GiftCardPurchaseItem, VisitItem } from './types';
import { calculateSalesTotals } from './reporting';

const redeemedVisit: VisitItem = {
  id: 'visit-1',
  loc: 0,
  date: '2026-12-20',
  name: 'Customer',
  phone: '',
  services: ['Brow service'],
  note: '',
  status: 'done',
  amount: 80,
  pay: 'gift-card',
  giftCardAmount: 80,
  tip: 0,
  employee: 'Staff',
  ts: 1
};

const paidPurchase: GiftCardPurchaseItem = {
  id: 'gift-card-1',
  loc: 0,
  date: '2026-12-19',
  buyerName: 'Buyer',
  buyerPhone: '',
  recipientName: '',
  services: ['Brow service'],
  note: '',
  amount: 80,
  ts: 1,
  status: 'redeemed',
  balanceAmount: 0,
  paymentMethod: 'cash',
  paidDate: '2026-12-19',
  redemptions: [{ visitId: redeemedVisit.id, loc: 0, amount: 80, redeemedAt: 2 }]
};

test('counts a gift-card purchase on its paid date, not again when redeemed', () => {
  const purchaseDay = calculateSalesTotals([], [paidPurchase]);
  const redemptionDay = calculateSalesTotals([redeemedVisit], []);

  assert.equal(purchaseDay.sales, 80);
  assert.equal(purchaseDay.giftCardSales, 80);
  assert.equal(redemptionDay.sales, 0);
  assert.equal(redemptionDay.giftCardRedemptions, 80);
  assert.deepEqual(calculateSalesTotals([redeemedVisit], [paidPurchase]), {
    sales: 80,
    giftCardSales: 80,
    giftCardRedemptions: 80
  });
});

test('does not count pending or undated gift-card requests as sales', () => {
  const pendingPurchase = { ...paidPurchase, status: 'pending_payment' as const, paidDate: undefined };
  assert.deepEqual(calculateSalesTotals([], [pendingPurchase]), {
    sales: 0,
    giftCardSales: 0,
    giftCardRedemptions: 0
  });
});
