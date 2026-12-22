import { CONFIG } from './config.js';
import {
  canFulfillLuggageSelection,
  canFulfillOffsetSelection,
  computeCartFilamentUsage,
  createEmptyInventory,
  fetchInventory,
  getRemainingGramsAfterCart,
  getTagInventoryRecord,
  isTagInStock,
} from './services/inventory.js';
import { loadKeychainFont, render2dKeychainPreview } from './utils/keychainPreview2d.js';
import { calculateCartPricing, getEffectiveUnitPrice, getTagUnitPrice } from './utils/pricing.js';
import {
  buildCartOrderMessage,
  buildCustomInquiryMessage,
  buildSingleTagOrderMessage,
  buildWhatsAppUrl,
} from './utils/whatsapp.js';

const CART_STORAGE_KEY = 'shmotik_cart_v1';
const NAME_STORAGE_KEY = 'shmotik_child_name_v1';
const NIQQUD_REGEX = /[\u0591-\u05C7]/g;

const CATEGORY_ORDER = [
  { id: 'all', label: 'הכל', icon: '' },
  { id: 'premium', label: 'פרימיום (₪40)', icon: '⭐', isPremiumFilter: true },
  { id: 'נסיכות', label: 'נסיכות', icon: '👑' },
  { id: 'קסם', label: 'קסם', icon: '✨' },
  { id: 'ספורט', label: 'ספורט', icon: '⚽' },
  { id: 'חלל', label: 'חלל', icon: '🚀' },
  { id: 'דינוזאורים', label: 'דינוזאורים', icon: '🦕' },
  { id: 'חיות', label: 'חיות', icon: '🦁' },
  { id: 'קיץ וים', label: 'קיץ וים', icon: '🌴' },
];

const VALID_TABS = new Set(['theme', 'luggage', 'offset', 'specials']);

// Application state
const state = {
  activeTab: 'theme',
  tags: [],
  luggageTags: CONFIG.LUGGAGE_TAGS.map((lt) => ({
    ...lt,
    price: lt.price ?? CONFIG.PRICING.LUGGAGE_UNIT_PRICE,
  })),
  offsetTag: {
    ...CONFIG.OFFSET_TAG,
    price: CONFIG.OFFSET_TAG.price ?? CONFIG.PRICING.OFFSET_UNIT_PRICE,
  },
  luggageSvgMarkup: '',
  offsetFontReady: false,
  stockMap: new Map(),
  inventory: createEmptyInventory('loading'),
  inventoryStatus: 'loading',
  activeCategory: 'all',
  inStockOnly: false,
  childName: '',
  luggage: {
    tagId: CONFIG.LUGGAGE_TAGS[0]?.id || 'luggage-aeroplane',
    colorId: CONFIG.LUGGAGE_TAGS[0]?.defaultColorId || 'orange',
    address: '',
    phone: '',
  },
  offset: {
    baseColorId: CONFIG.OFFSET_TAG.defaultBaseColorId || 'turquoise',
    textColorId: CONFIG.OFFSET_TAG.defaultTextColorId || 'white',
  },
  cart: [],
  modalTagId: null,
  isCalibrating: false,
  selectedCalTagId: null,
};

// Offscreen canvas for exact glyph-width metrics (Gan CLM & Heebo/Arial)
const measureCanvas = document.createElement('canvas');
const measureCtx = measureCanvas.getContext('2d');

// DOM refs
const els = {
  promoBarText: document.getElementById('promoBarText'),
  productTabs: document.getElementById('productTabs'),
  previewDock: document.getElementById('previewDock'),
  previewDockLabel: document.getElementById('previewDockLabel'),
  childNameInput: document.getElementById('childNameInput'),
  clearNameBtn: document.getElementById('clearNameBtn'),
  sampleChips: document.getElementById('sampleChips'),
  nameFeedback: document.getElementById('nameFeedback'),
  nameCharCount: document.getElementById('nameCharCount'),

  panelTheme: document.getElementById('panel-theme'),
  panelLuggage: document.getElementById('panel-luggage'),
  panelOffset: document.getElementById('panel-offset'),
  panelSpecials: document.getElementById('panel-specials'),

  categoryPills: document.getElementById('categoryPills'),
  catalogCount: document.getElementById('catalogCount'),
  inStockToggleWrap: document.getElementById('inStockToggleWrap'),
  inStockOnlyToggle: document.getElementById('inStockOnlyToggle'),
  inventoryStatus: document.getElementById('inventoryStatus'),
  catalogGrid: document.getElementById('catalogGrid'),

  // Luggage studio refs
  luggageBannerText: document.getElementById('luggageBannerText'),
  luggagePriceBadge: document.getElementById('luggagePriceBadge'),
  luggageModelTitle: document.getElementById('luggageModelTitle'),
  luggageTagFrame: document.getElementById('luggageTagFrame'),
  luggageSvgHost: document.getElementById('luggageSvgHost'),
  luggageOverlayName: document.getElementById('luggageOverlayName'),
  luggagePreviewName: document.getElementById('luggagePreviewName'),
  luggageOverlayAddress: document.getElementById('luggageOverlayAddress'),
  luggagePreviewAddress: document.getElementById('luggagePreviewAddress'),
  luggageOverlayCountry: document.getElementById('luggageOverlayCountry'),
  luggagePreviewCountry: document.getElementById('luggagePreviewCountry'),
  luggageOverlayPhone: document.getElementById('luggageOverlayPhone'),
  luggagePreviewPhone: document.getElementById('luggagePreviewPhone'),
  luggageColorSwatches: document.getElementById('luggageColorSwatches'),
  luggageSelectedColorLabel: document.getElementById('luggageSelectedColorLabel'),
  luggageNameInput: document.getElementById('luggageNameInput'),
  luggageNameCharCount: document.getElementById('luggageNameCharCount'),
  luggageAddressInput: document.getElementById('luggageAddressInput'),
  luggagePhoneInput: document.getElementById('luggagePhoneInput'),
  luggageFormError: document.getElementById('luggageFormError'),
  luggageAddToCartBtn: document.getElementById('luggageAddToCartBtn'),
  luggageDirectWaBtn: document.getElementById('luggageDirectWaBtn'),

  // Offset studio refs
  offsetBannerText: document.getElementById('offsetBannerText'),
  offsetPriceBadge: document.getElementById('offsetPriceBadge'),
  offsetModelTitle: document.getElementById('offsetModelTitle'),
  offsetCanvasStage: document.getElementById('offsetCanvasStage'),
  offsetPreviewCanvas: document.getElementById('offsetPreviewCanvas'),
  offsetBaseLegendDot: document.getElementById('offsetBaseLegendDot'),
  offsetBaseLegendName: document.getElementById('offsetBaseLegendName'),
  offsetTextLegendDot: document.getElementById('offsetTextLegendDot'),
  offsetTextLegendName: document.getElementById('offsetTextLegendName'),
  offsetSwapColorsBtn: document.getElementById('offsetSwapColorsBtn'),
  offsetNameInput: document.getElementById('offsetNameInput'),
  offsetNameCharCount: document.getElementById('offsetNameCharCount'),
  offsetNiqqudHint: document.getElementById('offsetNiqqudHint'),
  offsetBaseColorLabel: document.getElementById('offsetBaseColorLabel'),
  offsetBaseColorSwatches: document.getElementById('offsetBaseColorSwatches'),
  offsetTextColorLabel: document.getElementById('offsetTextColorLabel'),
  offsetTextColorSwatches: document.getElementById('offsetTextColorSwatches'),
  offsetContrastWarning: document.getElementById('offsetContrastWarning'),
  offsetFormError: document.getElementById('offsetFormError'),
  offsetAddToCartBtn: document.getElementById('offsetAddToCartBtn'),
  offsetDirectWaBtn: document.getElementById('offsetDirectWaBtn'),

  // Specials & Footer refs
  specialOrderWaBtn: document.getElementById('specialOrderWaBtn'),
  shippingPolicySummary: document.getElementById('shippingPolicySummary'),
  footerWaLink: document.getElementById('footerWaLink'),

  // Pricing comparison refs
  tierStdCatalogNote: document.getElementById('tierStdCatalogNote'),
  tierStdPrice: document.getElementById('tierStdPrice'),
  tierStdDealPrice: document.getElementById('tierStdDealPrice'),
  tierStdDealNote: document.getElementById('tierStdDealNote'),
  tierPremPrice: document.getElementById('tierPremPrice'),
  tierPremDealPrice: document.getElementById('tierPremDealPrice'),
  tierPremDealNote: document.getElementById('tierPremDealNote'),
  tierLuggagePrice: document.getElementById('tierLuggagePrice'),
  tierLuggageDealPrice: document.getElementById('tierLuggageDealPrice'),
  tierLuggageDealNote: document.getElementById('tierLuggageDealNote'),
  tierOffsetPrice: document.getElementById('tierOffsetPrice'),
  tierOffsetDealPrice: document.getElementById('tierOffsetDealPrice'),
  tierOffsetDealNote: document.getElementById('tierOffsetDealNote'),

  headerCartBtn: document.getElementById('headerCartBtn'),
  headerCartCount: document.getElementById('headerCartCount'),
  floatingCartBar: document.getElementById('floatingCartBar'),
  floatingCartSummary: document.getElementById('floatingCartSummary'),
  floatingCartNudge: document.getElementById('floatingCartNudge'),
  floatingCartOpenBtn: document.getElementById('floatingCartOpenBtn'),

  tagModalBackdrop: document.getElementById('tagModalBackdrop'),
  modalCloseBtn: document.getElementById('modalCloseBtn'),
  modalCategoryBadge: document.getElementById('modalCategoryBadge'),
  modalPriceBadge: document.getElementById('modalPriceBadge'),
  modalTagImg: document.getElementById('modalTagImg'),
  modalTextOverlay: document.getElementById('modalTextOverlay'),
  modalTextSpan: document.getElementById('modalTextSpan'),
  modalTagTitle: document.getElementById('modalTagTitle'),
  modalNameInput: document.getElementById('modalNameInput'),
  modalNameCharCount: document.getElementById('modalNameCharCount'),
  modalError: document.getElementById('modalError'),
  modalAddToCartBtn: document.getElementById('modalAddToCartBtn'),
  modalDirectWaBtn: document.getElementById('modalDirectWaBtn'),

  cartBackdrop: document.getElementById('cartBackdrop'),
  cartCloseBtn: document.getElementById('cartCloseBtn'),
  cartNudgeBanner: document.getElementById('cartNudgeBanner'),
  cartItemsList: document.getElementById('cartItemsList'),
  cartFooter: document.getElementById('cartFooter'),
  cartTotals: document.getElementById('cartTotals'),
  cartCheckoutWaBtn: document.getElementById('cartCheckoutWaBtn'),
  cartClearBtn: document.getElementById('cartClearBtn'),

  toast: document.getElementById('toast'),

  calibrateBar: document.getElementById('calibrateBar'),
  calibrateSelectedReadout: document.getElementById('calibrateSelectedReadout'),
  calibrateColorPicker: document.getElementById('calibrateColorPicker'),
  calibrateCopyBtn: document.getElementById('calibrateCopyBtn'),
  calibrateDownloadBtn: document.getElementById('calibrateDownloadBtn'),
  calibrateExitBtn: document.getElementById('calibrateExitBtn'),
};

let toastTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3200);
}

function getTagById(id) {
  if (id === state.offsetTag.id) return state.offsetTag;
  return (
    state.tags.find((t) => t.id === id) ||
    state.luggageTags.find((t) => t.id === id) ||
    null
  );
}

function getActiveLuggageTag() {
  return state.luggageTags.find((t) => t.id === state.luggage.tagId) || state.luggageTags[0];
}

function getFilamentPalette() {
  if (state.inventory?.status === 'live' && state.inventory.colors.length > 0) {
    return state.inventory.colors;
  }
  return CONFIG.FILAMENT_COLORS;
}

function getFilamentColorById(colorId) {
  const palette = getFilamentPalette();
  return palette.find((c) => c.id === colorId) || palette[0];
}

function isColorInStock(colorId, requiredGrams = 0) {
  if (state.inventory?.status !== 'live') return true;
  const color = getFilamentColorById(colorId);
  if (!color || !color.inStock) return false;
  if (!(requiredGrams > 0)) return true;
  const cartUsage = computeCartFilamentUsage(getHydratedCartItems(), state.inventory);
  return getRemainingGramsAfterCart(color.sheetName, cartUsage, state.inventory) >= requiredGrams;
}

function isThemeTagCurrentlyAvailable(tag) {
  return isTagInStock(tag, state.inventory, getHydratedCartItems());
}

function reconcileSelectedColorsToLivePalette() {
  if (state.inventory?.status !== 'live' || state.inventory.colors.length === 0) return;
  const palette = state.inventory.colors;
  const findFirstAvailable = (predicate) => palette.find(predicate) || palette[0];

  // Luggage contrast color (prefer Orange/Warm or first in-stock non-white)
  const lugRec = getTagInventoryRecord(getActiveLuggageTag(), state.inventory);
  const contrastNeed = Number(lugRec?.contrastGrams) || 17.7;
  const curLug = palette.find((c) => c.id === state.luggage.colorId && c.allowForLuggage && isColorInStock(c.id, contrastNeed));
  if (!curLug) {
    const pick =
      palette.find((c) => c.allowForLuggage && isColorInStock(c.id, contrastNeed)) ||
      findFirstAvailable((c) => c.allowForLuggage);
    if (pick) state.luggage.colorId = pick.id;
  }

  // Offset base color (prefer Mint Green / Haze Blue / first in-stock non-white)
  const offRec = getTagInventoryRecord(state.offsetTag, state.inventory);
  const baseNeed = Number(offRec?.baseGrams) || 4.7;
  const textNeed = Number(offRec?.textGrams) || 1.8;

  const curBase = palette.find((c) => c.id === state.offset.baseColorId && isColorInStock(c.id, baseNeed));
  if (!curBase) {
    const pickBase =
      palette.find((c) => c.id === 'mint-green' && isColorInStock(c.id, baseNeed)) ||
      palette.find((c) => c.allowForLuggage && isColorInStock(c.id, baseNeed)) ||
      findFirstAvailable((c) => isColorInStock(c.id, baseNeed));
    if (pickBase) state.offset.baseColorId = pickBase.id;
  }

  // Offset text color (prefer Cold White or contrasting in-stock color)
  const curText = palette.find((c) => c.id === state.offset.textColorId && isColorInStock(c.id, textNeed));
  if (!curText) {
    const pickText =
      palette.find((c) => !c.allowForLuggage && isColorInStock(c.id, textNeed)) ||
      palette.find((c) => c.id !== state.offset.baseColorId && isColorInStock(c.id, textNeed)) ||
      findFirstAvailable((c) => isColorInStock(c.id, textNeed));
    if (pickText) state.offset.textColorId = pickText.id;
  }
}

function getPreviewDisplayText(customName) {
  const trimmed = String(customName ?? state.childName).trim();
  return trimmed || CONFIG.DEFAULT_PREVIEW_NAME;
}

function isPlaceholderText(customName) {
  return String(customName ?? state.childName).trim().length === 0;
}

/**
 * Syncs all visible pricing labels from CONFIG.PRICING so changing placeholders updates everywhere.
 */
function syncConfiguredPricingCopy() {
  const p = CONFIG.PRICING;
  const sym = p.CURRENCY_SYMBOL;
  const bundleTotal = p.STANDARD_BUNDLE_MIN_QTY * p.STANDARD_BUNDLE_UNIT_PRICE;
  const offsetBundleTotal = p.STANDARD_BUNDLE_MIN_QTY * p.OFFSET_BUNDLE_UNIT_PRICE;
  const offsetRegular3 = p.STANDARD_BUNDLE_MIN_QTY * p.OFFSET_UNIT_PRICE;
  const premDiscounted = Math.max(0, p.PREMIUM_UNIT_PRICE - p.PREMIUM_BROTHERS_DISCOUNT_PER_ITEM);
  const luggageDiscounted = Math.max(0, p.LUGGAGE_UNIT_PRICE - p.LUGGAGE_FAMILY_DISCOUNT_PER_ITEM);

  if (els.promoBarText) {
    els.promoBarText.textContent =
      `מ-${p.MIXED_BROTHERS_MIN_QTY} תגים ומעלה בסל אחד — הנחת אחים ומשפחות אוטומטית על תגים מעוצבים, פרימיום ומזוודה (אופסט ב-${sym}${p.OFFSET_UNIT_PRICE} קבוע ונספר ל-${p.MIXED_BROTHERS_MIN_QTY}+)!`;
  }

  if (els.shippingPolicySummary && CONFIG.SHIPPING) {
    const flat = CONFIG.SHIPPING.FLAT_RATE;
    const freeOver = CONFIG.SHIPPING.FREE_OVER;
    if (typeof flat === 'number' && flat >= 0) {
      els.shippingPolicySummary.textContent =
        typeof freeOver === 'number' && freeOver > 0
          ? `משלוח לכל הארץ ב-${sym}${flat} (חינם בהזמנה מעל ${sym}${freeOver}), או ${CONFIG.SHIPPING.PICKUP_NOTE}.`
          : `משלוח לכל הארץ ב-${sym}${flat}, או ${CONFIG.SHIPPING.PICKUP_NOTE}.`;
    }
  }

  if (els.footerWaLink) {
    els.footerWaLink.textContent = CONFIG.WHATSAPP_PHONE_DISPLAY || '052-895-9789';
    els.footerWaLink.href = buildWhatsAppUrl('היי שמותיק! אשמח לשאול שאלה לגבי תגי השם 🙂');
  }

  if (els.luggageBannerText) {
    els.luggageBannerText.textContent =
      `טסים יחד? הזמינו ${p.MIXED_BROTHERS_MIN_QTY} תגים ומעלה (מכל סוג בסל) וקבלו ${sym}${p.LUGGAGE_FAMILY_DISCOUNT_PER_ITEM} הנחה על כל תג מזוודה (${sym}${luggageDiscounted} במקום ${sym}${p.LUGGAGE_UNIT_PRICE})!`;
  }

  if (els.offsetBannerText) {
    els.offsetBannerText.textContent =
      offsetBundleTotal < offsetRegular3
        ? `רק ${sym}${p.OFFSET_UNIT_PRICE} לתג! בוחרים צבע לבסיס (תחתון) וצבע לאותיות (עליון) — ${p.STANDARD_BUNDLE_MIN_QTY} תגים ב-${sym}${offsetBundleTotal}!`
        : `רק ${sym}${p.OFFSET_UNIT_PRICE} לתג! בוחרים צבע לבסיס (תחתון) וצבע לאותיות (עליון) — ונספר גם להנחת ${p.MIXED_BROTHERS_MIN_QTY}+ תגים בסל!`;
  }

  if (els.luggagePriceBadge) els.luggagePriceBadge.textContent = `${sym}${p.LUGGAGE_UNIT_PRICE}`;
  if (els.offsetPriceBadge) els.offsetPriceBadge.textContent = `${sym}${p.OFFSET_UNIT_PRICE}`;

  if (els.tierStdPrice) els.tierStdPrice.textContent = `${sym}${p.STANDARD_UNIT_PRICE}`;
  if (els.tierStdDealPrice) els.tierStdDealPrice.textContent = `${sym}${p.STANDARD_BUNDLE_UNIT_PRICE}`;
  if (els.tierStdDealNote) els.tierStdDealNote.textContent = `${p.STANDARD_BUNDLE_MIN_QTY} ב-${sym}${bundleTotal}`;

  if (els.tierPremPrice) els.tierPremPrice.textContent = `${sym}${p.PREMIUM_UNIT_PRICE}`;
  if (els.tierPremDealPrice) els.tierPremDealPrice.textContent = `${sym}${premDiscounted}`;
  if (els.tierPremDealNote) els.tierPremDealNote.textContent = `${sym}${p.PREMIUM_BROTHERS_DISCOUNT_PER_ITEM} הנחה לתג`;

  if (els.tierLuggagePrice) els.tierLuggagePrice.textContent = `${sym}${p.LUGGAGE_UNIT_PRICE}`;
  if (els.tierLuggageDealPrice) els.tierLuggageDealPrice.textContent = `${sym}${luggageDiscounted}`;
  if (els.tierLuggageDealNote) els.tierLuggageDealNote.textContent = `${sym}${p.LUGGAGE_FAMILY_DISCOUNT_PER_ITEM} הנחה לתג`;

  if (els.tierOffsetPrice) els.tierOffsetPrice.textContent = `${sym}${p.OFFSET_UNIT_PRICE}`;
  if (els.tierOffsetDealPrice) els.tierOffsetDealPrice.textContent = `${sym}${p.OFFSET_BUNDLE_UNIT_PRICE}`;
  if (els.tierOffsetDealNote) {
    els.tierOffsetDealNote.textContent =
      p.OFFSET_BUNDLE_UNIT_PRICE < p.OFFSET_UNIT_PRICE
        ? `${sym}${p.OFFSET_UNIT_PRICE - p.OFFSET_BUNDLE_UNIT_PRICE} הנחה לתג`
        : `מחיר קבוע • נספר ל-${p.MIXED_BROTHERS_MIN_QTY}+!`;
  }
}

