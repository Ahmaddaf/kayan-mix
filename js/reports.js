// Kayan Mix — owner profit report: week, month, quarter, year, cumulative
(() => {
  const { esc, sar, money } = K;
  const LOC = 'ar-SA-u-ca-gregory-nu-latn';
  const TABS = [['week', '7 أيام'], ['month', 'شهر'], ['quarter', 'ربع سنة'], ['year', 'سنة'], ['all', 'تراكمي']];
  const QN = ['الأول', 'الثاني', 'الثالث', 'الرابع'];
  const pad = v => String(v).padStart(2, '0');
  const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const fmt = (d, o) => d.toLocaleDateString(LOC, o);
  const span = (a, b) => key(a) === key(b) ? fmt(a, { day: 'numeric', month: 'long' })
    : a.getMonth() === b.getMonth() ? `${a.getDate()} – ${fmt(b, { day: 'numeric', month: 'long' })}`
      : `${fmt(a, { day: 'numeric', month: 'long' })} – ${fmt(b, { day: 'numeric', month: 'long' })}`;
  const col = v => `style="color:${v >= 0 ? 'var(--green)' : 'var(--red)'}"`;

  // dates of a period, `off` periods back
  const period = (p, off) => {
    const t = new Date(), y = t.getFullYear(), m = t.getMonth();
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
  const F = ['sales_n', 'sales', 'cogs', 'fees', 'jobs_n', 'labor', 'expenses', 'profit'];
  const sum = rows => F.reduce((o, k) => (o[k] = rows.reduce((a, r) => a + Number(r[k]), 0), o), {});
  const group = (p, days) => {
    const g = new Map();
    days.forEach(r => {
      const d = day(r.d), w = Math.floor((d.getDate() - 1) / 7);
      const k = p === 'week' ? r.d : p === 'month' ? `${r.d.slice(0, 7)}-${w}` : r.d.slice(0, 7);
      if (!g.has(k)) {
        const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), a = w * 7 + 1;
        g.set(k, { rows: [], label: p === 'week' ? fmt(d, { weekday: 'long', day: 'numeric' })
          : p === 'month' ? `${a} إلى ${Math.min(a + 6, last)}` : fmt(d, p === 'all' ? { month: 'short', year: 'numeric' } : { month: 'long' }) });
      }
      g.get(k).rows.push(r);
    });
    let cum = 0;
    return [...g.values()].map(x => { const s = sum(x.rows); cum += s.profit; return { label: x.label, ...s, cum }; })
      .filter(s => s.sales_n || s.jobs_n || s.expenses || s.fees);
  };

  K.views.reports = async (main, arg, alive) => {
    if (!K.isOwner()) throw new Error('التقارير لصاحب المحل فقط');
    let p = TABS.some(([k]) => k === arg) ? arg : 'month', off = 0;
    main.innerHTML = `<div class="head"><h1>تقرير الأرباح</h1></div>
      <div class="chips" id="tb" style="margin-bottom:14px">${TABS.map(([k, t]) => `<button class="chip ${k === p ? 'on' : ''}" data-p="${k}">${t}</button>`).join('')}</div>
      <div id="rep"><div class="loading">جاري التحميل…</div></div>`;
    let seq = 0;
    const load = async () => {
      const my = ++seq, r = period(p, off);
      const d = await K.rpc('profit_report', { p_from: r.from ? key(r.from) : null, p_to: r.to ? key(r.to) : null });
      if (!alive() || my !== seq) return;
      const s = sum(d.days), rows = group(p, d.days);
      const line = (t, v, sign, extra = '') => `<div class="total-box"><span>${t}${extra ? ` <small class="muted">${extra}</small>` : ''}</span><span>${sign && v ? sign + ' ' : ''}${sar(v)}</span></div>`;
      const canPrev = r.from && d.first && key(r.from) > d.first;
      main.querySelector('#rep').innerHTML = `<div class="split"><div class="card">
          <div class="between">${r.from ? `<button class="btn sm" id="prev" ${canPrev ? '' : 'disabled'}>السابق</button>` : '<span></span>'}
            <div style="text-align:center"><b>${r.title}</b>${r.sub ? `<div class="small muted">${r.sub}</div>` : ''}
              ${!r.from && d.first ? `<div class="small muted">منذ ${K.date(day(d.first))}</div>` : ''}</div>
            ${r.from ? `<button class="btn sm" id="next" ${off ? '' : 'disabled'}>التالي</button>` : '<span></span>'}</div>
          <div class="net"><span class="muted">صافي الربح</span><b ${col(s.profit)}>${sar(s.profit)}</b></div>
          ${line('المبيعات', s.sales, '', `${money(s.sales_n)} فاتورة`)}
          ${line('مصنعية الصيانة', s.labor, '+', `${money(s.jobs_n)} صيانة`)}
          ${line('تكلفة البضاعة', s.cogs, '−')}
          ${line('عمولة تابي وتمارا', s.fees, '−')}
          ${line('المصروفات', s.expenses, '−')}
          <div class="total-box big"><span>الصافي</span><span ${col(s.profit)}>${sar(s.profit)}</span></div>
          ${s.sales_n && s.expenses < 0.01 ? '<div class="small" style="color:var(--amber)">لا مصروفات مسجلة في هذه الفترة، فالصافي بدون إيجار ولا رواتب ولا كهرباء.</div>' : ''}</div>
        <div class="stack"><div class="card"><h2>${p === 'week' ? 'يوم بيوم' : p === 'month' ? 'أسبوع بأسبوع' : 'شهر بشهر'}</h2>
          ${rows.length ? `<table class="rep"><thead><tr><th>${p === 'month' ? 'الأيام' : p === 'week' ? 'اليوم' : 'الشهر'}</th><th>المبيعات</th><th>الربح</th><th>التراكمي</th></tr></thead>
            <tbody>${rows.map(x => `<tr><td>${x.label}</td><td class="num">${money(Math.round(x.sales))}</td><td class="num" ${col(x.profit)}>${money(Math.round(x.profit))}</td><td class="num"><b>${money(Math.round(x.cum))}</b></td></tr>`).join('')}</tbody></table>`
          : '<div class="empty">لا عمليات في هذه الفترة</div>'}</div>
        ${d.payments.length ? `<div class="card"><h2>طرق الدفع</h2><div class="list">${d.payments.map(x => `<div class="item" style="cursor:default"><div class="grow"><div class="t">${K.METHODS[x.method] || x.method}</div>
            ${x.fee > 0 ? `<div class="s">${sar(x.amount)} − عمولة ${sar(x.fee)}</div>` : ''}</div><b>${sar(x.amount - x.fee)}</b></div>`).join('')}</div></div>` : ''}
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
