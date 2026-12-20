/* =====================================================================
   sync.js — PantryFeatures: مشاركة هجينة (رابط #share أو ملف JSON) بخصوصية صارمة
   - يُشارَك المخزن والوصفات فقط: لا إعدادات ولا مفاتيح API أبداً.
   - ضغط LZW مدمج (بدون مكتبات) + Base64 آمن للروابط.
   ===================================================================== */
(function (global) {
  'use strict';
  const Core = global.PantryCore;
  const F = global.PantryFeatures = global.PantryFeatures || {};

  const LINK_LIMIT = 2000;
  const MAX_PAYLOAD_CHARS = 400000, MAX_DECODED = 3 * 1024 * 1024;
  const MAX_ITEMS = 3000, MAX_BATCHES = 100, MAX_RECIPES = 500, MAX_INGREDIENTS = 100;
  const FILE_NAME = 'pantry-sync.json';
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  /* ---------- تنظيف وتحقق (البيانات المستوردة غير موثوقة) ---------- */
  const SECRET_RE = /AIza[0-9A-Za-z_\-]{20,}/g; // نمط مفاتيح Google/Gemini
  function txt(s, max) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(SECRET_RE, '').trim().slice(0, max);
  }
  const numv = v => { const n = parseFloat(v); return isFinite(n) && n > 0 && n < 1e7 ? Math.round(n * 1000) / 1000 : 0; };
  const goodId = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v)) ? v : Core.uid();

  function sanitizeItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = txt(raw.name, 80);
    if (!name) return null;
    const batches = (Array.isArray(raw.batches) ? raw.batches : []).slice(0, MAX_BATCHES).map(b => {
      if (!b || typeof b !== 'object') return null;
      const qty = numv(b.qty);
      if (qty <= 0) return null;
      return { id: goodId(b.id), qty: qty, unit: txt(b.unit, 20) || 'حبة', expiryDate: Core.isISODate(b.expiryDate) ? b.expiryDate : '' };
    }).filter(Boolean);
    const it = {
      id: goodId(raw.id), name: name,
      normalizedName: txt(raw.normalizedName, 100) || Core.cleanName(name).normalizedName,
      category: txt(raw.category, 40) || 'أخرى', location: txt(raw.location, 60),
      minQty: numv(raw.minQty), batches: batches
    };
    if (raw.lastUnit) it.lastUnit = txt(raw.lastUnit, 20);
    return it;
  }

  function sanitizeRecipe(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = txt(raw.name, 80);
    const ings = (Array.isArray(raw.ingredients) ? raw.ingredients : []).slice(0, MAX_INGREDIENTS).map(g => {
      if (!g || typeof g !== 'object') return null;
      const dn = txt(g.displayName || g.name, 80);
      if (!dn) return null;
      return { normalizedName: txt(g.normalizedName, 100) || Core.cleanName(dn).normalizedName,
        displayName: dn, qty: numv(g.qty) || 1, unit: txt(g.unit, 20) || 'حبة' };
    }).filter(Boolean);
    if (!name || !ings.length) return null;
    return { id: goodId(raw.id), name: name, ingredients: ings };
  }

  function sanitizeAll(items, recipes) {
    return {
      items: (Array.isArray(items) ? items : []).slice(0, MAX_ITEMS).map(sanitizeItem).filter(Boolean),
      recipes: (Array.isArray(recipes) ? recipes : []).slice(0, MAX_RECIPES).map(sanitizeRecipe).filter(Boolean)
    };
  }

  /* ---------- الصيغة المضغوطة (مصفوفات بدل كائنات) ---------- */
  function toCompact(d) {
    return {
      v: 1,
      i: d.items.map(it => [it.id, it.name, it.normalizedName, it.category, it.location, it.minQty,
        it.batches.map(b => [b.id, b.qty, b.unit, b.expiryDate]), it.lastUnit || '']),
      r: d.recipes.map(r => [r.id, r.name, r.ingredients.map(g => [g.normalizedName, g.displayName, g.qty, g.unit])])
    };
  }
  function fromCompact(o) {
    return {
      items: (Array.isArray(o.i) ? o.i : []).map(a => Array.isArray(a) ? ({
        id: a[0], name: a[1], normalizedName: a[2], category: a[3], location: a[4], minQty: a[5],
        batches: (Array.isArray(a[6]) ? a[6] : []).map(b => Array.isArray(b) ? ({ id: b[0], qty: b[1], unit: b[2], expiryDate: b[3] }) : null),
        lastUnit: a[7]
      }) : null),
      recipes: (Array.isArray(o.r) ? o.r : []).map(a => Array.isArray(a) ? ({
        id: a[0], name: a[1],
        ingredients: (Array.isArray(a[2]) ? a[2] : []).map(g => Array.isArray(g) ? ({ normalizedName: g[0], displayName: g[1], qty: g[2], unit: g[3] }) : null)
      }) : null)
    };
  }

  /* ---------- ضغط LZW على بايتات UTF-8 + Base64 URL-safe ---------- */
  function lzwEncode(bytes) {
    const dict = new Map();
    for (let i = 0; i < 256; i++) dict.set(String.fromCharCode(i), i);
    let next = 256, w = '';
    const out = [];
    for (let k = 0; k < bytes.length; k++) {
      const c = String.fromCharCode(bytes[k]);
      const wc = w + c;
      if (dict.has(wc)) w = wc;
      else { out.push(dict.get(w)); dict.set(wc, next++); w = c; }
    }
    if (w !== '') out.push(dict.get(w));
    return out;
  }

  function lzwDecode(codes) {
    if (!codes.length) return new Uint8Array(0);
    const dict = new Array(256);
    for (let i = 0; i < 256; i++) dict[i] = String.fromCharCode(i);
    let prev = dict[codes[0]];
    if (prev === undefined) throw new Error('bad data');
    const parts = [prev];
    let size = prev.length;
    for (let k = 1; k < codes.length; k++) {
      const c = codes[k];
      let entry;
      if (c < dict.length) entry = dict[c];
      else if (c === dict.length) entry = prev + prev.charAt(0);
      else throw new Error('bad code');
      parts.push(entry);
      size += entry.length;
      if (size > MAX_DECODED) throw new Error('too large');
      dict.push(prev + entry.charAt(0));
      prev = entry;
    }
    const s = parts.join('');
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  // عرض ثابت لكل الرموز؛ الحرف الأول يخزّن العرض
  function packCodes(codes) {
    let maxc = 0;
    for (let i = 0; i < codes.length; i++) if (codes[i] > maxc) maxc = codes[i];
    let w = 8;
    while ((1 << w) <= maxc) w++;
    let out = B64[w], acc = 0, bits = 0;
    for (let i = 0; i < codes.length; i++) {
      acc = (acc << w) | codes[i];
      bits += w;
      while (bits >= 6) { bits -= 6; out += B64[(acc >> bits) & 63]; }
      acc &= (1 << bits) - 1;
    }
    if (bits > 0) out += B64[(acc << (6 - bits)) & 63];
    return out;
  }

  function unpackCodes(str) {
    const w = B64.indexOf(str[0]);
    if (w < 8 || w > 24) throw new Error('bad header');
    const codes = [];
    let acc = 0, bits = 0;
    for (let i = 1; i < str.length; i++) {
      const v = B64.indexOf(str[i]);
      if (v < 0) throw new Error('bad char');
      acc = (acc << 6) | v;
      bits += 6;
      while (bits >= w) { bits -= w; codes.push((acc >> bits) & ((1 << w) - 1)); }
      acc &= (1 << bits) - 1;
    }
    return codes;
  }

  function encodePayload(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    return packCodes(lzwEncode(bytes));
  }
  function decodePayload(str) {
    if (!str || str.length > MAX_PAYLOAD_CHARS) throw new Error('payload size');
    const bytes = lzwDecode(unpackCodes(str));
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }

  /* ---------- بناء المشاركة ---------- */
  // فقط المخزن والوصفات (عبر sanitize بقائمة بيضاء) — لا settings ولا geminiKey
  function currentData() { return sanitizeAll(Core.getItems(), F.getRecipes ? F.getRecipes() : Core.getRecipes()); }

  function buildShare() {
    const data = currentData();
    if (!data.items.length && !data.recipes.length) return { ok: false, error: 'لا توجد بيانات للمشاركة' };
    const payload = encodePayload(toCompact(data));
    const base = global.location.href.split('#')[0];
    const url = base + '#share=' + payload;
    const counts = { items: data.items.length, recipes: data.recipes.length };
    if (url.length < LINK_LIMIT) return { ok: true, mode: 'link', url: url, length: url.length, counts: counts };
    return { ok: true, mode: 'file', length: url.length, counts: counts, json: buildFileJSON(data) };
  }

  function buildFileJSON(data) {
    return JSON.stringify({ app: 'pantry-pwa', schema: 1, exportedAt: new Date().toISOString(), items: data.items, recipes: data.recipes }, null, 2);
  }

  function downloadBlob(name, blob) {
    const a = document.createElement('a');
    const u = URL.createObjectURL(blob);
    a.href = u; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 1500);
  }

  async function shareFile(json) {
    const blob = new Blob([json], { type: 'application/json' });
    try {
      const file = new File([blob], FILE_NAME, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'مخزن البيت' });
        return 'share';
      }
    } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
    downloadBlob(FILE_NAME, blob);
    return 'download';
  }

  // رابط (< 2000 حرف) أو ملف JSON حسب الحجم
  async function shareNow() {
    const b = buildShare();
    if (!b.ok) return b;
    if (b.mode === 'link') {
      if (navigator.share) {
        try { await navigator.share({ title: 'مخزن البيت', text: 'بيانات مخزني: ' + b.counts.items + ' صنف و' + b.counts.recipes + ' وصفة', url: b.url }); return Object.assign(b, { method: 'share' }); }
        catch (e) { if (e && e.name === 'AbortError') return Object.assign(b, { method: 'cancelled' }); }
      }
      try { await navigator.clipboard.writeText(b.url); return Object.assign(b, { method: 'clipboard' }); }
      catch (e) { return Object.assign(b, { method: 'manual' }); }
    }
    return Object.assign(b, { method: await shareFile(b.json) });
  }

  async function exportFile() {
    const data = currentData();
    const json = buildFileJSON(data);
    const method = await shareFile(json);
    return { ok: true, mode: 'file', method: method, counts: { items: data.items.length, recipes: data.recipes.length } };
  }

  /* ---------- قراءة #share ومسحه فوراً من شريط العنوان ---------- */
  function consumeShareHash() {
    const h = global.location.hash || '';
    if (!/^#share=/.test(h)) return null;
    const payload = h.slice(7);
    try { global.history.replaceState(null, '', global.location.pathname + global.location.search); }
    catch (e) { global.location.hash = ''; }
    return payload || null;
  }

  /* ---------- الاستيراد: معاينة ← تأكيد ← دمج ذكي/استبدال ---------- */
  let pending = null;

  function parseSource(text) {
    text = String(text || '').trim();
    if (!text) throw new Error('المحتوى فارغ');
    const idx = text.indexOf('share=');
    if (idx >= 0 && text[0] !== '{') text = text.slice(idx + 6).split(/[\s#]/)[0];
    let obj;
    if (text[0] === '{') {
      obj = JSON.parse(text);
      if (obj && obj.v === 1 && Array.isArray(obj.i)) return sanitizeAll(fromCompact(obj).items, fromCompact(obj).recipes);
      if (!obj || (!Array.isArray(obj.items) && !Array.isArray(obj.recipes))) throw new Error('ملف غير صالح');
      return sanitizeAll(obj.items, obj.recipes); // أي إعدادات/مفاتيح في الملف تُهمل
    }
    obj = decodePayload(text);
    if (!obj || obj.v !== 1) throw new Error('إصدار غير مدعوم');
    const c = fromCompact(obj);
    return sanitizeAll(c.items, c.recipes);
  }

  function computePreview(data) {
    const items = Core.getItems(), recipes = F.getRecipes();
    const ids = new Set(items.map(i => i.id)), norms = new Set(items.map(i => i.normalizedName));
    const rids = new Set(recipes.map(r => r.id)), rn = new Set(recipes.map(r => Core.normalizeSearch(r.name)));
    const matchedItems = data.items.filter(i => ids.has(i.id) || norms.has(i.normalizedName)).length;
    const matchedRecipes = data.recipes.filter(r => rids.has(r.id) || rn.has(Core.normalizeSearch(r.name))).length;
    return {
      items: data.items.length, recipes: data.recipes.length,
      batches: data.items.reduce((s, i) => s + i.batches.length, 0),
      matchedItems: matchedItems, newItems: data.items.length - matchedItems,
      matchedRecipes: matchedRecipes, newRecipes: data.recipes.length - matchedRecipes,
      currentItems: items.length, currentRecipes: recipes.length
    };
  }

  function stageImport(text) {
    try {
      const data = parseSource(text);
      if (!data.items.length && !data.recipes.length) return { ok: false, error: 'لا توجد أصناف أو وصفات صالحة' };
      pending = { data: data };
      return { ok: true, preview: computePreview(data) };
    } catch (e) {
      pending = null;
      return { ok: false, error: (e && e.message) ? 'البيانات تالفة أو غير صالحة' : 'تعذّرت القراءة' };
    }
  }

  function mergeItems(local, incoming, incomingWins) {
    const out = local.map(i => JSON.parse(JSON.stringify(i)));
    const byId = new Map(out.map(i => [i.id, i])), byNorm = new Map(out.map(i => [i.normalizedName, i]));
    let added = 0, merged = 0, batchesAdded = 0;
    incoming.forEach(inc => {
      const t = byId.get(inc.id) || byNorm.get(inc.normalizedName);
      if (!t) { out.push(inc); byId.set(inc.id, inc); byNorm.set(inc.normalizedName, inc); added++; return; }
      merged++;
      if (incomingWins) {
        t.name = inc.name || t.name; t.category = inc.category || t.category;
        t.location = inc.location || t.location; t.minQty = inc.minQty || t.minQty;
      } else {
        t.category = t.category || inc.category; t.location = t.location || inc.location; t.minQty = t.minQty || inc.minQty;
      }
      if (inc.lastUnit && !t.lastUnit) t.lastUnit = inc.lastUnit;
      inc.batches.forEach(b => {
        // نفس المعرّف أو نفس (الوحدة + تاريخ الانتهاء) = نفس الدفعة: لا نجمع الكميات حتى لا تتضاعف عند إعادة الاستيراد
        const tb = t.batches.find(x => x.id === b.id) || t.batches.find(x => x.unit === b.unit && x.expiryDate === b.expiryDate);
        if (tb) { if (incomingWins) tb.qty = b.qty; }
        else { t.batches.push(Object.assign({}, b)); batchesAdded++; }
      });
    });
    return { list: out, added: added, merged: merged, batchesAdded: batchesAdded };
  }

  function mergeRecipes(local, incoming, incomingWins) {
    const out = local.slice();
    let added = 0;
    incoming.forEach(inc => {
      const key = Core.normalizeSearch(inc.name);
      const idx = out.findIndex(r => r.id === inc.id || Core.normalizeSearch(r.name) === key);
      if (idx < 0) { out.push(inc); added++; }
      else if (incomingWins) out[idx] = Object.assign({}, inc, { id: out[idx].id });
    });
    return { list: out, added: added };
  }

  // mode: 'merge' (دمج ذكي) | 'replace' (استبدال الكل)
  function commitImport(mode) {
    if (!pending) return { ok: false, error: 'لا يوجد استيراد معلّق' };
    const d = pending.data;
    Core.snapshot(mode === 'replace' ? 'استبدال البيانات' : 'دمج البيانات');
    let summary;
    if (mode === 'replace') {
      Core.saveItems(d.items);
      Core.saveRecipes(d.recipes);
      summary = { mode: 'replace', items: d.items.length, recipes: d.recipes.length };
    } else {
      const mi = mergeItems(Core.getItems(), d.items, true);
      const mr = mergeRecipes(F.getRecipes(), d.recipes, true);
      Core.saveItems(mi.list);
      Core.saveRecipes(mr.list);
      summary = { mode: 'merge', addedItems: mi.added, mergedItems: mi.merged, addedBatches: mi.batchesAdded, addedRecipes: mr.added };
    }
    pending = null;
    if (F.refreshShoppingList) F.refreshShoppingList();
    return Object.assign({ ok: true }, summary);
  }

  function cancelImport() { pending = null; }
  const getPending = () => pending;

  Object.assign(F, {
    buildShare, shareNow, exportFile, consumeShareHash,
    stageImport, commitImport, cancelImport, getPending,
    encodePayload, decodePayload
  });
})(window);