/**
 * Computes optimal font size so text fits comfortably inside an overlay box
 * using real canvas glyph measurements.
 */
function fitTextInOverlay(
  overlayEl,
  textEl,
  text,
  maxHeightRatio = 0.78,
  maxWidthRatio = 0.9,
  fontSpec = '700 100px "Gan CLM", "Heebo", sans-serif'
) {
  const bw = overlayEl.clientWidth;
  const bh = overlayEl.clientHeight;
  if (bw <= 4 || bh <= 4) return;

  const content = text || 'א';
  const baseFontPx = 100;
  let measuredAt100 = content.length * 62;

  if (measureCtx) {
    measureCtx.font = fontSpec;
    const metrics = measureCtx.measureText(content);
    if (metrics.width > 0) {
      measuredAt100 = metrics.width;
    }
  }

  const sizeByHeight = bh * maxHeightRatio;
  const sizeByWidth = (bw * maxWidthRatio) / (measuredAt100 / baseFontPx);
  const finalPx = Math.max(7, Math.min(sizeByHeight, sizeByWidth));

  textEl.style.fontSize = `${finalPx.toFixed(1)}px`;
}

/**
 * Applies tag.textArea positioning + color + shadow styling onto a theme tag overlay element.
 */
function applyTextAreaStyles(overlayEl, textEl, tag, displayText, isPlaceholder) {
  const ta = tag.textArea;
  overlayEl.style.left = `${ta.xPercent}%`;
  overlayEl.style.top = `${ta.yPercent}%`;
  overlayEl.style.width = `${ta.widthPercent}%`;
  overlayEl.style.height = `${ta.heightPercent}%`;

  textEl.textContent = displayText;
  textEl.style.color = ta.textColor || '#FFFFFF';
  textEl.style.setProperty('--drop-shadow', ta.shadowColor || 'rgba(0, 0, 0, 0.42)');
  textEl.style.setProperty('--extrude-shadow', ta.shadowColor || 'rgba(0, 0, 0, 0.28)');
  textEl.classList.toggle('is-placeholder', Boolean(isPlaceholder));
}

function fitAllVisibleTagOverlays() {
  if (state.activeTab === 'theme') {
    const cards = els.catalogGrid.querySelectorAll('.tag-card');
    const displayText = getPreviewDisplayText();
    for (const card of cards) {
      const overlay = card.querySelector('.tag-text-overlay');
      const textSpan = card.querySelector('.tag-text-gan');
      if (overlay && textSpan) {
        fitTextInOverlay(overlay, textSpan, displayText);
      }
    }
  }

  if (state.activeTab === 'luggage') {
    fitLuggagePreviewTexts();
  }

  if (state.activeTab === 'offset') {
    renderOffsetCanvas();
  }

  if (!els.tagModalBackdrop.hidden && state.modalTagId) {
    const modalText = getPreviewDisplayText(els.modalNameInput.value);
    fitTextInOverlay(els.modalTextOverlay, els.modalTextSpan, modalText);
  }
}

/* ==========================================================================
   Primary 4-Tab Product Switcher
   ========================================================================== */
