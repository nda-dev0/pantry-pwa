/* =====================================================================
   storage.js — PantryCore: التخزين الآمن + الأصناف والدفعات + خصم FEFO + التراجع
   ===================================================================== */
(function (global) {
  'use strict';
  const Core = global.PantryCore = global.PantryCore || {};

  const KEYS = Object.freeze({
    items: 'pantry_items_v1',
    recipes: 'pantry_recipes_v1',
    shopping: 'pantry_shopping_v1',
    settings: 'pantry_settings_v1'
  });

  const CATEGORIES = ['حبوب وأرز', 'بقوليات', 'معلبات', 'توابل وبهارات', 'زيوت وسمن',
    'ألبان وأجبان', 'لحوم ومجمدات', 'خضار وفواكه', 'مخبوزات', 'مشروبات وسكريات', 'أخرى'];

  const UNITS = ['حبة', 'علبة', 'كيس', 'كيلو', 'غرام', 'لتر', 'مل', 'عبوة', 'قطعة',
    'كرتونة', 'زجاجة', 'برطمان', 'ربطة', 'باكيت', 'صندوق'];

  // مجموعات الوحدات القابلة للتحويل: [المجموعة، المعامل للوحدة الأساسية]
  const UNIT_GROUPS = {
    'غرام': ['mass', 1], 'كيلو': ['mass', 1000],
    'مل': ['vol', 1], 'لتر': ['vol', 1000],
    'حبة': ['count', 1], 'قطعة': ['count', 1], 'وحدة': ['count', 1]
  };
  const STEPS = { 'غرام': 100, 'مل': 100, 'كيلو': 0.5, 'لتر': 0.5 };

  const DEFAULT_SETTINGS = { darkMode: false, geminiKey: '', notifyEnabled: false, lastNotifyDate: '' };

  /* ---------- أدوات عامة ---------- */
  const pad2 = n => (n < 10 ? '0' : '') + n;
  const round3 = n => Math.round(n * 1000) / 1000;
  const clone = o => JSON.parse(JSON.stringify(o));
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function todayISO(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseISO(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const t = Date.UTC(y, mo - 1, d);
    const c = new Date(t);
    if (c.getUTCFullYear() !== y || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d) return null;
    return t;
  }
  const isISODate = s => parseISO(s) !== null;

  function num(v) {
    const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(',', '.'));
    return isFinite(n) && n > 0 ? round3(n) : 0;
  }

  /* ---------- قراءة/كتابة آمنة ---------- */
  function readJSON(key, fallback) {
    let raw = null;
    try { raw = localStorage.getItem(key); } catch (e) { return clone(fallback); }
    if (raw === null) return clone(fallback);
    try {
      const v = JSON.parse(raw);
      return (v === null || v === undefined) ? clone(fallback) : v;
    } catch (e) {
      // JSON تالف: نحتفظ بنسخة احتياطية من النص الخام ونبدأ بقيمة افتراضية
      try { localStorage.setItem(key + '__corrupt_backup', raw); } catch (_) { /* ignore */ }
      console.warn('PantryCore: JSON تالف في', key);
      return clone(fallback);
    }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { console.error('PantryCore: فشل الحفظ', key, e); Core.lastError = e; return false; }
  }

  /* ---------- إشعار التغييرات ---------- */
  const listeners = new Set();
  let emitPending = false;
  function emit() {
    if (emitPending) return;
    emitPending = true;
    Promise.resolve().then(() => {
      emitPending = false;
      listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
    });
  }
  function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  /* ---------- الأصناف ---------- */
  function normName(name) {
    if (typeof Core.cleanName === 'function') return Core.cleanName(name).normalizedName;
    return String(name || '').trim();
  }

  function fixItem(it) {
    const batches = Array.isArray(it.batches) ? it.batches
      .filter(isObj)
      .map(b => ({
        id: String(b.id || uid()),
        qty: num(b.qty),
        unit: String(b.unit || 'حبة'),
        expiryDate: isISODate(b.expiryDate) ? b.expiryDate : ''
      })) : [];
    const out = {
      id: String(it.id || uid()),
      name: String(it.name || '').trim(),
      normalizedName: String(it.normalizedName || ''),
      category: String(it.category || 'أخرى'),
      location: String(it.location || ''),
      minQty: num(it.minQty),
      batches: batches
    };
    if (!out.normalizedName) out.normalizedName = normName(out.name);
    if (it.lastUnit) out.lastUnit = String(it.lastUnit);
    return out;
  }

  function getItems() {
    const raw = readJSON(KEYS.items, []);
    return Array.isArray(raw) ? raw.filter(isObj).map(fixItem) : [];
  }
  function saveItems(items) {
    const ok = writeJSON(KEYS.items, items.map(fixItem));
    emit();
    return ok;
  }
  const getItem = id => getItems().find(i => i.id === id) || null;
  const findByName = name => { const n = normName(name); return getItems().find(i => i.normalizedName === n) || null; };

  /* ---------- الوحدات والكميات ---------- */
  function convertQty(q, from, to) {
    if (!from || !to || from === to) return q;
    const a = UNIT_GROUPS[from], b = UNIT_GROUPS[to];
    if (a && b && a[0] === b[0]) return round3(q * a[1] / b[1]);
    return null; // وحدات غير قابلة للتحويل (علبة ↔ غرام مثلاً)
  }

  const fefoCompare = (a, b) => {
    const x = a.expiryDate || '9999-12-31', y = b.expiryDate || '9999-12-31';
    return x < y ? -1 : x > y ? 1 : 0;
  };

  function primaryUnit(item) {
    const live = (item.batches || []).filter(b => b.qty > 0).sort(fefoCompare);
    return live.length ? live[0].unit : (item.lastUnit || 'حبة');
  }
  const stepFor = unit => STEPS[unit] || 1;

  function totalIn(item, unit, opts) {
    opts = opts || {};
    const today = todayISO();
    let total = 0, unconvertible = false;
    for (const b of item.batches || []) {
      if (b.qty <= 0) continue;
      if (opts.skipExpired && b.expiryDate && b.expiryDate < today) continue;
      const c = convertQty(b.qty, b.unit, unit);
      if (c === null) unconvertible = true; else total += c;
    }
    return { total: round3(total), unconvertible: unconvertible };
  }

  /* ---------- الدفعات ---------- */
  function pushBatch(item, d) {
    const qty = num(d.qty);
    if (qty <= 0) return null;
    const unit = String(d.unit || primaryUnit(item) || 'حبة').trim() || 'حبة';
    const exp = isISODate(d.expiryDate) ? d.expiryDate : '';
    let b = item.batches.find(x => x.unit === unit && (x.expiryDate || '') === exp);
    if (b) b.qty = round3(b.qty + qty);
    else { b = { id: uid(), qty: qty, unit: unit, expiryDate: exp }; item.batches.push(b); }
    item.lastUnit = unit;
    return b;
  }

  function addItem(d) {
    const items = getItems();
    const name = String(d.name || '').trim();
    const nn = d.normalizedName || normName(name);
    let item = items.find(i => i.normalizedName === nn);
    if (!item) {
      item = { id: uid(), name: name, normalizedName: nn, category: d.category || 'أخرى',
        location: d.location || '', minQty: num(d.minQty), batches: [] };
      items.push(item);
    } else {
      if (d.category && (!item.category || item.category === 'أخرى')) item.category = d.category;
      if (d.location) item.location = d.location;
      if (num(d.minQty) > 0) item.minQty = num(d.minQty);
    }
    pushBatch(item, d);
    saveItems(items);
    return item;
  }

  function addBatch(itemId, d) {
    const items = getItems();
    const item = items.find(i => i.id === itemId);
    if (!item) return null;
    pushBatch(item, d);
    saveItems(items);
    return item;
  }

  function updateItem(id, patch) {
    const items = getItems();
    const item = items.find(i => i.id === id);
    if (!item) return null;
    if (patch.name !== undefined) {
      item.name = String(patch.name).trim();
      item.normalizedName = patch.normalizedName || normName(item.name);
    }
    if (patch.category !== undefined) item.category = patch.category || 'أخرى';
    if (patch.location !== undefined) item.location = String(patch.location || '');
    if (patch.minQty !== undefined) item.minQty = num(patch.minQty);
    saveItems(items);
    return item;
  }

  function deleteItem(id) { saveItems(getItems().filter(i => i.id !== id)); }

  function deleteBatch(itemId, batchId) {
    const items = getItems();
    const item = items.find(i => i.id === itemId);
    if (!item) return;
    item.lastUnit = primaryUnit(item);
    item.batches = item.batches.filter(b => b.id !== batchId);
    saveItems(items);
  }

  /* ---------- خصم FEFO ----------
     يخصم من الدفعة الأقرب انتهاءً أولاً (بدون تاريخ = آخراً).
     opts.skipExpired: تجاهل الدفعات المنتهية (يُستخدم عند الطبخ).
     يعدّل الكائن في الذاكرة فقط (يستخدمه deductQty وcookRecipe). */
  function deductFromItem(item, qty, unit, opts) {
    opts = opts || {};
    const asked = num(qty);
    let need = asked;
    unit = unit || primaryUnit(item);
    item.lastUnit = primaryUnit(item);
    const today = todayISO();
    let skipped = false;
    const order = item.batches.slice().sort(fefoCompare);
    for (const b of order) {
      if (need <= 0.0005) break;
      if (b.qty <= 0) continue;
      if (opts.skipExpired && b.expiryDate && b.expiryDate < today) continue;
      const needInB = convertQty(need, unit, b.unit);
      if (needInB === null) { skipped = true; continue; }
      const take = Math.min(b.qty, needInB);
      b.qty = round3(b.qty - take);
      const takenInUnit = convertQty(take, b.unit, unit);
      need = round3(need - takenInUnit);
    }
    item.batches = item.batches.filter(b => b.qty > 0.0005);
    if (need < 0.0005) need = 0;
    return { deducted: round3(asked - need), shortfall: need, unconvertible: skipped && need > 0, unit: unit };
  }

  function deductQty(itemId, qty, unit, opts) {
    const items = getItems();
    const item = items.find(i => i.id === itemId);
    if (!item) return { ok: false, deducted: 0, shortfall: num(qty), unconvertible: false };
    const r = deductFromItem(item, qty, unit, opts);
    saveItems(items);
    r.ok = true;
    return r;
  }

  // زر (+ / -) السريع: delta موجب = إضافة، سالب = خصم FEFO
  function adjustQty(itemId, delta) {
    const items = getItems();
    const item = items.find(i => i.id === itemId);
    if (!item) return { ok: false, deducted: 0 };
    const unit = primaryUnit(item);
    let res;
    if (delta > 0) {
      const same = item.batches.filter(b => b.unit === unit).sort(fefoCompare);
      if (same.length) { const t = same[same.length - 1]; t.qty = round3(t.qty + delta); item.lastUnit = unit; }
      else pushBatch(item, { qty: delta, unit: unit, expiryDate: '' });
      res = { ok: true, deducted: 0, added: delta, unit: unit };
    } else {
      res = deductFromItem(item, -delta, unit, {});
      res.ok = true;
    }
    saveItems(items);
    return res;
  }

  /* ---------- الوصفات / التسوق / الإعدادات ---------- */
  function getRecipes() {
    const r = readJSON(KEYS.recipes, []);
    return Array.isArray(r) ? r.filter(isObj) : [];
  }
  function saveRecipes(list) { const ok = writeJSON(KEYS.recipes, list); emit(); return ok; }

  function getShopping() {
    const r = readJSON(KEYS.shopping, []);
    return Array.isArray(r) ? r.filter(isObj) : [];
  }
  function saveShopping(list) { const ok = writeJSON(KEYS.shopping, list); emit(); return ok; }

  function getSettings() {
    const s = readJSON(KEYS.settings, {});
    return Object.assign({}, DEFAULT_SETTINGS, isObj(s) ? s : {});
  }
  function saveSettings(patch) {
    const s = Object.assign(getSettings(), patch || {});
    writeJSON(KEYS.settings, s);
    return s;
  }

  /* ---------- التراجع (Undo Snapshot) ---------- */
  const undoStack = [];
  function snapshot(label) {
    undoStack.push({ label: label || '', items: getItems(), shopping: getShopping(), recipes: getRecipes() });
    if (undoStack.length > 15) undoStack.shift();
  }
  function dropSnapshot() { undoStack.pop(); }
  const canUndo = () => undoStack.length > 0;
  function undo() {
    const s = undoStack.pop();
    if (!s) return null;
    writeJSON(KEYS.items, s.items);
    writeJSON(KEYS.shopping, s.shopping);
    writeJSON(KEYS.recipes, s.recipes);
    emit();
    return s.label || 'العملية الأخيرة';
  }

  Object.assign(Core, {
    KEYS, CATEGORIES, UNITS, uid, todayISO, parseISO, isISODate, round3, num,
    readJSON, writeJSON, subscribe,
    getItems, saveItems, getItem, findByName, addItem, addBatch, updateItem, deleteItem, deleteBatch,
    convertQty, primaryUnit, stepFor, totalIn, fefoCompare,
    deductFromItem, deductQty, adjustQty,
    getRecipes, saveRecipes, getShopping, saveShopping, getSettings, saveSettings,
    snapshot, dropSnapshot, canUndo, undo
  });
})(window);
