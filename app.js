/* =====================================================================
   app.js — يربط index.html و style.css بـ PantryCore و PantryFeatures
   إذا حدث أي خطأ يظهر شريط أحمر أعلى الشاشة بنصه.
   ===================================================================== */
(function () {
  'use strict';

  /* ---------- شريط الأخطاء (للجوال بدون كونسول) ---------- */
  function banner(msg) {
    var b = document.getElementById('__err');
    if (!b) {
      b = document.createElement('div');
      b.id = '__err';
      b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#A4452C;color:#fff;padding:8px 12px;font:13px/1.5 sans-serif;direction:ltr;text-align:left;white-space:pre-wrap;max-height:40vh;overflow:auto';
      (document.body || document.documentElement).appendChild(b);
    }
    b.textContent += msg + '\n';
  }
  window.addEventListener('error', function (e) {
    banner('Error: ' + e.message + ' (' + String(e.filename || '').split('/').pop() + ':' + e.lineno + ')');
  });
  window.addEventListener('unhandledrejection', function (e) {
    banner('Error: ' + (e.reason && e.reason.message ? e.reason.message : e.reason));
  });

  var Core = window.PantryCore, F = window.PantryFeatures;
  if (!Core || !F) { banner('PantryCore/PantryFeatures not loaded - check script order or earlier errors'); return; }

  var sharePayload = F.consumeShareHash();

  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return String(Math.round(n * 100) / 100); };
  var state = { q: '', category: 'all', status: 'all', listening: false };

  var GROUPS = {
    grains: ['حبوب وأرز', 'بقوليات'],
    oils: ['زيوت وسمن'],
    spices: ['توابل وبهارات'],
    canned: ['معلبات'],
    nuts: ['مكسرات وتمور'],
    fridge: ['ألبان وأجبان', 'لحوم ومجمدات']
  };
  var CATS = Core.CATEGORIES.filter(function (c) { return c !== 'أخرى'; }).concat(['مكسرات وتمور', 'أخرى']);
  var REASONS = { out: 'نفد', low: 'أقل من الحد الأدنى', manual: 'مضاف يدوياً' };

  /* ---------- النوافذ ---------- */
  function openModal(id) {
    var m = $(id);
    if (!m) return;
    m.classList.add('is-open');
    m.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  }
  function closeModal(id) {
    var m = $(id);
    if (!m) return;
    m.classList.remove('is-open');
    m.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('.modal-overlay.is-open')) document.body.classList.remove('modal-open');
  }
  function confirmAsk(title, msg, okLabel) {
    return new Promise(function (res) {
      $('confirmTitle').textContent = title;
      $('confirmMessage').textContent = msg;
      $('confirmOkBtn').textContent = okLabel || 'تأكيد';
      function done(v) {
        $('confirmOkBtn').onclick = null; $('confirmCancelBtn').onclick = null;
        closeModal('confirmModal'); res(v);
      }
      $('confirmOkBtn').onclick = function () { done(true); };
      $('confirmCancelBtn').onclick = function () { done(false); };
      openModal('confirmModal');
    });
  }

  /* ---------- الإشعارات (Toast) ---------- */
  var toastTimer = 0;
  function toast(msg, opts) {
    opts = opts || {};
    var box = $('toastContainer');
    clearTimeout(toastTimer);
    box.textContent = '';
    var t = document.createElement('div');
    t.className = 'toast';
    var s = document.createElement('span');
    s.className = 'toast__msg'; s.textContent = msg;
    t.appendChild(s);
    if (opts.undo) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'toast__undo'; b.textContent = 'تراجع';
      b.addEventListener('click', function () {
        clearTimeout(toastTimer);
        var l = Core.undo();
        toast(l ? 'تم التراجع: ' + l : 'لا يوجد ما يُتراجع عنه');
      });
      t.appendChild(b);
    }
    box.appendChild(t);
    toastTimer = setTimeout(function () {
      t.classList.add('is-leaving');
      setTimeout(function () { if (t.parentNode) t.remove(); }, 250);
    }, opts.duration || 5000);
  }

  /* ---------- المظهر ---------- */
  function applyTheme() {
    var s = Core.getSettings();
    var t = s.theme || (s.darkMode ? 'dark' : 'auto');
    document.documentElement.setAttribute('data-theme', t);
    var dark = t === 'dark' || (t === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#1F291E' : '#3B5238');
  }
  function applyVoiceSetting() {
    var on = Core.getSettings().voiceEnabled !== false;
    $('micFab').hidden = !on;
  }

  /* ---------- المخزن ---------- */
  function isLow(it) {
    return it.minQty > 0 && Core.totalIn(it, Core.primaryUnit(it), { skipExpired: true }).total < it.minQty;
  }

  function filtered() {
    var q = Core.normalizeSearch(state.q);
    var qc = q ? Core.cleanName(state.q).normalizedName : '';
    var group = GROUPS[state.category];
    return Core.getItems().map(function (it) { return { it: it, info: Core.itemInfo(it) }; }).filter(function (x) {
      if (group && group.indexOf(x.it.category) < 0) return false;
      if (state.status === 'soon' && x.info.status !== 'warning') return false;
      if (state.status === 'urgent' && x.info.status !== 'urgent') return false;
      if (q) {
        var hay = Core.normalizeSearch(x.it.name) + ' ' + Core.normalizeSearch(x.it.location || '') + ' ' + x.it.normalizedName;
        if (hay.indexOf(q) < 0 && !(qc && hay.indexOf(qc) >= 0)) return false;
      }
      return true;
    }).sort(function (a, b) {
      var rank = { safe: 0, warning: 1, urgent: 2 };
      return (rank[b.info.status] - rank[a.info.status]) ||
        ((a.info.days === null ? 1e9 : a.info.days) - (b.info.days === null ? 1e9 : b.info.days)) ||
        a.it.name.localeCompare(b.it.name, 'ar');
    });
  }

  function qtyParts(it) {
    var m = new Map();
    it.batches.forEach(function (b) { if (b.qty > 0) m.set(b.unit, (m.get(b.unit) || 0) + b.qty); });
    if (!m.size) return ['نفد', ''];
    var arr = Array.from(m);
    if (arr.length === 1) return [fmt(arr[0][1]), arr[0][0]];
    return [arr.map(function (e) { return fmt(e[1]) + ' ' + e[0]; }).join(' + '), ''];
  }

  function buildCard(x) {
    var it = x.it, info = x.info;
    var node = $('itemCardTemplate').content.firstElementChild.cloneNode(true);
    node.dataset.id = it.id;
    node.querySelector('.item-card__name').textContent = it.name;
    var qp = qtyParts(it);
    var qv = node.querySelector('.qty-value');
    qv.textContent = qp[0];
    if (qp[1] === '' && qp[0] !== 'نفد') qv.style.fontSize = '17px';
    node.querySelector('.qty-unit').textContent = qp[1];

    var low = isLow(it);
    if (info.expired || info.status === 'urgent') node.classList.add('is-expired');
    else if (info.status === 'warning') node.classList.add('is-soon');
    if (low) node.classList.add('is-low');

    var badge = node.querySelector('.badge');
    var label = info.expired ? Core.STATUS_LABELS.expired : Core.STATUS_LABELS[info.status];
    if (low) label += ' · ناقص';
    badge.textContent = label;
    if (info.expired || info.status === 'urgent') badge.classList.add('badge--expired');
    else if (info.status === 'warning' || low) badge.classList.add('badge--soon');

    node.querySelector('.item-card__location').textContent = [it.category, it.location].filter(Boolean).join(' · ');

    var ul = node.querySelector('.item-card__batches');
    info.batches.forEach(function (bi) {
      var chip = $('batchChipTemplate').content.firstElementChild.cloneNode(true);
      chip.querySelector('.batch-chip__qty').textContent = fmt(bi.batch.qty) + ' ' + bi.batch.unit;
      chip.querySelector('.batch-chip__date').textContent = bi.batch.expiryDate ? Core.describeDays(bi.days) : 'بدون تاريخ';
      if (bi.expired || bi.status === 'urgent') chip.classList.add('is-expired');
      else if (bi.status === 'warning') chip.classList.add('is-soon');
      ul.appendChild(chip);
    });

    var total = Core.totalIn(it, Core.primaryUnit(it), { skipExpired: true }).total;
    var pct = it.minQty > 0 ? Math.min(100, total / (it.minQty * 3) * 100) : (total > 0 ? 100 : 0);
    node.querySelector('.stock-bar span').style.width = Math.round(pct) + '%';
    return node;
  }

  function renderInventory() {
    var grid = $('itemsGrid');
    var all = Core.getItems();
    var list = filtered();
    grid.textContent = '';
    list.forEach(function (x) { grid.appendChild(buildCard(x)); });
    $('itemsCount').textContent = list.length + ' صنف';
    var empty = $('emptyState');
    empty.hidden = list.length > 0;
    empty.querySelector('.empty__title').textContent = all.length ? 'لا نتائج مطابقة' : 'المخزن فارغ هنا';
  }

  function renderStats() {
    var items = Core.getItems(), soon = 0, urgent = 0;
    items.forEach(function (it) {
      var s = Core.itemInfo(it).status;
      if (s === 'warning') soon++; else if (s === 'urgent') urgent++;
    });
    $('alertSoonCount').textContent = soon;
    $('alertUrgentCount').textContent = urgent;
    $('alertShoppingCount').textContent = Core.getShopping().length;
    $('alertSoonCard').style.boxShadow = state.status === 'soon' ? '0 0 0 3px var(--accent)' : '';
    $('alertUrgentCard').style.boxShadow = state.status === 'urgent' ? '0 0 0 3px var(--danger)' : '';
  }

  /* ---------- الوصفات ---------- */
  function renderRecipes() {
    var grid = $('recipesGrid');
    var all = F.suggestToday();
    var list = $('cookableOnlyToggle').checked ? all.filter(function (s) { return !s.missing.length; }) : all;
    grid.textContent = '';
    list.forEach(function (s) {
      var card = $('recipeCardTemplate').content.firstElementChild.cloneNode(true);
      card.dataset.id = s.recipe.id;
      card.querySelector('.recipe-card__name').textContent = s.recipe.name;
      var st = 'التوفر ' + s.percent + '%';
      if (s.missing.length) { st += ' · ينقصك: ' + s.missing.map(function (g) { return g.displayName; }).join('، '); card.classList.add('is-missing'); }
      else st += ' · كل المكونات متوفرة ✓';
      if (s.usesExpiring) st += ' · ⏳ تستهلك مكوناً قريب الانتهاء';
      card.querySelector('.recipe-card__status').textContent = st;
      var ul = card.querySelector('.recipe-card__ingredients');
      s.ingredients.forEach(function (g) {
        var li = document.createElement('li');
        li.textContent = g.displayName + ' — ' + fmt(g.need) + ' ' + g.unit + (g.status === 'have' ? '' : ' (ناقص)');
        if (g.status !== 'have') li.classList.add('is-missing');
        ul.appendChild(li);
      });
      if (s.missing.length) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'btn btn--ghost btn--sm'; b.dataset.action = 'recipe-shop';
        b.textContent = 'أضف النواقص للتسوق';
        card.appendChild(b);
      }
      grid.appendChild(card);
    });
    $('recipesEmpty').hidden = list.length > 0;
  }

  /* ---------- التسوق ---------- */
  function renderShopping() {
    var list = Core.getShopping();
    var ul = $('shoppingList');
    ul.textContent = '';
    list.forEach(function (e) {
      var li = $('shoppingRowTemplate').content.firstElementChild.cloneNode(true);
      li.dataset.id = e.id;
      var cb = li.querySelector('input[type="checkbox"]');
      cb.checked = !!e.checked;
      li.querySelector('.shop-row__name').textContent = e.name + ' — ' + fmt(e.qty) + ' ' + e.unit;
      li.querySelector('.shop-row__tag').textContent = REASONS[e.reason] || '';
      if (e.checked) li.classList.add('is-done');
      ul.appendChild(li);
    });
    $('shoppingEmpty').hidden = list.length > 0;
    $('shoppingClearDoneBtn').hidden = !list.some(function (e) { return e.checked; });
  }

  var raf = 0;
  function renderAll() { renderInventory(); renderStats(); renderRecipes(); renderShopping(); }
  function scheduleRender() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; renderAll(); }); }

  /* ---------- التنقل ---------- */
  function showView(id) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('is-active', v.id === id); });
    document.querySelectorAll('.nav-btn[data-view]').forEach(function (b) { b.classList.toggle('is-active', b.dataset.view === id); });
    $('categoryBar').hidden = id !== 'viewPantry';
    $('alertsBar').hidden = id !== 'viewPantry';
    window.scrollTo(0, 0);
  }
  function toggleStatus(s) {
    state.status = state.status === s ? 'all' : s;
    showView('viewPantry');
    renderAll();
  }

  /* ---------- نافذة الصنف ---------- */
  function addBatchRow(b) {
    var row = $('batchRowTemplate').content.firstElementChild.cloneNode(true);
    row.dataset.id = b ? b.id : '';
    row.dataset.unit = b ? b.unit : $('itemUnit').value;
    row.querySelector('.batch-qty').closest('.field').querySelector('.field__label').textContent = 'الكمية (' + row.dataset.unit + ')';
    row.querySelector('.batch-qty').value = b ? b.qty : '';
    row.querySelector('.batch-expiry').value = b ? b.expiryDate : '';
    row.querySelector('.batch-date').closest('.field').hidden = true;
    row.style.gridTemplateColumns = '1fr 1.3fr auto';
    row.querySelector('.batch-remove').addEventListener('click', function () { row.remove(); });
    $('batchesList').appendChild(row);
  }

  function openItem(id, prefill) {
    var it = id ? Core.getItem(id) : null;
    $('itemId').value = it ? it.id : '';
    $('itemModalTitle').textContent = it ? 'تعديل الصنف' : 'إضافة صنف جديد';
    $('itemName').value = it ? it.name : '';
    $('itemCategory').value = it ? it.category : CATS[0];
    $('itemUnit').value = it ? Core.primaryUnit(it) : 'حبة';
    $('itemLocation').value = it ? it.location : '';
    $('itemMinQty').value = it ? (it.minQty || '') : 1;
    $('itemNotes').closest('.field').hidden = true;
    $('itemDeleteBtn').hidden = !it;
    $('batchesList').textContent = '';
    if (it) { it.batches.forEach(addBatchRow); }
    else if (prefill) {
      if (prefill.displayName) $('itemName').value = prefill.displayName;
      if (prefill.category) $('itemCategory').value = prefill.category;
      if (prefill.unit) $('itemUnit').value = prefill.unit;
      if (prefill.location) $('itemLocation').value = prefill.location;
      addBatchRow({ id: '', qty: prefill.qty || '', unit: $('itemUnit').value, expiryDate: prefill.expiryDate || '' });
    } else addBatchRow(null);
    openModal('itemModal');
  }

  function saveItem() {
    var name = $('itemName').value.trim();
    if (!name) { toast('اكتب اسم الصنف'); return; }
    var clean = Core.cleanName(name);
    var nn = clean.normalizedName || name;
    var id = $('itemId').value;
    var unit = $('itemUnit').value;
    var batches = [];
    document.querySelectorAll('#batchesList .batch-row').forEach(function (row) {
      var qty = Core.num(row.querySelector('.batch-qty').value);
      if (qty <= 0) return;
      batches.push({ id: row.dataset.id || Core.uid(), qty: qty, unit: row.dataset.unit || unit, expiryDate: row.querySelector('.batch-expiry').value || '' });
    });
    var items = Core.getItems();
    var clash = items.find(function (i) { return i.normalizedName === nn && i.id !== id; });
    var item = id ? items.find(function (i) { return i.id === id; }) : null;
    if (id && !item) { closeModal('itemModal'); return; }
    if (id && clash) { toast('يوجد صنف آخر بنفس الاسم'); return; }
    var category = $('itemCategory').value;
    var location = $('itemLocation').value.trim();
    var minQty = Core.num($('itemMinQty').value);
    Core.snapshot((id ? 'تعديل ' : 'إضافة ') + name);
    if (item) {
      item.name = name; item.normalizedName = nn; item.category = category; item.location = location; item.minQty = minQty;
      item.batches = batches;
      if (batches.length) item.lastUnit = batches[0].unit; else item.lastUnit = unit;
    } else {
      var target = clash;
      if (!target) {
        target = { id: Core.uid(), name: name, normalizedName: nn, category: category, location: location, minQty: minQty, batches: [], lastUnit: unit };
        items.push(target);
      } else if (location) target.location = location;
      batches.forEach(function (b) {
        var same = target.batches.find(function (x) { return x.unit === b.unit && (x.expiryDate || '') === (b.expiryDate || ''); });
        if (same) same.qty = Core.round3(same.qty + b.qty); else target.batches.push(b);
      });
    }
    Core.saveItems(items);
    F.refreshShoppingList();
    closeModal('itemModal');
    toast('تم حفظ «' + name + '»', { undo: true });
  }

  function deleteItem(id) {
    var it = Core.getItem(id);
    if (!it) return;
    Core.snapshot('حذف ' + it.name);
    Core.deleteItem(id);
    F.refreshShoppingList();
    toast('تم حذف «' + it.name + '»', { undo: true });
  }

  function quick(id, dir) {
    var it = Core.getItem(id);
    if (!it) return;
    var unit = Core.primaryUnit(it), step = Core.stepFor(unit);
    var before = Core.getShopping().length;
    Core.snapshot((dir > 0 ? 'زيادة ' : 'إنقاص ') + it.name);
    var r = Core.adjustQty(id, dir * step);
    if (dir < 0 && !(r.deducted > 0)) { Core.dropSnapshot(); toast('لا توجد كمية للخصم'); return; }
    F.refreshShoppingList();
    var added = Core.getShopping().length > before;
    toast((dir > 0 ? 'زِيد ' : 'خُصم ') + fmt(step) + ' ' + unit + ' — «' + it.name + '»' + (added ? ' (أُضيف للتسوق)' : ''), { undo: true });
  }

  /* ---------- نافذة الوصفة ---------- */
  function addIngRow(g) {
    var row = $('ingredientRowTemplate').content.firstElementChild.cloneNode(true);
    row.querySelector('.ingredient-name').value = g ? g.displayName : '';
    row.querySelector('.ingredient-qty').value = g ? g.qty : '';
    var lab = document.createElement('label');
    lab.className = 'field';
    var sp = document.createElement('span');
    sp.className = 'field__label'; sp.textContent = 'الوحدة';
    var sel = document.createElement('select');
    sel.className = 'field__input ingredient-unit';
    Core.UNITS.forEach(function (u) { sel.add(new Option(u, u)); });
    sel.value = g ? g.unit : 'غرام';
    if (sel.value !== (g ? g.unit : 'غرام')) sel.value = 'حبة';
    lab.appendChild(sp); lab.appendChild(sel);
    row.insertBefore(lab, row.querySelector('.ingredient-remove'));
    row.style.gridTemplateColumns = '1.6fr 1fr 1.2fr auto';
    row.querySelector('.ingredient-remove').addEventListener('click', function () { row.remove(); });
    $('recipeIngredientsList').appendChild(row);
  }

  function openRecipe(id) {
    var r = id ? Core.getRecipes().find(function (x) { return x.id === id; }) : null;
    $('recipeId').value = r ? r.id : '';
    $('recipeModalTitle').textContent = r ? 'تعديل وصفة' : 'إضافة وصفة';
    $('recipeName').value = r ? r.name : '';
    $('recipeNotes').value = r && r.notes ? r.notes : '';
    $('recipeDeleteBtn').hidden = !r;
    $('recipeIngredientsList').textContent = '';
    if (r) r.ingredients.forEach(addIngRow); else addIngRow(null);
    openModal('recipeModal');
  }

  function saveRecipe() {
    var name = $('recipeName').value.trim();
    var ings = [];
    document.querySelectorAll('#recipeIngredientsList .ingredient-row').forEach(function (row) {
      var n = row.querySelector('.ingredient-name').value.trim();
      if (!n) return;
      var c = Core.cleanName(n);
      ings.push({ normalizedName: c.normalizedName || n, displayName: c.displayName || n,
        qty: Core.num(row.querySelector('.ingredient-qty').value) || 1, unit: row.querySelector('.ingredient-unit').value });
    });
    if (!name || !ings.length) { toast('اكتب اسم الطبخة ومكوّناً واحداً على الأقل'); return; }
    var id = $('recipeId').value;
    var list = Core.getRecipes();
    Core.snapshot('وصفة ' + name);
    var notes = $('recipeNotes').value.trim();
    var existing = id ? list.find(function (x) { return x.id === id; }) : null;
    if (existing) { existing.name = name; existing.ingredients = ings; existing.notes = notes; }
    else list.push({ id: Core.uid(), name: name, ingredients: ings, notes: notes });
    Core.saveRecipes(list);
    closeModal('recipeModal');
    toast('تم حفظ الوصفة «' + name + '»', { undo: true });
  }

  function deleteRecipe(id) {
    var r = Core.getRecipes().find(function (x) { return x.id === id; });
    if (!r) return;
    Core.snapshot('حذف وصفة ' + r.name);
    F.deleteRecipe(id);
    toast('حُذفت الوصفة «' + r.name + '»', { undo: true });
  }

  function cook(id) {
    var r = F.cookRecipe(id);
    if (!r.ok) { toast(r.error || 'تعذّر الخصم'); return; }
    var msg = 'تم الطبخ — خُصمت ' + r.used.length + ' مكونات';
    if (r.unconvertible.length) msg += ' · عدّل يدوياً (اختلاف الوحدة): ' + r.unconvertible.join('، ');
    else if (r.short.length) msg += ' · الكمية لم تكفِ: ' + r.short.map(function (s) { return s.name; }).join('، ');
    toast(msg, { undo: true, duration: 7000 });
  }

  /* ---------- التسوق: إجراءات ---------- */
  function addShopping() {
    var inp = $('shoppingAddInput');
    var v = inp.value.trim();
    if (!v) return;
    var p = Core.parseSpoken(v);
    Core.snapshot('إضافة للتسوق');
    var e = F.addManualShopping(p.displayName || v, p.qty, p.unitExplicit ? p.unit : '');
    inp.value = '';
    if (e) toast('أُضيف «' + e.name + '» لقائمة التسوق', { undo: true }); else Core.dropSnapshot();
  }

  async function clearBought() {
    var done = Core.getShopping().filter(function (e) { return e.checked; });
    if (!done.length) return;
    var ok = await confirmAsk('تم الشراء', 'سيُضاف ' + done.length + ' عنصر إلى المخزن ويُزال من القائمة. متابعة؟', 'نعم');
    if (!ok) return;
    Core.snapshot('شراء من القائمة');
    done.forEach(function (e) { F.markPurchased(e.id); });
    toast('أُضيفت المشتريات إلى المخزن (حدّث تواريخ الانتهاء من «تعديل»)', { undo: true, duration: 7000 });
  }

  async function shareShopping() {
    var list = Core.getShopping();
    if (!list.length) { toast('القائمة فارغة'); return; }
    var text = 'قائمة التسوق:\n' + list.map(function (e) { return '• ' + e.name + ' — ' + fmt(e.qty) + ' ' + e.unit; }).join('\n');
    try {
      if (navigator.share) { await navigator.share({ title: 'قائمة التسوق', text: text }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('نُسخت القائمة'); }
    catch (e) { toast('تعذّرت المشاركة'); }
  }

  /* ---------- الصوت ---------- */
  function setVoiceUI(active, status, transcript) {
    $('voiceOverlay').hidden = !active;
    $('micFab').classList.toggle('is-listening', active);
    if (status != null) $('voiceStatus').textContent = status;
    if (transcript != null) $('voiceTranscript').textContent = transcript;
  }

  function onVoice() {
    if (!Core.isVoiceSupported()) { toast('المتصفح لا يدعم التعرف الصوتي (جرّب Chrome)'); return; }
    if (state.listening) { Core.stopListening(); return; }
    Core.startListening({
      onStart: function () { state.listening = true; setVoiceUI(true, 'أنا أستمع…', ''); },
      onInterim: function (t) { setVoiceUI(true, null, t); },
      onFinal: function (t) { handleSpoken(t); },
      onError: function (e) { toast(e.message); },
      onEnd: function () { state.listening = false; setVoiceUI(false, '', ''); }
    });
  }

  function handleSpoken(text) {
    var p = Core.parseSpoken(text);
    if (!p.ok) { toast('لم أفهم: «' + text + '»'); return; }
    var existing = Core.getItems().find(function (i) { return i.normalizedName === p.normalizedName; });
    var unit = p.unitExplicit ? p.unit : (existing ? Core.primaryUnit(existing) : p.unit);
    if (p.action === 'remove') {
      if (!existing) { toast('«' + p.displayName + '» غير موجود في المخزن'); return; }
      Core.snapshot('خصم ' + existing.name);
      var r = Core.deductQty(existing.id, p.qty, unit);
      if (!(r.deducted > 0)) { Core.dropSnapshot(); toast(r.unconvertible ? 'اختلاف الوحدة، عدّل الكمية يدوياً' : 'لا توجد كمية للخصم'); return; }
      F.refreshShoppingList();
      toast('خُصم ' + fmt(r.deducted) + ' ' + unit + ' من «' + existing.name + '»', { undo: true });
      return;
    }
    if (!p.displayName) { openItem(null, p); return; }
    Core.snapshot('إضافة ' + p.displayName);
    Core.addItem({ name: existing ? existing.name : p.displayName, normalizedName: p.normalizedName, category: p.category || 'أخرى',
      location: p.location, qty: p.qty, unit: unit, expiryDate: p.expiryDate });
    F.refreshShoppingList();
    var bits = [];
    if (p.location) bits.push(p.location);
    if (p.expiryDate) bits.push('ينتهي ' + p.expiryDate);
    var msg = 'أُضيف ' + fmt(p.qty) + ' ' + unit + ' ' + p.displayName + (bits.length ? ' (' + bits.join('، ') + ')' : '');
    if (p.dateFailed) msg += ' — تعذّر فهم تاريخ الانتهاء';
    toast(msg, { undo: true, duration: 6000 });
  }

  /* ---------- الاستيراد والمشاركة ---------- */
  function startImport(text) {
    var r = F.stageImport(text);
    if (!r.ok) { toast('تعذّر الاستيراد: ' + r.error); return; }
    var p = r.preview;
    $('mergeSummary').textContent = 'ستتم قراءة ' + p.items + ' صنف (' + p.batches + ' دفعة) و' + p.recipes + ' وصفة.';
    $('mergeNewCount').textContent = p.newItems + p.newRecipes;
    $('mergeUpdatedCount').textContent = p.matchedItems + p.matchedRecipes;
    $('mergeConflictCount').textContent = 0;
    var ul = $('mergeList');
    ul.textContent = '';
    [['أصناف جديدة', p.newItems], ['أصناف مطابقة لما عندك', p.matchedItems],
     ['وصفات جديدة', p.newRecipes], ['وصفات مطابقة', p.matchedRecipes],
     ['«الاستبدال» يمسح من عندك: أصناف', p.currentItems], ['«الاستبدال» يمسح من عندك: وصفات', p.currentRecipes]
    ].forEach(function (a) {
      var li = document.createElement('li');
      var s1 = document.createElement('span'); s1.textContent = a[0];
      var s2 = document.createElement('strong'); s2.textContent = a[1];
      li.appendChild(s1); li.appendChild(s2); ul.appendChild(li);
    });
    $('mergeModeSelect').value = 'merge';
    openModal('mergeModal');
  }

  function finishImport() {
    var mode = $('mergeModeSelect').value === 'replace' ? 'replace' : 'merge';
    var r = F.commitImport(mode);
    closeModal('mergeModal');
    if (!r.ok) { toast(r.error); return; }
    toast(r.mode === 'replace' ? 'تم الاستبدال: ' + r.items + ' صنف و' + r.recipes + ' وصفة'
      : 'تم الدمج: ' + r.addedItems + ' صنف جديد، ' + r.mergedItems + ' مدموج، ' + r.addedRecipes + ' وصفة جديدة', { undo: true, duration: 6000 });
  }
  function cancelImport() { F.cancelImport(); closeModal('mergeModal'); }

  async function onShareData() {
    var r = await F.shareNow();
    if (!r.ok) { toast(r.error); return; }
    if (r.method === 'cancelled') return;
    toast({ share: 'تمت المشاركة', clipboard: 'نُسخ رابط المشاركة', download: 'حُفظ ملف pantry-sync.json', manual: 'تعذّر النسخ التلقائي للرابط' }[r.method] || 'تم');
  }

  /* ---------- الإعدادات ---------- */
  function openSettings() {
    var s = Core.getSettings();
    $('themeSelect').value = s.theme || (s.darkMode ? 'dark' : 'auto');
    $('voiceEnabledToggle').checked = s.voiceEnabled !== false;
    $('storageInfo').textContent = Core.getItems().length + ' صنف · ' + Core.getRecipes().length + ' وصفة · ' + Core.getShopping().length + ' في التسوق (محفوظة على هذا الجهاز فقط)';
    openModal('settingsModal');
  }

  async function clearAll() {
    var ok = await confirmAsk('مسح كل البيانات', 'سيُمسح كل المخزن والوصفات والتسوق من هذا الجهاز. يمكنك التراجع بعدها مباشرة.', 'مسح');
    if (!ok) return;
    Core.snapshot('مسح كل البيانات');
    Core.saveItems([]); Core.saveRecipes([]); Core.saveShopping([]);
    closeModal('settingsModal');
    toast('تم مسح البيانات', { undo: true, duration: 8000 });
  }

  var deferredInstall = null;

  /* ---------- تهيئة القوائم ---------- */
  function setupSelects() {
    var c = $('itemCategory');
    c.textContent = '';
    CATS.forEach(function (x) { c.add(new Option(x, x)); });
    var u = $('itemUnit');
    u.textContent = '';
    Core.UNITS.forEach(function (x) { u.add(new Option(x, x)); });
    var opt = $('mergeModeSelect').querySelector('option[value="add-only"]');
    if (opt) opt.remove();
    var w = $('expiryWarnDays');
    if (w && w.closest('.field')) w.closest('.field').hidden = true;
  }

  /* ---------- الربط ---------- */
  function bind() {
    // البحث
    $('searchInput').addEventListener('input', function (e) {
      state.q = e.target.value;
      $('searchClearBtn').hidden = !state.q;
      showView('viewPantry');
      renderInventory();
    });
    $('searchClearBtn').addEventListener('click', function () {
      $('searchInput').value = ''; state.q = ''; $('searchClearBtn').hidden = true; renderInventory();
    });

    // إضافة
    $('addItemBtn').addEventListener('click', function () { openItem(null); });
    $('emptyAddBtn').addEventListener('click', function () { openItem(null); });

    // التنبيهات
    $('alertSoonCard').addEventListener('click', function () { toggleStatus('soon'); });
    $('alertUrgentCard').addEventListener('click', function () { toggleStatus('urgent'); });
    $('alertShoppingCard').addEventListener('click', function () { showView('viewShopping'); });

    // الأقسام
    $('categoryBar').addEventListener('click', function (e) {
      var b = e.target.closest('.cat');
      if (!b) return;
      state.category = b.dataset.category;
      document.querySelectorAll('.cat').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      renderInventory();
    });

    // التنقل السفلي
    $('bottomNav').addEventListener('click', function (e) {
      var b = e.target.closest('.nav-btn');
      if (!b) return;
      if (b.dataset.action === 'open-settings') { openSettings(); return; }
      if (b.dataset.view) showView(b.dataset.view);
    });

    // بطاقات المخزن
    $('itemsGrid').addEventListener('click', function (e) {
      var t = e.target.closest('[data-action]');
      if (!t) return;
      var card = t.closest('.item-card');
      if (!card) return;
      var id = card.dataset.id;
      if (t.dataset.action === 'inc') quick(id, 1);
      else if (t.dataset.action === 'dec') quick(id, -1);
      else if (t.dataset.action === 'edit') openItem(id);
    });

    // نافذة الصنف
    $('itemForm').addEventListener('submit', function (e) { e.preventDefault(); saveItem(); });
    $('itemModalClose').addEventListener('click', function () { closeModal('itemModal'); });
    $('itemCancelBtn').addEventListener('click', function () { closeModal('itemModal'); });
    $('addBatchBtn').addEventListener('click', function () { addBatchRow(null); });
    $('itemDeleteBtn').addEventListener('click', function () {
      var id = $('itemId').value;
      closeModal('itemModal');
      if (id) deleteItem(id);
    });
    $('itemUnit').addEventListener('change', function () {
      document.querySelectorAll('#batchesList .batch-row').forEach(function (row) {
        if (row.dataset.id) return;
        row.dataset.unit = $('itemUnit').value;
        row.querySelector('.batch-qty').closest('.field').querySelector('.field__label').textContent = 'الكمية (' + row.dataset.unit + ')';
      });
    });
    $('itemName').addEventListener('blur', function () {
      if ($('itemId').value) return;
      var c = Core.cleanName($('itemName').value);
      if (c.known && c.category && CATS.indexOf(c.category) >= 0) $('itemCategory').value = c.category;
    });

    // الوصفات
    $('addRecipeBtn').addEventListener('click', function () { openRecipe(null); });
    $('cookableOnlyToggle').addEventListener('change', renderRecipes);
    $('recipesGrid').addEventListener('click', function (e) {
      var t = e.target.closest('[data-action]');
      if (!t) return;
      var card = t.closest('.recipe-card');
      if (!card) return;
      var id = card.dataset.id;
      if (t.dataset.action === 'cook') cook(id);
      else if (t.dataset.action === 'edit-recipe') openRecipe(id);
      else if (t.dataset.action === 'recipe-shop') {
        var n = F.addMissingToShopping(id);
        toast(n ? 'أُضيف ' + n + ' مكوّن لقائمة التسوق' : 'لا نواقص لإضافتها', n ? { undo: true } : {});
      }
    });
    $('recipeForm').addEventListener('submit', function (e) { e.preventDefault(); saveRecipe(); });
    $('recipeModalClose').addEventListener('click', function () { closeModal('recipeModal'); });
    $('recipeCancelBtn').addEventListener('click', function () { closeModal('recipeModal'); });
    $('addIngredientBtn').addEventListener('click', function () { addIngRow(null); });
    $('recipeDeleteBtn').addEventListener('click', function () {
      var id = $('recipeId').value;
      closeModal('recipeModal');
      if (id) deleteRecipe(id);
    });

    // التسوق
    $('shoppingAddBtn').addEventListener('click', addShopping);
    $('shoppingAddInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addShopping(); } });
    $('shoppingShareBtn').addEventListener('click', shareShopping);
    $('shoppingClearDoneBtn').addEventListener('click', clearBought);
    $('shoppingList').addEventListener('change', function (e) {
      if (!e.target.matches('input[type="checkbox"]')) return;
      var li = e.target.closest('.shop-row');
      var list = Core.getShopping();
      var it = list.find(function (x) { return x.id === li.dataset.id; });
      if (it) { it.checked = e.target.checked; Core.saveShopping(list); }
    });
    $('shoppingList').addEventListener('click', function (e) {
      var b = e.target.closest('.shop-row__remove');
      if (!b) return;
      var li = b.closest('.shop-row');
      Core.snapshot('حذف من التسوق');
      F.removeShopping(li.dataset.id);
      toast('حُذف من قائمة التسوق', { undo: true });
    });

    // الصوت
    $('micFab').addEventListener('click', onVoice);
    $('voiceCancelBtn').addEventListener('click', function () { Core.stopListening(); setVoiceUI(false, '', ''); });

    // الإعدادات
    $('settingsModalClose').addEventListener('click', function () { closeModal('settingsModal'); });
    $('themeSelect').addEventListener('change', function (e) {
      Core.saveSettings({ theme: e.target.value, darkMode: e.target.value === 'dark' });
      applyTheme();
    });
    $('voiceEnabledToggle').addEventListener('change', function (e) {
      Core.saveSettings({ voiceEnabled: e.target.checked });
      applyVoiceSetting();
    });
    $('exportDataBtn').addEventListener('click', async function () {
      var r = await F.exportFile();
      if (r.method !== 'cancelled') toast('تم تصدير ' + r.counts.items + ' صنف و' + r.counts.recipes + ' وصفة');
    });
    $('shareDataBtn').addEventListener('click', onShareData);
    $('importDataBtn').addEventListener('click', function () { $('importFileInput').click(); });
    $('importFileInput').addEventListener('change', async function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast('الملف كبير جداً'); return; }
      try { startImport(await f.text()); } catch (err) { toast('تعذّرت قراءة الملف'); }
    });
    $('clearDataBtn').addEventListener('click', clearAll);
    $('installAppBtn').addEventListener('click', async function () {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      try { await deferredInstall.userChoice; } catch (e) { /* ignore */ }
      deferredInstall = null; $('installAppBtn').hidden = true;
    });
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault(); deferredInstall = e; $('installAppBtn').hidden = false;
    });

    // الدمج
    $('mergeConfirmBtn').addEventListener('click', finishImport);
    $('mergeCancelBtn').addEventListener('click', cancelImport);
    $('mergeModalClose').addEventListener('click', cancelImport);

    // إغلاق عند الضغط على الخلفية أو Esc
    document.querySelectorAll('.modal-overlay').forEach(function (ov) {
      ov.addEventListener('click', function (e) {
        if (e.target !== ov) return;
        if (ov.id === 'confirmModal') $('confirmCancelBtn').click();
        else if (ov.id === 'mergeModal') cancelImport();
        else closeModal(ov.id);
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var open = document.querySelectorAll('.modal-overlay.is-open');
      if (!open.length) return;
      var top = open[open.length - 1];
      if (top.id === 'confirmModal') $('confirmCancelBtn').click();
      else if (top.id === 'mergeModal') cancelImport();
      else closeModal(top.id);
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { F.refreshShoppingList(); scheduleRender(); Core.notifyDaily(); }
    });
    window.addEventListener('storage', scheduleRender);
  }

  /* ---------- Service Worker ---------- */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    var ok = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!ok) return;
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(function (reg) {
      reg.addEventListener('updatefound', function () {
        var w = reg.installing;
        if (w) w.addEventListener('statechange', function () {
          if (w.state === 'installed' && navigator.serviceWorker.controller) toast('يتوفر تحديث للتطبيق — أعد فتحه لتفعيله', { duration: 8000 });
        });
      });
    }).catch(function (err) { console.warn('SW registration failed', err); });
  }

  /* ---------- الإقلاع ---------- */
  function init() {
    applyTheme();
    applyVoiceSetting();
    F.seedRecipes();
    F.refreshShoppingList();
    setupSelects();
    bind();
    Core.subscribe(scheduleRender);
    showView('viewPantry');
    renderAll();
    registerSW();
    Core.notifyDaily();
    if (sharePayload) startImport(sharePayload);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.PantryApp = { render: renderAll, toast: toast };
})();
