import { GiftCardPurchaseItem, VisitItem } from './types';

export function calculateSalesTotals(
  visits: VisitItem[],
  purchases: GiftCardPurchaseItem[]
): { sales: number; giftCardSales: number; giftCardRedemptions: number } {
  let serviceSales = 0;
  let giftCardSales = 0;
  let giftCardRedemptions = 0;

  visits.forEach(visit => {
    if (visit.status !== 'done') return;
    const amount = Number(visit.amount) || 0;
    const redeemedAmount = Math.min(
      amount,
      Math.max(0, Number(visit.giftCardAmount) || (visit.pay === 'gift-card' ? amount : 0))
    );
    serviceSales += amount - redeemedAmount;
    giftCardRedemptions += redeemedAmount;
  });

  purchases.forEach(purchase => {
    if (
      (purchase.status !== 'active' && purchase.status !== 'redeemed') ||
      !purchase.paidDate ||
      !purchase.paymentMethod
    ) return;
    giftCardSales += Number(purchase.amount) || 0;
  });

  return {
    sales: serviceSales + giftCardSales,
    giftCardSales,
    giftCardRedemptions
  };
}
