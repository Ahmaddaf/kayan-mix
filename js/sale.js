// Kayan Mix — sale screen, receipt, shared checklist
(() => {
  const { esc, sar, money, n } = K;

  // ───────── condition checklist (trade-ins)
  K.CHECKS = [['battery', 'البطارية'], ['motor', 'المحرك'], ['controller', 'الكنترولر'], ['frame', 'الهيكل'],
    ['tires', 'الإطارات'], ['brakes', 'الفرامل'], ['charger', 'الشاحن'], ['display', 'الشاشة والإضاءة']];
  K.CHECK_V = { ok: 'سليم', fix: 'يحتاج إصلاح', bad: 'تالف/مفقود' };
  K.checklist = box => {
    const v = {};
    box.innerHTML = K.CHECKS.map(([k, t]) => `<div class="check"><span>${t}</span><div class="tri" data-k="${k}">
      ${Object.entries(K.CHECK_V).map(([c, l]) => `<button type="button" class="${c}" data-c="${c}">${l}</button>`).join('')}</div></div>`).join('');
    box.addEventListener('click', e => {
      const b = e.target.closest('button[data-c]'); if (!b) return;
      const k = b.parentElement.dataset.k;
      const on = !b.classList.contains('on');
      b.parentElement.querySelectorAll('button').forEach(x => x.classList.remove('on'));
      if (on) { b.classList.add('on'); v[k] = b.dataset.c; } else delete v[k];
    });
    return () => ({ ...v });
  };
  K.checkView = obj => {
    const rows = K.CHECKS.filter(([k]) => obj?.[k]);
    return rows.length ? rows.map(([k, t]) => `<div class="between small"><span>${t}</span>
      <span class="badge ${obj[k] === 'ok' ? 'b-green' : obj[k] === 'fix' ? 'b-amber' : 'b-red'}">${K.CHECK_V[obj[k]]}</span></div>`).join('')
      : '<span class="muted small">لم يُعبأ الفحص</span>';
  };
  K.catOptions = sel => K.CATEGORIES.map(c => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const needsSerial = p => p.condition === 'used' || /سكوتر|دباب|سيار/.test(p.category);

  // ───────── sale
  const newCart = K.newCart = () => ({ uid: K.uid(), items: [], customer_name: '', customer_phone: '', discount: 0, notes: '',
    method: 'cash', mixed: false, pays: {}, tradein: null, plan: K.newPlan() });

  K.views.sale = async main => {
    const cart = K.cart = K.cart || newCart();
    main.innerHTML = `<div class="head"><h1>بيع جديد</h1>
      <button class="btn ghost" id="clear">تفريغ</button></div>
      <div class="split">
        <div class="card"><div class="search">${K.I.search}<input id="q" placeholder="ابحث بالاسم أو امسح الباركود" autocomplete="off"></div>
          <div id="res" class="results hide"></div>
          <h2 style="margin-top:16px">السلة</h2><div id="cartBox"></div></div>
        <div class="card stack" id="pay">
          <div class="grid g2"><label class="field"><span id="cnT">اسم العميل</span><input id="cn" value="${esc(cart.customer_name)}"></label>
            <label class="field"><span>الجوال</span><input id="cp" inputmode="tel" dir="ltr" value="${esc(cart.customer_phone)}"></label></div>
          <label class="row"><input type="checkbox" id="trOn" ${cart.tradein ? 'checked' : ''}><b>العميل يسلّم اسكوتراً قديماً (استبدال)</b></label>
          <div id="trBox" class="box stack ${cart.tradein ? '' : 'hide'}">
            <div class="grid g2"><label class="field"><span>الاسكوتر القديم <b>*</b></span><input id="tDev" placeholder="مثال: سكوتر 10 إنش"></label>
              <label class="field"><span>القسم</span><select id="tCat">${K.catOptions('سكوترات كهربائية')}</select></label>
              <label class="field"><span>قيمة الاسكوتر المخصومة <b>*</b></span><input id="tVal" inputmode="decimal"></label>
              <label class="field"><span>سعر بيعه لاحقاً</span><input id="tRes" inputmode="decimal"></label>
              <label class="field"><span>الرقم التسلسلي</span><input id="tSer" dir="ltr"></label>
              <label class="field"><span>هوية البائع</span><input id="tId" inputmode="numeric" dir="ltr"></label></div>
            <details><summary class="small">فحص الحالة (اختياري)</summary><div id="tChk"></div></details>
            <label class="field"><span>ملاحظات الحالة</span><input id="tNote"></label>
            <div class="photos" id="tPh"></div></div>
          <label class="field"><span>خصم على الفاتورة</span><input id="disc" inputmode="decimal" value="${cart.discount || ''}"></label>
          <div id="totals"></div>
          <div><div class="field"><span>طريقة الدفع</span></div>
            <div class="seg" id="meth">${['cash', 'card', 'tabby', 'tamara', 'transfer'].map(m => `<button type="button" data-v="${m}" class="${!cart.mixed && cart.method === m ? 'on' : ''}">${K.METHODS[m]}</button>`).join('')}
              <button type="button" data-v="mixed" class="${cart.mixed ? 'on' : ''}">مختلط</button>
              <button type="button" data-v="installment" class="${!cart.mixed && cart.method === 'installment' ? 'on' : ''}">أقساط</button></div>
            <div id="instBox"></div><div id="mixBox"></div><div id="feeBox"></div></div>
          <label class="field"><span>ملاحظة</span><input id="nt" value="${esc(cart.notes)}"></label>
          <div id="under"></div>
          <button class="btn pri big" id="go">تأكيد البيع</button></div></div>`;

    const $ = s => main.querySelector(s);
    const tChk = K.checklist($('#tChk'));
    const tPh = K.photoPicker($('#tPh'));

    const calc = () => {
      const sub = cart.items.reduce((a, i) => a + i.qty * i.price, 0);
      const disc = Math.min(n($('#disc').value), sub);
      const total = Math.round((sub - disc) * 100) / 100;
      const tval = $('#trOn').checked ? n($('#tVal').value) : 0;
      const due = Math.round((total - tval) * 100) / 100;
      return { sub, disc, total, tval, due };
    };

    let under = [];
    const paintUnder = () => {
      main.querySelectorAll('.under').forEach(b => { b.textContent = under.find(u => u.i === +b.dataset.u)?.msg || ''; });
      $('#under').innerHTML = under.length ? '<div class="stop">لا يمكن إتمام البيع: السعر أقل من التكلفة. عدّل السعر أو طريقة الدفع.</div>' : '';
      $('#go').disabled = under.length > 0;
    };
    const onPlan = () => !cart.mixed && cart.method === 'installment';
    let planDraw = null;
    const drawPlan = () => {
      $('#cnT').innerHTML = onPlan() ? 'اسم العميل <b>*</b>' : 'اسم العميل';
      if (!onPlan()) { planDraw = null; $('#instBox').innerHTML = ''; return; }
      if (planDraw) planDraw(); else planDraw = K.planForm($('#instBox'), cart.plan, () => calc().due, drawFee);
    };
    const payNow = () => cart.mixed ? Object.entries(cart.pays).map(([method, v]) => ({ method, amount: n(v) })) : onPlan() ? K.planPays(cart.plan, calc().due) : [{ method: cart.method, amount: calc().due }];
    const watch = K.costWatch(() => ({ items: cart.items.map(i => ({ product_id: i.product_id, qty: i.qty, price: i.price })), discount: calc().disc, payments: payNow() }),
      list => { under = list; if (document.contains($('#go'))) paintUnder(); });
    const drawCart = () => {
      $('#cartBox').innerHTML = cart.items.length ? cart.items.map((it, i) => {
        const p = K.product(it.product_id) || {};
        const short = p.qty != null && it.qty > p.qty;
        return `<div class="cart-line" data-i="${i}"><div><div class="t" style="font-weight:600">${esc(it.name)}
            ${p.condition === 'used' ? '<span class="badge b-gold">مستعمل</span>' : ''}</div>
            ${short ? `<div class="small" style="color:var(--amber)">المتوفر في النظام <span class="num">${p.qty}</span> فقط</div>` : ''}</div>
          <b class="num">${money(it.qty * it.price)}</b>
          <div class="ctl"><div class="qty"><button type="button" data-a="dec">−</button><input data-f="qty" inputmode="numeric" value="${it.qty}"><button type="button" data-a="inc">+</button></div>
            <input class="price-in" data-f="price" inputmode="decimal" value="${it.price}" aria-label="السعر">
            ${needsSerial(p) || it.serial_no ? `<input data-f="serial_no" placeholder="الرقم التسلسلي" dir="ltr" style="width:170px" value="${esc(it.serial_no || '')}">` : ''}
            <button type="button" class="btn sm danger" data-a="rm">حذف</button></div><div class="under" data-u="${i}"></div></div>`;
      }).join('') : '<div class="empty">ابحث عن منتج أو امسح الباركود لإضافته</div>';
      drawTotals();
    };

    const drawTotals = () => {
      const c = calc();
      $('#totals').innerHTML = `<div class="total-box"><span>المجموع</span><span>${sar(c.sub)}</span></div>
        ${c.disc ? `<div class="total-box"><span>الخصم</span><span>− ${sar(c.disc)}</span></div>` : ''}
        <div class="total-box big"><span>الإجمالي</span><span>${sar(c.total)}</span></div>
        ${c.tval ? `<div class="total-box"><span>قيمة الاسكوتر القديم</span><span>− ${sar(c.tval)}</span></div>
          <div class="total-box" style="font-weight:700"><span>المطلوب من العميل</span><span>${sar(c.due)}</span></div>` : ''}`;
      drawPlan(); drawMix(); drawFee();
      paintUnder();
      $('#go').innerHTML = cart.items.length ? `تأكيد البيع — ${K.sarT(c.total)}` : 'تأكيد البيع';
    };

    const drawFee = () => {
      $('#feeBox').innerHTML = K.feeNote(payNow());
      watch();
    };
    const updateLeft = () => {
      const box = $('#left'); if (!box) return;
      const c = calc();
      const paid = Object.values(cart.pays).reduce((a, v) => a + n(v), 0);
      const left = Math.round((c.due - paid) * 100) / 100;
      box.innerHTML = `<span>${left >= 0 ? 'المتبقي' : 'زيادة'}</span><b style="color:${Math.abs(left) < 0.01 ? 'var(--green)' : 'var(--red)'}">${sar(Math.abs(left))}</b>`;
    };
    const drawMix = () => {
      if (!cart.mixed) { $('#mixBox').innerHTML = ''; return; }
      if (!$('#left')) {
        $('#mixBox').innerHTML = ['cash', 'card', 'tabby', 'tamara', 'transfer'].map(m => `<div class="pay-row"><span>${K.METHODS[m]}</span>
          <input data-m="${m}" inputmode="decimal" value="${esc(cart.pays[m] || '')}" placeholder="0"></div>`).join('') +
          '<div class="total-box" id="left"></div>';
      }
      updateLeft();
    };

    const add = p => {
      const ex = cart.items.find(i => i.product_id === p.id && !needsSerial(p));
      if (ex) ex.qty += 1;
      else cart.items.push({ product_id: p.id, name: p.name, qty: 1, price: Number(p.price), serial_no: p.condition === 'used' ? (p.serial_no || '') : '' });
      drawCart();
    };
    K.productSearch($('#q'), $('#res'), add);

    $('#cartBox').addEventListener('click', e => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const i = +b.closest('[data-i]').dataset.i, it = cart.items[i];
      if (b.dataset.a === 'inc') it.qty++;
      if (b.dataset.a === 'dec') it.qty = Math.max(1, it.qty - 1);
      if (b.dataset.a === 'rm') { cart.items.splice(i, 1); under = []; }
      drawCart();
    });
    $('#cartBox').addEventListener('change', e => {
      const f = e.target.dataset.f; if (!f) return;
      const it = cart.items[+e.target.closest('[data-i]').dataset.i];
      if (f === 'qty') it.qty = Math.max(1, Math.round(n(e.target.value)) || 1);
      if (f === 'price') it.price = Math.max(0, n(e.target.value));
      if (f === 'serial_no') { it.serial_no = e.target.value.trim(); return; }
      drawCart();
    });
    $('#mixBox').addEventListener('input', e => { const m = e.target.dataset.m; if (m) { cart.pays[m] = e.target.value; updateLeft(); drawFee(); } });
    K.seg(main, '#meth', v => { cart.mixed = v === 'mixed'; if (!cart.mixed) cart.method = v; drawPlan(); drawMix(); drawFee(); });
    $('#disc').addEventListener('input', () => { cart.discount = n($('#disc').value); drawTotals(); });
    $('#tVal').addEventListener('input', drawTotals);
    $('#trOn').addEventListener('change', () => { $('#trBox').classList.toggle('hide', !$('#trOn').checked); drawTotals(); });
    ['cn', 'cp', 'nt'].forEach(id => $('#' + id).addEventListener('input', () => {
      cart.customer_name = $('#cn').value; cart.customer_phone = $('#cp').value; cart.notes = $('#nt').value; }));
    $('#clear').onclick = async () => { if (await K.ask('تفريغ السلة وبدء بيع جديد؟')) { K.cart = newCart(); K.render(); } };

    $('#go').onclick = e => K.busy(e.currentTarget, async () => {
      if (!cart.items.length) throw new Error('السلة فارغة');
      const c = calc();
      if (cart.items.some(i => !(i.price >= 0))) throw new Error('راجع الأسعار');
      let tradein = null;
      if ($('#trOn').checked) {
        if (!K.val(main, '#tDev') || c.tval <= 0) throw new Error('اكتب الاسكوتر القديم وقيمته');
        if (!K.val(main, '#cn')) throw new Error('اكتب اسم العميل (هو بائع الاسكوتر القديم)');
        if (c.tval > c.total) throw new Error('قيمة الاسكوتر القديم أكبر من الفاتورة — سجّلها من شاشة شراء مستعمل');
        if (tPh.pending()) throw new Error('انتظر حتى تكتمل الصور');
        tradein = { device: K.val(main, '#tDev'), category: K.val(main, '#tCat'), value: c.tval, resale_price: n($('#tRes').value),
          serial_no: K.val(main, '#tSer'), seller_id_no: K.val(main, '#tId'), condition_notes: K.val(main, '#tNote'),
          checklist: tChk(), photos: tPh.paths() };
      }
      let payments, installments;
      if (onPlan()) {
        if (!K.val(main, '#cn')) throw new Error('اكتب اسم العميل لبيع الأقساط');
        installments = K.planCheck(cart.plan, c.due); payments = K.planPays(cart.plan, c.due);
      } else if (cart.mixed) {
        payments = Object.entries(cart.pays).map(([method, v]) => ({ method, amount: n(v) })).filter(x => x.amount > 0);
        const paid = payments.reduce((a, x) => a + x.amount, 0);
        if (Math.abs(paid - c.due) > 0.009) throw new Error(`مجموع الدفعات ${K.sarT(paid)} لا يساوي المطلوب ${K.sarT(c.due)}`);
      } else payments = c.due > 0 ? [{ method: cart.method, amount: c.due }] : [];
      const res = await K.rpc('create_sale', { p: {
        client_uid: cart.uid, customer_name: K.val(main, '#cn'), customer_phone: K.val(main, '#cp'), discount: c.disc,
        notes: K.val(main, '#nt'), items: cart.items.map(i => ({ product_id: i.product_id, qty: i.qty, price: i.price, serial_no: i.serial_no })),
        payments, installments, tradein } });
      K.cart = newCart();
      K.toast(`تم البيع ${res.no}`);
      if (installments) K.checkDue(true);
      K.loadProducts().catch(() => {});
      K.go(`#receipt/${res.id}`);
    });
    drawCart();
    if (matchMedia('(min-width:761px)').matches) $('#q').focus();
  };

  // ───────── receipt / sale detail
  K.views.receipt = async (main, id) => {
    const sb = K.sb;
    const [sale, items, pays, trs] = await Promise.all([
      K.q(sb.from('sales').select('*').eq('id', id).single()),
      K.q(sb.from('sale_items').select('*').eq('sale_id', id).order('id')),
      K.q(sb.from('sale_payments').select('*').eq('sale_id', id).order('id')),
      K.q(sb.from('tradeins').select('*').eq('sale_id', id))]);
    if (sale.return_of) return K.returnReceipt(main, sale, items, pays);
    const rets = await K.returnsOf(id), whole = items.length && items.every(i => (rets.back[i.id] || 0) >= i.qty);
    let profit = null;
    const fees = pays.filter(p => Number(p.fee) > 0), fee = fees.reduce((a, p) => a + Number(p.fee), 0);
    if (K.isOwner() && items.length) {
      const costs = await K.q(sb.from('sale_item_costs').select('*').in('sale_item_id', items.map(i => i.id)));
      const cm = Object.fromEntries(costs.map(c => [c.sale_item_id, Number(c.unit_cost)]));
      profit = items.reduce((a, i) => a + Number(i.line_total) - i.qty * (cm[i.id] || 0), 0) - Number(sale.discount) - fee;
    }
    const tr = trs[0], plan = pays.some(p => p.method === 'installment') ? await K.planOf(id) : null, warranty = whole ? { html: '', text: '' } : await K.warranty(items);
    const body = `<div class="receipt">${K.receiptHead()}<hr>
      <div class="c"><b>إيصال بيع</b> — <span class="num">${esc(sale.no)}</span><br><span class="small">${K.dt(sale.created_at)}</span></div>
      ${sale.customer_name ? `<div>العميل: ${esc(sale.customer_name)} ${sale.customer_phone ? `<span class="num">${esc(sale.customer_phone)}</span>` : ''}</div>` : ''}
      <hr><table>${items.map(i => `<tr><td>${esc(i.name)}${i.serial_no ? `<br><small class="num">SN: ${esc(i.serial_no)}</small>` : ''}</td>
        <td class="r num">${i.qty} × ${money(i.price)}</td><td class="r num">${money(i.line_total)}</td></tr>`).join('')}</table><hr>
      <table><tr><td>المجموع</td><td class="r num">${money(sale.subtotal)}</td></tr>
        ${Number(sale.discount) ? `<tr><td>الخصم</td><td class="r num">− ${money(sale.discount)}</td></tr>` : ''}
        <tr><td><b>الإجمالي</b></td><td class="r num"><b>${money(sale.total)} ر.س</b></td></tr>
        ${pays.map(p => `<tr><td>${plan ? (p.method === 'installment' ? 'الباقي أقساط' : p.method === 'tradein' ? K.METHODS.tradein : `الدفعة الأولى (${K.METHODS[p.method]})`) : K.METHODS[p.method]}</td><td class="r num">${money(p.amount)}</td></tr>`).join('')}</table>
      ${K.planReceipt(plan)}
      ${tr ? `<hr><div class="small">اسكوتر مستلم بالاستبدال: ${esc(tr.device)} — <span class="num">${money(tr.value)}</span> ر.س</div>` : ''}
      ${rets.list.length ? `<hr><div class="c"><b>${whole ? 'فاتورة مسترجعة' : 'استرجاع جزئي'}</b><br>${plan ? 'قيمة الراجع' : 'رجع للعميل'} <span class="num">${money(rets.total)}</span> ر.س <span class="small num">(${rets.list.map(r => esc(r.no)).join('، ')})</span></div>` : ''}
      ${warranty.html}
      ${K.settings.receipt_note ? `<hr><div class="c small">${esc(K.settings.receipt_note)}</div>` : ''}
      <div class="c small" style="margin-top:8px">شكراً لزيارتكم</div></div>`;
    const waText = `${K.settings.shop_name || 'كيان مكس'}\nإيصال ${sale.no} — ${K.date(sale.created_at)}\n` +
      items.map(i => `• ${i.name} × ${i.qty} = ${money(i.line_total)}`).join('\n') +
      (Number(sale.discount) ? `\nالخصم: ${money(sale.discount)}` : '') + `\nالإجمالي: ${money(sale.total)} ر.س${warranty.text}\nشكراً لزيارتكم`;
    main.innerHTML = `<div class="head"><div><h1>إيصال <span class="num">${esc(sale.no)}</span></h1>
      <div class="muted">${sale.job_id ? 'قطع صيانة · ' : ''}${K.esc(K.who(sale.created_by))}</div></div>
      <div class="row"><a class="btn pri" href="#sale">${K.I.plus} بيع جديد</a></div></div>
      <div class="split"><div>${body}</div>
        <div class="card stack"><div class="row"><button class="btn" id="pr">${K.I.print} طباعة</button>
          ${sale.customer_phone ? `<a class="btn" target="_blank" rel="noopener" href="${esc(K.waLink(sale.customer_phone, waText))}">${K.I.wa} واتساب</a>` : ''}
          ${K.isOwner() && items.length && !whole ? `<a class="btn" id="ret" href="#return/${sale.id}">استرجاع</a>` : ''}</div>
          ${fees.map(p => `<div class="between"><span class="muted">عمولة ${K.METHODS[p.method]}</span><span>− ${sar(p.fee)}</span></div>`).join('')}
          ${fee ? `<div class="between"><span class="muted">الصافي للمحل</span><b>${sar(Number(sale.total) - fee)}</b></div>` : ''}
          ${profit != null ? `<div class="between"><span class="muted">ربح الفاتورة${rets.list.length ? ' قبل الاسترجاع' : ''}</span><b style="color:${profit >= 0 ? 'var(--green)' : 'var(--red)'}">${sar(profit)}</b></div>` : ''}
          ${sale.notes ? `<div><span class="muted">ملاحظة:</span> ${esc(sale.notes)}</div>` : ''}
          ${tr ? `<a class="btn gold" href="#tradein/${tr.id}">الاسكوتر المستعمل ${esc(tr.no)}</a>` : ''}
          ${sale.job_id ? `<a class="btn" href="#job/${sale.job_id}">${K.I.jobs} عملية الصيانة</a>` : ''}
          ${plan ? `<a class="btn" id="pl" href="#plan/${sale.id}">${K.I.installments} متابعة الأقساط</a>` : ''}
          ${K.returnLinks(rets)}
          ${K.isOwner() && !sale.job_id ? '<button class="btn danger" id="void">حذف الفاتورة</button>' : ''}</div></div>`;
    main.querySelector('#pr').onclick = () => K.print(body);
    const v = main.querySelector('#void');
    if (v) v.onclick = async () => {
      if (!(await K.ask(plan?.payments.length ? 'حذف الفاتورة وأقساطها والدفعات المستلمة عليها؟' : rets.list.length ? 'حذف الفاتورة والاسترجاع المسجل عليها؟' : 'حذف الفاتورة وإرجاع المنتجات للمخزون؟', { ok: 'حذف', danger: true }))) return;
      await K.busy(v, async () => { await K.rpc('void_sale', { p_id: sale.id, p_reason: '' }); K.toast('حُذفت الفاتورة'); await K.loadProducts(); if (plan) K.checkDue(true); K.goneTo('#log'); });
    };
  };
})();
