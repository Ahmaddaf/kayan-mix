// Kayan Mix — purchases and trade-ins / used purchases
(() => {
  const { esc, sar, money, n } = K;
  const sb = () => K.sb;

  // ───────── purchases
  const newPur = () => ({ uid: K.uid(), lines: [] });
  K.pur = K.pur || newPur();

  K.views.purchase = async (main, id) => {
    if (id) return purchaseDetail(main, id);
    const pur = K.pur;
    const recent = await K.q(sb().from('purchases').select('*').order('created_at', { ascending: false }).limit(15));
    const suppliers = [...new Set(recent.map(r => r.supplier).filter(Boolean))];
    main.innerHTML = `<div class="head"><h1>فاتورة شراء</h1><button class="btn ghost" id="clr">تفريغ</button></div>
      <div class="split"><div class="card stack">
        <div class="grid g2"><label class="field"><span>المورد</span><input id="sup" list="supL"><datalist id="supL">${suppliers.map(s => `<option value="${esc(s)}">`).join('')}</datalist></label>
          <label class="field"><span>رقم فاتورة المورد</span><input id="ref" dir="ltr"></label></div>
        <div class="search">${K.I.search}<input id="q" placeholder="ابحث عن منتج موجود لإضافته" autocomplete="off"></div>
        <div id="res" class="results hide"></div>
        <button class="btn" id="newP" type="button">${K.I.plus} منتج جديد غير موجود</button>
        <div id="lines"></div></div>
      <div class="card stack">
        <label class="field"><span>مصاريف شحن ونقل وجمارك (تُوزع على تكلفة المنتجات)</span><input id="ext" inputmode="decimal"></label>
        <div><div class="field"><span>طريقة الدفع للمورد</span></div><div class="seg" id="pm">
          ${['cash', 'card', 'transfer', 'credit'].map((m, i) => `<button type="button" data-v="${m}" class="${i ? '' : 'on'}">${K.METHODS[m]}</button>`).join('')}</div></div>
        <div><div class="field"><span>صورة فاتورة المورد</span></div><div class="photos" id="ph"></div></div>
        <label class="field"><span>ملاحظة</span><input id="nt"></label>
        <div id="tot"></div>
        <button class="btn pri big" id="save">حفظ فاتورة الشراء</button></div></div>
      <div class="card" style="margin-top:14px"><h2>آخر المشتريات</h2><div class="list">
        ${recent.map(r => `<a class="item" href="#purchase/${r.id}"><span class="ico purchase">ش</span><div class="grow">
          <div class="t">${esc(r.supplier || 'مورد')}</div><div class="s"><span class="num">${esc(r.no)}</span> · ${K.dt(r.created_at)} · ${K.METHODS[r.pay_method]}</div></div>
          <div style="text-align:end"><div class="amt">${sar(r.total)}</div>${r.status === 'void' ? '<span class="badge b-red">ملغاة</span>' : ''}</div></a>`).join('') || '<div class="empty">لا مشتريات بعد</div>'}</div></div>`;
    const $ = s => main.querySelector(s);
    const ph = K.photoPicker($('#ph'));
    const getPm = K.seg(main, '#pm');

    const draw = () => {
      $('#lines').innerHTML = pur.lines.length ? `<div class="list">${pur.lines.map((l, i) => `<div class="cart-line" data-i="${i}">
        <div>${l.product_id ? `<b>${esc(l.name)}</b>` : `<div class="grid g2"><input data-f="name" placeholder="اسم المنتج الجديد *" value="${esc(l.name)}">
          <select data-f="category">${K.catOptions(l.category)}</select><input data-f="barcode" placeholder="الباركود (اختياري)" dir="ltr" value="${esc(l.barcode || '')}"></div>`}</div>
        <b class="num">${money(l.qty * l.unit_cost)}</b>
        <div class="ctl"><label class="field"><span>الكمية</span><input data-f="qty" inputmode="numeric" value="${l.qty}" style="width:80px"></label>
          <label class="field"><span>سعر الشراء للوحدة</span><input data-f="unit_cost" inputmode="decimal" value="${l.unit_cost || ''}" style="width:120px"></label>
          <label class="field"><span>سعر البيع${l.product_id ? ' (لتغييره)' : ''}</span><input data-f="sale_price" inputmode="decimal" value="${l.sale_price || ''}" style="width:120px"></label>
          <button type="button" class="btn sm danger" data-rm style="align-self:flex-end">حذف</button></div></div>`).join('')}</div>`
        : '<div class="empty">أضف المنتجات المشتراة</div>';
      tot();
    };
    const tot = () => {
      const items = pur.lines.reduce((a, l) => a + l.qty * l.unit_cost, 0), ext = n($('#ext').value);
      $('#tot').innerHTML = `<div class="total-box"><span>المنتجات</span><span>${sar(items)}</span></div>
        ${ext ? `<div class="total-box"><span>مصاريف إضافية</span><span>${sar(ext)}</span></div>` : ''}
        <div class="total-box big"><span>إجمالي الفاتورة</span><span>${sar(items + ext)}</span></div>`;
    };
    K.productSearch($('#q'), $('#res'), p => { pur.lines.push({ product_id: p.id, name: p.name, qty: 1, unit_cost: K.costs[p.id] || 0, sale_price: '' }); draw(); },
      { filter: p => p.condition === 'new' });
    $('#newP').onclick = () => { pur.lines.push({ product_id: null, name: '', category: 'قطع غيار', qty: 1, unit_cost: 0, sale_price: '' }); draw(); };
    $('#lines').addEventListener('input', e => {
      const f = e.target.dataset.f; if (!f) return;
      const l = pur.lines[+e.target.closest('[data-i]').dataset.i];
      l[f] = ['qty', 'unit_cost'].includes(f) ? n(e.target.value) : e.target.value;
      if (f === 'qty' || f === 'unit_cost') { e.target.closest('.cart-line').querySelector('b.num').textContent = money(l.qty * l.unit_cost); tot(); }
    });
    $('#lines').addEventListener('click', e => { if (e.target.closest('[data-rm]')) { pur.lines.splice(+e.target.closest('[data-i]').dataset.i, 1); draw(); } });
    $('#ext').addEventListener('input', tot);
    $('#clr').onclick = () => { K.pur = newPur(); K.render(); };
    $('#save').onclick = e => K.busy(e.currentTarget, async () => {
      if (!pur.lines.length) throw new Error('أضف منتجاً واحداً على الأقل');
      for (const l of pur.lines) {
        if (!l.product_id && !l.name.trim()) throw new Error('اكتب اسم المنتج الجديد');
        if (!(l.qty >= 1)) throw new Error('راجع الكميات');
      }
      if (ph.pending()) throw new Error('انتظر حتى تكتمل الصور');
      const res = await K.rpc('create_purchase', { p: {
        client_uid: pur.uid, supplier: K.val(main, '#sup'), invoice_ref: K.val(main, '#ref'), extra: n($('#ext').value),
        pay_method: getPm(), notes: K.val(main, '#nt'), photos: ph.paths(),
        items: pur.lines.map(l => l.product_id
          ? { product_id: l.product_id, qty: Math.round(l.qty), unit_cost: l.unit_cost, sale_price: n(l.sale_price) }
          : { new_product: { name: l.name.trim(), category: l.category, barcode: (l.barcode || '').trim(), price: n(l.sale_price) },
              qty: Math.round(l.qty), unit_cost: l.unit_cost }) } });
      K.pur = newPur();
      K.toast(`حُفظت ${res.no} وزاد المخزون`);
      await K.loadProducts();
      K.go(`#purchase/${res.id}`);
    });
    draw();
  };

  const purchaseDetail = async (main, id) => {
    const [p, items] = await Promise.all([K.q(sb().from('purchases').select('*').eq('id', id).single()),
      K.q(sb().from('purchase_items').select('*').eq('purchase_id', id).order('id'))]);
    main.innerHTML = `<div class="head"><div><h1>شراء <span class="num">${esc(p.no)}</span></h1>
      <div class="muted">${esc(p.supplier || 'مورد')} · ${K.dt(p.created_at)} · ${esc(K.who(p.created_by))}</div></div>
      <a class="btn pri" href="#purchase">${K.I.plus} فاتورة جديدة</a></div>
      ${p.status === 'void' ? `<div class="card" style="margin-bottom:14px;border-color:var(--red)">ملغاة${p.void_reason ? ' — ' + esc(p.void_reason) : ''}. الكميات خُصمت من المخزون.</div>` : ''}
      <div class="split"><div class="card"><div class="scroll"><table class="tbl"><thead><tr><th>المنتج</th><th class="r">الكمية</th><th class="r">سعر الوحدة</th><th class="r">التكلفة مع المصاريف</th><th class="r">الإجمالي</th></tr></thead>
        <tbody>${items.map(i => `<tr><td>${esc(i.name)}</td><td class="r num">${i.qty}</td><td class="r num">${money(i.unit_cost)}</td>
        <td class="r num">${money(i.landed_cost)}</td><td class="r num">${money(i.line_total)}</td></tr>`).join('')}</tbody></table></div>
        <div class="total-box"><span>المنتجات</span><span>${sar(p.items_total)}</span></div>
        ${Number(p.extra) ? `<div class="total-box"><span>مصاريف إضافية</span><span>${sar(p.extra)}</span></div>` : ''}
        <div class="total-box big"><span>الإجمالي</span><span>${sar(p.total)}</span></div></div>
      <div class="card stack"><div class="between"><span class="muted">طريقة الدفع</span><b>${K.METHODS[p.pay_method]}</b></div>
        ${p.invoice_ref ? `<div class="between"><span class="muted">رقم فاتورة المورد</span><b class="num">${esc(p.invoice_ref)}</b></div>` : ''}
        ${p.notes ? `<div>${esc(p.notes)}</div>` : ''}<div class="photos" id="ph"></div>
        ${K.isOwner() && p.status === 'done' ? '<button class="btn danger" id="void">إلغاء الفاتورة</button>' : ''}</div></div>`;
    K.showPhotos(main.querySelector('#ph'), p.photos);
    const v = main.querySelector('#void');
    if (v) v.onclick = async () => {
      const r = await K.ask('إلغاء فاتورة الشراء وخصم كمياتها من المخزون؟', { ok: 'إلغاء', danger: true, input: 'السبب' });
      if (r === null) return;
      await K.busy(v, async () => { await K.rpc('void_purchase', { p_id: p.id, p_reason: r }); await K.loadProducts(); K.render(); });
    };
  };

  // ───────── trade-ins / used purchases
  K.views.tradein = async (main, id) => {
    if (id) return tradeinDetail(main, id);
    const recent = await K.q(sb().from('tradeins').select('*').order('created_at', { ascending: false }).limit(20));
    const uid = K.uid();
    main.innerHTML = `<div class="head"><div><h1>شراء مستعمل</h1><div class="muted">الاستبدال مع بيع اسكوتر جديد يُسجّل من شاشة البيع.</div></div>
      <a class="btn" href="#sale">${K.I.tradein} استبدال مع بيع</a></div>
      <div class="split"><div class="card stack">
        <h2>البائع</h2>
        <div class="grid g2"><label class="field"><span>الاسم <b>*</b></span><input id="sn" required></label>
          <label class="field"><span>الجوال</span><input id="sp" inputmode="tel" dir="ltr"></label>
          <label class="field"><span>رقم الهوية / الإقامة</span><input id="si" inputmode="numeric" dir="ltr"></label></div>
        <h2>الاسكوتر</h2>
        <div class="grid g2"><label class="field"><span>الاسكوتر <b>*</b></span><input id="dv" required placeholder="مثال: دباب 60V أحمر"></label>
          <label class="field"><span>القسم</span><select id="ct">${K.catOptions('سكوترات كهربائية')}</select></label>
          <label class="field"><span>الرقم التسلسلي / الشاسيه</span><input id="sr" dir="ltr"></label></div>
        <div id="chk"></div>
        <label class="field"><span>ملاحظات الحالة</span><textarea id="cn"></textarea></label>
        <div><div class="field"><span>صور الاسكوتر</span></div><div class="photos" id="ph"></div></div></div>
      <div class="card stack">
        <label class="field"><span>المبلغ المدفوع للبائع <b>*</b></span><input id="vl" inputmode="decimal"></label>
        <div><div class="field"><span>طريقة الدفع</span></div><div class="seg" id="pm"><button type="button" data-v="cash" class="on">كاش</button><button type="button" data-v="transfer">تحويل</button></div></div>
        <label class="field"><span>سعر البيع المتوقع</span><input id="rs" inputmode="decimal"></label>
        <label class="row small"><input type="checkbox" id="ack"> البائع أقرّ بأن الاسكوتر ملكه وخالٍ من أي مطالبات</label>
        <button class="btn pri big" id="save">حفظ الشراء</button></div></div>
      <div class="card" style="margin-top:14px"><h2>آخر الاستبدالات والمستعمل</h2><div class="list">
        ${recent.map(t => `<a class="item" href="#tradein/${t.id}"><span class="ico tradein">س</span><div class="grow">
          <div class="t">${esc(t.device)}</div><div class="s"><span class="num">${esc(t.no)}</span> · ${t.kind === 'exchange' ? 'استبدال' : 'شراء مستعمل'} · ${esc(t.seller_name)} · ${K.dt(t.created_at)}</div></div>
          <div style="text-align:end"><div class="amt">${sar(t.value)}</div>${t.status === 'void' ? '<span class="badge b-red">ملغاة</span>' : ''}</div></a>`).join('') || '<div class="empty">لا عمليات بعد</div>'}</div></div>`;
    const $ = s => main.querySelector(s);
    const chk = K.checklist($('#chk')), ph = K.photoPicker($('#ph')), pm = K.seg(main, '#pm');
    $('#save').onclick = e => K.busy(e.currentTarget, async () => {
      if (!K.val(main, '#sn') || !K.val(main, '#dv')) throw new Error('اكتب اسم البائع ونوع الاسكوتر');
      if (!(n($('#vl').value) > 0)) throw new Error('اكتب المبلغ المدفوع');
      if (!$('#ack').checked) throw new Error('أكّد إقرار البائع بملكية الاسكوتر');
      if (ph.pending()) throw new Error('انتظر حتى تكتمل الصور');
      const res = await K.rpc('create_tradein', { p: { client_uid: uid, seller_name: K.val(main, '#sn'), seller_phone: K.val(main, '#sp'),
        seller_id_no: K.val(main, '#si'), device: K.val(main, '#dv'), category: K.val(main, '#ct'), serial_no: K.val(main, '#sr'),
        checklist: chk(), condition_notes: K.val(main, '#cn'), photos: ph.paths(), value: n($('#vl').value), pay_method: pm(),
        resale_price: n($('#rs').value) } });
      K.toast(`حُفظ ${res.no} ودخل الاسكوتر المخزون`);
      await K.loadProducts();
      K.go(`#tradein/${res.id}`);
    });
  };

  const tradeinDetail = async (main, id) => {
    const t = await K.q(sb().from('tradeins').select('*').eq('id', id).single());
    const [prod, sold, jobs, cost] = await Promise.all([
      t.product_id ? K.q(sb().from('products').select('*').eq('id', t.product_id).maybeSingle()) : null,
      t.product_id ? K.q(sb().from('sale_items').select('sale_id,price,sales!inner(no,status,created_at)').eq('product_id', t.product_id).eq('sales.status', 'done')) : [],
      t.product_id ? K.q(sb().from('jobs').select('id,no,status').eq('product_id', t.product_id)) : [],
      K.isOwner() && t.product_id ? K.q(sb().from('product_costs').select('cost').eq('product_id', t.product_id).maybeSingle()) : null]);
    const s = sold[0];
    const state = t.status === 'void' ? '<span class="badge b-red">ملغاة</span>' : s ? '<span class="badge b-done">بيع</span>'
      : prod?.qty > 0 ? '<span class="badge b-green">في المخزون</span>' : '<span class="badge b-gray">غير متوفر</span>';
    main.innerHTML = `<div class="head"><div><h1>${esc(t.device)}</h1>
      <div class="muted"><span class="num">${esc(t.no)}</span> · ${t.kind === 'exchange' ? 'استبدال' : 'شراء مستعمل'} · ${K.dt(t.created_at)} · ${esc(K.who(t.created_by))}</div></div>${state}</div>
      <div class="split"><div class="card stack">
        <div class="between"><span class="muted">البائع</span><b>${esc(t.seller_name)}</b></div>
        ${t.seller_phone ? `<div class="between"><span class="muted">الجوال</span><b class="num">${esc(t.seller_phone)}</b></div>` : ''}
        ${t.seller_id_no ? `<div class="between"><span class="muted">الهوية</span><b class="num">${esc(t.seller_id_no)}</b></div>` : ''}
        ${t.serial_no ? `<div class="between"><span class="muted">الرقم التسلسلي</span><b class="num">${esc(t.serial_no)}</b></div>` : ''}
        <div class="between"><span class="muted">${t.kind === 'exchange' ? 'القيمة المخصومة' : 'المدفوع للبائع'}</span><b>${sar(t.value)}</b></div>
        ${t.pay_method ? `<div class="between"><span class="muted">طريقة الدفع</span><b>${K.METHODS[t.pay_method]}</b></div>` : ''}
        <h3 style="margin-top:12px">الفحص</h3>${K.checkView(t.checklist)}
        ${t.condition_notes ? `<p>${esc(t.condition_notes)}</p>` : ''}<div class="photos" id="ph"></div></div>
      <div class="card stack"><h2>متابعة الاسكوتر</h2>
        ${prod ? `<a class="between" href="#product/${prod.id}" style="color:inherit;text-decoration:none"><span class="muted">سعر البيع</span><b>${sar(prod.price)}</b></a>` : ''}
        ${cost ? `<div class="between"><span class="muted">التكلفة مع التجديد</span><b>${sar(cost.cost)}</b></div>` : ''}
        ${s ? `<a class="between" href="#receipt/${s.sale_id}" style="color:inherit"><span class="muted">بيع في ${esc(s.sales.no)}</span><b>${sar(s.price)}</b></a>
          ${cost ? `<div class="between"><span class="muted">ربح الاسكوتر</span><b style="color:var(--green)">${sar(s.price - cost.cost)}</b></div>` : ''}` : ''}
        ${t.sale_id ? `<a class="btn" href="#receipt/${t.sale_id}">فاتورة البيع المرتبطة</a>` : ''}
        ${jobs.map(j => `<a class="btn" href="#job/${j.id}">أمر تجديد ${esc(j.no)} ${K.jobBadge(j.status)}</a>`).join('')}
        ${t.status === 'done' && prod && prod.qty > 0 && !jobs.some(j => !['delivered', 'cancelled'].includes(j.status)) ? '<button class="btn gold" id="ref">فتح أمر تجديد (قطع تُضاف لتكلفته)</button>' : ''}
        ${K.isOwner() && t.status === 'done' && t.kind === 'purchase' ? '<button class="btn danger" id="void">إلغاء العملية</button>' : ''}</div></div>`;
    K.showPhotos(main.querySelector('#ph'), t.photos);
    const rf = main.querySelector('#ref');
    if (rf) rf.onclick = () => K.busy(rf, async () => {
      const r = await K.rpc('create_job', { p: { client_uid: K.uid(), internal: true, product_id: t.product_id, device: prod.name,
        serial_no: t.serial_no, problem: 'تجديد اسكوتر مستعمل قبل البيع', condition_notes: t.condition_notes } });
      K.go(`#job/${r.id}`);
    });
    const v = main.querySelector('#void');
    if (v) v.onclick = async () => {
      const r = await K.ask('إلغاء شراء الاسكوتر المستعمل؟', { ok: 'إلغاء', danger: true, input: 'السبب' });
      if (r === null) return;
      await K.busy(v, async () => { await K.rpc('void_tradein', { p_id: t.id, p_reason: r }); await K.loadProducts(); K.render(); });
    };
  };
})();
