// Kayan Mix — maintenance: one simple form (scooter, fault, parts, labour) + refurbishing used scooters
(() => {
  const { esc, sar, money, n } = K;
  const sb = () => K.sb;
  const PAY = ['cash', 'card', 'tabby', 'tamara', 'transfer'];
  const newJob = () => ({ uid: K.uid(), device: '', problem: '', parts: [], manual: '', labor: '', method: 'cash' });
  let draft = null, period = 'today';
  K.unsaved = () => !!draft && !!(draft.device || draft.problem || draft.labor || draft.manual || draft.parts.length);

  // ───────── the repair form with the list of repairs under it
  K.views.jobs = async (main, arg, alive) => {
    draft = draft || newJob();
    const scooters = K.products.filter(p => p.active && /سكوتر|دباب|سيار/.test(p.category)).map(p => p.name);
    main.innerHTML = `<div class="head"><h1>الصيانة</h1></div>
      <div class="split"><div class="card stack">
        <label class="field"><span>نوع الاسكوتر <b>*</b></span><input id="dv" list="dvL" autocomplete="off" value="${esc(draft.device)}"></label>
        <label class="field"><span>العطل <b>*</b></span><input id="pb" list="pbL" autocomplete="off" value="${esc(draft.problem)}"></label>
        <datalist id="dvL"></datalist><datalist id="pbL"></datalist>
        <div class="pair"><label class="field"><span>المصنعية</span><input id="lb" inputmode="decimal" placeholder="0" value="${esc(draft.labor)}"></label>
          <label class="field"><span>سعر قطع الغيار</span><input id="mp" inputmode="decimal" placeholder="0" value="${esc(draft.manual)}"></label></div>
        <div><div class="search">${K.I.search}<input id="pq" placeholder="أو اختر القطعة من المخزون" autocomplete="off"></div>
          <div id="pr" class="results hide"></div><div id="parts"></div></div>
        <div id="tot"></div><div id="under"></div>
        <div class="seg" id="pm">${PAY.map(m => `<button type="button" data-v="${m}" class="${m === draft.method ? 'on' : ''}">${K.METHODS[m]}</button>`).join('')}</div><div id="fee"></div>
        <button class="btn pri big" id="save">حفظ</button></div>
      <div class="card"><div class="chips" id="per">${K.PERIODS.filter(([k]) => k !== 'year').map(([k, t]) => `<button class="chip ${k === period ? 'on' : ''}" data-p="${k}">${t}</button>`).join('')}</div>
        <div id="sum" style="margin-top:12px"></div><div class="list" id="list"><div class="loading">جاري التحميل…</div></div></div></div>
      <div id="refurb"></div>`;
    const $ = s => main.querySelector(s);

    const calc = () => {
      const parts = Math.round((draft.parts.reduce((a, i) => a + i.qty * i.price, 0) + n(draft.manual)) * 100) / 100;
      const labor = n(draft.labor);
      return { parts, labor, total: Math.round((parts + labor) * 100) / 100 };
    };
    let under = [];
    const paintUnder = () => {
      main.querySelectorAll('.under').forEach(b => { b.textContent = under.find(u => u.i === +b.dataset.u)?.msg || ''; });
      $('#under').innerHTML = under.length ? '<div class="stop">لا يمكن الحفظ: سعر القطعة أقل من التكلفة. عدّل السعر أو طريقة الدفع.</div>' : '';
      $('#save').disabled = under.length > 0;
    };
    const watch = K.costWatch(() => ({ items: draft.parts.map(i => ({ product_id: i.product_id, qty: i.qty, price: i.price })),
      payments: [{ method: draft.method, amount: draft.parts.reduce((a, i) => a + i.qty * i.price, 0) }] }), list => { under = list; if (document.contains($('#save'))) paintUnder(); });
    const drawTotals = () => {
      watch(); paintUnder();
      const c = calc();
      $('#tot').innerHTML = !(c.parts && c.labor) ? '' : `<div class="total-box"><span>المصنعية <small class="muted">(صيانة)</small></span><span>${sar(c.labor)}</span></div>
        <div class="total-box"><span>قطع الغيار <small class="muted">(مبيعات)</small></span><span>${sar(c.parts)}</span></div>
        <div class="total-box big"><span>الإجمالي</span><span>${sar(c.total)}</span></div>`;
      $('#fee').innerHTML = K.feeNote([{ method: draft.method, amount: c.total }]);
      $('#save').textContent = c.total ? `حفظ — ${K.sarT(c.total)}` : 'حفظ';
    };
    const drawParts = () => {
      $('#parts').innerHTML = draft.parts.map((it, i) => {
        const p = K.product(it.product_id) || {};
        return `<div class="cart-line" data-i="${i}"><div><div class="t" style="font-weight:600">${esc(it.name)}</div>
            ${p.qty != null && it.qty > p.qty ? `<div class="small" style="color:var(--amber)">المتوفر في النظام <span class="num">${p.qty}</span> فقط</div>` : ''}</div>
          <b class="num">${money(it.qty * it.price)}</b>
          <div class="ctl"><div class="qty"><button type="button" data-a="dec">−</button><input data-f="qty" inputmode="numeric" value="${it.qty}" aria-label="الكمية"><button type="button" data-a="inc">+</button></div>
            <input class="price-in" data-f="price" inputmode="decimal" value="${it.price}" aria-label="السعر">
            <button type="button" class="btn sm danger" data-a="rm">حذف</button></div><div class="under" data-u="${i}"></div></div>`;
      }).join('');
      drawTotals();
    };

    [['#dv', 'device'], ['#pb', 'problem'], ['#lb', 'labor'], ['#mp', 'manual']].forEach(([s, k]) =>
      $(s).addEventListener('input', e => { draft[k] = e.target.value; drawTotals(); }));
    K.seg(main, '#pm', v => { draft.method = v; drawTotals(); });
    K.productSearch($('#pq'), $('#pr'), p => {
      const ex = draft.parts.find(i => i.product_id === p.id);
      if (ex) ex.qty += 1; else draft.parts.push({ product_id: p.id, name: p.name, qty: 1, price: Number(p.price) });
      drawParts();
    }, { filter: p => p.condition === 'new' });
    $('#parts').addEventListener('click', e => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const i = +b.closest('[data-i]').dataset.i, it = draft.parts[i];
      if (b.dataset.a === 'inc') it.qty++;
      if (b.dataset.a === 'dec') it.qty = Math.max(1, it.qty - 1);
      if (b.dataset.a === 'rm') { draft.parts.splice(i, 1); under = []; }
      drawParts();
    });
    $('#parts').addEventListener('change', e => {
      const f = e.target.dataset.f; if (!f) return;
      const it = draft.parts[+e.target.closest('[data-i]').dataset.i];
      if (f === 'qty') it.qty = Math.max(1, Math.round(n(e.target.value)) || 1);
      if (f === 'price') it.price = Math.max(0, n(e.target.value));
      drawParts();
    });

    const load = async () => {
      const r = K.range(period);
      const rows = await K.q(sb().from('jobs_view').select('*').eq('internal', false)
        .gte('created_at', r.from.toISOString()).lt('created_at', r.to.toISOString()).order('created_at', { ascending: false }).limit(1000));
      const sales = rows.length ? await K.q(sb().from('sales').select('job_id,total').not('job_id', 'is', null)
        .gte('created_at', r.from.toISOString()).lt('created_at', r.to.toISOString()).limit(1000)) : [];
      if (!alive()) return;
      const pm = Object.fromEntries(sales.map(s => [s.job_id, Number(s.total)]));
      const labor = rows.reduce((a, j) => a + Number(j.labor), 0), parts = rows.reduce((a, j) => a + (pm[j.id] || 0), 0);
      $('#sum').innerHTML = `<div class="total-box"><span><span class="num">${rows.length}</span> صيانة · المصنعية</span><b>${sar(labor)}</b></div>
        <div class="total-box"><span>قطع الغيار <small class="muted">(ضمن المبيعات)</small></span><b>${sar(parts)}</b></div>`;
      $('#list').innerHTML = rows.map(j => `<a class="item" href="#job/${j.id}"><span class="ico job">ص</span>
        <div class="grow"><div class="t">${esc(j.device)}</div><div class="s">${esc(j.problem)}</div>
          <div class="s"><span class="num">${esc(j.no)}</span> · ${K.dt(j.created_at)}</div></div>
        <div style="text-align:end"><div class="amt">${sar(j.labor)}</div>
          ${pm[j.id] ? `<div class="small muted">قطع <span class="num">${money(pm[j.id])}</span></div>` : ''}</div></a>`).join('')
        || '<div class="empty">لا توجد صيانة في هذه الفترة</div>';
    };
    const suggest = async () => {
      const old = await K.q(sb().from('jobs').select('device,problem').eq('internal', false).order('id', { ascending: false }).limit(200));
      if (!alive()) return;
      const opts = list => [...new Set(list)].slice(0, 80).map(v => `<option value="${esc(v)}">`).join('');
      $('#dvL').innerHTML = opts([...old.map(j => j.device), ...scooters]);
      $('#pbL').innerHTML = opts(old.map(j => j.problem));
    };
    const refurb = async () => {
      const rows = await K.q(sb().from('jobs').select('id,no,device,status').eq('internal', true)
        .neq('status', 'delivered').order('created_at', { ascending: false }));
      if (!alive() || !rows.length) return;
      $('#refurb').innerHTML = `<div class="card" style="margin-top:14px"><h2>تجديد اسكوترات مستعملة</h2><div class="list">${rows.map(j =>
        `<a class="item" href="#job/${j.id}"><div class="grow t">${esc(j.device)}</div>${K.jobBadge(j.status)}</a>`).join('')}</div></div>`;
    };

    $('#per').addEventListener('click', e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      period = b.dataset.p;
      main.querySelectorAll('#per .chip').forEach(c => c.classList.toggle('on', c === b));
      load().catch(err => K.toast(K.errText(err), true));
    });
    $('#save').onclick = e => K.busy(e.currentTarget, async () => {
      const d = draft, c = calc();
      if (!d.device.trim()) throw new Error('اكتب نوع الاسكوتر');
      if (!d.problem.trim()) throw new Error('اكتب العطل');
      if (c.labor < 0 || n(d.manual) < 0) throw new Error('راجع المبالغ');
      if (!c.total && !(await K.ask('حفظ الصيانة بدون أي مبلغ؟', { ok: 'حفظ' }))) return;
      const r = await K.rpc('create_repair', { p: { client_uid: d.uid, device: d.device, problem: d.problem, labor: c.labor,
        parts_price: n(d.manual), method: d.method, parts: d.parts.map(i => ({ product_id: i.product_id, qty: i.qty, price: i.price })) } });
      if (d.parts.length) await K.loadProducts().catch(() => {});
      draft = newJob(); period = 'today';
      K.toast(`تم الحفظ ${r.no}`);
      K.go('#jobs');
    });

    drawParts();
    suggest().catch(() => {});
    refurb().catch(() => {});
    await load();
  };
  K.views['job-new'] = K.views.jobs;

  // ───────── one repair
  const repair = async (main, j) => {
    const [sales, pays] = await Promise.all([
      K.q(sb().from('sales').select('*').eq('job_id', j.id)),
      K.q(sb().from('job_payments').select('*').eq('job_id', j.id).order('id'))]);
    const sale = sales[0];
    const [items, spays] = sale ? await Promise.all([
      K.q(sb().from('sale_items').select('*').eq('sale_id', sale.id).order('id')),
      K.q(sb().from('sale_payments').select('*').eq('sale_id', sale.id))]) : [[], []];
    const rets = sale ? await K.returnsOf(sale.id) : { list: [], back: {}, total: 0 }, whole = items.length && items.every(i => (rets.back[i.id] || 0) >= i.qty);
    const fee = [...pays, ...spays].reduce((a, p) => a + Number(p.fee || 0), 0);
    let profit = null, noCost = false;
    if (K.isOwner()) {
      const costs = items.length ? await K.q(sb().from('sale_item_costs').select('*').in('sale_item_id', items.map(i => i.id))) : [];
      const cm = Object.fromEntries(costs.map(c => [c.sale_item_id, Number(c.unit_cost)]));
      noCost = items.some(i => Number(i.line_total) > 0 && !cm[i.id]);
      profit = Number(j.labor) - fee + items.reduce((a, i) => a + Number(i.line_total) - i.qty * (cm[i.id] || 0), 0);
    }
    const total = Number(j.labor) + Number(sale?.total || 0);
    const methods = [...new Set([...pays, ...spays].map(p => K.METHODS[p.method]))].join(' + ');
    const warranty = whole ? { html: '', text: '' } : await K.warranty(items);
    const body = `<div class="receipt">${K.receiptHead()}<hr>
      <div class="c"><b>فاتورة صيانة</b> — <span class="num">${esc(j.no)}</span><br><span class="small">${K.dt(j.created_at)}</span></div><hr>
      <div>الاسكوتر: ${esc(j.device)}</div><div>العطل: ${esc(j.problem)}</div><hr>
      <table>${items.map(i => `<tr><td>${esc(i.name)}${i.qty > 1 ? ` × <span class="num">${i.qty}</span>` : ''}</td><td class="r num">${money(i.line_total)}</td></tr>`).join('')}
        ${Number(j.labor) ? `<tr><td>المصنعية</td><td class="r num">${money(j.labor)}</td></tr>` : ''}
        <tr><td><b>الإجمالي</b></td><td class="r num"><b>${money(total)} ر.س</b></td></tr></table>
      ${methods ? `<div class="small">الدفع: ${methods}</div>` : ''}
      ${rets.list.length ? `<hr><div class="c"><b>استرجاع قطع</b>: رجع للعميل <span class="num">${money(rets.total)}</span> ر.س <span class="small num">(${rets.list.map(r => esc(r.no)).join('، ')})</span></div>` : ''}
      ${warranty.html}
      ${K.settings.receipt_note ? `<hr><div class="c small">${esc(K.settings.receipt_note)}</div>` : ''}</div>`;
    main.innerHTML = `<div class="head"><div><h1>${esc(j.device)}</h1>
      <div class="muted"><span class="num">${esc(j.no)}</span> · ${K.dt(j.created_at)} · ${esc(K.who(j.created_by))}</div></div>
      <a class="btn pri" href="#jobs">${K.I.plus} صيانة جديدة</a></div>
      <div class="split"><div>${body}</div>
        <div class="card stack"><button class="btn" id="pr">${K.I.print} طباعة</button>
          ${sale ? `<a class="btn" href="#receipt/${sale.id}">فاتورة القطع في المبيعات <span class="num">${esc(sale.no)}</span></a>` : ''}
          ${fee ? `<div class="between"><span class="muted">عمولة ${methods}</span><span>− ${sar(fee)}</span></div>
            <div class="between"><span class="muted">الصافي للمحل</span><b>${sar(total - fee)}</b></div>` : ''}
          ${profit != null ? `<div class="between"><span class="muted">الربح${rets.list.length ? ' قبل الاسترجاع' : ''}</span><b style="color:${profit >= 0 ? 'var(--green)' : 'var(--red)'}">${sar(profit)}</b></div>
            ${noCost ? '<div class="small" style="color:var(--amber)">في قطع بدون تكلفة مسجلة، فسعرها محسوب كله ربح.</div>' : ''}` : ''}
          ${K.returnLinks(rets)}
          ${K.isOwner() && items.length && !whole ? `<a class="btn" href="#return/${sale.id}">استرجاع قطع</a>` : ''}
          ${K.isOwner() ? '<button class="btn danger" id="void">حذف الصيانة</button>' : ''}</div></div>`;
    main.querySelector('#pr').onclick = () => K.print(body);
    const v = main.querySelector('#void');
    if (v) v.onclick = async () => {
      if (!(await K.ask('حذف الصيانة وفاتورة القطع وإرجاع القطع للمخزون؟', { ok: 'حذف', danger: true }))) return;
      await K.busy(v, async () => { await K.rpc('void_repair', { p_id: j.id, p_reason: '' }); K.toast('حُذفت الصيانة'); await K.loadProducts(); K.goneTo('#jobs'); });
    };
  };

  // ───────── refurbishing a used scooter from stock (opened from the trade-in page): parts are added to its cost
  const refurbish = async (main, j) => {
    const [parts, evs] = await Promise.all([
      K.q(sb().from('job_parts').select('*').eq('job_id', j.id).order('id')),
      K.q(sb().from('job_events').select('*').eq('job_id', j.id).order('created_at'))]);
    let cost = null;
    if (K.isOwner()) {
      const c = parts.length ? await K.q(sb().from('job_part_costs').select('*').in('job_part_id', parts.map(p => p.id))) : [];
      const cm = Object.fromEntries(c.map(x => [x.job_part_id, Number(x.unit_cost)]));
      cost = parts.reduce((a, p) => a + p.qty * (cm[p.id] || 0), 0);
    }
    const closed = j.status === 'delivered';
    main.innerHTML = `<div class="head"><div><h1>${esc(j.device)}</h1>
      <div class="muted"><span class="num">${esc(j.no)}</span> · تجديد اسكوتر مستعمل · ${K.dt(j.created_at)}</div></div>${K.jobBadge(j.status)}</div>
      <div class="card" style="margin-bottom:14px"><div class="field"><span>تغيير الحالة</span></div>
        <div class="steps">${['received', 'repairing', 'delivered'].map(s => `<button class="chip ${s === j.status ? 'on' : ''}" data-s="${s}">${K.JOB[s][0]}</button>`).join('')}
          <button class="btn sm danger" id="del">حذف</button></div></div>
      <div class="split"><div class="card"><h2>قطع الغيار المستخدمة</h2>
          <div class="list">${parts.map(p => `<div class="item"><div class="grow"><div class="t">${esc(p.name)}</div></div><b class="num">× ${p.qty}</b>
            ${closed ? '' : `<button class="btn sm danger" data-rp="${p.id}">إرجاع</button>`}</div>`).join('') || '<div class="empty">لا قطع</div>'}</div>
          ${closed ? '' : `<div class="search" style="margin-top:10px">${K.I.search}<input id="pq" placeholder="أضف قطعة من المخزون" autocomplete="off"></div><div id="pr" class="results hide"></div>`}
          <p class="muted small">تكلفة القطع تُضاف لتكلفة الاسكوتر المستعمل.</p>
          ${cost != null ? `<div class="between"><span class="muted">تكلفة القطع المضافة للاسكوتر</span><b>${sar(cost)}</b></div>` : ''}
          ${j.product_id ? `<a class="btn sm gold" style="margin-top:10px" href="#product/${j.product_id}">الاسكوتر في المخزون</a>` : ''}</div>
        <div class="card"><h2>السجل</h2><div class="timeline">${evs.map(e => `<div class="ev">${e.status ? K.jobBadge(e.status) : ''} ${e.note ? esc(e.note) : ''}
          <div class="small muted">${K.dt(e.created_at)} · ${esc(K.who(e.created_by))}</div></div>`).join('')}</div>
          <div class="row" style="margin-top:8px"><input id="note" placeholder="أضف ملاحظة" style="flex:1"><button class="btn" id="addNote">إضافة</button></div></div></div>`;
    const $ = s => main.querySelector(s);
    $('.steps').addEventListener('click', async e => {
      const b = e.target.closest('[data-s]'); if (!b || b.dataset.s === j.status) return;
      const s = b.dataset.s;
      await K.busy(b, async () => { await K.rpc('update_job', { p_id: j.id, p: { status: s } }); K.toast(`الحالة: ${K.JOB[s][0]}`); K.render(); });
    });
    $('#del').onclick = async e => {
      const b = e.currentTarget;
      if (!(await K.ask(parts.length ? 'القطع المضافة ستبقى مخصومة من المخزون. أرجعها أولاً إن لم تُستخدم. حذف أمر التجديد؟' : 'حذف أمر التجديد؟', { ok: 'حذف', danger: true }))) return;
      await K.busy(b, async () => { await K.rpc('update_job', { p_id: j.id, p: { status: 'cancelled' } }); K.toast('حُذف أمر التجديد'); K.goneTo('#jobs'); });
    };
    if ($('#pq')) K.productSearch($('#pq'), $('#pr'), async p => {
      const raw = await K.ask(`إضافة «${p.name}»`, { ok: 'إضافة', input: 'الكمية' });
      if (raw === null) return;
      try {
        await K.rpc('add_job_part', { p_job: j.id, p_product: p.id, p_qty: Math.max(1, Math.round(n(raw)) || 1), p_price: Number(p.price) });
        K.loadProducts().catch(() => {}); K.render();
      } catch (err) { K.toast(K.errText(err), true); }
    }, { filter: p => p.condition === 'new' });
    main.querySelectorAll('[data-rp]').forEach(b => b.onclick = async () => {
      if (!(await K.ask('إرجاع القطعة للمخزون؟'))) return;
      await K.busy(b, async () => { await K.rpc('remove_job_part', { p_part: +b.dataset.rp }); K.loadProducts().catch(() => {}); K.render(); });
    });
    $('#addNote').onclick = e => K.busy(e.currentTarget, async () => {
      const t = $('#note').value.trim(); if (!t) return;
      await K.rpc('update_job', { p_id: j.id, p: { event_note: t } }); K.render();
    });
  };

  K.views.job = async (main, id) => {
    const j = await K.q(sb().from('jobs_view').select('*').eq('id', id).single());
    await (j.internal ? refurbish : repair)(main, j);
  };
})();
