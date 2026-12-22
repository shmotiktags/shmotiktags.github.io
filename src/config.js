/**
 * Shmotik (שמותיק) Site Configuration
 * ------------------------------------
 * Edit the constants below to connect your WhatsApp number, Google Sheet / Apps Script,
 * filament colors, luggage & offset tag pricing, and Brothers / Family Discount rules.
 */

export const CONFIG = {
  // WhatsApp business number in international format (no '+' or dashes)
  WHATSAPP_PHONE: '972528959789',
  WHATSAPP_PHONE_DISPLAY: '052-895-9789',

  // Optional shipping config — set FLAT_RATE (e.g. 25) and FREE_OVER (e.g. 150) once finalized
  // Leave FLAT_RATE as null to display "משלוח או איסוף עצמי יתואמו בוואטסאפ" cleanly.
  SHIPPING: {
    FLAT_RATE: null,
    FREE_OVER: null,
    PICKUP_NOTE: 'איסוף עצמי ללא עלות בתיאום מראש בוואטסאפ',
  },

  // Google Sheets / Apps Script real-time inventory sync (Option A — Sheet stays 100% private)
  // After deploying apps-script/public-inventory-api/Code.gs as a Web App (Execute as: Me, Access: Anyone),
  // paste the Web App URL (https://script.google.com/macros/s/.../exec) into APPS_SCRIPT_URL below.
  GOOGLE_SHEET: {
    SHEET_ID: '1fVSF2Q1XhOXHgxdIdVqhV5FTRa5BwmaHkS9R0TBFysI',
    APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwsBzn-zYBkiIRHNldIjslzPLuONViYfWcTGd2Uy3aT7hRjjCNse-ES0DCSlKs23PkC8g/exec',
    TIMEOUT_MS: 6500,
  },

  // Brothers & Family Discount ("הנחת אחים ומשפחות") & Bundle Pricing (ILS)
  PRICING: {
    CURRENCY_SYMBOL: '₪',
    STANDARD_UNIT_PRICE: 25,
    PREMIUM_UNIT_PRICE: 40,

    // Offset tag pricing (ILS)
    OFFSET_UNIT_PRICE: 10,
    OFFSET_BUNDLE_UNIT_PRICE: 10, // Keep at ₪10 (or lower if you ever add an offset bundle deal)

    // Placeholder luggage tag pricing — update once final pricing is decided
    LUGGAGE_UNIT_PRICE: 45,
    LUGGAGE_FAMILY_DISCOUNT_PER_ITEM: 5, // e.g., ₪40 instead of ₪45 when ordering 3+ tags

    // Every 3+ tags of any mix unlock the Brothers / Family Discount:
    // - Standard theme tags: ₪23 each (3 for ₪69 instead of ₪75)
    // - Offset tags: OFFSET_BUNDLE_UNIT_PRICE each
    // - Premium theme tags: ₪5 off each (₪35 instead of ₪40)
    // - Luggage tags: LUGGAGE_FAMILY_DISCOUNT_PER_ITEM off each
    STANDARD_BUNDLE_MIN_QTY: 3,
    STANDARD_BUNDLE_UNIT_PRICE: 23, // 3 x 23 = ₪69
    MIXED_BROTHERS_MIN_QTY: 3,
    PREMIUM_BROTHERS_DISCOUNT_PER_ITEM: 5, // ₪35 instead of ₪40
  },

  // Reusable filament colors (shared across Luggage contrast picker & Offset 2-color picker).
  // Once connected to Google Sheets filament inventory, colors without enough grams will auto-disable.
  FILAMENT_COLORS: [
    { id: 'white', name: 'לבן', hex: '#FCFAF5', darkHex: '#CBD5E1', allowForLuggage: false },
    { id: 'black', name: 'שחור', hex: '#1C1F26', darkHex: '#07090C', allowForLuggage: true },
    { id: 'turquoise', name: 'טורקיז', hex: '#0F766E', darkHex: '#0B5550', allowForLuggage: true },
    { id: 'orange', name: 'כתום', hex: '#F97429', darkHex: '#C25010', allowForLuggage: true },
    { id: 'royal-blue', name: 'כחול רויאל', hex: '#2563EB', darkHex: '#1D4ED8', allowForLuggage: true },
    { id: 'pink', name: 'ורוד', hex: '#EC4899', darkHex: '#BE185D', allowForLuggage: true },
    { id: 'purple', name: 'סגול', hex: '#7C3AED', darkHex: '#5B21B6', allowForLuggage: true },
    { id: 'red', name: 'אדום', hex: '#DC2626', darkHex: '#991B1B', allowForLuggage: true },
    { id: 'green', name: 'ירוק', hex: '#16A34A', darkHex: '#15803D', allowForLuggage: true },
    { id: 'mustard', name: 'צהוב חרדל', hex: '#D97706', darkHex: '#B45309', allowForLuggage: true },
  ],

  // Offset Name Tag (2-color custom 3D-printed keychain rendered via keychainPreview2d.js)
  OFFSET_TAG: {
    id: 'offset-name-tag',
    productType: 'offset',
    name: 'תג אופסט בהתאמה אישית',
    category: 'תגי אופסט',
    fontUrl: 'public/fonts/noot-regular.ttf',
    fontFamily: 'NootKeychainFont',
    defaultBaseColorId: 'turquoise',
    defaultTextColorId: 'white',
    defaultPreviewName: 'לביא',
    // Physical geometry defaults matching make_name_keychain.py (.gui_settings.json)
    geometry: {
      capHeight: 20.0,
      offset: 3.0,
      washerOd: 11.0,
      washerId: 5.1,
      anchorGap: 4.0,
      anchorMode: 'ink',
      baseHeight: 1.6,
      textHeight: 1.4,
      minBridge: 15.0,
      minJoin: 6.0,
      minGap: 1.0,
    },
    // Placeholder price linked from PRICING.OFFSET_UNIT_PRICE at runtime
    price: null,
  },

  // Luggage / Briefcase Tags Catalog (expandable as new luggage designs are added)
  LUGGAGE_TAGS: [
    {
      id: 'luggage-aeroplane',
      productType: 'luggage',
      name: 'תג מזוודה מטוס',
      category: 'תגי מזוודה',
      subtitle: 'בסיס לבן + צבע הדגשה לבחירה • גודל גדול ובולט (8×12 ס"מ)',
      svgPath: 'public/assets/luggage/aeroplane-tag.svg',
      defaultColorId: 'orange',
      fixedCountry: 'Israel',
      placeholders: {
        name: 'נועה ישראלי',
        address: 'רחוב הדוגמה 12',
        phone: '972501234567',
      },
      // Placeholder price linked from PRICING.LUGGAGE_UNIT_PRICE at runtime
      price: null,
    },
  ],

  // Quick sample names shown as one-tap chips under the input
  SAMPLE_NAMES: ['אריאל', 'נועה', 'לביא', 'אלה', 'עומר'],

  // Default preview placeholder shown on theme tags when the input is empty
  DEFAULT_PREVIEW_NAME: 'השם שלך',
};
