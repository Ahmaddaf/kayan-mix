// Kayan Mix — owner profit report: day, week, month, quarter, year, cumulative.
// Profit never includes expenses; from the month up they get an account of their own.
(() => {
  const { esc, sar, money } = K;
  const LOC = 'ar-SA-u-ca-gregory-nu-latn';
  const TABS = [['day', 'اليوم'], ['week', '7 أيام'], ['month', 'شهر'], ['quarter', 'ربع سنة'], ['year', 'سنة'], ['all', 'تراكمي']];
  const QN = ['الأول', 'الثاني', 'الثالث', 'الرابع'];
  const key = K.dayKey, day = K.dayOf;
  const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const fmt = (d, o) => d.toLocaleDateString(LOC, o);
  const span = (a, b) => key(a) === key(b) ? fmt(a, { day: 'numeric', month: 'long' })
    : a.getMonth() === b.getMonth() ? `${a.getDate()} – ${fmt(b, { day: 'numeric', month: 'long' })}`
      : `${fmt(a, { day: 'numeric', month: 'long' })} – ${fmt(b, { day: 'numeric', month: 'long' })}`;
  const col = v => `style="color:${v >= 0 ? 'var(--green)' : 'var(--red)'}"`;

  // dates of a period, `off` periods back
  const period = (p, off) => {
    const t = K.today(), y = t.getFullYear(), m = t.getMonth();
    if (p === 'day') {
      const from = add(t, -off);
      return { from, to: add(from, 1), title: off === 0 ? 'اليوم' : off === 1 ? 'أمس' : fmt(from, { weekday: 'long' }), sub: fmt(from, { day: 'numeric', month: 'long' }) };
    }
    if (p === 'week') { const to = add(t, 1 - 7 * off), from = add(to, -7); return { from, to, title: span(from, add(to, -1)) }; }
    if (p === 'month') { const from = new Date(y, m - off, 1); return { from, to: new Date(y, m - off + 1, 1), title: fmt(from, { month: 'long', year: 'numeric' }) }; }
    if (p === 'quarter') {
      const from = new Date(y, (Math.floor(m / 3) - off) * 3, 1), to = new Date(from.getFullYear(), from.getMonth() + 3, 1);
      return { from, to, title: `الربع ${QN[from.getMonth() / 3]} ${from.getFullYear()}`,
        sub: `${fmt(from, { month: 'long' })} – ${fmt(add(to, -1), { month: 'long' })}` };
    }
    if (p === 'year') return { from: new Date(y - off, 0, 1), to: new Date(y - off + 1, 0, 1), title: `سنة ${y - off}` };
    return { from: null, to: null, title: 'من البداية إلى اليوم' };
  };
  const F = ['sales_n', 'sales', 'cogs', 'fees', 'jobs_n', 'labor', 'profit', 'returns'];
  const sum = rows => F.reduce((o, k) => (o[k] = rows.reduce((a, r) => a + Number(r[k]), 0), o), {});
  // rows of the breakdown: days of a week, weeks of a month, or months with their expenses
  const group = (p, days, exp) => {
    const g = new Map(), byMonth = !['week', 'month'].includes(p);
    const slot = (k, label) => { if (!g.has(k)) g.set(k, { rows: [], label, exp: 0 }); return g.get(k); };
    const month = d => fmt(d, p === 'all' ? { month: 'short', year: 'numeric' } : { month: 'long' });
    days.forEach(r => {
      const d = day(r.d);
      if (p === 'week') return slot(r.d, fmt(d, { weekday: 'long', day: 'numeric' })).rows.push(r);
      if (byMonth) return slot(r.d.slice(0, 7), month(d)).rows.push(r);
      const w = Math.floor((d.getDate() - 1) / 7), a = w * 7 + 1, last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      return slot(w, `${a} إلى ${Math.min(a + 6, last)}`).rows.push(r);
    });
    if (byMonth) exp.forEach(x => { slot(x.month.slice(0, 7), month(day(x.month))).exp += Number(x.amount); });
    let cum = 0;
    return [...g.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, x]) => { const t = sum(x.rows); cum += t.profit - x.exp; return { label: x.label, exp: x.exp, ...t, cum }; })
      .filter(t => t.sales_n || t.jobs_n || t.exp || t.fees || t.returns);
  };

  K.views.reports = async (main, arg, alive) => {
    if (!K.isOwner()) throw new Error('التقارير لصاحب المحل فقط');
    let p = TABS.some(([k]) => k === arg) ? arg : 'month', off = 0;
    main.innerHTML = `<div class="head"><h1>تقرير الأرباح</h1><div class="row"><a class="btn" href="#sheets">${K.I.sheets} تقارير PDF</a><a class="btn" href="#items">${K.I.items} تحليل الأصناف</a></div></div>
      <div class="chips" id="tb" style="margin-bottom:14px">${TABS.map(([k, t]) => `<button class="chip ${k === p ? 'on' : ''}" data-p="${k}">${t}</button>`).join('')}</div>
      <div id="rep"><div class="loading">جاري التحميل…</div></div>`;
    let seq = 0;
    const load = async () => {
      const my = ++seq, r = period(p, off);
      const [d, de] = await Promise.all([K.rpc('profit_report', { p_from: r.from ? key(r.from) : null, p_to: r.to ? key(r.to) : null }),
        p === 'day' ? K.q(K.sb.from('expenses').select('category,note,amount').eq('kind', 'daily').eq('expense_date', key(r.from)).order('id')) : []]);
      if (!alive() || my !== seq) return;
      const s = sum(d.days), rows = group(p, d.days, d.expenses), monthly = !['day', 'week'].includes(p), byMonth = monthly && p !== 'month';
      const cats = Object.entries(d.expenses.reduce((o, x) => (o[x.category] = (o[x.category] || 0) + Number(x.amount), o), {})).sort((a, b) => b[1] - a[1]);
      const exp = cats.reduce((a, x) => a + x[1], 0), left = s.profit - exp;
      const whole = v => money(Math.round(v)), cell = (v, c) => `<td class="num" ${c ? col(v) : ''}>${whole(v)}</td>`;
      const line = (t, v, sign, extra = '') => `<div class="total-box"><span>${t}${extra ? ` <small class="muted">${extra}</small>` : ''}</span><span>${sign === '−' && v ? K.minus(v) : `${sign && v ? sign + ' ' : ''}${sar(v)}`}</span></div>`;
      const paid = { payments: Object.fromEntries(d.payments.map(x => [x.method, x.amount])), collected: d.collected }, got = K.received(paid);
      const pay = Object.keys(got).map(m => ({ method: m, amount: got[m], fee: Number(d.payments.find(x => x.method === m)?.fee || 0) })).sort((a, b) => b.amount - a.amount);
      const canPrev = r.from && d.first && key(r.from) > d.first;
      main.querySelector('#rep').innerHTML = `<div class="split"><div class="card">
          <div class="between">${r.from ? `<button class="btn sm" id="prev" ${canPrev ? '' : 'disabled'}>السابق</button>` : '<span></span>'}
            <div style="text-align:center"><b>${r.title}</b>${r.sub ? `<div class="small muted">${r.sub}</div>` : ''}
              ${!r.from && d.first ? `<div class="small muted">منذ ${K.date(day(d.first))}</div>` : ''}</div>
            ${r.from ? `<button class="btn sm" id="next" ${off ? '' : 'disabled'}>التالي</button>` : '<span></span>'}</div>
          <div class="net"><span class="muted">الربح</span><b ${col(s.profit)}>${sar(s.profit)}</b></div>
          ${line('المبيعات', s.sales, '', `${money(s.sales_n)} فاتورة${s.returns > 0 ? `، بعد خصم مسترجع ${money(s.returns)}` : ''}`)}
          ${line('مصنعية الصيانة', s.labor, '+', `${money(s.jobs_n)} صيانة`)}
          ${line('تكلفة البضاعة', s.cogs, '−')}
          ${line('عمولة تابي وتمارا', s.fees, '−')}
          <div class="total-box big"><span>الربح</span><span ${col(s.profit)}>${sar(s.profit)}</span></div>
</div>
        <div class="stack">${monthly ? `<div class="card"><div class="between"><h2 style="margin:0">${p === 'month' ? 'مصروفات الشهر' : 'المصروفات'}</h2><a href="#expenses/monthly" class="small">تسجيل</a></div>
          ${cats.map(([c, v]) => line(esc(c), v, '')).join('') || '<div class="muted small" style="padding:12px 0">لا مصروفات مسجلة</div>'}
          ${exp ? `<div class="total-box"><b>المجموع</b><b>${sar(exp)}</b></div>
          <div class="total-box big"><span>الباقي بعدها</span><span ${col(left)}>${sar(left)}</span></div>` : ''}</div>` : ''}
        ${p === 'day' ? `<div class="card"><div class="between"><h2 style="margin:0">المصروفات اليومية</h2><a href="#expenses" class="small">تسجيل</a></div>
          ${de.map(x => line(`${esc(x.category)}${x.note ? ` — ${esc(x.note)}` : ''}`, x.amount, '')).join('') || '<div class="muted small" style="padding:12px 0">لا مصروفات في هذا اليوم</div>'}
          ${de.length ? `<div class="total-box"><b>المجموع</b><b>${sar(de.reduce((a, x) => a + Number(x.amount), 0))}</b></div>` : ''}
          <div class="muted small">حساب لوحده، غير مخصوم من الربح</div>
          <a class="btn" style="margin-top:12px" href="#close/${key(r.from)}">${K.I.close} تقفيل اليوم</a></div>` : `<div class="card"><h2>${p === 'week' ? 'يوم بيوم' : p === 'month' ? 'أسبوع بأسبوع' : 'شهر بشهر'}</h2>
          ${!rows.length ? '<div class="empty">لا عمليات في هذه الفترة</div>' : byMonth
            ? `<table class="rep wide"><thead><tr><th>الشهر</th><th>الربح</th><th>المصروفات</th><th>الباقي</th><th>التراكمي</th></tr></thead>
              <tbody>${rows.map(x => `<tr><td>${x.label}</td>${cell(x.profit)}${cell(x.exp)}${cell(x.profit - x.exp, true)}<td class="num"><b>${whole(x.cum)}</b></td></tr>`).join('')}</tbody></table>`
            : `<table class="rep"><thead><tr><th>${p === 'month' ? 'الأيام' : 'اليوم'}</th><th>المبيعات</th><th>الربح</th><th>التراكمي</th></tr></thead>
              <tbody>${rows.map(x => `<tr><td>${x.label}</td>${cell(x.sales)}${cell(x.profit, true)}<td class="num"><b>${whole(x.cum)}</b></td></tr>`).join('')}</tbody></table>`}</div>`}
        ${pay.length || paid.payments.installment ? `<div class="card"><h2>طرق الدفع</h2><div class="list">${pay.map(x => `<div class="item" style="cursor:default"><div class="grow"><div class="t">${K.METHODS[x.method] || x.method}</div>
            ${Number(x.fee) ? `<div class="s">${sar(x.amount)} − عمولة ${sar(x.fee)}</div>` : ''}</div><b>${sar(x.amount - x.fee)}</b></div>`).join('')}</div>${K.creditNote(paid)}</div>` : ''}
        ${d.top.length ? `<div class="card"><h2>الأكثر ربحاً</h2><div class="list">${d.top.map(x => `<div class="item" style="cursor:default"><div class="grow"><div class="t">${esc(x.name)}</div>
            <div class="s"><span class="num">${x.qty}</span> قطعة · مبيعات ${sar(x.net)}</div></div><b ${col(x.profit)}>${sar(x.profit)}</b></div>`).join('')}</div></div>` : ''}</div></div>`;
      const go = n => () => { off += n; load().catch(err => K.toast(K.errText(err), true)); };
      if (r.from) { main.querySelector('#prev').onclick = go(1); main.querySelector('#next').onclick = go(-1); }
    };
    main.querySelector('#tb').addEventListener('click', e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      p = b.dataset.p; off = 0;
      main.querySelectorAll('#tb .chip').forEach(c => c.classList.toggle('on', c === b));
      history.replaceState(null, '', `#reports/${p}`);
      load().catch(err => K.toast(K.errText(err), true));
    });
    await load();
  };
})();
