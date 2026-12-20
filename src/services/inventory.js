import { CONFIG } from '../config.js';

/**
 * Normalizes Hebrew/English tag & color names for tolerant matching.
 */
function normalizeKey(value) {
  return String(value || '')
    .trim()
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Creates an empty fallback inventory object (all models/colors available).
 */
export function createEmptyInventory(status = 'unconfigured') {
  return {
    status,
    updatedAt: null,
    colors: [],
    colorById: new Map(),
    colorBySheetName: new Map(),
    tagsById: new Map(),
    tagsByName: new Map(),
    stockMap: new Map(),
  };
}

/**
 * Fetches live read-only filament inventory & per-tag recipes from the deployed
 * Option A Google Apps Script Web App (`apps-script/public-inventory-api/Code.gs`).
 *
 * Gracefully falls back to all-available if APPS_SCRIPT_URL is not configured yet
 * or if a network/timeout error occurs, so the storefront never breaks.
 */
export async function fetchInventory() {
  const { APPS_SCRIPT_URL, TIMEOUT_MS } = CONFIG.GOOGLE_SHEET;
  const endpoint = String(APPS_SCRIPT_URL || '').trim();

  if (!endpoint || endpoint.includes('REPLACE_WITH')) {
    return createEmptyInventory('unconfigured');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS || 6500);

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    if (!data || data.ok !== true || !Array.isArray(data.colors)) {
      throw new Error(data?.error || 'Invalid inventory payload');
    }

    const inv = createEmptyInventory('live');
    inv.updatedAt = data.updatedAt || new Date().toISOString();

    for (const rawColor of data.colors) {
      if (!rawColor || !rawColor.sheetName) continue;
      const color = {
        id: String(rawColor.id || normalizeKey(rawColor.sheetName)),
        sheetName: String(rawColor.sheetName),
        name: String(rawColor.labelHe || rawColor.sheetName),
        hex: String(rawColor.hex || '#94A3B8'),
        darkHex: String(rawColor.darkHex || '#475569'),
        remainingGrams: Number(rawColor.remainingGrams) || 0,
        effectiveGrams: Number(rawColor.effectiveGrams ?? rawColor.remainingGrams) || 0,
        inStock: Boolean(rawColor.inStock),
        allowForLuggage: rawColor.allowForLuggage !== false,
      };
      inv.colors.push(color);
      inv.colorById.set(color.id, color);
      inv.colorBySheetName.set(normalizeKey(color.sheetName), color);
    }

    const tagsObj = data.tags || {};
    for (const [tagId, rec] of Object.entries(tagsObj)) {
      if (!rec) continue;
      inv.tagsById.set(normalizeKey(tagId), rec);
      inv.stockMap.set(normalizeKey(tagId), Boolean(rec.inStock));
    }

    const tagsByNameObj = data.tagsByName || {};
    for (const [tagName, rec] of Object.entries(tagsByNameObj)) {
      if (!rec) continue;
      inv.tagsByName.set(normalizeKey(tagName), rec);
      inv.stockMap.set(normalizeKey(tagName), Boolean(rec.inStock));
    }

    return inv;
  } catch (err) {
    console.warn('[Shmotik Inventory] Fallback to all available:', err?.message || err);
    return createEmptyInventory('fallback');
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Looks up a tag's live recipe record from inventory.
 */
export function getTagInventoryRecord(tag, inventory) {
  if (!inventory || inventory.status !== 'live' || !tag) return null;
  const byId = inventory.tagsById.get(normalizeKey(tag.id));
  if (byId) return byId;
  const byName = inventory.tagsByName.get(normalizeKey(tag.name));
  if (byName) return byName;
  return null;
}

/**
 * Computes total worst-case U1 filament grams already committed by items in the cart.
 * Returns Map<normalizedSheetColorName, grams>.
 */
export function computeCartFilamentUsage(cartItems, inventory) {
  const usage = new Map();
  if (!inventory || inventory.status !== 'live' || !Array.isArray(cartItems)) {
    return usage;
  }

  const addGrams = (sheetName, grams) => {
    if (!sheetName || !(grams > 0)) return;
    const key = normalizeKey(sheetName);
    usage.set(key, Math.round(((usage.get(key) || 0) + grams) * 10) / 10);
  };

  for (const item of cartItems) {
    const qty = Math.max(1, Number(item.qty) || 1);
    const rec = getTagInventoryRecord(item.tag, inventory);
    if (!rec) continue;

    if (item.tag?.productType === 'luggage' || rec.dynamicType === 'luggage') {
      const baseColor = rec.baseColor || 'Cold White';
      const baseGrams = Number(rec.baseGrams) || 8.0;
      const contrastGrams = Number(rec.contrastGrams) || 17.7;
      addGrams(baseColor, baseGrams * qty);

      const chosen =
        item.colorSheetName ||
        inventory.colorById.get(item.colorId)?.sheetName ||
        '';
      addGrams(chosen, contrastGrams * qty);
    } else if (item.tag?.productType === 'offset' || rec.dynamicType === 'offset') {
      const baseGrams = Number(rec.baseGrams) || 4.7;
      const textGrams = Number(rec.textGrams) || 1.8;
      const baseSheet =
        item.baseColorSheetName ||
        inventory.colorById.get(item.baseColorId)?.sheetName ||
        '';
      const textSheet =
        item.textColorSheetName ||
        inventory.colorById.get(item.textColorId)?.sheetName ||
        '';
      addGrams(baseSheet, baseGrams * qty);
      addGrams(textSheet, textGrams * qty);
    } else if (Array.isArray(rec.recipe)) {
      for (const req of rec.recipe) {
        addGrams(req.color, (Number(req.grams) || 0) * qty);
      }
    }
  }

  return usage;
}

/**
 * Returns remaining available grams for a given Sheet color after subtracting current cart items.
 */
export function getRemainingGramsAfterCart(sheetName, cartUsage, inventory) {
  if (!inventory || inventory.status !== 'live') return Infinity;
  const col = inventory.colorBySheetName.get(normalizeKey(sheetName));
  if (!col || !col.inStock) return 0;
  const used = cartUsage ? cartUsage.get(normalizeKey(sheetName)) || 0 : 0;
  return Math.max(0, Math.round((col.effectiveGrams - used) * 10) / 10);
}

/**
 * Checks whether a fixed-color theme tag can be fulfilled (both base stock and cumulative cart stock).
 */
export function isTagInStock(tag, stockMapOrInventory, cartItems = []) {
  if (!stockMapOrInventory) return true;

  // Support both legacy Map<string, boolean> and rich Inventory object
  if (stockMapOrInventory instanceof Map) {
    if (stockMapOrInventory.size === 0) return true;
    const byId = stockMapOrInventory.get(normalizeKey(tag.id));
    if (typeof byId === 'boolean') return byId;
    const byName = stockMapOrInventory.get(normalizeKey(tag.name));
    if (typeof byName === 'boolean') return byName;
    return true;
  }

  const inv = stockMapOrInventory;
  if (inv.status !== 'live') return true;

  const rec = getTagInventoryRecord(tag, inv);
  if (!rec) return true;
  if (!rec.inStock) return false;

  if (!Array.isArray(rec.recipe) || rec.recipe.length === 0) {
    return rec.inStock;
  }

  const cartUsage = computeCartFilamentUsage(cartItems, inv);
  for (const req of rec.recipe) {
    const need = Number(req.grams) > 0 ? Number(req.grams) : 1;
    const avail = getRemainingGramsAfterCart(req.color, cartUsage, inv);
    if (avail < need) {
      return false;
    }
  }
  return true;
}

/**
 * Checks whether a Luggage Tag with the chosen contrast color can be added given current cart usage.
 */
export function canFulfillLuggageSelection(luggageTag, colorObj, cartItems, inventory) {
  if (!inventory || inventory.status !== 'live' || !colorObj) {
    return { ok: true, reason: '' };
  }
  const rec = getTagInventoryRecord(luggageTag, inventory);
  const baseColor = rec?.baseColor || 'Cold White';
  const baseGrams = Number(rec?.baseGrams) || 8.0;
  const contrastGrams = Number(rec?.contrastGrams) || 17.7;

  const cartUsage = computeCartFilamentUsage(cartItems, inventory);
  const baseAvail = getRemainingGramsAfterCart(baseColor, cartUsage, inventory);
  if (baseAvail < baseGrams) {
    return {
      ok: false,
      reason: 'אזל כרגע הפילמנט הלבן לבסיס תג המזוודה (יחד עם התגים שכבר בסל)',
    };
  }
  const contrastSheet = colorObj.sheetName || colorObj.name;
  const contrastAvail = getRemainingGramsAfterCart(contrastSheet, cartUsage, inventory);
  if (contrastAvail < contrastGrams) {
    return {
      ok: false,
      reason: `אין מספיק פילמנט בצבע "${colorObj.name}" לתג מזוודה נוסף`,
    };
  }
  return { ok: true, reason: '' };
}

/**
 * Checks whether an Offset Name Tag with chosen base + text colors can be added given current cart usage.
 */
export function canFulfillOffsetSelection(offsetTag, baseColorObj, textColorObj, cartItems, inventory) {
  if (!inventory || inventory.status !== 'live' || !baseColorObj || !textColorObj) {
    return { ok: true, reason: '' };
  }
  const rec = getTagInventoryRecord(offsetTag, inventory);
  const baseGrams = Number(rec?.baseGrams) || 4.7;
  const textGrams = Number(rec?.textGrams) || 1.8;

  const cartUsage = computeCartFilamentUsage(cartItems, inventory);
  const baseSheet = baseColorObj.sheetName || baseColorObj.name;
  const textSheet = textColorObj.sheetName || textColorObj.name;

  if (normalizeKey(baseSheet) === normalizeKey(textSheet)) {
    const avail = getRemainingGramsAfterCart(baseSheet, cartUsage, inventory);
    if (avail < baseGrams + textGrams) {
      return {
        ok: false,
        reason: `אין מספיק פילמנט בצבע "${baseColorObj.name}" לתג אופסט נוסף`,
      };
    }
    return { ok: true, reason: '' };
  }

  if (getRemainingGramsAfterCart(baseSheet, cartUsage, inventory) < baseGrams) {
    return {
      ok: false,
      reason: `אין מספיק פילמנט בצבע הבסיס "${baseColorObj.name}" לתג אופסט נוסף`,
    };
  }
  if (getRemainingGramsAfterCart(textSheet, cartUsage, inventory) < textGrams) {
    return {
      ok: false,
      reason: `אין מספיק פילמנט בצבע האותיות "${textColorObj.name}" לתג אופסט נוסף`,
    };
  }
  return { ok: true, reason: '' };
}
