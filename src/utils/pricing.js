import { CONFIG } from '../config.js';

/**
 * Resolves the regular (non-discounted) unit price of any catalog item.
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
 * Resolves the effective unit price of a tag after applying the 3+ Brothers & Family Discount.
 */
export function getEffectiveUnitPrice(tag, isDealUnlocked) {
  const regular = getTagUnitPrice(tag);
  if (!isDealUnlocked || !tag) return regular;

  const {
    STANDARD_BUNDLE_UNIT_PRICE,
    OFFSET_BUNDLE_UNIT_PRICE,
    PREMIUM_BROTHERS_DISCOUNT_PER_ITEM,
    LUGGAGE_FAMILY_DISCOUNT_PER_ITEM,
  } = CONFIG.PRICING;

  if (tag.productType === 'luggage') {
    return Math.max(0, regular - LUGGAGE_FAMILY_DISCOUNT_PER_ITEM);
  }
  if (tag.productType === 'offset') {
    return Math.min(regular, OFFSET_BUNDLE_UNIT_PRICE);
  }
  if (tag.premium) {
    return Math.max(0, regular - PREMIUM_BROTHERS_DISCOUNT_PER_ITEM);
  }
  return Math.min(regular, STANDARD_BUNDLE_UNIT_PRICE);
}

/**
 * Calculates cart subtotal, Brothers & Family Discount ("הנחת אחים ומשפחות") savings,
 * optional configured shipping estimate, final total, and helpful upsell hint.
 */
export function calculateCartPricing(items) {
  const {
    CURRENCY_SYMBOL,
    STANDARD_UNIT_PRICE,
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

  const isDealUnlocked = totalQty >= MIXED_BROTHERS_MIN_QTY;
  let discount = 0;
  const appliedDeals = [];

  // Brothers & Family Discount activates once there are 3+ tags of any mix in the order
  if (isDealUnlocked) {
    if (standardQty > 0) {
      discount += standardQty * Math.max(0, STANDARD_UNIT_PRICE - STANDARD_BUNDLE_UNIT_PRICE);
    }
    if (offsetQty > 0) {
      discount += offsetQty * Math.max(0, OFFSET_UNIT_PRICE - OFFSET_BUNDLE_UNIT_PRICE);
    }
    if (premiumQty > 0 && PREMIUM_BROTHERS_DISCOUNT_PER_ITEM > 0) {
      discount += premiumQty * PREMIUM_BROTHERS_DISCOUNT_PER_ITEM;
    }
    if (luggageQty > 0 && LUGGAGE_FAMILY_DISCOUNT_PER_ITEM > 0) {
      discount += luggageQty * LUGGAGE_FAMILY_DISCOUNT_PER_ITEM;
    }
    if (discount > 0) {
      appliedDeals.push('הנחת אחים ומשפחות הופעלה!');
    }
  }

  const total = Math.max(0, subtotal - discount);
  const discountLabel = 'הנחת אחים ומשפחות';

  // Optional shipping calculation if FLAT_RATE is configured in CONFIG.SHIPPING
  const flatShipping = CONFIG.SHIPPING?.FLAT_RATE;
  const freeOver = CONFIG.SHIPPING?.FREE_OVER;
  let shippingCost = null;
  let isFreeShipping = false;
  if (typeof flatShipping === 'number' && flatShipping >= 0) {
    if (typeof freeOver === 'number' && freeOver > 0 && total >= freeOver) {
      shippingCost = 0;
      isFreeShipping = true;
    } else {
      shippingCost = flatShipping;
    }
  }
  const grandTotal = shippingCost !== null ? total + shippingCost : null;

  // Accurate, honest upsell nudge (Offset stays flat ₪10 while counting toward 3+)
  let nudgeMessage = '';
  if (totalQty === 0) {
    nudgeMessage = `הנחת אחים ומשפחות: מ-${MIXED_BROTHERS_MIN_QTY} תגים ומעלה בסל אחד — הנחה אוטומטית על תגים מעוצבים, פרימיום ומזוודה (אופסט ב-${CURRENCY_SYMBOL}${OFFSET_UNIT_PRICE} קבוע ונספר ל-${MIXED_BROTHERS_MIN_QTY}+)!`;
  } else if (!isDealUnlocked) {
    const remaining = MIXED_BROTHERS_MIN_QTY - totalQty;
    nudgeMessage =
      remaining === 1
        ? `עוד תג אחד בלבד מכל סוג (כולל אופסט ב-${CURRENCY_SYMBOL}${OFFSET_UNIT_PRICE}) ותיפתח הנחת אחים ומשפחות!`
        : `הוסיפו עוד ${remaining} תגים מכל סוג לפתיחת הנחת אחים ומשפחות בהזמנה אחת!`;
  } else if (discount > 0) {
    nudgeMessage = `איזה כיף! חסכתם ${CURRENCY_SYMBOL}${discount} ב${discountLabel} 🎉`;
  } else {
    nudgeMessage = `תגי האופסט כבר במחיר קבוע (${CURRENCY_SYMBOL}${OFFSET_UNIT_PRICE} לתג) — הוסיפו תג מעוצב או מזוודה וקבלו עליו את מחיר ההנחה!`;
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
    shippingCost,
    isFreeShipping,
    grandTotal,
    appliedDeals,
    discountLabel,
    nudgeMessage,
    isDealUnlocked,
    hasBrothersDiscount: discount > 0,
  };
}
