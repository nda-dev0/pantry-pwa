/* =====================================================================
   expiry.js — PantryCore: حساب الصلاحية وتصنيف الحالة والملخص اليومي
   آمن > 60 يوماً | تحذير مبكر <= 60 | عاجل <= 15 أو منتهي
   ===================================================================== */
(function (global) {
  'use strict';
  const Core = global.PantryCore = global.PantryCore || {};

  const DAY = 86400000;
  const THRESHOLDS = Object.freeze({ warning: 60, urgent: 15 });
  const STATUS_LABELS = Object.freeze({ safe: 'آمن', warning: 'تحذير مبكر', urgent: 'عاجل', expired: 'منتهي' });
  const RANK = { safe: 0, warning: 1, urgent: 2 };

  // الأيام المتبقية (تقويم محلي، بدقة اليوم الكامل). null = بدون تاريخ
  function daysLeft(expiry, now) {
    const t = Core.parseISO(expiry);
    if (t === null) return null;
    const n = now || new Date();
    const today = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
    return Math.round((t - today) / DAY);
  }

  function statusForDays(days) {
    if (days === null) return 'safe';
    if (days <= THRESHOLDS.urgent) return 'urgent'; // يشمل المنتهي (days < 0)
    if (days <= THRESHOLDS.warning) return 'warning';
    return 'safe';
  }

  function batchInfo(batch, now) {
    const days = daysLeft(batch.expiryDate, now);
    return { batch: batch, days: days, status: statusForDays(days), expired: days !== null && days < 0 };
  }

  // حالة الصنف = أسوأ حالة بين دفعاته التي كميتها > 0
  function itemInfo(item, now) {
    const infos = (item.batches || []).filter(b => b.qty > 0).map(b => batchInfo(b, now));
    let status = 'safe', nearest = null, expired = false;
    infos.forEach(i => {
      if (RANK[i.status] > RANK[status]) status = i.status;
      if (i.expired) expired = true;
      if (i.days !== null && (nearest === null || i.days < nearest.days)) nearest = i;
    });
    infos.sort((a, b) => (a.days === null ? 1e9 : a.days) - (b.days === null ? 1e9 : b.days));
    return { status: status, expired: expired, days: nearest ? nearest.days : null, nearest: nearest, batches: infos };
  }

  function describeDays(d) {
    if (d === null || d === undefined) return 'بدون تاريخ انتهاء';
    if (d < 0) {
      const n = -d;
      if (n === 1) return 'منتهي منذ يوم';
      if (n === 2) return 'منتهي منذ يومين';
      return 'منتهي منذ ' + n + (n <= 10 ? ' أيام' : ' يوماً');
    }
    if (d === 0) return 'ينتهي اليوم';
    if (d === 1) return 'ينتهي غداً';
    if (d === 2) return 'ينتهي بعد يومين';
    return 'باقي ' + d + (d <= 10 ? ' أيام' : ' يوماً');
  }

  // ملخص الأصناف داخل نطاق الـ 60 يوماً (ويشمل المنتهي)
  function dailySummary(items, now) {
    items = items || Core.getItems();
    const entries = [];
    items.forEach(it => {
      const info = itemInfo(it, now);
      if (info.nearest && info.days <= THRESHOLDS.warning) {
        entries.push({ item: it, days: info.days, status: info.status, expired: info.expired });
      }
    });
    entries.sort((a, b) => a.days - b.days);
    const expiredCount = entries.filter(e => e.expired).length;
    const urgentCount = entries.filter(e => e.status === 'urgent' && !e.expired).length;
    const warningCount = entries.filter(e => e.status === 'warning').length;
    const lines = entries.slice(0, 5).map(e => '• ' + e.item.name + ': ' + describeDays(e.days));
    if (entries.length > 5) lines.push('… و' + (entries.length - 5) + ' أصناف أخرى');
    let title = 'مخزن البيت — ';
    if (entries.length === 0) title += 'لا أصناف قريبة الانتهاء';
    else title += entries.length + (entries.length <= 10 ? ' أصناف' : ' صنفاً') + ' تحتاج انتباهك';
    return {
      total: entries.length, expiredCount: expiredCount, urgentCount: urgentCount, warningCount: warningCount,
      entries: entries, title: title, body: lines.join('\n')
    };
  }

  async function requestNotifications() {
    if (!('Notification' in global)) return 'unsupported';
    let p = Notification.permission;
    if (p === 'default') {
      try { p = await Notification.requestPermission(); } catch (e) { p = 'denied'; }
    }
    Core.saveSettings({ notifyEnabled: p === 'granted' });
    return p;
  }

  // إشعار يومي واحد على الأكثر (إلا مع force)
  async function notifyDaily(opts) {
    opts = opts || {};
    const s = Core.getSettings();
    const today = Core.todayISO();
    if (!opts.force && (!s.notifyEnabled || s.lastNotifyDate === today)) return { sent: false, reason: 'disabled-or-done' };
    if (!('Notification' in global) || Notification.permission !== 'granted') return { sent: false, reason: 'permission' };
    const sum = dailySummary(Core.getItems());
    if (sum.total === 0) { Core.saveSettings({ lastNotifyDate: today }); return { sent: false, reason: 'empty' }; }
    const options = { body: sum.body, tag: 'pantry-daily', dir: 'rtl', lang: 'ar', renotify: false };
    try {
      let reg = null;
      if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistration) reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.showNotification) await reg.showNotification(sum.title, options);
      else new Notification(sum.title, options);
      Core.saveSettings({ lastNotifyDate: today });
      return { sent: true, summary: sum };
    } catch (e) {
      console.warn('notifyDaily failed', e);
      return { sent: false, reason: 'error' };
    }
  }

  Object.assign(Core, {
    THRESHOLDS, STATUS_LABELS, daysLeft, statusForDays, batchInfo, itemInfo, itemStatus: itemInfo,
    describeDays, dailySummary, requestNotifications, notifyDaily
  });
})(window);
