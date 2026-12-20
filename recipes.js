/* =====================================================================
   recipes.js — PantryFeatures: الوصفات، اقتراح طبخة اليوم، "تم الطبخ"، قائمة التسوق
   ===================================================================== */
(function (global) {
  'use strict';
  const Core = global.PantryCore;
  const F = global.PantryFeatures = global.PantryFeatures || {};
  const round = n => Math.round(n * 1000) / 1000;
  const WINDOW_DAYS = 60;
  const MIN_AVAILABILITY_FOR_PRIORITY = 0.6; // لا نقدّم وصفة ناقصة جداً حتى لو استهلكت مكوناً قريب الانتهاء

  /* ---------- الوصفات ---------- */
  function makeIngredient(name, qty, unit) {
    const c = Core.cleanName(name);
    return { normalizedName: c.normalizedName, displayName: c.displayName || String(name).trim(),
      qty: Core.num(qty) || 1, unit: unit || 'حبة' };
  }

  function getRecipes() {
    return Core.getRecipes().filter(r => r && Array.isArray(r.ingredients));
  }

  function addRecipe(d) {
    const list = getRecipes();
    const rec = {
      id: Core.uid(),
      name: String(d.name || '').trim(),
      ingredients: (d.ingredients || []).map(g => makeIngredient(g.name || g.displayName, g.qty, g.unit)).filter(g => g.normalizedName)
    };
    if (!rec.name || !rec.ingredients.length) return null;
    list.push(rec);
    Core.saveRecipes(list);
    return rec;
  }

  function deleteRecipe(id) { Core.saveRecipes(getRecipes().filter(r => r.id !== id)); }

  // "أرز 500 غرام" في كل سطر
  function parseIngredientLines(text) {
    return String(text || '').split(/\r?\n|;|؛/).map(l => l.trim()).filter(Boolean).map(line => {
      const p = Core.parseSpoken(line);
      return p.ok ? { name: p.displayName || p.name, qty: p.qty, unit: p.unit } : null;
    }).filter(Boolean);
  }

  const SEEDS = [
    ['مجدرة عدس وأرز', [['عدس', 250, 'غرام'], ['أرز', 250, 'غرام'], ['بصل', 4, 'حبة'], ['زيت', 100, 'مل']]],
    ['مقلوبة دجاج', [['دجاج', 1000, 'غرام'], ['أرز', 500, 'غرام'], ['باذنجان', 2, 'حبة'], ['بصل', 1, 'حبة'], ['زيت', 100, 'مل']]],
    ['معكرونة بصلصة الطماطم', [['معكرونة', 500, 'غرام'], ['معجون طماطم', 100, 'غرام'], ['بصل', 1, 'حبة'], ['ثوم', 2, 'حبة'], ['زيت', 50, 'مل']]],
    ['شوربة عدس', [['عدس', 250, 'غرام'], ['بصل', 1, 'حبة'], ['بطاطا', 1, 'حبة'], ['جزر', 1, 'حبة'], ['زيت', 50, 'مل']]],
    ['شكشوكة', [['بيض', 4, 'حبة'], ['طماطم', 4, 'حبة'], ['بصل', 1, 'حبة'], ['زيت', 30, 'مل']]]
  ];

  // يُنفَّذ مرة واحدة عند أول تشغيل فقط (المفتاح غير موجود أصلاً)
  function seedRecipes() {
    let exists = true;
    try { exists = localStorage.getItem(Core.KEYS.recipes) !== null; } catch (e) { return false; }
    if (exists) return false;
    Core.saveRecipes(SEEDS.map(s => ({
      id: Core.uid(), name: s[0],
      ingredients: s[1].map(g => makeIngredient(g[0], g[1], g[2]))
    })));
    return true;
  }

  /* ---------- اقتراح طبخة اليوم ---------- */
  // المخزون المتاح (بدون الدفعات المنتهية) لمكوّن معيّن
  function stockOf(item, unit, now) {
    const r = { have: 0, any: false, unconv: false, nearest: null };
    if (!item) return r;
    for (const b of item.batches) {
      if (b.qty <= 0) continue;
      const days = Core.daysLeft(b.expiryDate, now);
      if (days !== null && days < 0) continue;
      r.any = true;
      const c = Core.convertQty(b.qty, b.unit, unit);
      if (c === null) r.unconv = true; else r.have += c;
      if (days !== null && (r.nearest === null || days < r.nearest)) r.nearest = days;
    }
    r.have = round(r.have);
    return r;
  }

  function analyze(recipe, byNorm, now, factor) {
    let sum = 0, score = 0;
    const ings = [], expiring = [];
    recipe.ingredients.forEach(ing => {
      const need = round(ing.qty * factor);
      const item = byNorm.get(ing.normalizedName);
      const st = stockOf(item, ing.unit, now);
      let ratio = st.have > 0 ? Math.min(1, st.have / need) : 0;
      let approx = false;
      if (st.unconv && st.any) { if (ratio < 1) approx = true; ratio = 1; } // وحدة مختلفة: نفترض الكفاية
      const status = ratio >= 1 ? 'have' : ratio > 0 ? 'partial' : 'missing';
      sum += ratio;
      if (st.nearest !== null && st.nearest <= WINDOW_DAYS && ratio > 0) {
        expiring.push({ name: ing.displayName, days: st.nearest });
        score += st.nearest <= Core.THRESHOLDS.urgent ? 3 : 1 + (WINDOW_DAYS - st.nearest) / WINDOW_DAYS;
      }
      ings.push({ normalizedName: ing.normalizedName, displayName: ing.displayName, unit: ing.unit,
        need: need, have: st.have, ratio: ratio, status: status, approx: approx, days: st.nearest });
    });
    const availability = ings.length ? sum / ings.length : 0;
    const usesExpiring = expiring.length > 0;
    const rank = availability * 100 + ((usesExpiring && availability >= MIN_AVAILABILITY_FOR_PRIORITY) ? 1000 + score * 40 : 0);
    return {
      recipe: recipe, availability: availability, percent: Math.round(availability * 100),
      ingredients: ings, missing: ings.filter(g => g.status !== 'have'),
      expiring: expiring, usesExpiring: usesExpiring, urgencyScore: round(score), rank: rank
    };
  }

  function suggestToday(opts) {
    opts = opts || {};
    const now = opts.now || new Date();
    const byNorm = new Map();
    Core.getItems().forEach(it => { if (!byNorm.has(it.normalizedName)) byNorm.set(it.normalizedName, it); });
    const list = getRecipes().map(r => analyze(r, byNorm, now, opts.factor || 1));
    list.sort((a, b) => b.rank - a.rank || a.recipe.name.localeCompare(b.recipe.name, 'ar'));
    return opts.limit ? list.slice(0, opts.limit) : list;
  }

  /* ---------- تم الطبخ (FEFO) ---------- */
  function cookRecipe(recipeId, opts) {
    opts = opts || {};
    const factor = opts.factor || 1;
    const recipe = getRecipes().find(r => r.id === recipeId);
    if (!recipe) return { ok: false, error: 'الوصفة غير موجودة' };
    Core.snapshot('طبخ ' + recipe.name);
    const items = Core.getItems();
    const used = [], missing = [], short = [], unconvertible = [];
    recipe.ingredients.forEach(ing => {
      const item = items.find(i => i.normalizedName === ing.normalizedName);
      if (!item) { missing.push(ing.displayName); return; }
      const r = Core.deductFromItem(item, round(ing.qty * factor), ing.unit, { skipExpired: true });
      if (r.deducted > 0) used.push({ name: ing.displayName, deducted: r.deducted, unit: ing.unit });
      if (r.unconvertible) unconvertible.push(ing.displayName);
      else if (r.shortfall > 0) short.push({ name: ing.displayName, shortfall: r.shortfall, unit: ing.unit });
      else if (r.deducted === 0) missing.push(ing.displayName);
    });
    if (!used.length) { Core.dropSnapshot(); return { ok: false, error: 'لا توجد مكونات كافية للخصم', missing: missing, unconvertible: unconvertible }; }
    Core.saveItems(items);
    refreshShoppingList();
    return { ok: true, recipe: recipe, used: used, missing: missing, short: short, unconvertible: unconvertible };
  }

  /* ---------- قائمة التسوق ---------- */
  function getShoppingList() { return Core.getShopping(); }

  // يولّد/يحدّث المدخلات التلقائية (out/low) ويُبقي اليدوية. يحافظ على حالة checked
  function refreshShoppingList() {
    const items = Core.getItems();
    const old = Core.getShopping();
    const needed = new Map();
    items.forEach(it => {
      const unit = Core.primaryUnit(it);
      const t = Core.totalIn(it, unit, { skipExpired: true }).total;
      if (t <= 0) needed.set(it.id, { it: it, reason: 'out', qty: it.minQty > 0 ? it.minQty : 1, unit: unit });
      else if (it.minQty > 0 && t < it.minQty) needed.set(it.id, { it: it, reason: 'low', qty: round(it.minQty - t), unit: unit });
    });
    const next = [];
    old.forEach(e => {
      if (e.reason === 'manual') { next.push(e); return; }
      const n = e.itemId ? needed.get(e.itemId) : null;
      if (n) {
        next.push(Object.assign({}, e, { reason: n.reason, qty: n.qty, unit: n.unit, name: n.it.name, category: n.it.category }));
        needed.delete(e.itemId);
      }
    });
    needed.forEach(n => next.push({
      id: Core.uid(), itemId: n.it.id, normalizedName: n.it.normalizedName, name: n.it.name,
      qty: n.qty, unit: n.unit, category: n.it.category, reason: n.reason, checked: false
    }));
    if (JSON.stringify(next) !== JSON.stringify(old)) Core.saveShopping(next);
    return next;
  }

  function addManualShopping(name, qty, unit) {
    const c = Core.cleanName(name);
    if (!c.normalizedName) return null;
    const list = Core.getShopping();
    const dup = list.find(e => e.normalizedName === c.normalizedName);
    if (dup) return dup;
    const item = Core.getItems().find(i => i.normalizedName === c.normalizedName);
    const e = { id: Core.uid(), itemId: item ? item.id : '', normalizedName: c.normalizedName,
      name: c.displayName || String(name).trim(), qty: Core.num(qty) || 1, unit: unit || (item ? Core.primaryUnit(item) : 'حبة'),
      category: item ? item.category : (c.category || 'أخرى'), reason: 'manual', checked: false };
    list.push(e);
    Core.saveShopping(list);
    return e;
  }

  function removeShopping(id) { Core.saveShopping(Core.getShopping().filter(e => e.id !== id)); }

  // إعادة الصنف للمخزن بلمسة واحدة بعد الشراء
  function markPurchased(entryId, d) {
    d = d || {};
    const e = Core.getShopping().find(x => x.id === entryId);
    if (!e) return { ok: false };
    Core.snapshot('شراء ' + e.name);
    const item = Core.addItem({
      name: e.name, normalizedName: e.normalizedName, category: e.category,
      qty: d.qty || e.qty, unit: d.unit || e.unit, expiryDate: d.expiryDate || ''
    });
    Core.saveShopping(Core.getShopping().filter(x => x.id !== entryId));
    refreshShoppingList();
    return { ok: true, item: item, entry: e };
  }

  function addMissingToShopping(recipeId) {
    const a = suggestToday().find(s => s.recipe.id === recipeId);
    if (!a) return 0;
    Core.snapshot('إضافة نواقص ' + a.recipe.name);
    let n = 0;
    a.missing.forEach(g => { if (addManualShopping(g.displayName, round(Math.max(g.need - g.have, 0) || g.need), g.unit)) n++; });
    if (!n) Core.dropSnapshot();
    return n;
  }

  Object.assign(F, {
    getRecipes, addRecipe, deleteRecipe, parseIngredientLines, seedRecipes,
    suggestToday, cookRecipe,
    getShoppingList, refreshShoppingList, addManualShopping, removeShopping, markPurchased, addMissingToShopping
  });
})(window);
