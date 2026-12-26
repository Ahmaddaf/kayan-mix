// Kayan Mix — returns on earlier invoices (owner only): what came back, its condition, how it was paid back, and why
(() => {
  const { esc, sar, money, n } = K;
  const sb = () => K.sb;
  const REASONS = [['العميل غيّر رأيه', 'ok'], ['فيه عطل', 'bad'], ['صنف غلط', 'ok']];

  // returns of an invoice, with how many pieces of each line already came back
  K.returnsOf = async saleId => {
    const list = await K.q(sb().from('sales').select('*').eq('return_of', saleId).order('id'));
    const items = list.length ? await K.q(sb().from('sale_items').select('return_of,qty').in('sale_id', list.map(r => r.id))) : [];
    const back = {}; items.forEach(i => { back[i.return_of] = (back[i.return_of] || 0) - i.qty; });
    return { list, back, total: list.reduce((a, r) => a - Number(r.total), 0) };
  };
  K.returnLinks = rets => rets.list.map(r => `<a class="btn" href="#receipt/${r.id}">استرجاع <span class="num">${esc(r.no)}</span> · ${sar(-r.total)}</a>`).join('');

  // ───────── the return screen
  K.views.return = async (main, id) => {
    if (!K.isOwner()) throw new Error('الاسترجاع لصاحب المحل فقط');
    const [sale, items, pays, rets] = await Promise.all([
      K.q(sb().from('sales').select('*').eq('id', id).single()),
      K.q(sb().from('sale_items').select('*').eq('sale_id', id).order('id')),
      K.q(sb().from('sale_payments').select('*').eq('sale_id', id).order('id')), K.returnsOf(id)]);
    const plan = pays.some(p => p.method === 'installment') ? await K.planOf(id) : null, owes = plan ? Math.round(plan.lines.reduce((a, x) => a + Number(x.remain), 0) * 100) / 100 : 0;
    const lines = items.map(i => ({ ...i, left: i.qty - (rets.back[i.id] || 0) })).filter(i => i.left > 0);
    if (sale.return_of || !lines.length) throw new Error('هذه الفاتورة مسترجعة كاملة');
    lines.forEach(l => { l.back = lines.length === 1 ? l.left : 0; });
    const uid = K.uid(), methods = [...new Set(pays.map(p => p.method))], trade = !plan && methods.includes('tradein');
    const fee = pays.reduce((a, p) => a + Number(p.fee || 0), 0), app = methods.filter(m => K.feeRate(m) > 0).map(m => K.METHODS[m]).join(' و');
    const same = trade ? 'يرجع له اسكوتره القديم والباقي' : methods.length > 1 ? `كما دفع: ${methods.map(m => K.METHODS[m]).join(' + ')}` : K.METHODS[methods[0] || 'cash'];
    const opts = plan ? [['cash', K.METHODS.cash], ['transfer', K.METHODS.transfer]] : [['same', same], ...['cash', 'transfer'].filter(m => methods.length !== 1 || m !== methods[0]).map(m => [m, K.METHODS[m]])];
    let cond = '', method = opts[0][0], typed = false;
    const all = () => lines.every(l => l.back === l.qty) && lines.length === items.length;
    const max = () => {
      const gross = lines.reduce((a, l) => a + l.back * Number(l.price), 0), sub = Number(sale.subtotal);
      return Math.min(sub > 0 ? Math.round(gross * Number(sale.total) / sub * 100) / 100 : 0, Math.round((Number(sale.total) - rets.total) * 100) / 100);
    };
    main.innerHTML = `<div class="head"><div><h1>استرجاع</h1><div class="muted">من الفاتورة <span class="num">${esc(sale.no)}</span> · ${K.date(sale.created_at)}</div></div>
      <a class="btn" href="#receipt/${sale.id}">الفاتورة</a></div>
      <div class="split"><div class="card stack"><div class="between"><h2 style="margin:0">الصنف الراجع</h2>${lines.length > 1 ? '<button class="btn sm" id="all">الفاتورة كلها</button>' : ''}</div><div class="list" id="ls"></div></div>
      <div class="card stack">
        <div class="field"><span>السبب <b>*</b></span><div class="chips" id="rc">${REASONS.map(([t]) => `<button type="button" class="chip" data-r="${t}">${t}</button>`).join('')}</div>
          <input id="rs" placeholder="اكتب السبب" aria-label="سبب الاسترجاع"></div>
        <div class="field"><span>حالة البضاعة <b>*</b></span><div class="seg" id="cd"><button type="button" data-v="ok">سليمة، ترجع للمخزون</button><button type="button" data-v="bad">تالفة، لا ترجع</button></div></div>
        <div class="field"><span>طريقة إرجاع المبلغ</span><div class="seg" id="mt">${opts.map(([k, t], i) => `<button type="button" data-v="${k}" class="${i ? '' : 'on'}">${t}</button>`).join('')}</div></div>
        <label class="field"><span>${plan ? 'قيمة الراجع' : 'المبلغ الراجع للعميل'}</span><input id="am" inputmode="decimal"></label>
        <div class="small muted" id="nt"></div>
        <button class="btn pri big" id="go">تأكيد الاسترجاع</button></div></div>`;
    const $ = s => main.querySelector(s);
    const note = () => {
      const t = [], v = $('#am').value.trim() === '' ? 0 : n($('#am').value);
      if (plan && v > 0) t.push(`${owes > 0 ? `يُخصم ${K.sarT(Math.min(v, owes))} من الأقساط الباقية عليه` : 'العميل سدّد أقساطه'}، ${v > owes ? `ويرجع له ${K.sarT(Math.round((v - owes) * 100) / 100)}.` : 'ولا يرجع له مبلغ.'}`);
      if (fee && method === 'same') t.push(`أرجع المبلغ للعميل من تطبيق ${app} أيضاً، البرنامج يسجّل فقط.`);
      if (fee && method !== 'same') t.push(`عمولة ${app} تبقى محسوبة على المحل.`);
      if (cond === 'bad') t.push('التالف لا يدخل المخزون، وتكلفته تُحسب خسارة.');
      $('#nt').textContent = t.join(' ');
    };
    const draw = () => {
      $('#ls').innerHTML = lines.map((l, i) => `<div class="item" style="cursor:default"><div class="grow"><div class="t">${esc(l.name)}</div>
        <div class="s">${l.left === l.qty ? 'في الفاتورة' : 'الباقي'} <span class="num">${l.left}</span> · <span class="num">${money(l.price)}</span> ر.س</div></div>
        <div class="qty"><button type="button" data-d="1" data-i="${i}" aria-label="زيادة">+</button><input class="num" value="${l.back}" readonly aria-label="الكمية الراجعة"><button type="button" data-d="-1" data-i="${i}" aria-label="نقص">−</button></div></div>`).join('');
      if (!typed) $('#am').value = max() || '';
      note();
    };
    $('#ls').addEventListener('click', e => {
      const b = e.target.closest('[data-d]'); if (!b) return;
      const l = lines[b.dataset.i]; l.back = Math.min(l.left, Math.max(0, l.back + Number(b.dataset.d))); typed = false; draw();
    });
    if ($('#all')) $('#all').onclick = () => { lines.forEach(l => { l.back = l.left; }); typed = false; draw(); };
    const setCond = v => { cond = v; main.querySelectorAll('#cd button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); note(); };
    const chip = () => main.querySelectorAll('#rc .chip').forEach(c => c.classList.toggle('on', c.dataset.r === $('#rs').value.trim()));
    $('#rc').addEventListener('click', e => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      $('#rs').value = b.dataset.r; chip(); setCond(REASONS.find(r => r[0] === b.dataset.r)[1]);
    });
    $('#rs').addEventListener('input', chip);
    $('#am').addEventListener('input', () => { typed = $('#am').value.trim() !== ''; note(); });
    K.seg(main, '#cd', setCond);
    K.seg(main, '#mt', v => { method = v; note(); });
    $('#go').onclick = e => K.busy(e.currentTarget, async () => {
      const back = lines.filter(l => l.back > 0), top = max(), amount = $('#am').value.trim() === '' ? top : Math.round(n($('#am').value) * 100) / 100;
      if (!back.length) throw new Error('حدد الصنف الراجع');
      const reason = $('#rs').value.trim();
      if (!reason) throw new Error('اكتب سبب الاسترجاع');
      if (!cond) throw new Error('حدد حالة البضاعة: سليمة أو تالفة');
      if (amount > top) throw new Error(`المبلغ أكبر من قيمة الراجع ${K.sarT(top)}`);
      if (amount < 0 || (!amount && top)) throw new Error('اكتب المبلغ الراجع للعميل');
      if (trade && method === 'same' && (!all() || amount !== Number(sale.total))) throw new Error('إرجاع الاسكوتر القديم يكون مع إرجاع الفاتورة كاملة. اختر كاش أو تحويل');
      if (!(await K.ask(`استرجاع ${back.map(l => `${l.name}${l.back > 1 ? ` × ${l.back}` : ''}`).join('، ')} ${plan ? 'بقيمة' : 'وإرجاع'} ${K.sarT(amount)}؟`, { ok: 'استرجاع', danger: true }))) return;
      const r = await K.rpc('create_return', { p: { client_uid: uid, sale_id: sale.id, items: back.map(l => ({ id: l.id, qty: l.back })), amount, method, reason, restock: cond === 'ok' } });
      K.toast(`تم الاسترجاع ${r.no}`);
      await K.loadProducts().catch(() => {});
      if (plan) K.checkDue(true);
      K.goneTo(`#receipt/${r.id}`);
    });
    draw();
  };

  // ───────── the return's own receipt
  K.returnReceipt = async (main, ret, items, pays) => {
    const sale = await K.q(sb().from('sales').select('id,no,created_at').eq('id', ret.return_of).single());
    const body = `<div class="receipt">${K.receiptHead()}<hr>
      <div class="c"><b>فاتورة استرجاع</b> — <span class="num">${esc(ret.no)}</span><br><span class="small">${K.dt(ret.created_at)}</span></div>
      <div>من الفاتورة: <span class="num">${esc(sale.no)}</span> <span class="small">(${K.date(sale.created_at)})</span></div>
      ${ret.customer_name ? `<div>العميل: ${esc(ret.customer_name)} ${ret.customer_phone ? `<span class="num">${esc(ret.customer_phone)}</span>` : ''}</div>` : ''}
      <hr><table>${items.map(i => `<tr><td>${esc(i.name)}${i.serial_no ? `<br><small class="num">SN: ${esc(i.serial_no)}</small>` : ''}</td>
        <td class="r num">${-i.qty} × ${money(i.price)}</td><td class="r num">${money(-i.line_total)}</td></tr>`).join('')}</table><hr>
      <table>${Number(ret.discount) ? `<tr><td>الخصم</td><td class="r num">− ${money(-ret.discount)}</td></tr>` : ''}
        <tr><td><b>${pays.some(p => p.method === 'installment') ? 'قيمة الراجع' : 'المبلغ الراجع للعميل'}</b></td><td class="r num"><b>${money(-ret.total)} ر.س</b></td></tr>
        ${pays.map(p => `<tr><td>${p.method === 'tradein' ? 'اسكوتره القديم' : p.method === 'installment' ? 'خُصم من الأقساط' : K.METHODS[p.method]}</td><td class="r num">${money(-p.amount)}</td></tr>`).join('')}</table>
      <hr><div>سبب الاسترجاع: ${esc(ret.return_reason)}</div></div>`;
    main.innerHTML = `<div class="head"><div><h1>استرجاع <span class="num">${esc(ret.no)}</span></h1><div class="muted">${esc(K.who(ret.created_by))}</div></div></div>
      <div class="split"><div>${body}</div><div class="card stack"><div class="row"><button class="btn" id="pr">${K.I.print} طباعة</button>
        <a class="btn" href="#receipt/${sale.id}">الفاتورة الأصلية <span class="num">${esc(sale.no)}</span></a></div>
        <div class="between"><span class="muted">البضاعة</span><b>${ret.restocked ? 'رجعت للمخزون' : 'تالفة، لم تدخل المخزون'}</b></div>
        ${K.isOwner() ? '<button class="btn danger" id="void">حذف الاسترجاع</button>' : ''}</div></div>`;
    main.querySelector('#pr').onclick = () => K.print(body);
    const v = main.querySelector('#void');
    if (v) v.onclick = async () => {
      if (!(await K.ask('حذف الاسترجاع وإعادة الفاتورة كما كانت؟', { ok: 'حذف', danger: true }))) return;
      await K.busy(v, async () => { await K.rpc('void_sale', { p_id: ret.id, p_reason: '' }); K.toast('حُذف الاسترجاع'); await K.loadProducts(); K.checkDue(true); K.goneTo(`#receipt/${sale.id}`); });
    };
  };
})();