function setActiveTab(tabId, { scrollToCatalog = false, updateHash = true } = {}) {
  if (!VALID_TABS.has(tabId)) tabId = 'theme';
  state.activeTab = tabId;

  els.productTabs.querySelectorAll('.product-tab').forEach((btn) => {
    const isSelected = btn.dataset.tab === tabId;
    btn.classList.toggle('is-active', isSelected);
    btn.setAttribute('aria-selected', String(isSelected));
  });

  els.panelTheme.hidden = tabId !== 'theme';
  els.panelLuggage.hidden = tabId !== 'luggage';
  els.panelOffset.hidden = tabId !== 'offset';
  els.panelSpecials.hidden = tabId !== 'specials';

  els.previewDock.hidden = tabId === 'specials';
  if (tabId === 'luggage') {
    els.previewDockLabel.textContent = 'איזה שם נדפיס על תג המזוודה?';
    els.childNameInput.placeholder = 'בעברית או באנגלית (למשל: נועה ישראלי, Noa Israeli)';
  } else if (tabId === 'offset') {
    els.previewDockLabel.textContent = 'איזה שם נדפיס על תג האופסט?';
    els.childNameInput.placeholder = 'הקלידו שם בעברית (למשל: לביא, נועה, אריאל)';
  } else {
    els.previewDockLabel.textContent = 'איזה שם נדפיס על התג?';
    els.childNameInput.placeholder = 'הקלידו שם (למשל: אריאל, נועה)';
  }

  if (updateHash && window.location.hash !== `#${tabId}`) {
    try {
      history.replaceState(null, '', `#${tabId}`);
    } catch {
      // Ignore history API restrictions on file://
    }
  }

  syncAllNameCharCounters();

  requestAnimationFrame(() => {
    fitAllVisibleTagOverlays();
    if (scrollToCatalog) {
      const target = tabId === 'specials' ? els.panelSpecials : els.previewDock;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
}

function resolveInitialTabFromHash() {
  const hash = window.location.hash.replace('#', '').trim().toLowerCase();
  if (hash === 'special') return 'specials';
  if (VALID_TABS.has(hash)) return hash;
  return 'theme';
}

/* ==========================================================================
   Sample Name Chips & Main Input (Shared Across Theme, Luggage & Offset)
   ========================================================================== */
function renderSampleChips() {
  els.sampleChips.innerHTML = '';
  const label = document.createElement('span');
  label.className = 'sample-chips__label';
  label.textContent = 'נסו:';
  els.sampleChips.appendChild(label);

  for (const sample of CONFIG.SAMPLE_NAMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sample-chip';
    btn.textContent = sample;
    btn.dataset.sample = sample;
    btn.addEventListener('click', () => {
      setChildName(sample);
      els.childNameInput.focus();
    });
    els.sampleChips.appendChild(btn);
  }
  syncSampleChipActiveState();
}

function syncSampleChipActiveState() {
  const current = state.childName.trim();
  els.sampleChips.querySelectorAll('.sample-chip').forEach((chip) => {
    chip.classList.toggle('is-active', chip.dataset.sample === current);
  });
}

function saveChildNameToStorage(value) {
  try {
    if (value) {
      localStorage.setItem(NAME_STORAGE_KEY, value);
    } else {
      localStorage.removeItem(NAME_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function loadChildNameFromStorage() {
  try {
    return localStorage.getItem(NAME_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function updateCharCounter(el, rawVal, maxLen, { stripMarks = false } = {}) {
  if (!el) return;
  const val = stripMarks ? stripNiqqud(rawVal) : String(rawVal || '');
  const len = val.length;
  const warnThreshold = Math.ceil(maxLen * 0.6);

  if (len < warnThreshold) {
    el.hidden = true;
    el.textContent = '';
    el.classList.remove('is-warn', 'is-max');
    return;
  }

  el.hidden = false;
  const atMax = len >= maxLen;
  el.classList.toggle('is-max', atMax);
  el.classList.toggle('is-warn', !atMax);
  el.textContent = atMax
    ? `${len}/${maxLen} תווים (מקסימום — שם ארוך יותר ייחתך)`
    : `${len}/${maxLen} תווים`;
}

function syncAllNameCharCounters() {
  const dockMax = state.activeTab === 'offset' ? 14 : 22;
  if (els.childNameInput) {
    els.childNameInput.maxLength = dockMax;
  }
  updateCharCounter(els.nameCharCount, state.childName, dockMax, {
    stripMarks: state.activeTab === 'offset',
  });
  updateCharCounter(els.luggageNameCharCount, els.luggageNameInput?.value ?? state.childName, 22);
  updateCharCounter(els.offsetNameCharCount, els.offsetNameInput?.value ?? state.childName, 14, {
    stripMarks: true,
  });
}

function setChildName(value, { syncLuggageInput = true, syncOffsetInput = true } = {}) {
  state.childName = value;
  saveChildNameToStorage(value);
  if (els.childNameInput.value !== value) {
    els.childNameInput.value = value;
  }
  if (syncLuggageInput && els.luggageNameInput && els.luggageNameInput.value !== value) {
    els.luggageNameInput.value = value;
  }
  if (syncOffsetInput && els.offsetNameInput && els.offsetNameInput.value !== value) {
    els.offsetNameInput.value = value;
  }
  els.clearNameBtn.hidden = value.length === 0;
  els.nameFeedback.textContent = '';
  syncAllNameCharCounters();
  syncSampleChipActiveState();
  updateAllCardPreviewTexts();
  updateLuggagePreview();
  updateOffsetNiqqudHint(value);
  if (state.activeTab === 'offset') {
    renderOffsetCanvas();
  }
}

function updateAllCardPreviewTexts() {
  const displayText = getPreviewDisplayText();
  const placeholder = isPlaceholderText();
  const cards = els.catalogGrid.querySelectorAll('.tag-card');
  for (const card of cards) {
    const overlay = card.querySelector('.tag-text-overlay');
    const span = card.querySelector('.tag-text-gan');
    if (!overlay || !span) continue;
    span.textContent = displayText;
    span.classList.toggle('is-placeholder', placeholder);
    fitTextInOverlay(overlay, span, displayText);
  }
}

function promptForChildName() {
  els.nameFeedback.textContent = 'הקלידו כאן קודם את שם הילד/ה כדי שנדע מה להדפיס על התג!';
  els.childNameInput.classList.remove('is-shake');
  void els.childNameInput.offsetWidth;
  els.childNameInput.classList.add('is-shake');
  els.previewDock.scrollIntoView({ behavior: 'smooth', block: 'start' });
  els.childNameInput.focus();
}

/* ==========================================================================
   Reusable Filament Color Swatch Picker (Luggage contrast + Offset 2-color)
   ========================================================================== */
function renderColorSwatches(
  containerEl,
  selectedColorId,
  onSelect,
  { includeWhite = true, minGrams = 0 } = {}
) {
  if (!containerEl) return;
  containerEl.innerHTML = '';

  const allColors = getFilamentPalette();
  const palette = includeWhite
    ? allColors
    : allColors.filter((c) => c.allowForLuggage !== false);

  for (const color of palette) {
    const available = isColorInStock(color.id, minGrams);
    const isSelected = color.id === selectedColorId;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'radio';
    btn.className = `color-swatch${isSelected ? ' is-selected' : ''}${available ? '' : ' is-out-of-stock'}`;
    btn.setAttribute('aria-checked', String(isSelected));
    btn.disabled = !available;
    btn.title = available ? color.name : `${color.name} (אזל מהמלאי)`;

    const dot = document.createElement('span');
    dot.className = 'color-swatch__dot';
    dot.style.setProperty('--swatch-hex', color.hex);

    const text = document.createElement('span');
    text.textContent = color.name;

    btn.append(dot, text);
    btn.addEventListener('click', () => onSelect(color.id));
    containerEl.appendChild(btn);
  }
}

/* ==========================================================================
   Offset Name Tag Studio (keychainPreview2d.js + Bottom & Top Color Pickers)
   ========================================================================== */
function stripNiqqud(text) {
  return String(text || '').replace(NIQQUD_REGEX, '');
}

function updateOffsetNiqqudHint(rawValue) {
  if (!els.offsetNiqqudHint) return;
  els.offsetNiqqudHint.hidden = !NIQQUD_REGEX.test(String(rawValue || ''));
  NIQQUD_REGEX.lastIndex = 0;
}

function renderOffsetStudio() {
  const baseColor = getFilamentColorById(state.offset.baseColorId);
  const textColor = getFilamentColorById(state.offset.textColorId);

  if (els.offsetModelTitle) els.offsetModelTitle.textContent = state.offsetTag.name;
  if (els.offsetBaseColorLabel) els.offsetBaseColorLabel.textContent = baseColor.name;
  if (els.offsetTextColorLabel) els.offsetTextColorLabel.textContent = textColor.name;

  if (els.offsetBaseLegendDot) els.offsetBaseLegendDot.style.backgroundColor = baseColor.hex;
  if (els.offsetBaseLegendName) els.offsetBaseLegendName.textContent = baseColor.name;
  if (els.offsetTextLegendDot) els.offsetTextLegendDot.style.backgroundColor = textColor.hex;
  if (els.offsetTextLegendName) els.offsetTextLegendName.textContent = textColor.name;

  if (els.offsetContrastWarning) {
    els.offsetContrastWarning.hidden = baseColor.id !== textColor.id;
  }

  const offRec = getTagInventoryRecord(state.offsetTag, state.inventory);
  const baseNeed = Number(offRec?.baseGrams) || 4.7;
  const textNeed = Number(offRec?.textGrams) || 1.8;

  renderColorSwatches(
    els.offsetBaseColorSwatches,
    baseColor.id,
    (newColorId) => {
      state.offset.baseColorId = newColorId;
      els.offsetFormError.textContent = '';
      renderOffsetStudio();
    },
    { includeWhite: true, minGrams: baseNeed }
  );

  renderColorSwatches(
    els.offsetTextColorSwatches,
    textColor.id,
    (newColorId) => {
      state.offset.textColorId = newColorId;
      els.offsetFormError.textContent = '';
      renderOffsetStudio();
    },
    { includeWhite: true, minGrams: textNeed }
  );

  renderOffsetCanvas();
}

function renderOffsetCanvas() {
  if (!els.offsetPreviewCanvas || els.panelOffset.hidden) return;

  const baseColor = getFilamentColorById(state.offset.baseColorId);
  const textColor = getFilamentColorById(state.offset.textColorId);
  const cleanTyped = stripNiqqud(state.childName).trim();
  const displayName = cleanTyped || state.offsetTag.defaultPreviewName || 'לביא';

  const stageW = els.offsetCanvasStage ? els.offsetCanvasStage.clientWidth - 20 : 380;
  const maxW = Math.max(220, stageW);

  render2dKeychainPreview(
    els.offsetPreviewCanvas,
    displayName,
    {
      ...state.offsetTag.geometry,
      fontFamily: state.offsetTag.fontFamily,
      baseColor: baseColor.hex,
      textColor: textColor.hex,
      maxCssHeight: 136,
    },
    maxW
  );
}

function validateOffsetOrderForm() {
  const rawName = els.offsetNameInput.value;
  const cleanName = stripNiqqud(rawName).trim();
  const baseColor = getFilamentColorById(state.offset.baseColorId);
  const textColor = getFilamentColorById(state.offset.textColorId);

  els.offsetFormError.textContent = '';

  if (!cleanName) {
    els.offsetFormError.textContent = 'אנא הקלידו שם להדפסה על תג האופסט';
    els.offsetNameInput.focus();
    return null;
  }
  if (baseColor.id === textColor.id) {
    els.offsetFormError.textContent =
      'לא ניתן לבחור את אותו הצבע גם לבסיס וגם לאותיות — בחרו שני צבעים שונים כדי שהשם ייראה בבירור!';
    return null;
  }
  const offCheck = canFulfillOffsetSelection(
    state.offsetTag,
    baseColor,
    textColor,
    getHydratedCartItems(),
    state.inventory
  );
  if (!offCheck.ok) {
    els.offsetFormError.textContent = offCheck.reason;
    return null;
  }

  return {
    tag: state.offsetTag,
    name: cleanName,
    baseColor,
    textColor,
  };
}

/* ==========================================================================
   Luggage / Briefcase Tag Studio
   ========================================================================== */
async function loadLuggageSvgAsset() {
  const tag = getActiveLuggageTag();
  if (!tag || !tag.svgPath) return;

  try {
    const res = await fetch(`./${tag.svgPath}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.luggageSvgMarkup = await res.text();
    if (els.luggageSvgHost) {
      els.luggageSvgHost.innerHTML = state.luggageSvgMarkup;
    }
  } catch (err) {
    console.error('[Shmotik] Failed to load luggage SVG:', err);
  }
}

function renderLuggageStudio() {
  const tag = getActiveLuggageTag();
  const color = getFilamentColorById(state.luggage.colorId);

  if (els.luggageModelTitle) els.luggageModelTitle.textContent = tag.name;
  if (els.luggageSelectedColorLabel) els.luggageSelectedColorLabel.textContent = color.name;

  const lugRec = getTagInventoryRecord(tag, state.inventory);
  const contrastNeed = Number(lugRec?.contrastGrams) || 17.7;

  renderColorSwatches(
    els.luggageColorSwatches,
    color.id,
    (newColorId) => {
      state.luggage.colorId = newColorId;
      els.luggageFormError.textContent = '';
      renderLuggageStudio();
    },
    { includeWhite: false, minGrams: contrastNeed }
  );

  updateLuggagePreview();
}

function updateLuggagePreview() {
  const tag = getActiveLuggageTag();
  if (!tag || !els.luggageTagFrame) return;

  const color = getFilamentColorById(state.luggage.colorId);
  els.luggageTagFrame.style.setProperty('--luggage-accent', color.hex);
  els.luggageTagFrame.style.setProperty('--luggage-accent-dark', color.darkHex);

  const rawName = state.childName.trim();
  const nameText = rawName || tag.placeholders.name;
  els.luggagePreviewName.textContent = nameText;
  els.luggagePreviewName.classList.toggle('is-placeholder', !rawName);

  const rawAddr = state.luggage.address.trim();
  const addrText = rawAddr || tag.placeholders.address;
  els.luggagePreviewAddress.textContent = addrText;
  els.luggagePreviewAddress.classList.toggle('is-placeholder', !rawAddr);

  els.luggagePreviewCountry.textContent = tag.fixedCountry || 'Israel';

  const rawPhone = state.luggage.phone.trim();
  const phoneText = rawPhone || tag.placeholders.phone;
  els.luggagePreviewPhone.textContent = phoneText;
  els.luggagePreviewPhone.classList.toggle('is-placeholder', !rawPhone);

  fitLuggagePreviewTexts();
}

function fitLuggagePreviewTexts() {
  if (!els.luggageOverlayName || els.panelLuggage.hidden) return;

  fitTextInOverlay(
    els.luggageOverlayName,
    els.luggagePreviewName,
    els.luggagePreviewName.textContent,
    0.84,
    0.94,
    '900 100px "Heebo", "Segoe UI", sans-serif'
  );
  fitTextInOverlay(
    els.luggageOverlayAddress,
    els.luggagePreviewAddress,
    els.luggagePreviewAddress.textContent,
    0.82,
    0.96,
    '800 100px "Heebo", sans-serif'
  );
  fitTextInOverlay(
    els.luggageOverlayCountry,
    els.luggagePreviewCountry,
    els.luggagePreviewCountry.textContent,
    0.82,
    0.95,
    '800 100px "Heebo", Arial, sans-serif'
  );
  fitTextInOverlay(
    els.luggageOverlayPhone,
    els.luggagePreviewPhone,
    els.luggagePreviewPhone.textContent,
    0.82,
    0.96,
    '700 100px Arial, "Heebo", sans-serif'
  );
}

function validateLuggageOrderForm() {
  const name = els.luggageNameInput.value.trim();
  const address = els.luggageAddressInput.value.trim();
  const phone = els.luggagePhoneInput.value.trim();
  const color = getFilamentColorById(state.luggage.colorId);

  els.luggageFormError.textContent = '';

  if (!name) {
    els.luggageFormError.textContent = 'אנא הקלידו שם מלא להדפסה על תג המזוודה';
    els.luggageNameInput.focus();
    return null;
  }
  if (!address) {
    els.luggageFormError.textContent = 'אנא הקלידו כתובת להדפסה על תג המזוודה';
    els.luggageAddressInput.focus();
    return null;
  }
  const phoneDigits = phone.replace(/\D+/g, '');
  if (phoneDigits.length < 9) {
    els.luggageFormError.textContent = 'אנא הקלידו מספר טלפון תקין להדפסה על תג המזוודה';
    els.luggagePhoneInput.focus();
    return null;
  }
  const lugCheck = canFulfillLuggageSelection(
    getActiveLuggageTag(),
    color,
    getHydratedCartItems(),
    state.inventory
  );
  if (!lugCheck.ok) {
    els.luggageFormError.textContent = lugCheck.reason;
    return null;
  }

  return {
    tag: getActiveLuggageTag(),
    name,
    address,
    phone,
    color,
  };
}

/* ==========================================================================
   Theme Tags Category Filter Pills & Catalog Grid
   ========================================================================== */
function getFilteredTags() {
  if (state.activeCategory === 'all') {
    return state.tags;
  }
  if (state.activeCategory === 'premium') {
    return state.tags.filter((t) => t.premium);
  }
  return state.tags.filter((t) => t.category === state.activeCategory);
}

function renderCategoryPills() {
  els.categoryPills.innerHTML = '';

  for (const cat of CATEGORY_ORDER) {
    let count = 0;
    if (cat.id === 'all') {
      count = state.tags.length;
    } else if (cat.id === 'premium') {
      count = state.tags.filter((t) => t.premium).length;
    } else {
      count = state.tags.filter((t) => t.category === cat.id).length;
    }

    if (count === 0 && cat.id !== 'all') continue;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'tab';
    btn.className = `cat-pill${cat.isPremiumFilter ? ' cat-pill--premium' : ''}${
      state.activeCategory === cat.id ? ' is-active' : ''
    }`;
    btn.setAttribute('aria-selected', String(state.activeCategory === cat.id));
    btn.innerHTML = `${cat.icon ? `<span>${cat.icon}</span>` : ''}<span>${cat.label}</span><span class="cat-pill__count">(${count})</span>`;

    btn.addEventListener('click', () => {
      state.activeCategory = cat.id;
      renderCategoryPills();
      renderCatalog();
    });

    els.categoryPills.appendChild(btn);
  }
}

function renderCatalog() {
  const filtered = getFilteredTags();
  const displayText = getPreviewDisplayText();
  const placeholder = isPlaceholderText();
  const sym = CONFIG.PRICING.CURRENCY_SYMBOL;

  const availabilityById = new Map();
  let inStockCount = 0;
  for (const tag of filtered) {
    const avail = isThemeTagCurrentlyAvailable(tag);
    availabilityById.set(tag.id, avail);
    if (avail) inStockCount += 1;
  }

  // Show "במלאי בלבד" toggle only when live inventory actually has out-of-stock tags
  const hasAnyOutOfStock = state.tags.some((t) => !isThemeTagCurrentlyAvailable(t));
  if (els.inStockToggleWrap) {
    els.inStockToggleWrap.hidden = !hasAnyOutOfStock;
    if (!hasAnyOutOfStock && state.inStockOnly) {
      state.inStockOnly = false;
      if (els.inStockOnlyToggle) els.inStockOnlyToggle.checked = false;
    }
  }

  // Always sort in-stock models ahead of out-of-stock models (stable order within each group)
  const visibleTags = (
    state.inStockOnly ? filtered.filter((t) => availabilityById.get(t.id)) : [...filtered]
  ).sort((a, b) => Number(availabilityById.get(b.id)) - Number(availabilityById.get(a.id)));

  els.catalogCount.textContent =
    inStockCount === filtered.length
      ? `מציג ${filtered.length} דגמים זמינים להזמנה`
      : state.inStockOnly
        ? `מציג ${visibleTags.length} דגמים במלאי (מתוך ${filtered.length})`
        : `מציג ${filtered.length} דגמים (${inStockCount} במלאי)`;

  els.catalogGrid.innerHTML = '';
  const fragment = document.createDocumentFragment();

  if (visibleTags.length === 0) {
    els.catalogGrid.innerHTML =
      '<p class="catalog-empty-msg">אין כרגע דגמים במלאי בקטגוריה זו — בטלו את הסינון או בחרו קטגוריה אחרת.</p>';
    return;
  }

  for (const tag of visibleTags) {
    const inStock = Boolean(availabilityById.get(tag.id));
    const card = document.createElement('article');
    card.className = `tag-card${inStock ? '' : ' is-out-of-stock'}`;
    card.dataset.tagId = tag.id;

    const stage = document.createElement('div');
    stage.className = 'tag-card__stage';
    stage.title = state.isCalibrating ? 'גררו את המסגרת לכיול מיקום הטקסט' : 'לחצו לתצוגה מוגדלת והזמנה';

    const badges = document.createElement('div');
    badges.className = 'tag-card__badges';
    badges.innerHTML = `
      <span class="tag-pill-badge${tag.premium ? ' tag-pill-badge--premium' : ''}">
        ${tag.premium ? '⭐ פרימיום' : tag.category}
      </span>
      <span class="tag-price-badge">${sym}${tag.price}</span>
    `;
    stage.appendChild(badges);

    if (!inStock) {
      const ribbon = document.createElement('div');
      ribbon.className = 'out-of-stock-ribbon';
      ribbon.textContent = 'אזל מהמלאי';
      stage.appendChild(ribbon);
    }

    const wrap = document.createElement('div');
    wrap.className = 'tag-canvas-wrap';

    const img = document.createElement('img');
    img.className = 'tag-img';
    img.src = `./${tag.imagePath}`;
    img.alt = `תג שם דגם ${tag.name}`;
    img.loading = 'lazy';
    img.decoding = 'async';
    if (tag.width && tag.height) {
      img.width = tag.width;
      img.height = tag.height;
    }

    const overlay = document.createElement('div');
    overlay.className = 'tag-text-overlay';
    if (state.isCalibrating && state.selectedCalTagId === tag.id) {
      overlay.classList.add('is-cal-selected');
    }

    const textSpan = document.createElement('span');
    textSpan.className = 'tag-text-gan';
    overlay.appendChild(textSpan);

    applyTextAreaStyles(overlay, textSpan, tag, displayText, placeholder);

    img.addEventListener('load', () => {
      fitTextInOverlay(overlay, textSpan, getPreviewDisplayText());
    });

    if (state.isCalibrating) {
      attachCalibrationHandlers(overlay, wrap, textSpan, tag);
    } else if (inStock) {
      stage.setAttribute('role', 'button');
      stage.tabIndex = 0;
      stage.setAttribute('aria-label', `הגדלה והזמנה עבור ${tag.name}`);
      stage.addEventListener('click', () => openTagModal(tag.id));
      stage.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openTagModal(tag.id);
        }
      });
    }

    wrap.appendChild(img);
    wrap.appendChild(overlay);
    stage.appendChild(wrap);
    card.appendChild(stage);

    const body = document.createElement('div');
    body.className = 'tag-card__body';

    const header = document.createElement('div');
    header.className = 'tag-card__header';
    const title = document.createElement('h3');
    title.className = 'tag-card__title';
    title.textContent = tag.name;
    if (!state.isCalibrating && inStock) {
      header.style.cursor = 'pointer';
      header.addEventListener('click', () => openTagModal(tag.id));
    }
    header.appendChild(title);
    body.appendChild(header);

    const actions = document.createElement('div');
    actions.className = 'tag-card__actions';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn--primary btn--full';
    addBtn.disabled = !inStock;
    addBtn.textContent = inStock ? '+ הוספה לסל' : 'אזל מהמלאי';
    addBtn.addEventListener('click', () => handleQuickAddToCart(tag));

    actions.appendChild(addBtn);
    body.appendChild(actions);

    card.appendChild(body);
    fragment.appendChild(card);
  }

  els.catalogGrid.appendChild(fragment);
  requestAnimationFrame(fitAllVisibleTagOverlays);
}

/* ==========================================================================
   Focused Theme Tag Modal (Zoom Preview + Instant WhatsApp + Add to Cart)
   ========================================================================== */
function openTagModal(tagId) {
  const tag = getTagById(tagId);
  if (!tag || tag.productType === 'luggage' || tag.productType === 'offset' || !isThemeTagCurrentlyAvailable(tag)) {
    return;
  }

  state.modalTagId = tag.id;
  els.modalTagTitle.textContent = tag.name;
  els.modalCategoryBadge.textContent = tag.premium ? '⭐ פרימיום' : tag.category;
  els.modalCategoryBadge.className = `tag-pill-badge${tag.premium ? ' tag-pill-badge--premium' : ''}`;
  els.modalPriceBadge.textContent = `${CONFIG.PRICING.CURRENCY_SYMBOL}${tag.price}`;

  els.modalTagImg.src = `./${tag.imagePath}`;
  els.modalTagImg.alt = `תצוגה מוגדלת - ${tag.name}`;

  els.modalNameInput.value = state.childName;
  els.modalError.textContent = '';
  updateCharCounter(els.modalNameCharCount, els.modalNameInput.value, 14);

  const updateModalPreview = () => {
    const val = els.modalNameInput.value;
    const displayText = getPreviewDisplayText(val);
    applyTextAreaStyles(els.modalTextOverlay, els.modalTextSpan, tag, displayText, isPlaceholderText(val));
    fitTextInOverlay(els.modalTextOverlay, els.modalTextSpan, displayText);
  };

  els.modalTagImg.onload = updateModalPreview;
  els.tagModalBackdrop.hidden = false;
  document.body.style.overflow = 'hidden';

  requestAnimationFrame(() => {
    updateModalPreview();
    if (!els.modalNameInput.value.trim()) {
      els.modalNameInput.focus();
    }
  });
}

function closeTagModal() {
  els.tagModalBackdrop.hidden = true;
  state.modalTagId = null;
  if (els.cartBackdrop.hidden) {
    document.body.style.overflow = '';
  }
}

/* ==========================================================================
   Multi-Tag Cart & Brothers / Family Discount Logic
   ========================================================================== */
function loadCartFromStorage() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.tagId === 'string' && typeof item.childName === 'string');
  } catch {
    return [];
  }
}

function saveCartToStorage() {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart));
  } catch {
    // Ignore storage quota errors
  }
}

function getHydratedCartItems() {
  const hydrated = [];
  for (const entry of state.cart) {
    const tag = getTagById(entry.tagId);
    if (!tag) continue;
    hydrated.push({
      ...entry,
      tag,
      qty: Math.max(1, Number(entry.qty) || 1),
    });
  }
  return hydrated;
}

function refreshAllStockSensitiveViews() {
  if (state.inventory?.status !== 'live') return;
  renderCatalog();
  renderLuggageStudio();
  renderOffsetStudio();
}

function addToCart(tag, childName, extra = null) {
  const cleanName = String(childName || '').trim();
  if (!cleanName) return false;
  if (!tag.productType && !isThemeTagCurrentlyAvailable(tag)) {
    showToast('אין מספיק פילמנט במלאי להוספת התג הזה (יחד עם התגים שכבר בסל)');
    return false;
  }

  if (tag.productType === 'luggage' && extra) {
    const existing = state.cart.find(
      (item) =>
        item.tagId === tag.id &&
        item.childName === cleanName &&
        item.colorId === extra.colorId &&
        item.address === extra.address &&
        item.phone === extra.phone
    );
    if (existing) {
      existing.qty += 1;
    } else {
      state.cart.push({
        tagId: tag.id,
        productType: 'luggage',
        childName: cleanName,
        colorId: extra.colorId,
        colorSheetName: extra.colorSheetName || '',
        colorName: extra.colorName,
        colorHex: extra.colorHex,
        colorDarkHex: extra.colorDarkHex,
        address: extra.address,
        phone: extra.phone,
        qty: 1,
      });
    }
    saveCartToStorage();
    renderCartUI();
    refreshAllStockSensitiveViews();
    showToast(`נוסף לסל: ${tag.name} (${cleanName} • ${extra.colorName}). הכתובת והטלפון נשמרו להוספת עוד בני משפחה!`);
    return true;
  }

  if (tag.productType === 'offset' && extra) {
    const existing = state.cart.find(
      (item) =>
        item.tagId === tag.id &&
        item.childName === cleanName &&
        item.baseColorId === extra.baseColorId &&
        item.textColorId === extra.textColorId
    );
    if (existing) {
      existing.qty += 1;
    } else {
      state.cart.push({
        tagId: tag.id,
        productType: 'offset',
        childName: cleanName,
        baseColorId: extra.baseColorId,
        baseColorSheetName: extra.baseColorSheetName || '',
        baseColorName: extra.baseColorName,
        baseColorHex: extra.baseColorHex,
        textColorId: extra.textColorId,
        textColorSheetName: extra.textColorSheetName || '',
        textColorName: extra.textColorName,
        textColorHex: extra.textColorHex,
        qty: 1,
      });
    }
    saveCartToStorage();
    renderCartUI();
    refreshAllStockSensitiveViews();
    showToast(`נוסף לסל: תג אופסט "${cleanName}" (${extra.baseColorName} / ${extra.textColorName})`);
    return true;
  }

  const existing = state.cart.find(
    (item) => item.tagId === tag.id && item.childName === cleanName && !item.productType
  );
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push({
      tagId: tag.id,
      childName: cleanName,
      qty: 1,
    });
  }

  saveCartToStorage();
  renderCartUI();
  refreshAllStockSensitiveViews();
  showToast(`נוסף לסל: ${tag.name} (${cleanName})`);
  return true;
}

function handleQuickAddToCart(tag) {
  const cleanName = state.childName.trim();
  if (!cleanName) {
    promptForChildName();
    return;
  }
  addToCart(tag, cleanName);
}

function updateCartItemQty(index, delta) {
  const entry = state.cart[index];
  if (!entry) return;

  // When increasing quantity, verify cumulative remaining filament stock!
  if (delta > 0 && state.inventory?.status === 'live') {
    const tag = getTagById(entry.tagId);
    const hydrated = getHydratedCartItems();
    if (tag) {
      if (tag.productType === 'luggage') {
        const col = getFilamentColorById(entry.colorId);
        const chk = canFulfillLuggageSelection(tag, col, hydrated, state.inventory);
        if (!chk.ok) {
          showToast(chk.reason);
          return;
        }
      } else if (tag.productType === 'offset') {
        const bCol = getFilamentColorById(entry.baseColorId);
        const tCol = getFilamentColorById(entry.textColorId);
        const chk = canFulfillOffsetSelection(tag, bCol, tCol, hydrated, state.inventory);
        if (!chk.ok) {
          showToast(chk.reason);
          return;
        }
      } else if (!isTagInStock(tag, state.inventory, hydrated)) {
        showToast('אין מספיק פילמנט במלאי להגדלת הכמות מהדגם הזה');
        return;
      }
    }
  }

  entry.qty += delta;
  if (entry.qty <= 0) {
    state.cart.splice(index, 1);
  }
  saveCartToStorage();
  renderCartUI();
  refreshAllStockSensitiveViews();
}

function removeCartItem(index) {
  state.cart.splice(index, 1);
  saveCartToStorage();
  renderCartUI();
  refreshAllStockSensitiveViews();
}

function clearCart() {
  state.cart = [];
  saveCartToStorage();
  renderCartUI();
  refreshAllStockSensitiveViews();
}

function renderCartUI() {
  const items = getHydratedCartItems();
  const pricing = calculateCartPricing(items);
  const sym = CONFIG.PRICING.CURRENCY_SYMBOL;

  els.headerCartCount.textContent = String(pricing.totalQty);
  els.headerCartCount.classList.toggle('is-empty', pricing.totalQty === 0);

  if (pricing.totalQty > 0 && !state.isCalibrating) {
    els.floatingCartBar.hidden = false;
    const tagWord = pricing.totalQty === 1 ? 'תג אחד' : `${pricing.totalQty} תגים`;
    els.floatingCartSummary.textContent = `${tagWord} בסל • סה"כ ${sym}${pricing.total}`;
    els.floatingCartNudge.textContent = pricing.nudgeMessage;
  } else {
    els.floatingCartBar.hidden = true;
  }

  els.cartNudgeBanner.textContent = pricing.nudgeMessage;
  els.cartNudgeBanner.classList.toggle('is-unlocked', pricing.hasBrothersDiscount);

  els.cartItemsList.innerHTML = '';
  if (items.length === 0) {
    els.cartItemsList.innerHTML = `
      <div class="cart-empty">
        <div class="cart-empty__emoji">🏷️</div>
        <p><strong>הסל שלכם עדיין ריק</strong></p>
        <p>הקלידו שם, בחרו תגי תיק, תגי אופסט או תגי מזוודה שאהבתם, והוסיפו גם לאחים ולמשפחה כדי ליהנות מהנחת 3+ תגים!</p>
      </div>
    `;
    els.cartFooter.hidden = true;
    return;
  }

  els.cartFooter.hidden = false;

  items.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'cart-item';

    const thumb = document.createElement('div');
    thumb.className = 'cart-item__thumb';

    const info = document.createElement('div');
    info.className = 'cart-item__info';

    if (item.tag.productType === 'luggage') {
      const mini = document.createElement('div');
      mini.className = 'cart-luggage-mini';
      mini.style.setProperty('--luggage-accent', item.colorHex || '#F97429');
      mini.style.setProperty('--luggage-accent-dark', item.colorDarkHex || '#C25010');
      mini.innerHTML = state.luggageSvgMarkup || '✈️';
      thumb.appendChild(mini);

      info.innerHTML = `
        <div class="cart-item__title">${escapeHtml(item.tag.name)}</div>
        <div class="cart-item__name">שם: <strong>${escapeHtml(item.childName)}</strong></div>
        <div class="cart-item__meta">
          <span><i class="cart-item__color-dot" style="background:${escapeHtml(item.colorHex || '#F97429')}"></i>${escapeHtml(item.colorName || '')}</span>
          <span>• ${escapeHtml(item.address || '')}</span>
          <span dir="ltr">• ${escapeHtml(item.phone || '')}</span>
        </div>
      `;
    } else if (item.tag.productType === 'offset') {
      const miniCanvas = document.createElement('canvas');
      miniCanvas.className = 'cart-offset-mini';
      miniCanvas.setAttribute('aria-label', `תצוגת תג אופסט ${item.childName}`);
      thumb.appendChild(miniCanvas);

      requestAnimationFrame(() => {
        render2dKeychainPreview(
          miniCanvas,
          item.childName,
          {
            ...state.offsetTag.geometry,
            fontFamily: state.offsetTag.fontFamily,
            baseColor: item.baseColorHex || '#0F766E',
            textColor: item.textColorHex || '#FCFAF5',
            maxCssHeight: 46,
          },
          82
        );
      });

      info.innerHTML = `
        <div class="cart-item__title">${escapeHtml(item.tag.name)}</div>
        <div class="cart-item__name">שם להדפסה: <strong>${escapeHtml(item.childName)}</strong></div>
        <div class="cart-item__meta">
          <span><i class="cart-item__color-dot" style="background:${escapeHtml(item.baseColorHex || '#0F766E')}"></i>בסיס: ${escapeHtml(item.baseColorName || '')}</span>
          <span>• <i class="cart-item__color-dot" style="background:${escapeHtml(item.textColorHex || '#FCFAF5')}"></i>אותיות: ${escapeHtml(item.textColorName || '')}</span>
        </div>
      `;
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'tag-canvas-wrap';
      const img = document.createElement('img');
      img.className = 'tag-img';
      img.src = `./${item.tag.imagePath}`;
      img.alt = item.tag.name;

      const overlay = document.createElement('div');
      overlay.className = 'tag-text-overlay';
      const span = document.createElement('span');
      span.className = 'tag-text-gan';
      overlay.appendChild(span);
      applyTextAreaStyles(overlay, span, item.tag, item.childName, false);
      img.addEventListener('load', () => fitTextInOverlay(overlay, span, item.childName));

      wrap.appendChild(img);
      wrap.appendChild(overlay);
      thumb.appendChild(wrap);

      info.innerHTML = `
        <div class="cart-item__title">${escapeHtml(item.tag.name)}</div>
        <div class="cart-item__name">שם להדפסה: <strong>${escapeHtml(item.childName)}</strong></div>
      `;

      requestAnimationFrame(() => fitTextInOverlay(overlay, span, item.childName));
    }

    const bottom = document.createElement('div');
    bottom.className = 'cart-item__bottom';

    const qtyCtrl = document.createElement('div');
    qtyCtrl.className = 'qty-control';
    const minusBtn = document.createElement('button');
    minusBtn.type = 'button';
    minusBtn.className = 'qty-btn';
    minusBtn.textContent = '−';
    minusBtn.setAttribute('aria-label', 'הפחתת כמות');
    minusBtn.addEventListener('click', () => updateCartItemQty(index, -1));

    const qtyVal = document.createElement('span');
    qtyVal.className = 'qty-val';
    qtyVal.textContent = String(item.qty);

    const plusBtn = document.createElement('button');
    plusBtn.type = 'button';
    plusBtn.className = 'qty-btn';
    plusBtn.textContent = '+';
    plusBtn.setAttribute('aria-label', 'הוספת כמות');
    plusBtn.addEventListener('click', () => updateCartItemQty(index, 1));

    qtyCtrl.append(minusBtn, qtyVal, plusBtn);

    const regularUnit = getTagUnitPrice(item.tag);
    const effectiveUnit = getEffectiveUnitPrice(item.tag, pricing.isDealUnlocked);
    const regularLine = regularUnit * item.qty;
    const effectiveLine = effectiveUnit * item.qty;
    const hasLineDiscount = effectiveLine < regularLine;

    const priceEl = document.createElement('span');
    priceEl.className = 'cart-item__price';
    if (hasLineDiscount) {
      priceEl.innerHTML = `<s class="cart-item__price-old">${sym}${regularLine}</s> <strong class="cart-item__price-deal">${sym}${effectiveLine}</strong>`;
    } else {
      priceEl.textContent = `${sym}${regularLine}`;
    }

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'cart-item__remove';
    removeBtn.textContent = 'הסרה';
    removeBtn.addEventListener('click', () => removeCartItem(index));

    bottom.append(qtyCtrl, priceEl, removeBtn);
    info.appendChild(bottom);

    row.append(thumb, info);
    els.cartItemsList.appendChild(row);
  });

  const shippingRowHtml =
    pricing.shippingCost !== null
      ? `<div class="cart-totals__row">
          <span>משלוח משוער${pricing.isFreeShipping ? ' (משלוח חינם! 🎉)' : ''}</span>
          <span>${pricing.isFreeShipping ? 'חינם' : `${sym}${pricing.shippingCost}`}</span>
        </div>
        <div class="cart-totals__row cart-totals__row--total">
          <span>סה"כ משוער כולל משלוח</span>
          <span>${sym}${pricing.grandTotal}</span>
        </div>
        <div class="cart-totals__shipping-note">${escapeHtml(CONFIG.SHIPPING?.PICKUP_NOTE || '')}</div>`
      : `<div class="cart-totals__row cart-totals__row--total">
          <span>סה"כ לתשלום (תגים)</span>
          <span>${sym}${pricing.total}</span>
        </div>
        <div class="cart-totals__shipping-note">משלוח לכל הארץ או איסוף עצמי ללא עלות יתואמו בוואטסאפ.</div>`;

  els.cartTotals.innerHTML = `
    <div class="cart-totals__row">
      <span>סכום ביניים (${pricing.totalQty} תגים)</span>
      <span>${sym}${pricing.subtotal}</span>
    </div>
    ${
      pricing.hasBrothersDiscount
        ? `<div class="cart-totals__row cart-totals__row--discount">
            <span>${pricing.discountLabel} 🎉</span>
            <span>-${sym}${pricing.discount}</span>
          </div>`
        : ''
    }
    ${shippingRowHtml}
  `;
}

function openCartDrawer() {
  renderCartUI();
  els.cartBackdrop.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeCartDrawer() {
  els.cartBackdrop.hidden = true;
  if (els.tagModalBackdrop.hidden) {
    document.body.style.overflow = '';
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ==========================================================================
   Visual Calibration Mode (?calibrate=true)
   ========================================================================== */
function round1(n) {
  return Math.round(n * 10) / 10;
}

function selectCalibrationTag(tag) {
  state.selectedCalTagId = tag.id;
  document.querySelectorAll('.tag-text-overlay.is-cal-selected').forEach((el) => {
    el.classList.remove('is-cal-selected');
  });
  const card = els.catalogGrid.querySelector(`.tag-card[data-tag-id="${tag.id}"]`);
  if (card) {
    card.querySelector('.tag-text-overlay')?.classList.add('is-cal-selected');
  }

  const ta = tag.textArea;
  els.calibrateColorPicker.value = normalizeHexColor(ta.textColor);
  els.calibrateSelectedReadout.textContent =
    `${tag.id} (${tag.name}) → x:${ta.xPercent}%  y:${ta.yPercent}%  w:${ta.widthPercent}%  h:${ta.heightPercent}%`;
}

function normalizeHexColor(c) {
  if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) return c;
  return '#ffffff';
}

function attachCalibrationHandlers(overlay, wrap, textSpan, tag) {
  const handle = document.createElement('div');
  handle.className = 'cal-resize-handle';
  handle.title = 'גררו לשינוי גודל אזור הטקסט';
  overlay.appendChild(handle);

  const startDrag = (mode, startEvent) => {
    startEvent.preventDefault();
    startEvent.stopPropagation();
    selectCalibrationTag(tag);

    const wrapRect = wrap.getBoundingClientRect();
    if (wrapRect.width <= 0 || wrapRect.height <= 0) return;

    const startX = startEvent.clientX;
    const startY = startEvent.clientY;
    const init = { ...tag.textArea };

    const onMove = (moveEvent) => {
      const dxPct = ((moveEvent.clientX - startX) / wrapRect.width) * 100;
      const dyPct = ((moveEvent.clientY - startY) / wrapRect.height) * 100;

      if (mode === 'move') {
        tag.textArea.xPercent = round1(Math.max(0, Math.min(100 - init.widthPercent, init.xPercent + dxPct)));
        tag.textArea.yPercent = round1(Math.max(0, Math.min(100 - init.heightPercent, init.yPercent + dyPct)));
      } else {
        tag.textArea.widthPercent = round1(Math.max(12, Math.min(100 - init.xPercent, init.widthPercent + dxPct)));
        tag.textArea.heightPercent = round1(Math.max(12, Math.min(100 - init.yPercent, init.heightPercent + dyPct)));
      }

      applyTextAreaStyles(overlay, textSpan, tag, getPreviewDisplayText(), isPlaceholderText());
      fitTextInOverlay(overlay, textSpan, getPreviewDisplayText());
      selectCalibrationTag(tag);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === handle) return;
    startDrag('move', e);
  });

  handle.addEventListener('pointerdown', (e) => startDrag('resize', e));
}

function initCalibrationMode() {
  const params = new URLSearchParams(window.location.search);
  const cal = params.get('calibrate');
  state.isCalibrating = cal === 'true' || cal === '1';

  if (!state.isCalibrating) return;

  document.body.classList.add('is-calibrating');
  els.calibrateBar.hidden = false;
  if (!state.childName) {
    setChildName('אריאל');
  }

  els.calibrateColorPicker.addEventListener('input', (e) => {
    if (!state.selectedCalTagId) return;
    const tag = getTagById(state.selectedCalTagId);
    if (!tag) return;
    tag.textArea.textColor = e.target.value;
    const card = els.catalogGrid.querySelector(`.tag-card[data-tag-id="${tag.id}"]`);
    const span = card?.querySelector('.tag-text-gan');
    if (span) span.style.color = tag.textArea.textColor;
  });

  els.calibrateCopyBtn.addEventListener('click', async () => {
    const json = JSON.stringify(state.tags, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      showToast('tags.json הועתק ללוח! הדביקו בקובץ src/data/tags.json');
    } catch {
      showToast('לא ניתן להעתיק אוטומטית — לחצו על "הורדת tags.json"');
    }
  });

  els.calibrateDownloadBtn.addEventListener('click', () => {
    const json = JSON.stringify(state.tags, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tags.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('הקובץ tags.json ירד בהצלחה!');
  });

  els.calibrateExitBtn.addEventListener('click', () => {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('calibrate');
    window.location.href = cleanUrl.toString();
  });
}

/* ==========================================================================
   Event Wiring & Initialization
   ========================================================================== */
function bindEvents() {
  // Primary 4-tab switcher
  els.productTabs.querySelectorAll('.product-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      setActiveTab(btn.dataset.tab);
    });
  });

  // Header & Footer quick-jump links to tabs
  document.querySelectorAll('[data-jump-tab]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      setActiveTab(link.dataset.jumpTab, { scrollToCatalog: true });
    });
  });

  // Main live name input
  els.childNameInput.addEventListener('input', (e) => {
    setChildName(e.target.value);
  });

  els.clearNameBtn.addEventListener('click', () => {
    setChildName('');
    els.childNameInput.focus();
  });

  // Offset studio events
  els.offsetNameInput.addEventListener('input', (e) => {
    els.offsetFormError.textContent = '';
    setChildName(e.target.value, { syncOffsetInput: false });
  });

  els.offsetSwapColorsBtn.addEventListener('click', () => {
    const prevBase = state.offset.baseColorId;
    state.offset.baseColorId = state.offset.textColorId;
    state.offset.textColorId = prevBase;
    els.offsetFormError.textContent = '';
    renderOffsetStudio();
  });

  els.offsetAddToCartBtn.addEventListener('click', () => {
    const valid = validateOffsetOrderForm();
    if (!valid) return;

    addToCart(valid.tag, valid.name, {
      baseColorId: valid.baseColor.id,
      baseColorSheetName: valid.baseColor.sheetName || '',
      baseColorName: valid.baseColor.name,
      baseColorHex: valid.baseColor.hex,
      textColorId: valid.textColor.id,
      textColorSheetName: valid.textColor.sheetName || '',
      textColorName: valid.textColor.name,
      textColorHex: valid.textColor.hex,
    });
  });

  els.offsetDirectWaBtn.addEventListener('click', () => {
    const valid = validateOffsetOrderForm();
    if (!valid) return;

    const msg = buildSingleTagOrderMessage(valid.tag, valid.name, {
      baseColorId: valid.baseColor.id,
      baseColorName: valid.baseColor.name,
      textColorId: valid.textColor.id,
      textColorName: valid.textColor.name,
    });
    window.open(buildWhatsAppUrl(msg), '_blank', 'noopener,noreferrer');
  });

  // Luggage studio inputs
  els.luggageNameInput.addEventListener('input', (e) => {
    els.luggageFormError.textContent = '';
    setChildName(e.target.value, { syncLuggageInput: false });
  });

  els.luggageAddressInput.addEventListener('input', (e) => {
    els.luggageFormError.textContent = '';
    state.luggage.address = e.target.value;
    updateLuggagePreview();
  });

  els.luggagePhoneInput.addEventListener('input', (e) => {
    els.luggageFormError.textContent = '';
    state.luggage.phone = e.target.value;
    updateLuggagePreview();
  });

  els.luggageAddToCartBtn.addEventListener('click', () => {
    const valid = validateLuggageOrderForm();
    if (!valid) return;

    const added = addToCart(valid.tag, valid.name, {
      colorId: valid.color.id,
      colorSheetName: valid.color.sheetName || '',
      colorName: valid.color.name,
      colorHex: valid.color.hex,
      colorDarkHex: valid.color.darkHex,
      address: valid.address,
      phone: valid.phone,
    });

    if (added) {
      setChildName('');
      els.luggageNameInput.focus();
    }
  });

  els.luggageDirectWaBtn.addEventListener('click', () => {
    const valid = validateLuggageOrderForm();
    if (!valid) return;

    const msg = buildSingleTagOrderMessage(valid.tag, valid.name, {
      colorId: valid.color.id,
      colorName: valid.color.name,
      address: valid.address,
      phone: valid.phone,
    });
    window.open(buildWhatsAppUrl(msg), '_blank', 'noopener,noreferrer');
  });

  // Sticky dock shadow on scroll
  window.addEventListener(
    'scroll',
    () => {
      if (els.previewDock.hidden) return;
      const rect = els.previewDock.getBoundingClientRect();
      els.previewDock.classList.toggle('is-stuck', rect.top <= 2);
    },
    { passive: true }
  );

  // Special / Allergy (EpiPen) WhatsApp CTA
  els.specialOrderWaBtn.href = buildWhatsAppUrl(buildCustomInquiryMessage());

  // Header & floating cart open buttons
  els.headerCartBtn.addEventListener('click', openCartDrawer);
  els.floatingCartOpenBtn.addEventListener('click', openCartDrawer);

  // In-stock-only catalog filter toggle
  if (els.inStockOnlyToggle) {
    els.inStockOnlyToggle.addEventListener('change', (e) => {
      state.inStockOnly = Boolean(e.target.checked);
      renderCatalog();
    });
  }

  // Theme tag modal events
  els.modalCloseBtn.addEventListener('click', closeTagModal);
  els.tagModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.tagModalBackdrop) closeTagModal();
  });

  els.modalNameInput.addEventListener('input', (e) => {
    els.modalError.textContent = '';
    updateCharCounter(els.modalNameCharCount, e.target.value, 14);
    const tag = getTagById(state.modalTagId);
    if (!tag) return;
    const val = e.target.value;
    const displayText = getPreviewDisplayText(val);
    applyTextAreaStyles(els.modalTextOverlay, els.modalTextSpan, tag, displayText, isPlaceholderText(val));
    fitTextInOverlay(els.modalTextOverlay, els.modalTextSpan, displayText);
  });

  els.modalAddToCartBtn.addEventListener('click', () => {
    const tag = getTagById(state.modalTagId);
    const name = els.modalNameInput.value.trim();
    if (!name) {
      els.modalError.textContent = 'אנא הקלידו את השם שתרצו להדפיס על התג';
      els.modalNameInput.focus();
      return;
    }
    if (tag && addToCart(tag, name)) {
      closeTagModal();
    }
  });

  els.modalDirectWaBtn.addEventListener('click', () => {
    const tag = getTagById(state.modalTagId);
    const name = els.modalNameInput.value.trim();
    if (!name) {
      els.modalError.textContent = 'אנא הקלידו את השם שתרצו להדפיס על התג';
      els.modalNameInput.focus();
      return;
    }
    if (!tag || !isThemeTagCurrentlyAvailable(tag)) {
      els.modalError.textContent = 'הדגם הזה אזל כרגע מהמלאי';
      return;
    }
    const url = buildWhatsAppUrl(buildSingleTagOrderMessage(tag, name));
    window.open(url, '_blank', 'noopener,noreferrer');
  });

  // Cart drawer events
  els.cartCloseBtn.addEventListener('click', closeCartDrawer);
  els.cartBackdrop.addEventListener('click', (e) => {
    if (e.target === els.cartBackdrop) closeCartDrawer();
  });

  els.cartCheckoutWaBtn.addEventListener('click', () => {
    const items = getHydratedCartItems();
    if (items.length === 0) return;

    if (state.inventory?.status === 'live') {
      const totalUsage = computeCartFilamentUsage(items, state.inventory);
      for (const [colorKey, neededGrams] of totalUsage.entries()) {
        const col = state.inventory.colorBySheetName.get(colorKey);
        if (!col || !col.inStock || col.effectiveGrams < neededGrams) {
          const label = col?.name || colorKey;
          showToast(`אין מספיק פילמנט בצבע "${label}" עבור כל הפריטים בסל — אנא עדכנו כמות או הסירו פריט`);
          return;
        }
      }
    }

    const url = buildWhatsAppUrl(buildCartOrderMessage(items));
    window.open(url, '_blank', 'noopener,noreferrer');
  });

  els.cartClearBtn.addEventListener('click', () => {
    clearCart();
    showToast('הסל רוקן');
  });

  // Escape closes open overlays
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.tagModalBackdrop.hidden) closeTagModal();
      else if (!els.cartBackdrop.hidden) closeCartDrawer();
    }
  });

  // Re-fit text sizes & Offset 2D canvas cleanly on viewport resize
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(fitAllVisibleTagOverlays, 80);
  });
}

