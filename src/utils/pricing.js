import { CONFIG } from '../config.js';

/**
 * Resolves the effective unit price of any catalog item (theme standard, theme premium, offset, or luggage).
 */
export function getTagUnitPrice(tag) {
  if (!tag) return CONFIG.PRICING.STANDARD_UNIT_PRICE;
  if (tag.productType === 'luggage') {
    return Number(tag.price) || CONFIG.PRICING.LUGGAGE_UNIT_PRICE;
  }
  if (tag.productType === 'offset') {
    return Number(tag.price) || CONFIG.PRICING.OFFSET_UNIT_PRICE;
  }
  return Number(tag.price) || CONFIG.PRICING.STANDARD_UNIT_PRICE;
}

/**
 * Calculates cart subtotal, Brothers & Family Discount ("הנחת אחים ומשפחות") savings,
 * final total, and helpful upsell hint for the customer.
 *
 * @param {Array<{ tag: { price?: number, premium?: boolean, productType?: string }, childName: string, qty: number }>} items
 */
export function calculateCartPricing(items) {
  const {
    CURRENCY_SYMBOL,
    STANDARD_UNIT_PRICE,
    STANDARD_BUNDLE_MIN_QTY,
    STANDARD_BUNDLE_UNIT_PRICE,
    OFFSET_UNIT_PRICE,
    OFFSET_BUNDLE_UNIT_PRICE,
    MIXED_BROTHERS_MIN_QTY,
    PREMIUM_BROTHERS_DISCOUNT_PER_ITEM,
    LUGGAGE_FAMILY_DISCOUNT_PER_ITEM,
  } = CONFIG.PRICING;

  let totalQty = 0;
  let standardQty = 0;
  let premiumQty = 0;
  let offsetQty = 0;
  let luggageQty = 0;
  let subtotal = 0;

  for (const item of items) {
    const qty = Math.max(1, Number(item.qty) || 1);
    const unitPrice = getTagUnitPrice(item.tag);
    totalQty += qty;
    subtotal += unitPrice * qty;

    if (item.tag.productType === 'luggage') {
      luggageQty += qty;
    } else if (item.tag.productType === 'offset') {
      offsetQty += qty;
    } else if (item.tag.premium) {
      premiumQty += qty;
    } else {
      standardQty += qty;
    }
  }

  let discount = 0;
  const appliedDeals = [];

  // Brothers & Family Discount activates once there are 3+ tags of any mix in the order
  if (totalQty >= MIXED_BROTHERS_MIN_QTY) {
    if (standardQty > 0) {
      const stdSaving = standardQty * Math.max(0, STANDARD_UNIT_PRICE - STANDARD_BUNDLE_UNIT_PRICE);
      discount += stdSaving;
    }
    if (offsetQty > 0) {
      const offsetSaving = offsetQty * Math.max(0, OFFSET_UNIT_PRICE - OFFSET_BUNDLE_UNIT_PRICE);
      discount += offsetSaving;
    }
    if (premiumQty > 0 && PREMIUM_BROTHERS_DISCOUNT_PER_ITEM > 0) {
      const premSaving = premiumQty * PREMIUM_BROTHERS_DISCOUNT_PER_ITEM;
      discount += premSaving;
    }
    if (luggageQty > 0 && LUGGAGE_FAMILY_DISCOUNT_PER_ITEM > 0) {
      const luggageSaving = luggageQty * LUGGAGE_FAMILY_DISCOUNT_PER_ITEM;
      discount += luggageSaving;
    }
    if (discount > 0) {
      appliedDeals.push(luggageQty > 0 ? 'הנחת אחים ומשפחה הופעלה!' : 'הנחת אחים הופעלה!');
    }
  }

  const total = Math.max(0, subtotal - discount);
  const discountLabel = luggageQty > 0 ? 'הנחת אחים ומשפחה' : 'הנחת אחים';

  // Upsell nudge to help families save on shipping + unlock the 3+ discount
  let nudgeMessage = '';
  if (totalQty === 0) {
    nudgeMessage = `הנחת אחים ומשפחה: מ-${MIXED_BROTHERS_MIN_QTY} תגים ומעלה מכל סוג — הנחה אוטומטית על כל תג וחוסכים במשלוח!`;
  } else if (totalQty < MIXED_BROTHERS_MIN_QTY) {
    const remaining = MIXED_BROTHERS_MIN_QTY - totalQty;
    nudgeMessage =
      remaining === 1
        ? 'עוד תג אחד בלבד מכל סוג (כולל תג אופסט ב-₪10) ותיפתח הנחת אחים ומשפחה על כל הסל!'
        : `הוסיפו עוד ${remaining} תגים מכל סוג לפתיחת הנחת אחים ומשפחה ולחיסכון במשלוח!`;
  } else if (discount > 0) {
    nudgeMessage = `איזה כיף! חסכתם ${CURRENCY_SYMBOL}${discount} ב${discountLabel} על הזמנה אחת 🎉`;
  } else {
    nudgeMessage = `תגי האופסט כבר במחיר הכי נמוך שלנו (${CURRENCY_SYMBOL}${OFFSET_UNIT_PRICE} לתג) — משתלם להזמין יחד ולחסוך במשלוח!`;
  }

  return {
    totalQty,
    standardQty,
    premiumQty,
    offsetQty,
    luggageQty,
    subtotal,
    discount,
    total,
    appliedDeals,
    discountLabel,
    nudgeMessage,
    hasBrothersDiscount: discount > 0,
  };
}
