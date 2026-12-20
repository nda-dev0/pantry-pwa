/* =====================================================================
   app.js — ربط الواجهة (index.html) بـ PantryCore و PantryFeatures
   إن اختلفت معرّفات index.html عندك، عدّلها هنا فقط في كائن SEL.
   ===================================================================== */
(function () {
  'use strict';
  const Core = window.PantryCore, F = window.PantryFeatures;
  if (!Core || !F) { console.error('PantryCore/PantryFeatures غير محمّلة — تحقق من ترتيب السكربتات'); return; }

  // أول شيء: التقاط #share= ومسحه من شريط العنوان
  const sharePayload = F.consumeShareHash();

  const SEL = {
    search: '#searchInput', categoryFilter: '#categoryFilter', statusFilter: '#statusFilter',
    itemsList: '#itemsList', emptyState: '#emptyState', stats: '#statsSummary',
    addBtn: '#addItemBtn', voiceBtn: '#voiceBtn', voiceStatus: '#voiceStatus',
    itemModal: '#itemModal', itemModalTitle: '#itemModalTitle', itemId: '#itemId', itemName: '#itemName',
    itemCategory: '#itemCategory', itemLocation: '#itemLocation', itemQty: '#itemQty', itemUnit: '#itemUnit',
    itemExpiry: '#itemExpiry', itemMinQty: '#itemMinQty', saveItem: '#saveItemBtn',
    recipesList: '#recipesList', suggestBtn: '#suggestBtn', addRecipeBtn: '#addRecipeBtn',
    recipeModal: '#recipeModal', recipeName: '#recipeName', recipeIngredients: '#recipeIngredients', saveRecipe: '#saveRecipeBtn',
    shoppingList: '#shoppingList', shopCount: '#shoppingCount', shopInput: '#shopAddInput', shopAdd: '#shopAddBtn', shopRefresh: '#refreshShoppingBtn',
    settingsBtn: '#settingsBtn', settingsModal: '#settingsModal', darkToggle: '#darkModeToggle', geminiKey: '#geminiKeyInput', saveSettings: '#saveSettingsBtn',
    notifyBtn: '#notifyBtn', shareBtn: '#shareBtn', exportBtn: '#exportBtn', importBtn: '#importBtn', importFile: '#importFile',
    importModal: '#importModal', importPreview: '#importPreview', importMerge: '#importMergeBtn', importReplace: '#importReplaceBtn', importCancel: '#importCancelBtn',
    toastContainer: '#toastContainer'
  };

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const el = k => $(SEL[k]);
  const val = k => { const e = el(k); return e ? e.value : ''; };
  const setVal = (k, v) => { const e = el(k); if (e) e.value = v == null ? '' : v; };
  const on = (k, ev, fn) => { const e = el(k); if (e) e.addEventListener(ev, fn); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => String(Math.round(n * 100) / 100);

  const state = { q: '', category: 'all', status: 'all', listening: false };
  const STATUS_FILTERS = [['all', 'الكل'], ['safe', 'آمن'], ['warning', 'تحذير مبكر'], ['urgent', 'عاجل/منتهي'], ['low', 'ناقص']];

  /* ---------- النوافذ ---------- */
  function openModal(m) {
    if (!m) return;
    if (m.tagName === 'DIALOG' && m.showModal) { if (!m.open) { try { m.showModal(); } catch (e) { m.setAttribute('open', ''); } } return; }
    m.hidden = false; m.removeAttribute('aria-hidden');
    m.classList.add('open', 'show', 'active');
  }
  function closeModal(m) {
    if (!m) return;
    if (m.tagName === 'DIALOG' && m.close) { if (m.open) m.close(); return; }
    m.classList.remove('open', 'show', 'active');
    m.setAttribute('aria-hidden', 'true'); m.hidden = true;
  }

  /* ---------- Toast مع تراجع لمدة 5 ثوانٍ ---------- */
  let toastTimer = 0, autoStyled = false;
  function toastBox() {
    let box = el('toastContainer');
    if (!box) {
      box = document.createElement('div'); box.id = 'toastContainer'; autoStyled = true;
      Object.assign(box.style, { position: 'fixed', bottom: '20px', left: '50%', transform: 'translateX(-50%)', zIndex: '9999', direction: 'rtl', maxWidth: '92vw' });
      document.body.appendChild(box);
    }
    return box;
  }
  function toast(msg, opts) {
    opts = opts || {};
    const box = toastBox();
    clearTimeout(toastTimer);
    box.innerHTML = '';
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status');
    if (autoStyled) Object.assign(t.style, { display: 'flex', alignItems: 'center', gap: '12px', background: '#1F291E', color: '#FAF8F5', padding: '12px 16px', borderRadius: '12px', boxShadow: '0 6px 20px rgba(0,0,0,.25)', fontFamily: 'Tajawal, sans-serif' });
    const s = document.createElement('span'); s.className = 'toast-msg'; s.textContent = msg; t.appendChild(s);
    if (opts.undo) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'toast-undo'; b.textContent = 'تراجع';
      if (autoStyled) Object.assign(b.style, { background: 'transparent', color: '#B58938', border: '1px solid #B58938', borderRadius: '8px', padding: '4px 12px', cursor: 'pointer', fontFamily: 'inherit' });
      b.addEventListener('click', () => {
        clearTimeout(toastTimer);
        const label = Core.undo();
        toast(label ? 'تم التراجع: ' + label : 'لا يوجد ما يُتراجع عنه');
      });
      t.appendChild(b);
    }
    box.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    toastTimer = setTimeout(() => { t.classList.remove('show'); setTimeout(() => { if (t.parentNode) t.remove(); }, 300); }, opts.duration || 5000);
  }

  /* ---------- الوضع الليلي ---------- */
  function applyTheme(dark) {
    const r = document.documentElement;
    r.setAttribute('data-theme', dark ? 'dark' : 'light');
    r.classList.toggle('dark', !!dark);
    if (document.body) document.body.classList.toggle('dark-mode', !!dark);
    const m = $('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#1F291E' : '#3B5238');
  }
  try { applyTheme(Core.getSettings().darkMode); } catch (e) { /* ignore */ }

  /* ---------- المخزن: فلترة وعرض ---------- */
  const isLow = it => it.minQty > 0 && Core.totalIn(it, Core.primaryUnit(it), { skipExpired: true }).total < it.minQty;

  function filteredItems() {
    const q = Core.normalizeSearch(state.q);
    const qc = q ? Core.cleanName(state.q).normalizedName : '';
    const rank = { safe: 0, warning: 1, urgent: 2 };
    return Core.getItems().map(it => ({ it: it, info: Core.itemInfo(it) })).filter(x => {
      if (state.category !== 'all' && x.it.category !== state.category) return false;
      if (state.status === 'low') { if (!isLow(x.it)) return false; }
      else if (state.status !== 'all' && x.info.status !== state.status) return false;
      if (q) {
        const hay = Core.normalizeSearch(x.it.name) + ' ' + x.it.normalizedName;
        if (hay.indexOf(q) < 0 && !(qc && hay.indexOf(qc) >= 0)) return false;
      }
      return true;
    }).sort((a, b) => rank[b.info.status] - rank[a.info.status]
      || (a.info.days === null ? 1e9 : a.info.days) - (b.info.days === null ? 1e9 : b.info.days)
      || a.it.name.localeCompare(b.it.name, 'ar'));
  }

  function qtyText(it) {
    const m = new Map();
    it.batches.forEach(b => { if (b.qty > 0) m.set(b.unit, (m.get(b.unit) || 0) + b.qty); });
    if (!m.size) return 'نفد';
    return Array.from(m).map(e => fmt(e[1]) + ' ' + e[0]).join(' + ');
  }

  function itemCard(x) {
    const it = x.it, info = x.info, id = esc(it.id);
    const st = info.expired ? 'expired' : info.status;
    const label = info.expired ? Core.STATUS_LABELS.expired : Core.STATUS_LABELS[info.status];
    const low = isLow(it) ? '<span class="badge badge-low">ناقص</span>' : '';
    const batches = info.batches.map(bi => {
      const b = bi.batch;
      const exp = b.expiryDate ? esc(b.expiryDate) + ' — ' + esc(Core.describeDays(bi.days)) : 'بدون تاريخ انتهاء';
      return '<li class="batch status-' + (bi.expired ? 'expired' : bi.status) + '"><span>' + esc(fmt(b.qty)) + ' ' + esc(b.unit) + ' · ' + exp + '</span>' +
        '<button type="button" class="btn-icon" data-action="del-batch" data-item="' + id + '" data-batch="' + esc(b.id) + '" aria-label="حذف الدفعة">🗑</button></li>';
    }).join('');
    return '<article class="item-card status-' + st + '" data-id="' + id + '">' +
      '<header class="item-head"><h3 class="item-name">' + esc(it.name) + '</h3>' +
      '<span class="badge badge-' + st + '">' + esc(label) + '</span>' + low + '</header>' +
      '<div class="item-meta"><span class="item-category">' + esc(it.category) + '</span>' +
      (it.location ? '<span class="item-location">📍 ' + esc(it.location) + '</span>' : '') +
      (it.minQty > 0 ? '<span class="item-min">الحد الأدنى: ' + esc(fmt(it.minQty)) + '</span>' : '') + '</div>' +
      '<div class="item-qty"><button type="button" class="qty-btn qty-dec" data-action="dec" data-id="' + id + '" aria-label="إنقاص">−</button>' +
      '<strong class="qty-value">' + esc(qtyText(it)) + '</strong>' +
      '<button type="button" class="qty-btn qty-inc" data-action="inc" data-id="' + id + '" aria-label="زيادة">+</button></div>' +
      (batches ? '<ul class="batch-list">' + batches + '</ul>' : '') +
      '<div class="item-actions"><button type="button" class="btn btn-ghost" data-action="edit" data-id="' + id + '">تعديل / إضافة دفعة</button>' +
      '<button type="button" class="btn btn-danger" data-action="delete" data-id="' + id + '">حذف</button></div></article>';
  }

  function renderInventory() {
    const box = el('itemsList');
    if (!box) return;
    const list = filteredItems();
    box.innerHTML = list.map(itemCard).join('');
    const empty = el('emptyState');
    if (empty) { empty.hidden = list.length > 0; empty.style.display = list.length ? 'none' : ''; }
  }

  function renderStats() {
    const box = el('stats');
    if (!box) return;
    const items = Core.getItems();
    let urgent = 0, warning = 0, low = 0;
    items.forEach(it => { const s = Core.itemInfo(it).status; if (s === 'urgent') urgent++; else if (s === 'warning') warning++; if (isLow(it)) low++; });
    box.textContent = items.length + ' صنف · ' + urgent + ' عاجل · ' + warning + ' تحذير · ' + low + ' ناقص';
  }

  /* ---------- الوصفات ---------- */
  function recipeCard(s, idx) {
    const r = s.recipe, id = esc(r.id);
    const exp = s.expiring.length ? '<p class="recipe-expiring">⏳ تستهلك مكونات قريبة الانتهاء: ' +
      s.expiring.map(e => esc(e.name) + ' (' + esc(Core.describeDays(e.days)) + ')').join('، ') + '</p>' : '';
    const miss = s.missing.length ? '<p class="recipe-missing">ينقصك: ' +
      s.missing.map(g => esc(g.displayName)).join('، ') + '</p>' : '<p class="recipe-ready">✅ كل المكونات متوفرة</p>';
    const approx = s.ingredients.some(g => g.approx) ? '<p class="recipe-note">بعض الكميات تقديرية (اختلاف الوحدات).</p>' : '';
    return '<article class="recipe-card' + (idx === 0 ? ' recipe-top' : '') + '" data-id="' + id + '">' +
      (idx === 0 ? '<span class="badge badge-top">طبخة اليوم</span>' : '') +
      '<h3 class="recipe-name">' + esc(r.name) + '</h3>' +
      '<div class="progress" role="progressbar" aria-valuenow="' + s.percent + '" aria-valuemin="0" aria-valuemax="100"><span style="display:block;height:100%;width:' + s.percent + '%"></span></div>' +
      '<p class="recipe-percent">التوفر: ' + s.percent + '%</p>' + exp + miss + approx +
      '<div class="recipe-actions"><button type="button" class="btn btn-primary" data-action="cook" data-id="' + id + '">تم الطبخ</button>' +
      (s.missing.length ? '<button type="button" class="btn btn-ghost" data-action="recipe-shop" data-id="' + id + '">أضف النواقص للتسوق</button>' : '') +
      '<button type="button" class="btn btn-danger" data-action="recipe-del" data-id="' + id + '">حذف</button></div></article>';
  }

  function renderRecipes() {
    const box = el('recipesList');
    if (!box) return;
    const list = F.suggestToday();
    box.innerHTML = list.length ? list.map(recipeCard).join('') : '<p class="empty">لا توجد وصفات بعد. أضف وصفتك الأولى.</p>';
  }

  /* ---------- التسوق ---------- */
  const REASONS = { out: 'نفد', low: 'أقل من الحد الأدنى', manual: 'مضاف يدوياً' };
  function renderShopping() {
    const list = Core.getShopping();
    const cnt = el('shopCount');
    if (cnt) cnt.textContent = list.length;
    const box = el('shoppingList');
    if (!box) return;
    box.innerHTML = list.length ? list.map(e => '<li class="shop-item" data-id="' + esc(e.id) + '">' +
      '<div class="shop-info"><strong>' + esc(e.name) + '</strong> <span class="shop-qty">' + esc(fmt(e.qty)) + ' ' + esc(e.unit) + '</span>' +
      '<small class="shop-reason"> · ' + esc(REASONS[e.reason] || '') + '</small></div>' +
      '<div class="shop-actions"><button type="button" class="btn btn-primary" data-action="bought" data-id="' + esc(e.id) + '">تم الشراء ↩ للمخزن</button>' +
      '<button type="button" class="btn-icon" data-action="shop-del" data-id="' + esc(e.id) + '" aria-label="حذف">🗑</button></div></li>').join('')
      : '<li class="empty">قائمة التسوق فارغة 🎉</li>';
  }

  let raf = 0;
  function renderAll() { renderInventory(); renderStats(); renderShopping(); renderRecipes(); }
  function scheduleRender() { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; renderAll(); }); }

  /* ---------- نافذة الصنف ---------- */
  function resetItemForm() {
    ['itemId', 'itemName', 'itemLocation', 'itemQty', 'itemExpiry', 'itemMinQty'].forEach(k => setVal(k, ''));
    setVal('itemUnit', 'حبة');
    const c = el('itemCategory'); if (c && c.options && c.options.length) c.selectedIndex = 0;
  }
  function openAdd(prefill) {
    resetItemForm();
    const t = el('itemModalTitle'); if (t) t.textContent = 'إضافة صنف';
    if (prefill) {
      setVal('itemName', prefill.displayName || prefill.name); setVal('itemQty', prefill.qty);
      setVal('itemUnit', prefill.unit); setVal('itemLocation', prefill.location); setVal('itemExpiry', prefill.expiryDate);
      if (prefill.category) setVal('itemCategory', prefill.category);
    }
    openModal(el('itemModal'));
    const n = el('itemName'); if (n) n.focus();
  }
  function openEdit(id) {
    const it = Core.getItem(id);
    if (!it) return;
    resetItemForm();
    setVal('itemId', it.id); setVal('itemName', it.name); setVal('itemCategory', it.category);
    setVal('itemLocation', it.location); setVal('itemMinQty', it.minQty || ''); setVal('itemUnit', Core.primaryUnit(it));
    const t = el('itemModalTitle'); if (t) t.textContent = 'تعديل «' + it.name + '» — عبّئ الكمية لإضافة دفعة جديدة';
    openModal(el('itemModal'));
  }

  function saveItemForm() {
    const name = val('itemName').trim();
    if (!name) { toast('اكتب اسم الصنف'); return; }
    const clean = Core.cleanName(name);
    const qty = parseFloat(Core.normalizeChars(val('itemQty'))) || 0;
    const unit = val('itemUnit').trim() || 'حبة';
    const rawExp = val('itemExpiry').trim();
    const exp = rawExp ? Core.normalizeDate(rawExp) : '';
    if (rawExp && !exp) { toast('تعذّر فهم تاريخ الانتهاء'); return; }
    const category = val('itemCategory') || clean.category || 'أخرى';
    const id = val('itemId');
    const before = Core.getShopping().length;
    if (id) {
      const clash = Core.getItems().find(i => i.normalizedName === clean.normalizedName && i.id !== id);
      if (clash) { toast('يوجد صنف آخر بنفس الاسم'); return; }
      Core.snapshot('تعديل ' + name);
      Core.updateItem(id, { name: name, category: category, location: val('itemLocation').trim(), minQty: val('itemMinQty') });
      if (qty > 0) Core.addBatch(id, { qty: qty, unit: unit, expiryDate: exp });
    } else {
      Core.snapshot('إضافة ' + name);
      Core.addItem({ name: name, normalizedName: clean.normalizedName, category: category, location: val('itemLocation').trim(),
        minQty: val('itemMinQty'), qty: qty, unit: unit, expiryDate: exp });
    }
    F.refreshShoppingList();
    closeModal(el('itemModal'));
    toast('تم حفظ «' + name + '»' + (Core.getShopping().length < before ? ' (أُزيل من التسوق)' : ''), { undo: true });
  }

  /* ---------- إجراءات سريعة ---------- */
  function quick(id, dir) {
    const it = Core.getItem(id);
    if (!it) return;
    const unit = Core.primaryUnit(it), step = Core.stepFor(unit);
    const before = Core.getShopping().length;
    Core.snapshot((dir > 0 ? 'زيادة ' : 'إنقاص ') + it.name);
    const r = Core.adjustQty(id, dir * step);
    if (dir < 0 && !(r.deducted > 0)) { Core.dropSnapshot(); toast('لا توجد كمية للخصم'); return; }
    F.refreshShoppingList();
    const added = Core.getShopping().length > before;
    toast((dir > 0 ? 'زِيد ' : 'خُصم ') + fmt(step) + ' ' + unit + ' من «' + it.name + '»' + (added ? ' — أُضيف لقائمة التسوق' : ''), { undo: true });
  }

  function delItem(id) {
    const it = Core.getItem(id);
    if (!it) return;
    Core.snapshot('حذف ' + it.name);
    Core.deleteItem(id);
    F.refreshShoppingList();
    toast('تم حذف «' + it.name + '»', { undo: true });
  }
  function delBatch(itemId, batchId) {
    const it = Core.getItem(itemId);
    if (!it) return;
    Core.snapshot('حذف دفعة ' + it.name);
    Core.deleteBatch(itemId, batchId);
    F.refreshShoppingList();
    toast('تم حذف الدفعة', { undo: true });
  }

  function cook(id) {
    const r = F.cookRecipe(id);
    if (!r.ok) { toast(r.error || 'تعذّر الخصم'); return; }
    let msg = 'تم الطبخ — خُصمت ' + r.used.length + ' مكونات';
    if (r.unconvertible.length) msg += ' · عدّل يدوياً (اختلاف الوحدة): ' + r.unconvertible.join('، ');
    else if (r.short.length) msg += ' · الكمية لم تكفِ: ' + r.short.map(s => s.name).join('، ');
    toast(msg, { undo: true, duration: 7000 });
  }

  /* ---------- الإدخال الصوتي ---------- */
  function setVoiceUI(active, text) {
    const b = el('voiceBtn');
    if (b) { b.classList.toggle('listening', active); b.setAttribute('aria-pressed', String(active)); }
    const s = el('voiceStatus');
    if (s) s.textContent = text || '';
  }

  function onVoice() {
    if (!Core.isVoiceSupported()) { toast('المتصفح لا يدعم التعرف الصوتي (جرّب Chrome)'); return; }
    if (state.listening) { Core.stopListening(); return; }
    Core.startListening({
      onStart: () => { state.listening = true; setVoiceUI(true, 'أستمع…'); },
      onInterim: t => setVoiceUI(true, t),
      onFinal: t => handleSpoken(t),
      onError: e => toast(e.message),
      onEnd: () => { state.listening = false; setVoiceUI(false, ''); }
    });
  }

  function handleSpoken(text) {
    const p = Core.parseSpoken(text);
    if (!p.ok) { toast('لم أفهم: «' + text + '»'); return; }
    const existing = Core.getItems().find(i => i.normalizedName === p.normalizedName);
    const unit = p.unitExplicit ? p.unit : (existing ? Core.primaryUnit(existing) : p.unit);
    if (p.action === 'remove') {
      if (!existing) { toast('«' + p.displayName + '» غير موجود في المخزن'); return; }
      Core.snapshot('خصم ' + existing.name);
      const r = Core.deductQty(existing.id, p.qty, unit);
      if (!(r.deducted > 0)) { Core.dropSnapshot(); toast(r.unconvertible ? 'اختلاف الوحدة، عدّل الكمية يدوياً' : 'لا توجد كمية للخصم'); return; }
      F.refreshShoppingList();
      toast('خُصم ' + fmt(r.deducted) + ' ' + unit + ' من «' + existing.name + '»', { undo: true });
      return;
    }
    if (!p.displayName) { openAdd(p); return; }
    Core.snapshot('إضافة ' + p.displayName);
    Core.addItem({ name: existing ? existing.name : p.displayName, normalizedName: p.normalizedName, category: p.category || 'أخرى',
      location: p.location, qty: p.qty, unit: unit, expiryDate: p.expiryDate });
    F.refreshShoppingList();
    const bits = [];
    if (p.location) bits.push(p.location);
    if (p.expiryDate) bits.push('ينتهي ' + p.expiryDate);
    let msg = 'أُضيف ' + fmt(p.qty) + ' ' + unit + ' ' + p.displayName + (bits.length ? ' (' + bits.join('، ') + ')' : '');
    if (p.dateFailed) msg += ' — تعذّر فهم تاريخ الانتهاء';
    toast(msg, { undo: true, duration: 6000 });
  }

  /* ---------- الاستيراد والمشاركة ---------- */
  function startImport(text) {
    const r = F.stageImport(text);
    if (!r.ok) { toast('تعذّر الاستيراد: ' + r.error); return; }
    const p = r.preview;
    const modal = el('importModal'), box = el('importPreview');
    if (!modal || !box) {
      if (window.confirm('استيراد ' + p.items + ' صنف و' + p.recipes + ' وصفة؟\nموافق = دمج ذكي، إلغاء = إلغاء')) finishImport('merge'); else F.cancelImport();
      return;
    }
    box.innerHTML = '<p>ستتم قراءة <strong>' + p.items + '</strong> صنف (' + p.batches + ' دفعة) و<strong>' + p.recipes + '</strong> وصفة.</p>' +
      '<ul><li>أصناف جديدة: ' + p.newItems + ' — أصناف مطابقة لما عندك: ' + p.matchedItems + '</li>' +
      '<li>وصفات جديدة: ' + p.newRecipes + ' — مطابقة: ' + p.matchedRecipes + '</li></ul>' +
      '<p><strong>دمج ذكي:</strong> يضيف الجديد ويدمج الدفعات (حسب المعرّف أو الاسم الموحّد).</p>' +
      '<p class="warn"><strong>استبدال الكل:</strong> يمسح بياناتك الحالية (' + p.currentItems + ' صنف و' + p.currentRecipes + ' وصفة) ويضع المستورد مكانها. يمكنك التراجع خلال 5 ثوانٍ.</p>';
    openModal(modal);
  }

  function finishImport(mode) {
    const r = F.commitImport(mode);
    closeModal(el('importModal'));
    if (!r.ok) { toast(r.error); return; }
    toast(r.mode === 'replace' ? 'تم الاستبدال: ' + r.items + ' صنف و' + r.recipes + ' وصفة'
      : 'تم الدمج: ' + r.addedItems + ' صنف جديد، ' + r.mergedItems + ' مدموج، ' + r.addedRecipes + ' وصفة جديدة', { undo: true, duration: 6000 });
  }

  async function onShare() {
    const r = await F.shareNow();
    if (!r.ok) { toast(r.error); return; }
    if (r.method === 'cancelled') return;
    const msg = { share: 'تمت المشاركة', clipboard: 'نُسخ رابط المشاركة', download: 'حُفظ ملف pantry-sync.json (البيانات كبيرة للرابط)', manual: 'تعذّر النسخ التلقائي للرابط' }[r.method] || 'تم';
    toast(msg);
  }

  /* ---------- الإعدادات والإشعارات ---------- */
  function loadSettingsUI() {
    const s = Core.getSettings();
    const d = el('darkToggle'); if (d) d.checked = !!s.darkMode;
    setVal('geminiKey', s.geminiKey);
  }
  function saveSettingsUI() {
    const d = el('darkToggle');
    const patch = { geminiKey: val('geminiKey').trim() }; // يُحفظ محلياً فقط ولا يدخل أي رابط/ملف مشاركة
    if (d) patch.darkMode = !!d.checked;
    Core.saveSettings(patch);
    applyTheme(Core.getSettings().darkMode);
    toast('تم حفظ الإعدادات');
  }
  async function onNotify() {
    const p = await Core.requestNotifications();
    if (p === 'granted') { toast('تم تفعيل الإشعارات اليومية'); Core.notifyDaily({ force: true }); }
    else toast(p === 'unsupported' ? 'المتصفح لا يدعم الإشعارات' : 'لم يتم منح إذن الإشعارات');
  }

  /* ---------- التبويبات (اختياري: [data-tab] و [data-panel]) ---------- */
  function showTab(name) {
    const panels = $$('[data-panel]');
    if (!panels.length) return;
    panels.forEach(p => { const on = p.dataset.panel === name; p.hidden = !on; p.style.display = on ? '' : 'none'; p.classList.toggle('active', on); });
    $$('[data-tab]').forEach(b => { const on = b.dataset.tab === name; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    if (name === 'recipes') renderRecipes();
  }

  /* ---------- ملء القوائم ---------- */
  function fillSelect(k, options, firstAll) {
    const s = el(k);
    if (!s || s.tagName !== 'SELECT' || s.options.length) return;
    if (firstAll) s.add(new Option('كل الأقسام', 'all'));
    options.forEach(o => s.add(Array.isArray(o) ? new Option(o[1], o[0]) : new Option(o, o)));
  }
  function setupSelects() {
    fillSelect('categoryFilter', Core.CATEGORIES, true);
    fillSelect('statusFilter', STATUS_FILTERS, false);
    fillSelect('itemCategory', Core.CATEGORIES, false);
    fillSelect('itemUnit', Core.UNITS, false);
  }

  /* ---------- الربط ---------- */
  function bind() {
    on('search', 'input', e => { state.q = e.target.value; renderInventory(); });
    on('categoryFilter', 'change', e => { state.category = e.target.value; renderInventory(); });
    on('statusFilter', 'change', e => { state.status = e.target.value; renderInventory(); });
    on('addBtn', 'click', () => openAdd());
    on('saveItem', 'click', saveItemForm);
    on('voiceBtn', 'click', onVoice);
    on('suggestBtn', 'click', () => {
      showTab('recipes'); renderRecipes();
      const top = F.suggestToday({ limit: 1 })[0];
      toast(top ? 'طبخة اليوم المقترحة: ' + top.recipe.name + ' (' + top.percent + '%)' : 'لا توجد وصفات');
      const b = el('recipesList'); if (b && b.scrollIntoView) b.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    on('addRecipeBtn', 'click', () => { setVal('recipeName', ''); setVal('recipeIngredients', ''); openModal(el('recipeModal')); });
    on('saveRecipe', 'click', () => {
      const name = val('recipeName').trim(), ings = F.parseIngredientLines(val('recipeIngredients'));
      if (!name || !ings.length) { toast('اكتب اسم الوصفة ومكوناتها (مكوّن في كل سطر، مثال: أرز 500 غرام)'); return; }
      Core.snapshot('وصفة ' + name);
      F.addRecipe({ name: name, ingredients: ings });
      closeModal(el('recipeModal'));
      toast('أُضيفت الوصفة «' + name + '»', { undo: true });
    });
    const addShop = () => {
      const v = val('shopInput').trim(); if (!v) return;
      const p = Core.parseSpoken(v);
      Core.snapshot('إضافة للتسوق');
      const e = F.addManualShopping(p.displayName || v, p.qty, p.unitExplicit ? p.unit : '');
      setVal('shopInput', '');
      if (e) toast('أُضيف «' + e.name + '» لقائمة التسوق', { undo: true }); else Core.dropSnapshot();
    };
    on('shopAdd', 'click', addShop);
    on('shopInput', 'keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addShop(); } });
    on('shopRefresh', 'click', () => { F.refreshShoppingList(); toast('تم تحديث قائمة التسوق'); });
    on('settingsBtn', 'click', () => { loadSettingsUI(); openModal(el('settingsModal')); });
    on('saveSettings', 'click', () => { saveSettingsUI(); closeModal(el('settingsModal')); });
    on('darkToggle', 'change', e => { Core.saveSettings({ darkMode: e.target.checked }); applyTheme(e.target.checked); });
    on('notifyBtn', 'click', onNotify);
    on('shareBtn', 'click', onShare);
    on('exportBtn', 'click', async () => { const r = await F.exportFile(); if (r.method !== 'cancelled') toast('تم تصدير ' + r.counts.items + ' صنف و' + r.counts.recipes + ' وصفة'); });
    on('importBtn', 'click', () => { const f = el('importFile'); if (f) f.click(); });
    on('importFile', 'change', async e => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast('الملف كبير جداً'); return; }
      try { startImport(await f.text()); } catch (err) { toast('تعذّرت قراءة الملف'); }
    });
    on('importMerge', 'click', () => finishImport('merge'));
    on('importReplace', 'click', () => finishImport('replace'));
    on('importCancel', 'click', () => { F.cancelImport(); closeModal(el('importModal')); });

    document.addEventListener('click', e => {
      const closer = e.target.closest('[data-close]');
      if (closer) { const m = closer.closest('dialog, .modal, [role="dialog"]'); if (m) { if (m === el('importModal')) F.cancelImport(); closeModal(m); } return; }
      const tab = e.target.closest('[data-tab]');
      if (tab) { showTab(tab.dataset.tab); return; }
      const fs = e.target.closest('[data-filter-status]');
      if (fs) { state.status = fs.dataset.filterStatus; $$('[data-filter-status]').forEach(b => b.classList.toggle('active', b === fs)); renderInventory(); return; }
      const fc = e.target.closest('[data-filter-category]');
      if (fc) { state.category = fc.dataset.filterCategory; $$('[data-filter-category]').forEach(b => b.classList.toggle('active', b === fc)); renderInventory(); return; }
      const t = e.target.closest('[data-action]');
      if (!t) return;
      const id = t.dataset.id;
      switch (t.dataset.action) {
        case 'inc': quick(id, 1); break;
        case 'dec': quick(id, -1); break;
        case 'edit': openEdit(id); break;
        case 'delete': delItem(id); break;
        case 'del-batch': delBatch(t.dataset.item, t.dataset.batch); break;
        case 'cook': cook(id); break;
        case 'recipe-shop': {
          const n = F.addMissingToShopping(id);
          toast(n ? 'أُضيف ' + n + ' مكوّن لقائمة التسوق' : 'لا نواقص لإضافتها', n ? { undo: true } : {});
          break;
        }
        case 'recipe-del': {
          const r = F.getRecipes().find(x => x.id === id);
          if (!r) break;
          Core.snapshot('حذف وصفة ' + r.name); F.deleteRecipe(id);
          toast('حُذفت الوصفة «' + r.name + '»', { undo: true });
          break;
        }
        case 'bought': {
          const r = F.markPurchased(id);
          if (r.ok) toast('أُعيد «' + r.entry.name + '» للمخزن (أضف تاريخ الانتهاء من «تعديل»)', { undo: true });
          break;
        }
        case 'shop-del': Core.snapshot('حذف من التسوق'); F.removeShopping(id); toast('حُذف من قائمة التسوق', { undo: true }); break;
        default: break;
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) { F.refreshShoppingList(); scheduleRender(); Core.notifyDaily(); }
    });
    window.addEventListener('storage', scheduleRender); // تحديث بين التبويبات
  }

  /* ---------- Service Worker ---------- */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    const ok = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!ok) return;
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) toast('يتوفر تحديث للتطبيق — أعد فتحه لتفعيله', { duration: 8000 });
        });
      });
    }).catch(err => console.warn('SW registration failed', err));
  }

  /* ---------- الإقلاع ---------- */
  function init() {
    applyTheme(Core.getSettings().darkMode);
    F.seedRecipes();
    F.refreshShoppingList();
    setupSelects();
    bind();
    Core.subscribe(scheduleRender);
    renderAll();
    showTab('inventory');
    registerSW();
    Core.notifyDaily();
    if (sharePayload) startImport(sharePayload);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.PantryApp = { render: renderAll, toast: toast, openAdd: openAdd };
})();