async function init() {
  state.cart = loadCartFromStorage();
  syncConfiguredPricingCopy();
  renderSampleChips();
  bindEvents();
  initCalibrationMode();

  // Load theme tags JSON, luggage SVG, and Noot offset font in parallel
  const [tagsResult] = await Promise.all([
    fetch('./src/data/tags.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .catch((err) => {
        console.error('[Shmotik] Failed to load tags.json:', err);
        return null;
      }),
    loadLuggageSvgAsset(),
    loadKeychainFont(`./${state.offsetTag.fontUrl}`, state.offsetTag.fontFamily)
      .then(() => {
        state.offsetFontReady = true;
      })
      .catch((err) => {
        console.warn('[Shmotik] Failed to load Noot font:', err);
      }),
  ]);

  if (tagsResult) {
    state.tags = tagsResult;
    const stdCount = state.tags.filter((t) => !t.premium).length;
    if (els.tierStdCatalogNote) {
      els.tierStdCatalogNote.textContent = `${stdCount} דגמים לתיק ולקלמר`;
    }
    renderCategoryPills();
    renderCatalog();
  } else {
    els.catalogGrid.innerHTML =
      '<p style="text-align:center;color:#e11d48;font-weight:700;">לא הצלחנו לטעון את רשימת הדגמים. אנא רעננו את העמוד.</p>';
  }

  const savedName = loadChildNameFromStorage();
  if (savedName) {
    setChildName(savedName);
  }
  renderLuggageStudio();
  renderOffsetStudio();
  renderCartUI();
  setActiveTab(resolveInitialTabFromHash(), { updateHash: false });
  syncAllNameCharCounters();

  // Re-fit all tag text & offset canvas once bundled fonts finish loading
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      fitAllVisibleTagOverlays();
      renderCartUI();
    });
  }

  // Non-blocking real-time Google Sheets inventory sync (Option A Apps Script)
  const inv = await fetchInventory();
  state.inventory = inv;
  state.stockMap = inv.stockMap;
  state.inventoryStatus = inv.status;

  if (inv.status === 'live') {
    reconcileSelectedColorsToLivePalette();
    els.inventoryStatus.textContent = 'מלאי מעודכן בזמן אמת';
    els.inventoryStatus.hidden = false;
    renderCatalog();
    renderLuggageStudio();
    renderOffsetStudio();
    renderCartUI();
  }
}

init();
