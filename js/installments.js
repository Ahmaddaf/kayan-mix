// Kayan Mix — sales on installments: the window inside the sale, following up what is owed, and the alert on the due day
(() => {
  const { esc, sar, money, n } = K;
  const LOC = 'ar-SA-u-ca-gregory-nu-latn';
  const r2 = v => Math.round(v * 100) / 100;
  const dmy = k => K.dayOf(k).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' });
  const short = k => K.dayOf(k).toLocaleDateString('en-GB');
  const EVERY = [['week', 'كل أسبوع'], ['two', 'كل أسبوعين'], ['month', 'كل شهر']];
  const PAY = ['cash', 'card', 'transfer'];
  const step = (key, k, every) => {
    const d = K.dayOf(key);
    if (every !== 'month') { d.setDate(d.getDate() + k * (every === 'week' ? 7 : 14)); return K.dayKey(d); }
    const last = new Date(d.getFullYear(), d.getMonth() + k + 1, 0).getDate();        // the 31st becomes the last day of a short month
    return K.dayKey(new Date(d.getFullYear(), d.getMonth() + k, Math.min(d.getDate(), last)));
  };
  const share = (sum, k) => {                 // equal whole riyals, the last one takes the difference
    const one = sum / k >= 1 ? Math.floor(sum / k) : Math.floor(sum / k * 100) / 100;
    return Array.from({ length: k }, (_, i) => i === k - 1 ? r2(sum - one * (k - 1)) : one);
  };

  // ───────── the window in the sale screen; the plan stays in the cart like the rest of the draft
  K.newPlan = () => ({ first: '', fm: 'cash', n: 3, every: 'month', start: '', touched: false, rows: [], key: '' });
  K.planPays = (plan, due) => {
    const first = r2(n(plan.first)), rest = r2(due - first);
    return [{ method: plan.fm, amount: first }, { method: 'installment', amount: rest }].filter(x => x.amount > 0);
  };
  K.planForm = (box, plan, getDue, changed) => {
    const today = K.dayKey(K.today());
    if (!plan.start || plan.start < today) { plan.start = step(today, 1, plan.every); plan.touched = false; }
    box.innerHTML = `<div class="box stack" style="margin-top:10px">
      <div class="pair"><label class="field"><span>الدفعة الأولى</span><input id="iF" inputmode="decimal" placeholder="0" value="${esc(plan.first)}"></label>
        <div class="field"><span>الباقي على كم دفعة</span><div class="qty"><button type="button" data-n="1" aria-label="زيادة">+</button><input id="iN" inputmode="numeric" value="${plan.n}" aria-label="عدد الدفعات"><button type="button" data-n="-1" aria-label="نقص">−</button></div></div></div>
      <div class="field" id="iMb"><span>طريقة دفع الدفعة الأولى</span><div class="seg" id="iM">${PAY.map(m => `<button type="button" data-v="${m}" class="${m === plan.fm ? 'on' : ''}">${K.METHODS[m]}</button>`).join('')}</div></div>
      <div class="field"><span>الفترة</span><div class="seg" id="iE">${EVERY.map(([k, t]) => `<button type="button" data-v="${k}" class="${k === plan.every ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <label class="field"><span>موعد أول قسط</span><input type="date" id="iS" min="${today}" value="${plan.start}"></label>
      <div id="iR"></div></div>`;
    const $ = s => box.querySelector(s);
    const draw = () => {
      const due = getDue(), rest = r2(due - n(plan.first)), key = [rest, plan.n, plan.every, plan.start].join('|');
      if (key !== plan.key) {                 // a new spread; otherwise the dates and amounts typed by hand stay
        plan.key = key;
        plan.rows = rest > 0 ? share(rest, plan.n).map((amount, i) => ({ due: step(plan.start, i, plan.every), amount })) : [];
      }
      $('#iMb').classList.toggle('hide', !(n(plan.first) > 0));
      $('#iR').innerHTML = rest <= 0 ? `<div class="muted small">${due > 0 ? 'لا يوجد باقي للتقسيط. قلّل الدفعة الأولى.' : 'أضف المنتجات أولاً ليظهر توزيع الأقساط.'}</div>`
        : `<div class="between"><b>الباقي</b><b>${sar(rest)}</b></div>${plan.rows.map((x, i) => `<div class="irow"><span class="num">${i + 1}</span><input type="date" data-i="${i}" data-f="due" min="${today}" value="${x.due}" aria-label="موعد القسط ${i + 1}">
          <input data-i="${i}" data-f="amount" inputmode="decimal" value="${x.amount}" aria-label="مبلغ القسط ${i + 1}"></div>`).join('')}`;
    };
    const redo = () => { draw(); changed(); };
    $('#iF').addEventListener('input', () => { plan.first = $('#iF').value; redo(); });
    const setN = v => { plan.n = Math.min(60, Math.max(1, Math.round(v) || 1)); $('#iN').value = plan.n; redo(); };
    box.querySelectorAll('[data-n]').forEach(b => { b.onclick = () => setN(plan.n + Number(b.dataset.n)); });
    $('#iN').addEventListener('change', () => setN(n($('#iN').value)));
    $('#iS').addEventListener('change', () => { if ($('#iS').value >= today) { plan.start = $('#iS').value; plan.touched = true; } else $('#iS').value = plan.start; redo(); });
    K.seg(box, '#iM', v => { plan.fm = v; changed(); });
    K.seg(box, '#iE', v => { plan.every = v; if (!plan.touched) { plan.start = step(today, 1, v); $('#iS').value = plan.start; } redo(); });
    $('#iR').addEventListener('change', e => {
      const i = Number(e.target.dataset.i), x = plan.rows[i]; if (!x) return;
      if (e.target.dataset.f === 'due') { if (e.target.value >= today) x.due = e.target.value; }
      else {                                  // the installments after this one share what is left
        x.amount = r2(Math.max(0, n(e.target.value)));
        const before = plan.rows.slice(0, i + 1).reduce((a, y) => a + y.amount, 0), left = r2(getDue() - n(plan.first) - before), after = plan.rows.length - i - 1;
        if (after && left > 0) share(left, after).forEach((v, k) => { plan.rows[i + 1 + k].amount = v; });
      }
      box.querySelectorAll('#iR input').forEach(el => { el.value = plan.rows[el.dataset.i][el.dataset.f]; });     // in place, so the next field keeps the keyboard
    });
    draw();
    return draw;
  };
  K.planCheck = (plan, due) => {
    const first = r2(n(plan.first)), rest = r2(due - first), sum = r2(plan.rows.reduce((a, x) => a + x.amount, 0));
    if (first < 0 || rest <= 0) throw new Error('الدفعة الأولى تغطي الفاتورة كلها. اختر طريقة دفع عادية');
    if (plan.rows.some(x => !(x.amount > 0) || !x.due)) throw new Error('راجع مواعيد الأقساط ومبالغها');
    if (Math.abs(sum - rest) > 0.009) throw new Error(`مجموع الأقساط ${K.sarT(sum)} لا يساوي الباقي ${K.sarT(rest)}`);
    return plan.rows.map(x => ({ due: x.due, amount: x.amount }));
  };

  // ───────── shared pieces
  const lateDays = (due, today) => Math.round((K.dayOf(today) - K.dayOf(due)) / 86400000);
  const days = d => d === 1 ? 'يوم' : d === 2 ? 'يومين' : `<span class="num">${d}</span> ${d <= 10 ? 'أيام' : 'يوم'}`;
  const badge = (x, today) => {
    if (!(x.remain > 0)) return '<span class="badge b-green">مدفوع</span>';
    const d = lateDays(x.due, today);
    return d > 0 ? `<span class="badge b-red"><span>متأخر ${days(d)}</span></span>` : d === 0 ? '<span class="badge b-amber">اليوم</span>' : '';
  };
  const planRows = p => `<table><tr><td><b>الأقساط</b></td><td class="r"><b>المبلغ</b></td><td class="r"><b>الباقي</b></td></tr>
    ${p.lines.map(x => `<tr><td><span class="num">${short(x.due)}</span></td><td class="r num">${money(x.amount)}</td><td class="r">${x.remain > 0 ? `<span class="num">${money(x.remain)}</span>` : 'مدفوع'}</td></tr>`).join('')}
    <tr><td><b>الباقي على العميل</b></td><td></td><td class="r num"><b>${money(p.lines.reduce((a, x) => a + Number(x.remain), 0))} ر.س</b></td></tr></table>`;
  K.planOf = id => K.rpc('installment_plan', { p_sale: Number(id) });
  K.planReceipt = p => p ? `<hr>${planRows(p)}` : '';

  // ───────── everyone who still owes
  K.views.installments = async main => {
    const list = await K.rpc('installments_list', {}), today = K.dayKey(K.today());
    const open = list.filter(x => x.remain > 0), now = open.filter(x => x.due <= today), later = open.filter(x => x.due > today), done = list.filter(x => !(x.remain > 0));
    const row = x => `<a class="item" href="#plan/${x.sale}"><div class="grow"><div class="t">${esc(x.name)}</div>
        <div class="s">${x.remain > 0 ? `${x.due > today ? `القسط القادم ${short(x.due)}` : `كان ${short(x.due)}`} · باقي <span class="num">${x.n_left}</span> من <span class="num">${x.n}</span>` : `<span class="num">${esc(x.no)}</span>`}</div></div>
      <div style="text-align:end">${x.remain > 0 ? `<div class="amt">${sar(x.due <= today ? x.due_now : x.next_amount)}</div>${x.due <= today ? badge({ remain: 1, due: x.due }, today) : `<div class="small muted">الباقي ${sar(x.remain)}</div>`}` : '<span class="badge b-green">مسدد</span>'}</div></a>`;
    main.innerHTML = `<div class="head"><h1>الأقساط</h1><button class="btn pri" id="nw">${K.I.plus} بيع بالأقساط</button></div>
      <div class="card" style="margin-bottom:14px"><div class="total-box"><span>الباقي عند الناس</span><b>${sar(open.reduce((a, x) => a + Number(x.remain), 0))}</b></div>
        ${now.length ? `<div class="total-box"><span>مستحق الآن</span><b style="color:var(--red)">${sar(now.reduce((a, x) => a + Number(x.due_now), 0))}</b></div>` : ''}</div>
      ${now.length ? `<div class="card" style="margin-bottom:14px"><h2>اليوم والمتأخر</h2><div class="list">${now.map(row).join('')}</div></div>` : ''}
      <div class="card"><h2>القادم</h2><div class="list">${later.map(row).join('') || `<div class="empty">${open.length ? 'لا أقساط قادمة' : 'لا يوجد بيع بالأقساط'}</div>`}</div></div>
      ${done.length ? `<details class="card" style="margin-top:14px"><summary>المسدد (<span class="num">${done.length}</span>)</summary><div class="list">${done.map(row).join('')}</div></details>` : ''}`;
    main.querySelector('#nw').onclick = () => { K.cart = K.cart || K.newCart(); K.cart.mixed = false; K.cart.method = 'installment'; K.go('#sale'); };
  };

  // ───────── one customer's plan
  K.views.plan = async (main, id) => {
    const p = await K.planOf(id);
    if (!p) throw new Error('لا توجد أقساط على هذه الفاتورة');
    const owner = K.isOwner(), left = r2(p.lines.reduce((a, x) => a + Number(x.remain), 0)), next = p.lines.find(x => x.remain > 0), uid = K.uid();
    let method = 'cash';
    const body = `<div class="receipt">${K.receiptHead()}<hr><div class="c"><b>كشف أقساط</b> — <span class="num">${esc(p.no)}</span><br><span class="small">${K.date(p.at)}</span></div>
      <div>العميل: ${esc(p.name)} ${p.phone ? `<span class="num">${esc(p.phone)}</span>` : ''}</div><hr>
      <table><tr><td>قيمة الفاتورة</td><td class="r num">${money(p.total)}</td></tr><tr><td>الدفعة الأولى</td><td class="r num">${money(p.first)}</td></tr>
        ${p.returned > 0 ? `<tr><td>خُصم بالاسترجاع</td><td class="r num">− ${money(p.returned)}</td></tr>` : ''}
        ${p.payments.map(y => `<tr><td>دفعة <span class="num">${new Date(y.at).toLocaleDateString('en-GB')}</span></td><td class="r num">${money(y.amount)}</td></tr>`).join('')}</table><hr>${planRows(p)}</div>`;
    main.innerHTML = `<div class="head"><div><h1>${esc(p.name)}</h1><div class="muted">أقساط الفاتورة <span class="num">${esc(p.no)}</span> · ${K.date(p.at)}</div></div>
        <a class="btn" href="#receipt/${p.sale}">الفاتورة</a></div>
      <div class="split"><div class="stack">
        ${left > 0 ? `<div class="card stack"><h2 style="margin:0">تسجيل قسط</h2>
          <label class="field"><span>المبلغ</span><input id="am" inputmode="decimal" value="${next.remain}"></label>
          <div class="seg" id="mt">${PAY.map((m, i) => `<button type="button" data-v="${m}" class="${i ? '' : 'on'}">${K.METHODS[m]}</button>`).join('')}</div>
          <button class="btn pri big" id="go">استلمت المبلغ</button></div>` : ''}
        <div class="card"><div class="total-box"><span>الباقي عليه</span><b>${sar(left)}</b></div><div class="list">${p.lines.map(x => `<div class="item" style="cursor:default"><div class="grow"><div class="t">${dmy(x.due)}</div>
            <div class="s">${sar(x.amount)}${x.paid > 0 && x.remain > 0 ? ` · الباقي منه ${sar(x.remain)}` : ''}</div></div>
          ${badge(x, p.today)}${owner && x.remain > 0 ? `<button class="btn sm" data-mv="${x.id}" data-d="${x.due}">تأجيل</button>` : ''}</div>`).join('')}</div></div></div>
      <div class="card stack"><div class="row"><button class="btn" id="pr">${K.I.print} طباعة الكشف</button>
          ${p.phone && next ? `<a class="btn" target="_blank" rel="noopener" href="${esc(K.waLink(p.phone, `السلام عليكم ${p.name}\nتذكير بقسط ${K.sarT(next.remain)} موعده ${short(next.due)}\nالباقي الكلي ${K.sarT(left)}\n${K.settings.shop_name || 'كيان مكس'}`))}">${K.I.wa} تذكير واتساب</a>` : ''}</div>
        <div class="between"><span class="muted">قيمة الفاتورة</span><b>${sar(p.total)}</b></div>
        <div class="between"><span class="muted">الدفعة الأولى</span><b>${sar(p.first)}</b></div>
        ${p.returned > 0 ? `<div class="between"><span class="muted">خُصم بالاسترجاع</span><b>− ${sar(p.returned)}</b></div>` : ''}
        <h3 style="margin:6px 0 0">الدفعات المستلمة</h3>
        <div class="list">${p.payments.map(y => `<div class="item" style="cursor:default"><div class="grow"><div class="t">${sar(y.amount)}</div><div class="s">${K.dt(y.at)} · ${K.METHODS[y.method]} · ${esc(K.who(y.by))}</div></div>
          ${owner ? `<button class="btn sm danger" data-del="${y.id}">حذف</button>` : ''}</div>`).join('') || '<div class="muted small">لم تُسجل دفعات بعد الدفعة الأولى</div>'}</div></div></div>`;
    const $ = s => main.querySelector(s);
    const again = async () => { await K.checkDue(true); await K.render(); };
    $('#pr').onclick = () => K.print(body);
    if ($('#go')) {
      K.seg(main, '#mt', v => { method = v; });
      $('#go').onclick = e => K.busy(e.currentTarget, async () => {
        const amount = r2(n($('#am').value));
        if (!(amount > 0)) throw new Error('اكتب مبلغ القسط');
        if (amount > left) throw new Error(`المبلغ أكبر من الباقي ${K.sarT(left)}`);
        const r = await K.rpc('pay_installment', { p: { client_uid: uid, sale_id: p.sale, amount, method } });
        K.toast(r.remain > 0 ? `سُجل القسط. الباقي ${K.sarT(r.remain)}` : 'سُجل القسط واكتمل السداد');
        await again();
      });
    }
    main.querySelectorAll('[data-del]').forEach(b => { b.onclick = async () => {
      if (!(await K.ask('حذف هذه الدفعة وإرجاع مبلغها على العميل؟', { ok: 'حذف', danger: true }))) return;
      await K.busy(b, async () => { await K.rpc('void_installment', { p_id: Number(b.dataset.del) }); K.toast('حُذفت الدفعة'); await again(); });
    }; });
    main.querySelectorAll('[data-mv]').forEach(b => { b.onclick = () => {
      const m = K.modal(`<h2>تأجيل القسط</h2><label class="field"><span>الموعد الجديد</span><input type="date" id="nd" min="${p.today}" value="${b.dataset.d < p.today ? p.today : b.dataset.d}"></label>
        <div class="row end" style="margin-top:16px"><button class="btn" data-close>إلغاء</button><button class="btn pri" id="nk">حفظ</button></div>`);
      m.el.querySelector('#nk').onclick = e => K.busy(e.currentTarget, async () => {
        await K.rpc('move_installment', { p_id: Number(b.dataset.mv), p_date: m.el.querySelector('#nd').value || null });
        m.close(); K.toast('تغيّر الموعد'); await again();
      });
    }; });
  };

  // ───────── the alert: a bar on every page for the owner and the worker, and a window once a day, until it is paid or moved
  let last = 0, list = [];
  const line = x => `${esc(x.name)} — ${sar(x.amount)}`;
  K.paintDue = () => {
    const bar = document.getElementById('due'); if (!bar) return;
    bar.classList.toggle('hide', !list.length);
    if (!list.length) return;
    const x = list[0], total = list.reduce((a, y) => a + Number(y.amount), 0);
    bar.innerHTML = `${K.I.installments}<span>${list.length > 1 ? `<span class="num">${list.length}</span> عملاء عليهم قسط مستحق — ${sar(total)}` : `${x.late > 0 ? `قسط متأخر ${days(x.late)}` : 'قسط اليوم'}: ${line(x)}`}</span>`;
    bar.href = list.length > 1 ? '#installments' : `#plan/${x.sale}`;
  };
  K.checkDue = async force => {
    if (!K.me || (!force && Date.now() - last < 60000)) return;
    last = Date.now();
    try { list = await K.rpc('installments_due', {}); } catch { last = 0; return; }      // no connection: the bar stays as it was
    K.paintDue();
    const mark = `${K.me.id}:${K.dayKey(K.today())}`;
    try { if (!list.length || localStorage.getItem('kdue') === mark) return; } catch { /* shown again next time */ }
    if (document.querySelector('.modal') || (K.cart?.items?.length || 0) > 0 || K.unsaved?.()) return;      // not over something being written
    try { localStorage.setItem('kdue', mark); } catch { /* fine */ }
    const m = K.modal(`<h2>أقساط مستحقة</h2><div class="list">${list.map(x => `<a class="item" href="#plan/${x.sale}"><div class="grow"><div class="t">${esc(x.name)}</div><div class="s">${short(x.due)}</div></div>
        <div style="text-align:end"><div class="amt">${sar(x.amount)}</div>${badge({ remain: 1, due: x.due }, K.dayKey(K.today()))}</div></a>`).join('')}</div>
      <div class="row end" style="margin-top:16px"><button class="btn pri" data-close>تمام</button></div>`);
    m.el.addEventListener('click', e => { if (e.target.closest('a')) m.close(); });
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) K.checkDue(); });
  setInterval(() => { if (!document.hidden) K.checkDue(); }, 300000);
})();
