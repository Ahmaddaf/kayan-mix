// Kayan Mix — core: helpers, data, auth, shell, router
window.K = (() => {
  const C = window.KAYAN_CONFIG || {};
  const K = { views: {}, me: null, settings: {}, products: [], costs: {}, profiles: {}, cache: {} };
  const configured = C.url && !C.url.includes('SUPABASE_URL');
  const sb = configured ? window.supabase.createClient(C.url, C.key, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'kayan-auth' }
  }) : null;
  K.sb = sb;

  // ───────── helpers
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  K.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
  K.digits = s => String(s ?? '')
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/٫/g, '.').replace(/[,،\s]/g, '');
  K.n = v => { const x = parseFloat(K.digits(v)); return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0; };
  K.money = n => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  K.sar = n => `<span class="num">${K.money(n)}</span> <small>ر.س</small>`;
  K.minus = n => `${Number(n) < 0 ? '+' : '−'} ${K.sar(Math.abs(n || 0))}`;    // a deduction; returns can turn it round
  K.sarT = n => `${K.money(n)} ر.س`;
  const LOC = 'ar-SA-u-ca-gregory-nu-latn';
  // the shop's day runs from 9 in the morning to 2 at night, so the date changes at 5 in the morning (same hour in sql/011)
  K.DAY_HOUR = 5;
  K.today = () => { const d = new Date(Date.now() - K.DAY_HOUR * 3600000); d.setHours(0, 0, 0, 0); return d; };
  K.dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  K.dayStart = (d, plus = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus, K.DAY_HOUR);   // the moment that day begins
  // the shop's day runs from 9 in the morning to 2 at night, so the date changes at 5 in the morning (same hour in sql/011)
  K.DAY_HOUR = 5;
  K.today = () => { const d = new Date(Date.now() - K.DAY_HOUR * 3600000); d.setHours(0, 0, 0, 0); return d; };
  K.dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  K.dayStart = (d, plus = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus, K.DAY_HOUR);   // the moment that day begins
  K.dayOf = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
  K.date = d => d ? new Date(d).toLocaleDateString(LOC, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  K.dt = d => d ? new Date(d).toLocaleString(LOC, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  K.uid = () => (crypto.randomUUID ? crypto.randomUUID() :
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  K.isOwner = () => K.me?.role === 'owner';
  K.who = id => K.profiles[id]?.full_name || '';
  K.val = (root, sel) => (root.querySelector(sel)?.value || '').trim();

  K.METHODS = { cash: 'كاش', card: 'بطاقة', tabby: 'تابي', tamara: 'تمارا', transfer: 'تحويل', tradein: 'استبدال', installment: 'أقساط', credit: 'آجل' };
  // Tabby/Tamara commission: the shop's share is what is left after it
  K.feeRate = m => m === 'tabby' ? Number(K.settings.tabby_rate ?? 10) : m === 'tamara' ? Number(K.settings.tamara_rate ?? 10) : 0;
  K.fee = (m, a) => Math.round(a * K.feeRate(m)) / 100;
  // under-cost check while an invoice is being written: paint(list) gets the lines that would sell under cost
  K.costWatch = (sale, paint) => {
    let seq = 0, timer = 0, last = '';
    return () => {
      const p = sale(), key = JSON.stringify(p);
      if (key === last) return;
      last = key; clearTimeout(timer); const my = ++seq;
      if (!p.items.length) { paint([]); return; }
      timer = setTimeout(async () => {
        try { const r = await K.rpc('cost_check', { p }); if (my === seq) paint(r); }
        catch { if (my === seq) last = ''; }                // no connection: the database refuses it on saving anyway
      }, 250);
    };
  };
  K.feeNote = pays => {
    const list = pays.filter(p => p.amount > 0 && K.feeRate(p.method) > 0);
    if (!list.length) return '';
    const all = pays.reduce((a, p) => a + p.amount, 0), fee = list.reduce((a, p) => a + K.fee(p.method, p.amount), 0);
    return `<div class="feebox">${list.map(p => `<div class="between"><span>عمولة ${K.METHODS[p.method]} <span class="num">${K.feeRate(p.method)}%</span></span><span>− ${K.sar(K.fee(p.method, p.amount))}</span></div>`).join('')}
      <div class="between"><b>الصافي للمحل</b><b>${K.sar(all - fee)}</b></div></div>`;
  };
  K.JOB = {
    received: ['تم الاستلام', 'gray'], checking: ['تحت الفحص', 'blue'], waiting_approval: ['بانتظار موافقة العميل', 'amber'],
    waiting_parts: ['بانتظار قطع', 'amber'], repairing: ['جاري الإصلاح', 'blue'], ready: ['جاهز للتسليم', 'green'],
    delivered: ['تم التسليم', 'done'], unrepairable: ['غير قابل للإصلاح', 'red'], cancelled: ['ملغى', 'red']
  };
  K.jobBadge = s => `<span class="badge b-${(K.JOB[s] || ['', 'gray'])[1]}">${K.esc((K.JOB[s] || [s])[0])}</span>`;
  K.CATEGORIES = ['سكوترات كهربائية', 'دبابات كهربائية', 'سيارات أطفال كهربائية', 'ألعاب أطفال', 'بطاريات', 'شواحن',
    'محركات', 'كنترولرات', 'شاشات وعدادات', 'إطارات وتيوبات', 'فرامل', 'قطع غيار', 'إكسسوارات', 'أخرى'];
  K.KIND = { sale: ['بيع', 'ب'], return: ['استرجاع', 'ر'], installment: ['قسط', 'ق'], purchase: ['شراء', 'ش'], tradein: ['استبدال', 'س'], job: ['صيانة', 'ص'], expense: ['مصروف', 'م'] };

  const P = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"';
  K.I = {
    home: `<svg ${P}><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>`,
    sale: `<svg ${P}><path d="M6 6h15l-1.5 9h-12z"/><path d="M6 6L5 3H2"/><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/></svg>`,
    jobs: `<svg ${P}><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>`,
    tradein: `<svg ${P}><path d="M4 8h13l-3-3"/><path d="M20 16H7l3 3"/></svg>`,
    purchase: `<svg ${P}><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>`,
    products: `<svg ${P}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
    log: `<svg ${P}><path d="M4 6h16M4 12h16M4 18h10"/></svg>`,
    sheets: `<svg ${P}><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/></svg>`,
    stock: `<svg ${P}><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.5h6V4M9 11l1.5 1.5L13 10M9 17h6"/></svg>`,
    items: `<svg ${P}><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>`,
    reports: `<svg ${P}><path d="M4 20V4M4 20h16M8 16v-4M13 16V8M18 16v-6"/></svg>`,
    expenses: `<svg ${P}><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/></svg>`,
    close: `<svg ${P}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>`,
    installments: `<svg ${P}><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4M9 15l2 2 4-4"/></svg>`,
    settings: `<svg ${P}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`,
    more: `<svg ${P}><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>`,
    search: `<svg ${P}><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>`,
    plus: `<svg ${P}><path d="M12 5v14M5 12h14"/></svg>`,
    print: `<svg ${P}><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/></svg>`,
    wa: `<svg ${P}><path d="M20 12a8 8 0 0 1-11.8 7L4 20l1.1-4.1A8 8 0 1 1 20 12z"/></svg>`,
    back: `<svg ${P}><path d="M9 6l6 6-6 6"/></svg>`
  };

  // ───────── data access
  const errText = e => {
    const m = e?.message || String(e);
    if (/Failed to fetch|NetworkError|network/i.test(m)) return 'تعذر الاتصال بالإنترنت — حاول مرة أخرى';
    if (/multiple \(or no\) rows/i.test(m)) return 'العملية غير موجودة';
    if (/JWT|token/i.test(m)) return 'انتهت الجلسة — سجّل الدخول من جديد';
    return m;
  };
  K.errText = errText;
  K.rpc = async (fn, args) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(errText(error));
    return data;
  };
  K.q = async query => {
    const { data, error } = await query;
    if (error) throw new Error(errText(error));
    return data;
  };
  K.all = async make => {           // page through more than 1000 rows
    const out = []; const step = 1000;
    for (let from = 0; ; from += step) {
      const rows = await K.q(make().range(from, from + step - 1));
      out.push(...rows);
      if (rows.length < step) return out;
    }
  };
  K.loadProducts = async () => {
    K.products = await K.all(() => sb.from('products').select('*').order('name'));
    if (K.isOwner()) {
      const costs = await K.all(() => sb.from('product_costs').select('product_id,cost'));
      K.costs = Object.fromEntries(costs.map(c => [c.product_id, Number(c.cost)]));
    }
  };
  K.product = id => K.products.find(p => p.id === Number(id));
  K.loadProfiles = async () => {
    const rows = await K.q(sb.from('profiles').select('id,username,full_name,role,active').order('created_at'));
    K.profiles = Object.fromEntries(rows.map(r => [r.id, r]));
  };

  // ───────── UI primitives
  K.toast = (msg, err) => {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const t = document.createElement('div');
    t.className = 'toast' + (err ? ' err' : '');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), err ? 5200 : 2600);
  };
  K.modal = html => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `<div class="card" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    wrap.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    const first = wrap.querySelector('input,textarea,select');
    if (first) setTimeout(() => first.focus(), 30);
    return { el: wrap, close };
  };
  K.ask = (msg, { ok = 'تأكيد', danger = false, input = null } = {}) => new Promise(res => {
    const m = K.modal(`<h2>${K.esc(msg)}</h2>
      ${input ? `<label class="field"><span>${K.esc(input)}</span><input id="askIn"></label>` : ''}
      <div class="row end" style="margin-top:16px"><button class="btn" data-x>إلغاء</button>
      <button class="btn ${danger ? 'danger' : 'pri'}" data-ok>${K.esc(ok)}</button></div>`);
    m.el.querySelector('[data-x]').onclick = () => { m.close(); res(input ? null : false); };
    m.el.querySelector('[data-ok]').onclick = () => { const v = input ? m.el.querySelector('#askIn').value.trim() : true; m.close(); res(v); };
  });
  K.busy = async (btn, fn) => {
    if (btn.disabled) return;
    const txt = btn.innerHTML; btn.disabled = true; btn.innerHTML = 'لحظة…';
    try { return await fn(); }
    catch (e) { K.toast(errText(e), true); }
    finally { btn.disabled = false; btn.innerHTML = txt; }
  };
  K.seg = (root, sel, onChange) => {          // segmented single-choice buttons
    const box = root.querySelector(sel);
    box.addEventListener('click', e => {
      const b = e.target.closest('button[data-v]'); if (!b) return;
      box.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      onChange && onChange(b.dataset.v);
    });
    return () => box.querySelector('button.on')?.dataset.v;
  };
  K.stockTag = p => {
    const cls = p.qty < 0 ? 'neg' : (p.qty <= (p.min_qty || 0) && p.min_qty > 0) || p.qty === 0 ? 'low' : '';
    return `<span class="stock ${cls}">متوفر <span class="num">${p.qty}</span></span>`;
  };

  // product search box: filters cached products by name / barcode / serial
  K.productSearch = (input, results, onPick, opts = {}) => {
    const show = () => {
      const q = K.digits(input.value).toLowerCase() || input.value.trim().toLowerCase();
      const raw = input.value.trim().toLowerCase();
      if (!raw) { results.innerHTML = ''; results.classList.add('hide'); return; }
      const list = K.products.filter(p => p.active && (!opts.filter || opts.filter(p)) && (
        p.name.toLowerCase().includes(raw) || (p.barcode || '').toLowerCase() === q ||
        (p.barcode || '').toLowerCase().includes(q) || (p.serial_no || '').toLowerCase().includes(raw) ||
        p.category.toLowerCase().includes(raw))).slice(0, 30);
      results.classList.remove('hide');
      results.innerHTML = (list.map(p => `<button type="button" class="item" data-id="${p.id}">
          <div class="grow"><div class="t">${K.esc(p.name)} ${p.condition === 'used' ? '<span class="badge b-gold">مستعمل</span>' : ''}</div>
          <div class="s">${K.esc(p.category)}${p.barcode ? ' · ' + K.esc(p.barcode) : ''}</div></div>
          <div style="text-align:end"><div class="amt">${K.sar(p.price)}</div>${K.stockTag(p)}</div></button>`).join('')
        || `<div class="empty">لا يوجد منتج بهذا الاسم${opts.allowNew ? ' — أضفه كمنتج جديد' : ''}</div>`);
    };
    input.addEventListener('input', show);
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const code = K.digits(input.value).toLowerCase();
      const hit = K.products.find(p => p.active && p.barcode && p.barcode.toLowerCase() === code) ||
        (results.querySelectorAll('[data-id]').length === 1 ? K.product(results.querySelector('[data-id]').dataset.id) : null);
      if (hit) { onPick(hit); input.value = ''; show(); }
    });
    results.addEventListener('click', e => {
      const b = e.target.closest('[data-id]'); if (!b) return;
      onPick(K.product(b.dataset.id)); input.value = ''; show(); input.focus();
    });
    show();
  };

  // ───────── photos: compress in the browser, upload to the private bucket
  const compress = async file => {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
    const max = 1280, s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.72));
  };
  K.photoPicker = box => {
    const items = [];
    const draw = () => {
      box.innerHTML = items.map((it, i) => `<div class="ph"><img src="${it.url}" alt="">
        ${it.path ? `<button type="button" data-rm="${i}" aria-label="حذف">×</button>` : ''}</div>`).join('') +
        `<label class="add">+ صورة<input type="file" accept="image/*" capture="environment" multiple></label>`;
      box.querySelector('input').addEventListener('change', async e => {
        for (const f of [...e.target.files].slice(0, 8)) {
          const it = { url: URL.createObjectURL(f), path: null }; items.push(it); draw();
          try {
            const blob = await compress(f);
            const d = new Date();
            const path = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${K.uid()}.jpg`;
            const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
            if (error) throw error;
            it.path = path;
          } catch (err) { items.splice(items.indexOf(it), 1); K.toast('تعذر رفع الصورة: ' + errText(err), true); }
          draw();
        }
      });
    };
    box.addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { items.splice(+b.dataset.rm, 1); draw(); } });
    draw();
    return { paths: () => items.filter(i => i.path).map(i => i.path), pending: () => items.some(i => !i.path) };
  };
  K.showPhotos = async (box, paths) => {
    if (!paths?.length) { box.innerHTML = '<span class="muted small">لا توجد صور</span>'; return; }
    const { data } = await sb.storage.from('photos').createSignedUrls(paths, 3600);
    box.innerHTML = (data || []).filter(d => d.signedUrl).map(d =>
      `<a class="ph" href="${K.esc(d.signedUrl)}" target="_blank" rel="noopener"><img src="${K.esc(d.signedUrl)}" alt="" loading="lazy"></a>`).join('');
  };

  // ───────── print & WhatsApp
  K.print = (html, a4) => {                    // the page is the 80mm roll unless A4 is asked for
    document.getElementById('pageA4')?.remove();
    if (a4) document.head.insertAdjacentHTML('beforeend', '<style id="pageA4">@media print{@page{size:A4;margin:10mm}}</style>');
    document.getElementById('print').innerHTML = html; setTimeout(() => window.print(), 60); };
  // shop warranty, fixed on every printed invoice that holds something from these sections (wording set by the owner)
  const WARRANTY = [[/دباب|سكوتر/, 'ضمان معتمد من المحل يومين فقط على البطارية والمحرك', false],
    [/بطاري/, 'الضمان يومين فقط على البطارية', true]];
  K.warranty = async items => {
    const ids = [...new Set(items.map(i => i.product_id).filter(Boolean))];
    const cats = ids.length ? (await K.q(K.sb.from('products').select('category').in('id', ids))).map(p => p.category) : [];
    const list = WARRANTY.filter(([re]) => cats.some(c => re.test(c)));
    const sign = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#000" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 3 22 20.5H2z"/><path d="M12 9.5v5M12 17.6v.1"/></svg> ';
    return { html: list.map(([, t, warn]) => `<div class="warranty">${warn ? sign : ''}${t}</div>`).join(''),
      text: list.map(([, t, warn]) => `\n${warn ? '⚠️ ' : ''}${t}`).join('') };
  };
  K.receiptHead = () => {
    const s = K.settings || {};
    return `<div class="c"><img src="logo.jpg" alt=""><b>${K.esc(s.shop_name || 'كيان مكس')}</b>
      ${s.address ? `<div>${K.esc(s.address)}</div>` : ''}${s.phone ? `<div class="num">${K.esc(s.phone)}</div>` : ''}
      ${s.vat_number ? `<div>الرقم الضريبي: <span class="num">${K.esc(s.vat_number)}</span></div>` : ''}</div>`;
  };
  K.waLink = (phone, text) => {
    let d = K.digits(phone).replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    else if (d.startsWith('05')) d = '966' + d.slice(1);
    else if (d.length === 9 && d.startsWith('5')) d = '966' + d;
    return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
  };

  // ───────── auth & shell
  const root = () => document.getElementById('root');
  const loginView = (msg = '') => {
    root().innerHTML = `<div class="login"><form class="card stack" id="lf" autocomplete="on">
      <img src="logo.jpg" alt="كيان مكس">
      <h1 style="text-align:center">تسجيل الدخول</h1>
      ${msg ? `<div class="badge b-red" style="display:flex">${K.esc(msg)}</div>` : ''}
      <label class="field"><span>اسم الدخول</span><input id="lu" autocomplete="username" autocapitalize="none" dir="ltr" required></label>
      <label class="field"><span>كلمة المرور</span><input id="lp" type="password" autocomplete="current-password" dir="ltr" required></label>
      <button class="btn pri big" id="lb">دخول</button></form></div>`;
    document.getElementById('lf').addEventListener('submit', async e => {
      e.preventDefault();
      const btn = document.getElementById('lb');
      await K.busy(btn, async () => {
        const u = K.val(root(), '#lu').toLowerCase().replace(/\s/g, '');
        const { error } = await sb.auth.signInWithPassword({ email: `${u}@${C.emailDomain}`, password: document.getElementById('lp').value });
        if (error) throw new Error(/Invalid login/i.test(error.message) ? 'اسم الدخول أو كلمة المرور غير صحيحة' : error.message);
        await boot();
      });
    });
  };

  const NAV_ALL = [['home', 'الرئيسية'], ['close', 'تقفيل اليوم'], ['reports', 'تقرير الأرباح'], ['sheets', 'تقارير PDF'], ['stock', 'الجرد'], ['items', 'تحليل الأصناف'], ['sale', 'بيع'], ['installments', 'الأقساط'], ['jobs', 'الصيانة'], ['tradein', 'استبدال ومستعمل'],
    ['purchase', 'المشتريات'], ['expenses', 'المصروفات'], ['products', 'المنتجات والمخزون'], ['log', 'سجل العمليات'], ['settings', 'الإعدادات']];
  const nav = () => NAV_ALL.filter(([k]) => !['reports', 'items', 'sheets', 'stock'].includes(k) || K.isOwner());
  const TABS = [['home', 'الرئيسية'], ['jobs', 'الصيانة'], ['sale', 'بيع'], ['tradein', 'استبدال'], ['more', 'المزيد']];

  const shell = () => {
    root().innerHTML = `<div class="app">
      <aside class="rail"><div class="brand"><img src="icon-192.png" alt=""><b>كيان مكس<br><span class="muted small">الإدارة</span></b></div>
        <nav class="nav">${nav().map(([k, t]) => `<a href="#${k}" data-nav="${k}">${K.I[k]}<span>${t}</span></a>`).join('')}</nav>
        <div class="me">${K.esc(K.me.full_name)}<br><span class="muted small">${K.isOwner() ? 'صاحب المحل' : 'عامل'}</span></div></aside>
      <div><header class="top"><img src="icon-192.png" alt=""><b>كيان مكس</b><span class="sp"></span>
          <span class="muted small">${K.esc(K.me.full_name)}</span></header>
        <div id="net" class="offline hide">لا يوجد اتصال بالإنترنت — العمليات لن تُحفظ حتى يعود الاتصال</div>
        <button id="upd" class="upd hide">نزل تحديث جديد للبرنامج — اضغط هنا</button>
        <a id="due" class="due hide" href="#installments"></a>
        <main id="main"></main></div>
      <nav class="tabbar">${TABS.map(([k, t]) => `<a href="#${k}" data-nav="${k}" class="${k === 'sale' ? 'sell' : ''}">
        ${k === 'sale' ? `<span class="ic">${K.I.sale}</span>` : K.I[k]}<span>${t}</span></a>`).join('')}</nav></div>`;
    const net = () => document.getElementById('net')?.classList.toggle('hide', navigator.onLine);
    window.addEventListener('online', net); window.addEventListener('offline', net); net();
    const upd = document.getElementById('upd');
    upd.onclick = async () => { if (!busyForm() || await K.ask('في بيانات مكتوبة ما اتحفظت وبتضيع. تحديث؟', { ok: 'تحديث' })) goNew(true); };
    upd.classList.toggle('hide', !newVer);
  };

  // ───────── new version: pages left open (or restored by the phone) move to it by themselves
  const VER = Number((document.currentScript?.src.match(/v=(\d+)/) || [])[1] || 0);
  let newVer = 0, lastCheck = 0;
  const busyForm = () => (K.cart?.items?.length || 0) > 0 || !!K.unsaved?.();
  const goNew = force => {
    if (!newVer || (!force && busyForm())) return false;
    try {                                    // once per version, so a slow server can't cause a reload loop
      if (!force && sessionStorage.getItem('kver') === String(newVer)) return false;
      sessionStorage.setItem('kver', String(newVer));
    } catch { if (!force) return false; }
    location.replace(`${location.pathname}?v=${newVer}${location.hash}`);
    return true;
  };
  const checkNew = async () => {
    if (!VER || Date.now() - lastCheck < 60000) return;
    lastCheck = Date.now();
    try {
      const html = await (await fetch(`index.html?t=${Date.now()}`, { cache: 'no-store' })).text();
      const v = Number((html.match(/core\.js\?v=(\d+)/) || [])[1] || 0);
      if (v > VER) { newVer = v; document.getElementById('upd')?.classList.remove('hide'); }
    } catch { /* offline: try again later */ }
  };

  let renderSeq = 0;
  K.render = async () => {
    const main = document.getElementById('main'); if (!main) return;
    if (goNew()) return;
    checkNew(); K.checkDue();
    const [name, arg] = (location.hash.slice(1) || 'home').split('/');
    const view = K.views[name] || K.views.home;
    const base = { job: 'jobs', 'job-new': 'jobs', sale: 'sale', receipt: 'log', return: 'log', plan: 'installments', purchase: 'purchase', tradein: 'tradein',
      product: 'products', expense: 'expenses', more: 'more' }[name] || name;
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === base ||
      (a.dataset.nav === 'more' && ['close', 'reports', 'items', 'sheets', 'stock', 'installments', 'purchase', 'expenses', 'products', 'log', 'settings', 'more'].includes(base))));
    const seq = ++renderSeq;
    clearInterval(K.timer);
    main.innerHTML = '<div class="loading">جاري التحميل…</div>';
    try {
      await view(main, arg, () => seq === renderSeq);
    } catch (e) {
      if (seq !== renderSeq) return;
      main.innerHTML = `<div class="card"><h2>تعذر فتح الصفحة</h2><p class="muted">${K.esc(errText(e))}</p>
        <button class="btn pri" id="retry">إعادة المحاولة</button></div>`;
      document.getElementById('retry').onclick = K.render;
    }
    window.scrollTo(0, 0);
  };
  K.goneTo = h => { history.replaceState(null, '', h); return K.render(); };   // after a delete: the deleted page leaves the history
  K.go = h => { if (location.hash === h) K.render(); else location.hash = h; };

  K.views.more = async main => {
    main.innerHTML = `<h1>المزيد</h1><div class="card list" style="margin-top:12px">
      ${nav().filter(([k]) => !['home', 'sale', 'jobs', 'tradein'].includes(k)).map(([k, t]) =>
        `<a class="item" href="#${k}"><span class="ico sale">${K.I[k]}</span><div class="grow t">${t}</div></a>`).join('')}
      <button class="item" id="out"><div class="grow t" style="color:var(--red)">تسجيل الخروج</div></button></div>`;
    main.querySelector('#out').onclick = K.signOut;
  };

  K.signOut = async () => { await sb.auth.signOut(); K.me = null; loginView(); };

  const boot = async () => {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return loginView();
    const me = await K.q(sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle()).catch(() => null);
    if (!me || !me.active) { await sb.auth.signOut(); return loginView('هذا الحساب غير مفعل — راجع صاحب المحل'); }
    K.me = me;
    const [settings] = await Promise.all([
      K.q(sb.from('settings').select('*').eq('id', 1).maybeSingle()), K.loadProducts(), K.loadProfiles()]);
    K.settings = settings || {};
    shell(); K.paintDue();
    K.checkDue(true);
    K.render();
  };

  K.start = async () => {
    if (!configured) {
      root().innerHTML = `<div class="login"><div class="card"><img src="logo.jpg" alt=""><h2>لم يتم ربط قاعدة البيانات بعد</h2>
        <p class="muted">أكمل إعداد ملف config.js.</p></div></div>`;
      return;
    }
    window.addEventListener('hashchange', () => K.me && K.render());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkNew(); });
    setInterval(() => { if (!document.hidden) checkNew(); }, 600000);
    await Promise.race([checkNew(), new Promise(r => setTimeout(r, 2500))]);
    if (goNew()) return;
    sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && K.me) { K.me = null; loginView(); } });
    try { await boot(); } catch (e) { loginView(errText(e)); }
  };
  return K;
})();
