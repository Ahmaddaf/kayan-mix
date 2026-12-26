// Kayan Mix — owner sheets for a period and a section: sales (A4 PDF) and the full stock count
(() => {
  const { esc, sar, money, n } = K;
  const LOC = 'ar-SA-u-ca-gregory-nu-latn';
  const dmy = k => K.dayOf(k).toLocaleDateString('en-GB');
  const time = d => new Date(d).toLocaleTimeString(LOC, { hour: 'numeric', minute: '2-digit' });
  const pay = p => (p || '').split('+').filter(Boolean).map(m => K.METHODS[m] || m).join(' + ');
  const sum = (l, k) => l.reduce((a, x) => a + Number(x[k]), 0);
  const round = v => money(Math.round(v * 100) / 100);
  const REPAIR = '__repair', EXP = '__exp';
  const st = { from: null, to: null, chip: 'today', cat: '', view: null };       // shared by both pages while the app is open

  const PRE = { today: 'اليوم', yesterday: 'أمس', week: '7 أيام', month: 'هذا الشهر', last: 'الشهر السابق' };
  const preset = k => {
    const t = K.today(), at = (y, m, d) => K.dayKey(new Date(y, m, d)), Y = t.getFullYear(), M = t.getMonth(), D = t.getDate();
    return { today: [at(Y, M, D), at(Y, M, D)], yesterday: [at(Y, M, D - 1), at(Y, M, D - 1)], week: [at(Y, M, D - 6), at(Y, M, D)],
      month: [at(Y, M, 1), at(Y, M, D)], last: [at(Y, M - 1, 1), at(Y, M, 0)] }[k];
  };
  const next = k => { const d = K.dayOf(k); d.setDate(d.getDate() + 1); return K.dayKey(d); };
  const label = () => st.from === st.to ? `${K.dayOf(st.from).toLocaleDateString(LOC, { weekday: 'long' })} ${dmy(st.from)}` : `من ${dmy(st.from)} إلى ${dmy(st.to)}`;

  // period + section picker; load() runs again on every change
  const controls = (main, title, extra, load) => {
    if (!K.isOwner()) throw new Error('هذه الصفحة لصاحب المحل فقط');
    if (!st.from || st.chip) [st.from, st.to] = preset(st.chip || 'today');
    const cats = [...new Set(K.products.map(p => p.category))].sort((a, b) => a.localeCompare(b, 'ar'));
    if (!extra && [REPAIR, EXP].includes(st.cat)) st.cat = '';
    main.innerHTML = `<div class="head"><h1>${title}</h1></div>
      <div class="card stack" style="margin-bottom:14px"><div class="chips" id="pre">${Object.entries(PRE).map(([k, t]) => `<button class="chip ${st.chip === k ? 'on' : ''}" data-p="${k}">${t}</button>`).join('')}</div>
        <div class="pair"><label class="field"><span>من</span><input type="date" id="fr" value="${st.from}"></label><label class="field"><span>إلى</span><input type="date" id="to" value="${st.to}"></label></div>
        <label class="field"><span>القسم</span><select id="cat"><option value="">كل الأقسام</option>${extra ? `<option value="${REPAIR}" ${st.cat === REPAIR ? 'selected' : ''}>الصيانة</option><option value="${EXP}" ${st.cat === EXP ? 'selected' : ''}>المصروفات اليومية</option>` : ''}
          ${cats.map(c => `<option ${c === st.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
        ${extra || ''}
        <div class="${K.canShare() ? 'pair' : ''}"><button class="btn pri" id="pdf">${K.I.print} تحميل PDF</button>${K.canShare() ? '<button class="btn" id="share">مشاركة PDF</button>' : ''}</div></div>
      <div id="out"><div class="loading">جاري التحميل…</div></div>`;
    const $ = s => main.querySelector(s);
    const run = () => load().catch(e => K.toast(K.errText(e), true));
    $('#pre').addEventListener('click', e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      st.chip = b.dataset.p; [st.from, st.to] = preset(st.chip); $('#fr').value = st.from; $('#to').value = st.to;
      main.querySelectorAll('#pre .chip').forEach(c => c.classList.toggle('on', c === b)); run();
    });
    ['#fr', '#to'].forEach(id => $(id).addEventListener('change', () => {
      if (!$('#fr').value || !$('#to').value) return;
      st.from = $('#fr').value; st.to = $('#to').value; st.chip = '';
      if (st.from > st.to) { if (id === '#fr') st.to = st.from; else st.from = st.to; $('#fr').value = st.from; $('#to').value = st.to; }
      main.querySelectorAll('#pre .chip').forEach(c => c.classList.remove('on')); run();
    }));
    return $;
  };
  const files = ($, make) => {
    $('#pdf').onclick = e => K.busy(e.currentTarget, async () => { K.saveFile(await make()); K.toast('نزل ملف PDF'); });
    if ($('#share')) $('#share').onclick = e => K.busy(e.currentTarget, async () => K.shareFile(await make()));
  };
  const name = (kind, cat) => `kayan-mix-${kind}-${st.from}${st.to !== st.from ? `_${st.to}` : ''}${cat ? '-section' : ''}.pdf`;
  const secName = () => st.cat === REPAIR ? 'الصيانة' : st.cat === EXP ? 'المصروفات اليومية' : st.cat || 'كل الأقسام';

  // ───────── sales sheet
  K.views.sheets = async (main, arg, alive) => {
    let d = null, seq = 0;
    const isDay = () => st.from === st.to, grouped = () => (st.view || (isDay() ? 'lines' : 'items')) === 'items';
    const pick = () => {
      const lines = d.lines.filter(x => !st.cat || (st.cat === REPAIR ? x.job : x.cat === st.cat)), jobs = !st.cat || st.cat === REPAIR ? d.jobs : [];
      const t = { sales: sum(lines, 'total'), cost: sum(lines, 'cost'), fee: sum(lines, 'fee') + sum(jobs, 'fee'), labor: sum(jobs, 'labor'), qty: sum(lines, 'qty') };
      t.profit = t.sales + t.labor - t.cost - t.fee;
      const exps = !st.cat || st.cat === EXP ? d.exps : []; t.exp = sum(exps, 'amount');
      const items = Object.values(lines.reduce((o, x) => {
        const k = x.pid || x.name, i = o[k] = o[k] || { name: x.name, cat: x.cat, qty: 0, total: 0, cost: 0, fee: 0 };
        i.qty += x.qty; ['total', 'cost', 'fee'].forEach(f => { i[f] += Number(x[f]); }); return o;
      }, {})).map(i => ({ ...i, profit: i.total - i.cost - i.fee })).sort((a, b) => b.total - a.total);
      return { lines, jobs, t, items, exps };
    };
    const draw = () => {
      const { lines, jobs, t, items, exps } = pick(), only = st.cat === EXP, box = main.querySelector('#out');
      const kv = (a, b, c = '') => `<div class="total-box ${c}"><span>${a}</span><span>${b}</span></div>`;
      box.innerHTML = `<div class="split"><div class="card"><h2>${esc(label())}<br><small class="muted">${esc(secName())}</small></h2>
          ${only ? kv('المصروفات اليومية', sar(t.exp), 'big') : `${kv('المبيعات', sar(t.sales))}${jobs.length || !st.cat ? kv('مصنعية الصيانة', sar(t.labor)) : ''}${kv('التكلفة', K.minus(t.cost))}${t.fee ? kv('عمولة تابي وتمارا', K.minus(t.fee)) : ''}
          ${kv('الربح', `<span style="color:${t.profit >= 0 ? 'var(--green)' : 'var(--red)'}">${sar(t.profit)}</span>`, 'big')}${!st.cat ? kv('المصروفات اليومية <small class="muted">لوحدها، غير مخصومة من الربح</small>', sar(t.exp)) : ''}`}</div>
        <div class="stack">${only ? '' : `<div class="card"><h2>${grouped() ? 'المبيعات بالصنف' : 'المبيعات'}</h2>${!lines.length ? '<div class="empty">لا مبيعات</div>' : `<table class="rep fix"><thead><tr><th>الصنف</th><th>العدد</th><th>المبلغ</th><th>الربح</th></tr></thead><tbody>
          ${(grouped() ? items : lines).map(x => `<tr><td>${esc(x.name)}${x.ret ? ' <b>(استرجاع)</b>' : ''}${grouped() ? '' : `<br><small class="muted">${esc(x.no)} · ${isDay() ? time(x.at) : dmy(x.day)}</small>`}</td><td class="num">${x.qty}</td><td class="num">${round(x.total)}</td><td class="num">${round(x.total - x.cost - x.fee)}</td></tr>`).join('')}
          <tr><td><b>المجموع</b></td><td class="num"><b>${money(t.qty)}</b></td><td class="num"><b>${round(t.sales)}</b></td><td class="num"><b>${round(t.sales - t.cost - sum(lines, 'fee'))}</b></td></tr></tbody></table>`}</div>`}
        ${jobs.length ? `<div class="card"><h2>الصيانة</h2><table class="rep fix"><thead><tr><th>الاسكوتر</th><th>المصنعية</th><th>القطع</th></tr></thead><tbody>
          ${jobs.map(j => `<tr><td>${esc(j.device)}<br><small class="muted">${esc(j.problem)}</small></td><td class="num">${round(j.labor)}</td><td class="num">${round(j.parts)}</td></tr>`).join('')}
          <tr><td><b>المجموع</b></td><td class="num"><b>${round(t.labor)}</b></td><td class="num"><b>${round(sum(jobs, 'parts'))}</b></td></tr></tbody></table></div>` : ''}
        ${only || !st.cat ? `<div class="card"><h2>المصروفات اليومية</h2>${!exps.length ? '<div class="empty">لا مصروفات يومية</div>' : `<table class="rep fix"><thead><tr><th>المصروف</th><th>الدفع</th><th>المبلغ</th></tr></thead><tbody>
          ${exps.map(x => `<tr><td>${esc(x.category)}${x.note ? ` — ${esc(x.note)}` : ''}${isDay() ? '' : `<br><small class="muted">${dmy(x.expense_date)}</small>`}</td><td>${pay(x.pay_method)}</td><td class="num">${round(x.amount)}</td></tr>`).join('')}
          <tr><td><b>المجموع</b></td><td></td><td class="num"><b>${round(t.exp)}</b></td></tr></tbody></table>`}</div>` : ''}</div></div>`;
    };
    const load = async () => {
      const my = ++seq, [r, exps] = await Promise.all([K.rpc('sales_sheet', { p_from: st.from, p_to: next(st.to) }),
        K.all(() => K.sb.from('expenses').select('*').eq('kind', 'daily').gte('expense_date', st.from).lte('expense_date', st.to).order('expense_date').order('id'))]);
      if (!alive() || my !== seq) return;
      d = { ...r, exps }; seg(); draw();
    };
    const $ = controls(main, 'تقارير PDF', `<div class="seg" id="vw"><button type="button" data-v="lines">كل فاتورة</button><button type="button" data-v="items">مجمّع بالصنف</button></div>`, load);
    const seg = () => main.querySelectorAll('#vw button').forEach(b => b.classList.toggle('on', (b.dataset.v === 'items') === grouped()));
    $('#vw').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b || !d) return; st.view = b.dataset.v; seg(); draw(); });
    $('#cat').addEventListener('change', () => { st.cat = $('#cat').value; if (d) draw(); });
    files($, async () => {
      if (!d) throw new Error('انتظر التحميل');
      const { lines, jobs, t, items, exps } = pick(), only = st.cat === EXP, day = isDay(), tables = [];
      const when = x => day ? time(x.at) : dmy(x.day).slice(0, 5);
      if (!lines.length && !jobs.length && !exps.length) throw new Error('لا توجد عمليات في هذه الفترة');
      if (lines.length && grouped()) tables.push({ title: 'المبيعات بالصنف',
        cols: [{ t: 'م', w: 8, num: 1 }, { t: 'الصنف', w: 52 }, { t: 'القسم', w: 30 }, { t: 'العدد', w: 13, num: 1 }, { t: 'المبلغ', w: 23, num: 1 }, { t: 'التكلفة', w: 23, num: 1 }, { t: 'العمولة', w: 18, num: 1 }, { t: 'الربح', w: 21, num: 1 }],
        rows: [...items.map((x, i) => ({ c: [i + 1, x.name, x.cat, x.qty, round(x.total), round(x.cost), round(x.fee), round(x.profit)] })),
          { kind: 'total', c: ['', 'المجموع', '', money(t.qty), round(t.sales), round(t.cost), round(sum(lines, 'fee')), round(t.sales - t.cost - sum(lines, 'fee'))] }] });
      else if (lines.length) tables.push({ title: 'المبيعات',
        cols: [{ t: 'م', w: 8, num: 1 }, { t: day ? 'الوقت' : 'التاريخ', w: day ? 18 : 15 }, { t: 'الفاتورة', w: 18, num: 1 }, { t: 'الصنف', w: day ? 47 : 50 }, { t: 'العدد', w: 11, num: 1 }, { t: 'السعر', w: 18, num: 1 }, { t: 'المبلغ', w: 19, num: 1 }, { t: 'التكلفة', w: 19, num: 1 }, { t: 'الربح', w: 17, num: 1 }, { t: 'الدفع', w: 16 }],
        rows: [...lines.map((x, i) => ({ c: [i + 1, when(x), x.no, x.name + (x.ret ? ` (استرجاع: ${x.ret})` : x.job ? ' (صيانة)' : ''), x.qty, round(x.price), round(x.total), round(x.cost), round(x.total - x.cost - x.fee), pay(x.pay)] })),
          { kind: 'total', c: ['', '', '', 'المجموع', money(t.qty), '', round(t.sales), round(t.cost), round(t.sales - t.cost - sum(lines, 'fee')), ''] }] });
      if (jobs.length) tables.push({ title: 'الصيانة',
        cols: [{ t: 'م', w: 8, num: 1 }, { t: day ? 'الوقت' : 'التاريخ', w: 21 }, { t: 'الرقم', w: 19, num: 1 }, { t: 'الاسكوتر', w: 38 }, { t: 'العطل', w: 46 }, { t: 'المصنعية', w: 20, num: 1 }, { t: 'قطع الغيار', w: 20, num: 1 }, { t: 'الدفع', w: 18 }],
        rows: [...jobs.map((j, i) => ({ c: [i + 1, when(j), j.no, j.device, j.problem, round(j.labor), round(j.parts), pay(j.pay)] })),
          { kind: 'total', c: ['', '', '', 'المجموع', '', round(t.labor), round(sum(jobs, 'parts')), ''] }] });
      if (exps.length) tables.push({ title: 'المصروفات اليومية',
        cols: [{ t: 'م', w: 8, num: 1 }, { t: 'التاريخ', w: 24, num: 1 }, { t: 'الرقم', w: 22, num: 1 }, { t: 'النوع', w: 40 }, { t: 'الملاحظة', w: 52 }, { t: 'الدفع', w: 20 }, { t: 'المبلغ', w: 24, num: 1 }],
        rows: [...exps.map((x, i) => ({ c: [i + 1, dmy(x.expense_date), x.no, x.category, x.note || '', pay(x.pay_method), round(x.amount)] })), { kind: 'total', c: ['', '', '', 'المجموع', '', '', round(t.exp)] }] });
      if (only) return K.pdf({ file: name('expenses', ''), title: 'المصروفات اليومية', sub: label(), boxes: [['المجموع', sar$(t.exp), true]], tables });
      return K.pdf({ file: name('sales', st.cat), title: st.cat ? 'تقرير المبيعات' : 'تقرير المبيعات والمصروفات اليومية', sub: `${label()} — ${secName()}`,
        boxes: [['المبيعات', sar$(t.sales)], ['مصنعية الصيانة', sar$(t.labor)], ['التكلفة', sar$(t.cost)], ['عمولة تابي وتمارا', sar$(t.fee)], ['الربح', sar$(t.profit), true], ...(st.cat ? [] : [['المصروفات اليومية', sar$(t.exp)]])], tables });
    });
    await load();
  };
  const sar$ = v => `${round(v)} ر.س`;

  // ───────── stock count
  K.views.stock = async (main, arg, alive) => {
    let d = null, seq = 0;
    const rows = () => d.filter(x => !st.cat || x.cat === st.cat), val = x => Math.max(0, x.last) * Number(x.cost);
    const totals = l => ({ ...Object.fromEntries(['first', 'inn', 'sold', 'repair', 'adj', 'last', 'sales', 'profit'].map(k => [k, sum(l, k)])), value: l.reduce((a, x) => a + val(x), 0), price: l.reduce((a, x) => a + Math.max(0, x.last) * Number(x.price), 0) });
    const groups = l => [...l.reduce((m, x) => m.set(x.cat, [...(m.get(x.cat) || []), x]), new Map())];
    const draw = () => {
      const l = rows(), t = totals(l), kv = (a, b, c = '') => `<div class="total-box ${c}"><span>${a}</span><span>${b}</span></div>`;
      const moves = x => [['أول المدة', x.first, 1], ['وارد', x.inn], ['بيع', x.sold], ['صيانة', x.repair], ['تعديل', x.adj]].filter(m => m[1] || m[2]).map(([k, v]) => `${k} <span class="num">${money(v)}</span>`).join(' · ');
      main.querySelector('#out').innerHTML = `<div class="split"><div class="card"><h2>${esc(label())}<br><small class="muted">${esc(st.cat || 'كل الأقسام')} · <span class="num">${l.length}</span> صنف</small></h2>
          ${kv('أول المدة', `<b class="num">${money(t.first)}</b> قطعة`)}${kv('وارد', `<b class="num">${money(t.inn)}</b>`)}${kv('بيع', `<b class="num">${money(t.sold)}</b>`)}${kv('استُخدم في الصيانة', `<b class="num">${money(t.repair)}</b>`)}${t.adj ? kv('تعديل يدوي', `<b class="num">${money(t.adj)}</b>`) : ''}
          ${kv('الموجود آخر المدة', `<b class="num">${money(t.last)}</b> قطعة`, 'big')}
          ${kv('قيمته بالتكلفة', sar(t.value))}${kv('قيمته بسعر البيع', sar(t.price))}${kv('مبيعات الفترة', sar(t.sales))}${kv('ربح الفترة', sar(t.profit))}</div>
        <div class="stack">${groups(l).map(([c, g]) => `<div class="card"><div class="between"><h2 style="margin:0">${esc(c)}</h2><span class="muted small">${sar(totals(g).value)}</span></div>
          <div class="list">${g.map(x => `<a class="item" href="#product/${x.id}"><div class="grow"><div class="t">${esc(x.name)}</div><div class="s">${moves(x)}</div></div>
            <div style="text-align:end"><div class="amt"><span class="num" style="${x.last < 0 ? 'color:var(--red)' : ''}">${money(x.last)}</span></div><div class="small muted">${sar(val(x))}</div></div></a>`).join('')}</div></div>`).join('') || '<div class="card"><div class="empty">لا أصناف</div></div>'}</div></div>`;
    };
    const load = async () => {
      const my = ++seq, r = await K.rpc('stock_sheet', { p_from: st.from, p_to: next(st.to) });
      if (!alive() || my !== seq) return;
      d = r; draw();
    };
    const $ = controls(main, 'الجرد', '', load);
    $('#cat').addEventListener('change', () => { st.cat = $('#cat').value; if (d) draw(); });
    files($, async () => {
      if (!d) throw new Error('انتظر التحميل');
      const l = rows(), t = totals(l); let i = 0;
      if (!l.length) throw new Error('لا أصناف في هذا القسم');
      const nz = v => Number(v) ? round(v) : '–';
      const line = (head, x, kind) => ({ kind, c: [kind ? '' : ++i, head, money(x.first), nz(x.inn), nz(x.sold), nz(x.repair), nz(x.adj), money(x.last),
        ...(kind ? ['', round(x.value), ''] : [round(x.cost), round(val(x)), round(x.price)]), nz(x.sales), nz(x.profit), ''] });
      return K.pdf({ file: name('stock', st.cat), landscape: true, title: 'جرد المخزون', sub: `${label()} — ${st.cat || 'كل الأقسام'}`,
        boxes: [['عدد الأصناف', money(l.length)], ['القطع أول المدة', money(t.first)], ['وارد', money(t.inn)], ['خارج (بيع وصيانة)', money(t.sold + t.repair)], ['القطع آخر المدة', money(t.last), true], ['القيمة بالتكلفة', sar$(t.value), true], ['القيمة بسعر البيع', sar$(t.price)], ['ربح الفترة', sar$(t.profit)]],
        tables: [{ grid: true, cols: [{ t: 'م', w: 9, num: 1 }, { t: 'الصنف', w: 57 }, { t: 'أول المدة', w: 15, num: 1 }, { t: 'وارد', w: 13, num: 1 }, { t: 'بيع', w: 13, num: 1 }, { t: 'صيانة', w: 14, num: 1 }, { t: 'تعديل', w: 14, num: 1 }, { t: 'آخر المدة', w: 15, num: 1, bold: 1 },
          { t: 'التكلفة', w: 18, num: 1 }, { t: 'قيمة المخزون', w: 23, num: 1 }, { t: 'سعر البيع', w: 18, num: 1 }, { t: 'مبيعات الفترة', w: 21, num: 1 }, { t: 'ربح الفترة', w: 19, num: 1 }, { t: 'العدد الفعلي', w: 20, num: 1 }],
          rows: [...groups(l).flatMap(([c, g]) => [...(st.cat ? [] : [{ ...line(`${c} (${g.length})`, totals(g), 'total'), lead: true }]), ...g.map(x => line(x.name, x))]), line('المجموع الكلي', t, 'total')] }] });
    });
    await load();
  };
})();
