/* =====================================================================
   voice.js — PantryCore: التعرف الصوتي + المحلل اللغوي المحلي + مصحح البيانات
   المحلل والمصحح يعملان محلياً بالكامل بدون إنترنت.
   ===================================================================== */
(function (global) {
  'use strict';
  const Core = global.PantryCore = global.PantryCore || {};

  /* ============ 1) تطبيع الحروف والرموز ============ */
  const DIACRITICS = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
  const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩', FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

  function toLatinDigits(s) {
    return String(s == null ? '' : s)
      .replace(/[٠-٩۰-۹]/g, d => { let i = AR_DIGITS.indexOf(d); if (i < 0) i = FA_DIGITS.indexOf(d); return String(i); })
      .replace(/٫/g, '.').replace(/٬/g, '');
  }

  function normalizeChars(s) {
    return toLatinDigits(s)
      .replace(DIACRITICS, '').replace(/\u0640/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/ڤ/g, 'ف').replace(/پ/g, 'ب').replace(/چ/g, 'ج').replace(/گ/g, 'ك')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }

  // إزالة "ال" وما يشبهها (بال/فال/وال/لل) من بداية الكلمة
  function stripAl(w) {
    const m = /^(?:وال|بال|فال|كال|لل|ال)(.{2,})$/.exec(w);
    return m ? m[1] : w;
  }

  function tokenize(s) {
    return toLatinDigits(s)
      .replace(/(\d)[,،](\d)/g, '$1.$2')
      .replace(/[،,؛;؟?!"“”«»()\[\]{}]/g, ' ')
      .replace(/(\d)([\u0600-\u06FF])/g, '$1 $2')
      .replace(/([\u0600-\u06FF])(\d)/g, '$1 $2')
      .split(/\s+/)
      .map(t => t.replace(/^[.\-_]+|[.\-_]+$/g, ''))
      .filter(Boolean);
  }

  function normalizeSearch(s) {
    return tokenize(normalizeChars(s)).map(stripAl).join(' ');
  }

  /* ============ 2) قاموس الأصناف (مصحح البيانات) ============ */
  // [الاسم المعتمد، القسم، [مرادفات وأخطاء إملائية شائعة]]
  const DICT = [
    ['أرز', 'حبوب وأرز', ['رز', 'ريز']],
    ['برغل', 'حبوب وأرز', ['بورغل', 'برقل']],
    ['فريكة', 'حبوب وأرز', ['فريك']],
    ['طحين', 'حبوب وأرز', ['دقيق', 'طحن']],
    ['معكرونة', 'حبوب وأرز', ['مكرونة', 'باستا', 'اسباغيتي', 'سباغيتي']],
    ['شعيرية', 'حبوب وأرز', ['شعريه']],
    ['شوفان', 'حبوب وأرز', []],
    ['عدس', 'بقوليات', ['عدص']],
    ['حمص', 'بقوليات', ['حمس']],
    ['فول', 'بقوليات', []],
    ['فاصولياء', 'بقوليات', ['فاصوليا', 'فصوليا', 'فاصولية']],
    ['بازلاء', 'بقوليات', ['بازيلا', 'بازيلاء', 'بسلة', 'بزاليا']],
    ['تونة', 'معلبات', ['تونا', 'تون', 'تيونا']],
    ['سردين', 'معلبات', ['ساردين']],
    ['معجون طماطم', 'معلبات', ['رب بندورة', 'رب طماطم', 'معجون بندورة', 'رب البندورة', 'صلصة طماطم', 'صلصة']],
    ['ذرة', 'معلبات', ['كورن']],
    ['زيتون', 'معلبات', []],
    ['طماطم', 'خضار وفواكه', ['بندورة', 'بندوره', 'بنادورة', 'طماطه']],
    ['بطاطا', 'خضار وفواكه', ['بطاطس', 'بطاطه']],
    ['بصل', 'خضار وفواكه', ['بصله']],
    ['ثوم', 'خضار وفواكه', ['توم']],
    ['جزر', 'خضار وفواكه', ['جذر']],
    ['باذنجان', 'خضار وفواكه', ['بدنجان', 'بتنجان']],
    ['ليمون', 'خضار وفواكه', ['ليمونة']],
    ['خيار', 'خضار وفواكه', []],
    ['سكر', 'مشروبات وسكريات', ['سكر ابيض']],
    ['شاي', 'مشروبات وسكريات', ['شاى', 'شاهي']],
    ['قهوة', 'مشروبات وسكريات', ['كوفي']],
    ['عسل', 'مشروبات وسكريات', []],
    ['مربى', 'مشروبات وسكريات', ['مربا']],
    ['عصير', 'مشروبات وسكريات', ['عصائر']],
    ['ماء', 'مشروبات وسكريات', ['مياه', 'ميه', 'مويه']],
    ['كاكاو', 'مشروبات وسكريات', []],
    ['ملح', 'توابل وبهارات', []],
    ['فلفل أسود', 'توابل وبهارات', ['فلفل', 'بهار اسود']],
    ['كمون', 'توابل وبهارات', []],
    ['كركم', 'توابل وبهارات', []],
    ['زعتر', 'توابل وبهارات', []],
    ['سماق', 'توابل وبهارات', []],
    ['قرفة', 'توابل وبهارات', []],
    ['هيل', 'توابل وبهارات', ['حبهان']],
    ['بهارات', 'توابل وبهارات', ['بهار', 'سبع بهارات']],
    ['بيكنج باودر', 'توابل وبهارات', ['بيكينج باودر', 'باكنج باودر']],
    ['خميرة', 'توابل وبهارات', []],
    ['نشا', 'توابل وبهارات', []],
    ['زيت', 'زيوت وسمن', ['زيت نباتي', 'زيت دوار الشمس', 'زيت ذرة']],
    ['زيت زيتون', 'زيوت وسمن', ['زيت الزيتون']],
    ['سمن', 'زيوت وسمن', ['سمنة', 'سمن نباتي', 'سمن بلدي']],
    ['حليب', 'ألبان وأجبان', ['حلب']],
    ['لبن', 'ألبان وأجبان', ['زبادي', 'روب', 'لبن رايب']],
    ['لبنة', 'ألبان وأجبان', ['لبنا']],
    ['جبنة', 'ألبان وأجبان', ['جبن']],
    ['بيض', 'ألبان وأجبان', ['بيضة', 'بيضات']],
    ['زبدة', 'ألبان وأجبان', ['زبد']],
    ['دجاج', 'لحوم ومجمدات', ['فروج', 'فراخ', 'جاج', 'دجاجة']],
    ['لحم', 'لحوم ومجمدات', ['لحمة', 'لحم بقر', 'لحم عجل']],
    ['سمك', 'لحوم ومجمدات', ['سمكة']],
    ['خبز', 'مخبوزات', ['عيش', 'خبزة']],
    ['طحينة', 'معلبات', ['طحينه', 'طحين سمسم']],
    ['تمر', 'أخرى', []]
  ];

  const WORD_MAP = Object.create(null), MULTI_MAP = Object.create(null);
  const DISPLAY = Object.create(null), CATEGORY = Object.create(null);
  let MAX_PHRASE = 1;

  function keyOf(text) { return normalizeChars(text).split(' ').filter(Boolean).map(stripAl).join(' '); }

  DICT.forEach(entry => {
    const display = entry[0], cat = entry[1], variants = entry[2];
    const canon = keyOf(display);
    DISPLAY[canon] = display; CATEGORY[canon] = cat;
    [display].concat(variants).forEach(v => {
      const k = keyOf(v);
      if (!k) return;
      const n = k.split(' ').length;
      if (n > MAX_PHRASE) MAX_PHRASE = n;
      if (n === 1) WORD_MAP[k] = canon; else MULTI_MAP[k] = canon;
    });
  });
  const FUZZY_KEYS = Object.keys(WORD_MAP);

  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const m = a.length, n = b.length;
    let prev = new Array(n + 1), cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      let rowMin = cur[0];
      for (let j = 1; j <= n; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      const t = prev; prev = cur; cur = t;
    }
    return prev[n];
  }

  // تصحيح إملائي بسيط: نفس الحرف الأول، مسافة تحرير 1 (أو 2 للكلمات الطويلة)، وبدون التباس
  function fuzzyWord(w) {
    if (w.length < 4) return null;
    const max = w.length >= 8 ? 2 : 1;
    let best = null, bd = 99, tie = false;
    for (const k of FUZZY_KEYS) {
      if (k[0] !== w[0] || k.length < 4) continue;
      const d = lev(w, k, max);
      if (d > max) continue;
      const canon = WORD_MAP[k];
      if (d < bd) { best = canon; bd = d; tie = false; }
      else if (d === bd && canon !== best) tie = true;
    }
    return (!tie && best) ? best : null;
  }

  const NAME_STOP = new Set(['من', 'في', 'عدد', 'مع', 'و', 'يا', 'كمان', 'ايضا', 'لو', 'سمحت', 'الي', 'علي', 'عن', 'هذا', 'هاد', 'هاي', 'حق', 'تبع', 'م']);

  // يوحّد الاسم: رز / أرز / الارز → normalizedName واحد
  function cleanName(input) {
    const rawWords = tokenize(input).map(w => w.replace(DIACRITICS, '').replace(/\u0640/g, ''));
    const words = [];
    rawWords.forEach(r => {
      const n = stripAl(normalizeChars(r));
      if (!n || NAME_STOP.has(n)) return;
      words.push({ n: n, r: r.replace(/^ال(?=.{2,})/, '') });
    });
    const outN = [], outD = [];
    let known = false, category = '';
    for (let i = 0; i < words.length;) {
      let matched = false;
      for (let len = Math.min(MAX_PHRASE, words.length - i); len >= 1; len--) {
        const key = words.slice(i, i + len).map(x => x.n).join(' ');
        const canon = len > 1 ? MULTI_MAP[key] : WORD_MAP[key];
        if (canon) {
          outN.push(canon); outD.push(DISPLAY[canon]);
          if (!category) category = CATEGORY[canon];
          known = true; i += len; matched = true; break;
        }
      }
      if (matched) continue;
      const f = fuzzyWord(words[i].n);
      if (f) { outN.push(f); outD.push(DISPLAY[f]); if (!category) category = CATEGORY[f]; known = true; }
      else { outN.push(words[i].n); outD.push(words[i].r); }
      i++;
    }
    return { normalizedName: outN.join(' '), displayName: outD.join(' '), category: category, known: known };
  }

  /* ============ 3) الأرقام والوحدات والأماكن ============ */
  const NUM_WORDS = {
    واحد: 1, واحده: 1, اثنين: 2, اثنان: 2, اتنين: 2, ثنتين: 2, ثلاث: 3, ثلاثه: 3, تلات: 3, تلاته: 3,
    اربع: 4, اربعه: 4, خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7, ثمان: 8, ثماني: 8, ثمانيه: 8,
    تمان: 8, تمانيه: 8, تسع: 9, تسعه: 9, عشر: 10, عشره: 10, احداشر: 11, اثناشر: 12,
    عشرين: 20, ثلاثين: 30, اربعين: 40, خمسين: 50, ستين: 60, سبعين: 70, ثمانين: 80, تسعين: 90,
    مايه: 100, ميه: 100, نصف: 0.5, نص: 0.5, ربع: 0.25, ثلث: 0.33
  };
  const COUNT_WORDS = new Set(['واحد', 'واحده', 'اثنين', 'اثنان', 'اتنين', 'ثنتين', 'ثلاث', 'ثلاثه', 'تلات', 'تلاته',
    'اربع', 'اربعه', 'خمس', 'خمسه', 'سته', 'سبع', 'سبعه', 'ثمان', 'ثمانيه', 'تمان', 'تمانيه', 'تسع', 'تسعه', 'عشر', 'عشره']);

  function toNum(tok) {
    if (tok == null) return null;
    const t = tok.replace(/^\.+|\.+$/g, '');
    if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t);
    const w = NUM_WORDS[stripAl(t)];
    return w === undefined ? null : w;
  }

  // [الوحدة، المفرد/الجمع، المثنى]
  const UNIT_DEFS = [
    ['علبة', ['علبه', 'علب', 'علبات'], ['علبتين', 'علبتان']],
    ['كيس', ['كيس', 'اكياس', 'كيسات'], ['كيسين', 'كيسان']],
    ['كيلو', ['كيلو', 'كيلوغرام', 'كيلوجرام', 'كغ', 'كغم', 'كجم', 'كيلوات', 'kg', 'kilo'], ['كيلوين']],
    ['غرام', ['غرام', 'جرام', 'غم', 'جم', 'غرامات', 'جرامات', 'g', 'gram'], []],
    ['لتر', ['لتر', 'لترات', 'ليتر', 'l', 'liter'], ['لترين', 'ليترين']],
    ['مل', ['مل', 'ملل', 'ملي', 'مليلتر', 'ml'], []],
    ['حبة', ['حبه', 'حبات'], ['حبتين', 'حبتان']],
    ['عبوة', ['عبوه', 'عبوات'], ['عبوتين']],
    ['قطعة', ['قطعه', 'قطع'], ['قطعتين']],
    ['كرتونة', ['كرتونه', 'كرتون', 'كراتين'], ['كرتونتين']],
    ['زجاجة', ['زجاجه', 'زجاجات', 'قنينه', 'قناني', 'قاروره', 'قوارير'], ['زجاجتين', 'قنينتين']],
    ['برطمان', ['برطمان', 'برطمانات', 'مرطبان'], ['برطمانين']],
    ['ربطة', ['ربطه', 'ربطات'], ['ربطتين']],
    ['باكيت', ['باكيت', 'باكيتات', 'باكت'], ['باكيتين']],
    ['صندوق', ['صندوق', 'صناديق'], ['صندوقين']]
  ];
  const UNIT_MAP = Object.create(null);
  UNIT_DEFS.forEach(d => {
    d[1].forEach(v => { UNIT_MAP[keyOf(v)] = { unit: d[0], mult: 1 }; });
    d[2].forEach(v => { UNIT_MAP[keyOf(v)] = { unit: d[0], mult: 2 }; });
  });

  const LOC_TYPES = {
    رف: ['الرف', 'm'], رفوف: ['الرف', 'm'], ثلاجه: ['الثلاجة', 'f'], فريزر: ['الفريزر', 'm'],
    خزانه: ['الخزانة', 'f'], مخزن: ['المخزن', 'm'], درج: ['الدرج', 'm'], مطبخ: ['المطبخ', 'm'],
    كابينه: ['الكابينة', 'f'], دولاب: ['الدولاب', 'm']
  };
  const ORD = { اول: 1, اولي: 1, ثاني: 2, ثانيه: 2, ثالث: 3, ثالثه: 3, رابع: 4, رابعه: 4, خامس: 5, خامسه: 5,
    سادس: 6, سادسه: 6, سابع: 7, سابعه: 7, ثامن: 8, ثامنه: 8, تاسع: 9, تاسعه: 9, عاشر: 10, عاشره: 10 };
  const ORD_M = ['', 'الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
  const ORD_F = ['', 'الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة', 'التاسعة', 'العاشرة'];
  const LOC_ADJ = { علوي: 'العلوي', علويه: 'العلوية', سفلي: 'السفلي', سفليه: 'السفلية', اوسط: 'الأوسط', وسطي: 'الأوسط', اخير: 'الأخير', اخيره: 'الأخيرة' };
  const PREPS = new Set(['في', 'ف', 'علي', 'عند', 'داخل', 'جوا', 'جوه']);

  function locKey(tok) {
    const m = /^(?:بال|فال|وال|لل|ال)(.{2,})$/.exec(tok);
    if (m && LOC_TYPES[m[1]]) return { key: m[1], prefixed: true };
    const m2 = /^[بل](.{2,})$/.exec(tok);
    if (m2 && LOC_TYPES[m2[1]]) return { key: m2[1], prefixed: true };
    return LOC_TYPES[tok] ? { key: tok, prefixed: false } : null;
  }

  /* ============ 4) التواريخ (بدون إنترنت) ============ */
  const MONTHS = {
    'كانون ثاني': 1, 'كانون اول': 12, 'تشرين اول': 10, 'تشرين ثاني': 11,
    يناير: 1, فبراير: 2, شباط: 2, مارس: 3, اذار: 3, ابريل: 4, نيسان: 4, مايو: 5, ايار: 5,
    يونيو: 6, يونيه: 6, حزيران: 6, يوليو: 7, يوليه: 7, تموز: 7, اغسطس: 8, اب: 8,
    ايلول: 9, سبتمبر: 9, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12
  };
  const REL = {
    يوم: ['d', 1], ايام: ['d', 1], يومين: ['d', 2], اسبوع: ['d', 7], اسابيع: ['d', 7], اسبوعين: ['d', 14],
    شهر: ['m', 1], اشهر: ['m', 1], شهور: ['m', 1], شهرين: ['m', 2],
    سنه: ['y', 1], سنوات: ['y', 1], سنين: ['y', 1], سنتين: ['y', 2], عام: ['y', 1], اعوام: ['y', 1], عامين: ['y', 2]
  };
  const TRIGGERS = new Set(['تنتهي', 'ينتهي', 'انتهاء', 'انتهائه', 'انتهائها', 'انتهت', 'صلاحيه', 'صلاحيته', 'صلاحيتها', 'حتي', 'لغايه', 'تاريخ', 'exp', 'expiry']);

  function isTrigger(tok) {
    const w = stripAl(tok);
    if (TRIGGERS.has(w)) return true;
    return w.length > 2 && w[0] === 'و' && TRIGGERS.has(w.slice(1));
  }

  const fmtUTC = d => d.getUTCFullYear() + '-' + (d.getUTCMonth() < 9 ? '0' : '') + (d.getUTCMonth() + 1) + '-' + (d.getUTCDate() < 10 ? '0' : '') + d.getUTCDate();
  function mkDate(y, m, d) {
    if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 ? fmtUTC(t) : null;
  }
  // عند ذكر شهر فقط نعتمد آخر يوم فيه (الأكثر شيوعاً في تواريخ الانتهاء المطبوعة)
  function monthEnd(y, m) {
    if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12)) return null;
    return fmtUTC(new Date(Date.UTC(y, m, 0)));
  }
  const fixYear = y => (y < 100 ? 2000 + y : y);
  function inferYear(m, now) {
    const y = now.getFullYear();
    const end = Date.UTC(y, m, 0), today = Date.UTC(y, now.getMonth(), now.getDate());
    return end < today ? y + 1 : y;
  }
  function addDays(base, n) { return fmtUTC(new Date(Date.UTC(base.getFullYear(), base.getMonth(), base.getDate() + n))); }
  function addMonths(base, n) {
    const d = new Date(Date.UTC(base.getFullYear(), base.getMonth(), base.getDate()));
    const day = d.getUTCDate();
    d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
    return fmtUTC(d);
  }
  const range = (a, b) => { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; };
  const yearTok = t => /^\d{4}$/.test(t) && +t >= 2000 && +t <= 2100;

  // يبحث في الرموز (tokens) عن تاريخ: يعيد { iso, idx } أو null
  function scanDate(toks, used, now) {
    const n = toks.length;
    const todayStr = fmtUTC(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const t = toks[i];
      let m, r;
      if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t))) { r = mkDate(+m[1], +m[2], +m[3]); if (r) return { iso: r, idx: [i] }; }
      if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(t))) {
        const y = fixYear(+m[3]);
        r = mkDate(y, +m[2], +m[1]) || mkDate(y, +m[1], +m[2]);
        if (r) return { iso: r, idx: [i] };
      }
      if ((m = /^(\d{1,2})[-/.](\d{4})$/.exec(t)) && yearTok(m[2])) { r = monthEnd(+m[2], +m[1]); if (r) return { iso: r, idx: [i] }; }
      if ((m = /^(\d{4})[-/.](\d{1,2})$/.exec(t)) && yearTok(m[1])) { r = monthEnd(+m[1], +m[2]); if (r) return { iso: r, idx: [i] }; }

      const w = stripAl(t);

      // بعد 3 أشهر / بعد سنة / بعد شهرين
      if (w === 'بعد' || w === 'خلال') {
        let j = i + 1, k = 1;
        if (j < n && !used[j]) { const nv = toNum(toks[j]); if (nv !== null) { k = nv; j++; } }
        const rel = (j < n && !used[j]) ? REL[stripAl(toks[j])] : null;
        if (rel) {
          const total = k * rel[1];
          const iso = rel[0] === 'd' ? addDays(now, Math.round(total)) : rel[0] === 'm' ? addMonths(now, Math.round(total)) : addMonths(now, Math.round(total * 12));
          return { iso: iso, idx: range(i, j) };
        }
      }

      // شهر 6 2027 / شهر 6 سنة 2027 / شهر 6
      if (w === 'شهر' && i + 1 < n && !used[i + 1]) {
        const mv = toNum(toks[i + 1]);
        if (mv !== null && Number.isInteger(mv) && mv >= 1 && mv <= 12) {
          let k = i + 2, last = i + 1;
          if (k < n && !used[k] && /^(سنه|عام|لسنه|للعام)$/.test(stripAl(toks[k]))) k++;
          let y;
          if (k < n && !used[k] && yearTok(toks[k])) { y = +toks[k]; last = k; } else y = inferYear(mv, now);
          r = monthEnd(y, mv);
          if (r) return { iso: r, idx: range(i, last) };
        }
      }

      // أسماء الأشهر (عربية شامية ومعيارية)
      let mi = null, len = 0;
      const k2 = i + 1 < n ? w + ' ' + stripAl(toks[i + 1]) : null;
      if (k2 && MONTHS[k2]) { mi = MONTHS[k2]; len = 2; }
      else if (MONTHS[w]) { mi = MONTHS[w]; len = 1; }
      if (mi) {
        const prevShahr = i > 0 && !used[i - 1] && stripAl(toks[i - 1]) === 'شهر';
        const prevNum = i > 0 && !used[i - 1] && /^\d{1,2}$/.test(toks[i - 1]) && +toks[i - 1] >= 1 && +toks[i - 1] <= 31;
        if (w === 'اب' && !prevShahr && !prevNum) continue; // "اب" قد تعني الأب
        let start = i, end = i + len - 1, day = null;
        if (prevNum) { day = +toks[i - 1]; start = i - 1; } else if (prevShahr) start = i - 1;
        let k = end + 1;
        if (k < n && !used[k] && /^(سنه|عام|لسنه)$/.test(stripAl(toks[k]))) k++;
        let y = null;
        if (k < n && !used[k] && yearTok(toks[k])) { y = +toks[k]; end = k; }
        let iso;
        if (day) {
          const yy = y === null ? now.getFullYear() : y;
          iso = mkDate(yy, mi, day);
          if (iso && y === null && iso < todayStr) iso = mkDate(yy + 1, mi, day);
        } else {
          iso = monthEnd(y === null ? inferYear(mi, now) : y, mi);
        }
        if (iso) return { iso: iso, idx: range(start, end) };
      }

      // 6 2027 (شهر وسنة)
      if (/^\d{1,2}$/.test(t) && +t >= 1 && +t <= 12 && i + 1 < n && !used[i + 1] && yearTok(toks[i + 1])) {
        r = monthEnd(+toks[i + 1], +t);
        if (r) return { iso: r, idx: [i, i + 1] };
      }

      // تنتهي (في) 2028 → نهاية السنة
      if (yearTok(t)) {
        let j = i - 1;
        while (j >= 0 && ['في', 'عام', 'سنه', 'لعام'].indexOf(stripAl(toks[j])) >= 0) j--;
        if (j >= 0 && isTrigger(toks[j])) return { iso: mkDate(+t, 12, 31), idx: [i] };
      }
    }
    return null;
  }

  // يوحّد صيغ التواريخ المختلفة إلى YYYY-MM-DD (أو '' إن لم يفهمها)
  function normalizeDate(text, now) {
    const toks = tokenize(normalizeChars(text));
    const res = scanDate(toks, new Array(toks.length).fill(false), now || new Date());
    return res && res.iso ? res.iso : '';
  }

  /* ============ 5) محلل الجملة المنطوقة ============ */
  const VERB_ADD = new Set(['اضف', 'ضيف', 'اضافه', 'سجل', 'ادخل', 'زيد', 'اشتريت', 'جبت', 'حط', 'ضع', 'نزل', 'اشتري', 'خزن']);
  const VERB_REMOVE = new Set(['اخصم', 'انقص', 'نقص', 'شلت', 'استهلكت', 'استخدمت', 'خلصت', 'طرحت', 'شيل', 'اسحب', 'اخذت', 'خذ']);

  function parseSpoken(text, now) {
    now = now || new Date();
    const original = String(text || '').trim();
    const rawToks = tokenize(original);
    const toks = rawToks.map(normalizeChars);
    const n = toks.length;
    const used = toks.map(t => !t);
    const out = { ok: false, raw: original, action: 'add', name: '', displayName: '', normalizedName: '', category: '',
      qty: 1, unit: 'حبة', unitExplicit: false, location: '', expiryDate: '', expiryHint: false, dateFailed: false };

    // الفعل (أضف / اخصم ...)
    for (let i = 0; i < Math.min(3, n); i++) {
      const w = stripAl(toks[i]);
      if (VERB_ADD.has(w)) { used[i] = true; out.action = 'add'; break; }
      if (VERB_REMOVE.has(w)) { used[i] = true; out.action = 'remove'; break; }
    }

    // كلمات التاريخ
    toks.forEach((t, i) => { if (!used[i] && isTrigger(t)) { used[i] = true; out.expiryHint = true; } });
    const d = scanDate(toks, used, now);
    if (d && d.iso) { out.expiryDate = d.iso; out.expiryHint = true; d.idx.forEach(k => { used[k] = true; }); }
    else if (out.expiryHint) out.dateFailed = true;

    // المكان: "في الرف الثاني" / "بالثلاجة"
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const lk = locKey(toks[i]);
      if (!lk) continue;
      const prepBefore = i > 0 && !used[i - 1] && PREPS.has(toks[i - 1]);
      if (!prepBefore && !lk.prefixed) continue;
      const info = LOC_TYPES[lk.key];
      let text2 = info[0];
      used[i] = true;
      if (prepBefore) used[i - 1] = true;
      let j = i + 1, raqam = -1;
      if (j < n && !used[j] && toks[j] === 'رقم') { raqam = j; j++; }
      if (j < n && !used[j]) {
        const w = stripAl(toks[j]);
        let o = ORD[w];
        if (o === undefined && /^\d{1,2}$/.test(toks[j])) {
          const nextIsUnit = j + 1 < n && UNIT_MAP[stripAl(toks[j + 1])];
          if (!nextIsUnit) o = parseInt(toks[j], 10);
        }
        if (o !== undefined && o >= 1) {
          text2 += ' ' + (o <= 10 ? (info[1] === 'm' ? ORD_M[o] : ORD_F[o]) : o);
          used[j] = true; if (raqam >= 0) used[raqam] = true;
        } else if (LOC_ADJ[w]) { text2 += ' ' + LOC_ADJ[w]; used[j] = true; }
      }
      out.location = text2;
      break;
    }

    // الكمية والوحدة
    let found = false;
    for (let i = 0; i < n && !found; i++) {
      if (used[i]) continue;
      const u = UNIT_MAP[stripAl(toks[i])];
      if (!u) continue;
      const idxs = [i];
      let q = null;
      if (i > 0 && !used[i - 1]) { const v = toNum(toks[i - 1]); if (v !== null) { q = v; idxs.push(i - 1); } }
      if (q === null && i + 1 < n && !used[i + 1]) { const v = toNum(toks[i + 1]); if (v !== null) { q = v; idxs.push(i + 1); } }
      if (q === null) q = u.mult;
      const nx = toks[i + 1];
      if (nx !== undefined && !used[i + 1]) {
        if (nx === 'ونصف' || nx === 'ونص') { q += 0.5; used[i + 1] = true; }
        else if (nx === 'وربع') { q += 0.25; used[i + 1] = true; }
      }
      out.qty = Math.round(q * 1000) / 1000; out.unit = u.unit; out.unitExplicit = true;
      idxs.forEach(k => { used[k] = true; });
      found = true;
    }
    if (!found) {
      for (let i = 0; i < n; i++) {
        if (used[i]) continue;
        if (/^\d+(\.\d+)?$/.test(toks[i]) || COUNT_WORDS.has(stripAl(toks[i]))) {
          out.qty = toNum(toks[i]); used[i] = true; break;
        }
      }
    }

    // الاسم = ما تبقى
    const nameRaw = [];
    for (let i = 0; i < n; i++) if (!used[i]) nameRaw.push(rawToks[i]);
    const c = cleanName(nameRaw.join(' '));
    out.name = nameRaw.join(' ').trim();
    out.displayName = c.displayName;
    out.normalizedName = c.normalizedName;
    out.category = c.category;
    out.ok = !!c.normalizedName;
    return out;
  }

  /* ============ 6) التعرف الصوتي (Web Speech API) ============ */
  const ERR_MSG = {
    'not-allowed': 'يرجى السماح باستخدام الميكروفون من إعدادات المتصفح',
    'service-not-allowed': 'خدمة التعرف الصوتي غير مسموحة',
    'no-speech': 'لم يُسمع أي صوت، حاول مرة أخرى',
    'audio-capture': 'لا يوجد ميكروفون متاح',
    'network': 'التعرف الصوتي في المتصفح يحتاج اتصالاً بالإنترنت',
    'language-not-supported': 'اللغة العربية غير مدعومة في هذا المتصفح',
    'unsupported': 'المتصفح لا يدعم التعرف الصوتي (جرّب Chrome)'
  };
  let recog = null;

  const isVoiceSupported = () => !!(global.SpeechRecognition || global.webkitSpeechRecognition);

  function stopListening() { if (recog) { try { recog.stop(); } catch (e) { /* ignore */ } } }

  function startListening(opts) {
    opts = opts || {};
    const SR = global.SpeechRecognition || global.webkitSpeechRecognition;
    if (!SR) { if (opts.onError) opts.onError({ code: 'unsupported', message: ERR_MSG.unsupported }); return false; }
    stopListening();
    const langs = opts.langs || ['ar-PS', 'ar-SA', 'ar-EG'];
    let li = 0;
    (function launch() {
      const r = new SR();
      let finalText = '', retry = false, failed = false;
      r.lang = langs[li];
      r.interimResults = true;
      r.continuous = false;
      r.maxAlternatives = 1;
      r.onstart = () => { if (opts.onStart) opts.onStart(r.lang); };
      r.onresult = e => {
        let interim = '';
        for (let k = e.resultIndex; k < e.results.length; k++) {
          const res = e.results[k];
          if (res.isFinal) finalText += res[0].transcript + ' '; else interim += res[0].transcript;
        }
        if (opts.onInterim) opts.onInterim((finalText + interim).trim());
      };
      r.onerror = e => {
        if (e.error === 'language-not-supported' && li < langs.length - 1) { li++; retry = true; return; }
        failed = true;
        if (opts.onError) opts.onError({ code: e.error, message: ERR_MSG[e.error] || ('خطأ في التعرف الصوتي: ' + e.error) });
      };
      r.onend = () => {
        if (retry) { retry = false; launch(); return; }
        recog = null;
        if (!failed && finalText.trim() && opts.onFinal) opts.onFinal(finalText.trim());
        if (opts.onEnd) opts.onEnd();
      };
      recog = r;
      try { r.start(); } catch (e) {
        recog = null;
        if (opts.onError) opts.onError({ code: 'start', message: 'تعذّر بدء التسجيل' });
        if (opts.onEnd) opts.onEnd();
      }
    })();
    return true;
  }

  Object.assign(Core, {
    normalizeChars, stripAl, normalizeSearch, cleanName, normalizeDate, parseSpoken,
    isVoiceSupported, startListening, stopListening
  });
})(window);
