import { CONFIG } from '../config.js';
import { calculateCartPricing, getTagUnitPrice } from './pricing.js';

/**
 * Strips non-digit characters from phone number for wa.me URLs.
 */
function normalizePhone(rawPhone) {
  return String(rawPhone || '').replace(/\D+/g, '');
}

/**
 * Checks whether a real WhatsApp phone number has been configured.
 */
export function isWhatsAppConfigured() {
  const digits = normalizePhone(CONFIG.WHATSAPP_PHONE);
  return digits.length >= 10 && !CONFIG.WHATSAPP_PHONE.includes('X');
}

/**
 * Builds a clean wa.me URL with proper UTF-8 URI encoding (safe for mixed RTL/LTR strings).
 */
export function buildWhatsAppUrl(message) {
  const digits = normalizePhone(CONFIG.WHATSAPP_PHONE);
  const encoded = encodeURIComponent(message);
  // If placeholder is still set, fall back to wa.me/?text=... so testing still opens WhatsApp preview
  if (!digits || CONFIG.WHATSAPP_PHONE.includes('X')) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${digits}?text=${encoded}`;
}

/**
 * Single-tag WhatsApp order message (supports theme, offset, and luggage tags).
 */
export function buildSingleTagOrderMessage(tag, childName, details = null) {
  const cleanName = String(childName || '').trim();
  const sym = CONFIG.PRICING.CURRENCY_SYMBOL;
  const price = getTagUnitPrice(tag);

  if (tag.productType === 'luggage' && details) {
    const lines = [
      'היי שמותיק! אשמח להזמין תג מזוודה:',
      `דגם: ${tag.name}`,
      `שם להדפסה: ${cleanName}`,
      `צבע הדגשה: ${details.colorName || details.colorId || ''} (בסיס לבן)`,
      `כתובת להדפסה: ${details.address || ''}`,
      `מדינה: ${tag.fixedCountry || 'Israel'}`,
      `טלפון להדפסה על התג: ${details.phone || ''}`,
      `מחיר: ${sym}${price}`,
    ];
    return lines.join('\n');
  }

  if (tag.productType === 'offset' && details) {
    const lines = [
      'היי שמותיק! אשמח להזמין תג אופסט:',
      `דגם: ${tag.name}`,
      `שם להדפסה: ${cleanName}`,
      `צבע בסיס (תחתון): ${details.baseColorName || details.baseColorId || ''}`,
      `צבע אותיות (עליון): ${details.textColorName || details.textColorId || ''}`,
      `מחיר: ${sym}${price}`,
    ];
    return lines.join('\n');
  }

  const lines = [
    'היי שמותיק! אשמח להזמין תג שם:',
    `דגם: ${tag.name}`,
    `שם להדפסה: ${cleanName}`,
    `מחיר: ${sym}${price}`,
  ];
  return lines.join('\n');
}

/**
 * Multi-tag cart WhatsApp order message with Brothers & Family Discount summary.
 */
export function buildCartOrderMessage(cartItems) {
  const summary = calculateCartPricing(cartItems);
  const sym = CONFIG.PRICING.CURRENCY_SYMBOL;

  const lines = [
    'היי שמותיק! אשמח להזמין את התגים הבאים:',
    '',
  ];

  cartItems.forEach((item, index) => {
    const qtySuffix = item.qty > 1 ? ` (כמות: ${item.qty})` : '';
    const linePrice = getTagUnitPrice(item.tag) * item.qty;

    if (item.tag.productType === 'luggage') {
      const colorPart = item.colorName ? ` | צבע: ${item.colorName} (בסיס לבן)` : '';
      lines.push(
        `${index + 1}. דגם: ${item.tag.name} | שם: ${item.childName}${colorPart}${qtySuffix} — ${sym}${linePrice}`
      );
      if (item.address || item.phone) {
        lines.push(
          `   פרטים על התג: כתובת: ${item.address || '-'} | מדינה: ${item.tag.fixedCountry || 'Israel'} | טלפון: ${item.phone || '-'}`
        );
      }
    } else if (item.tag.productType === 'offset') {
      lines.push(
        `${index + 1}. דגם: ${item.tag.name} | שם: ${item.childName} | בסיס (תחתון): ${item.baseColorName || '-'} | אותיות (עליון): ${item.textColorName || '-'}${qtySuffix} — ${sym}${linePrice}`
      );
    } else {
      lines.push(
        `${index + 1}. דגם: ${item.tag.name} | שם להדפסה: ${item.childName}${qtySuffix} — ${sym}${linePrice}`
      );
    }
  });

  lines.push('');
  if (summary.hasBrothersDiscount) {
    lines.push(`סה"כ לפני הנחה: ${sym}${summary.subtotal}`);
    lines.push(`${summary.discountLabel}: -${sym}${summary.discount}`);
  }
  lines.push(`סה"כ לתשלום (לפני משלוח): ${sym}${summary.total}`);
  lines.push('');
  lines.push('אשמח לפרטים לגבי תשלום ומשלוח / איסוף עצמי!');

  return lines.join('\n');
}

/**
 * Custom / Allergy (EpiPen) inquiry message.
 */
export function buildCustomInquiryMessage(topic = 'תגית אלרגיה / אפיפן או הזמנה מיוחדת') {
  return [
    'היי שמותיק! ראיתי באתר שאתם מכינים גם הזמנות מיוחדות.',
    `אשמח לפרטים לגבי: ${topic}`,
  ].join('\n');
}
