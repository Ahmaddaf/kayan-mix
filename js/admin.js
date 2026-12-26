// Kayan Mix — products & stock, activity log, settings, users, Excel export
(() => {
  const { esc, sar, money, n } = K;
  const sb = () => K.sb;
  const REASON = { opening: 'رصيد افتتاحي', purchase: 'شراء', purchase_void: 'إلغاء شراء', sale: 'بيع', sale_void: 'إلغاء بيع', sale_return: 'استرجاع', tradein_return: 'رجع لصاحبه (استرجاع)',
    tradein: 'استبدال / شراء مستعمل', tradein_void: 'إلغاء استبدال', repair_part: 'قطعة صيانة', repair_part_return: 'إرجاع قطعة صيانة', adjust: 'تسوية جرد' };
  const REF = { sale: '#receipt/', purchase: '#purchase/', tradein: '#tradein/', job: '#job/' };

  // ───────── products
  K.views.products = async main => {
    await K.loadProducts();
    const owner = K.isOwner();
    let f = 'all';
    main.innerHTML = `<div class="head"><h1>المنتجات والمخزون</h1><a class="btn pri" href="#product/new">${K.I.plus} منتج</a></div>
      <div class="row" style="margin-bottom:12px"><div class="chips" id="fc">${[['all', 'الكل'], ['new', 'جديد'], ['used', 'مستعمل'], ['low', 'نواقص'], ['off', 'موقوف']]
        .map(([k, t], i) => `<button class="chip ${i ? '' : 'on'}" data-f="${k}">${t}</button>`).join('')}</div>
        <select id="cat" style="width:auto;min-width:180px"><option value="">كل الأقسام</option>${K.catOptions('')}</select></div>
      <div class="search" style="margin-bottom:12px">${K.I.search}<input id="q" placeholder="بحث بالاسم أو الباركود أو الرقم التسلسلي"></div>
      <div class="card"><div class="list" id="list"></div></div>`;
    const draw = () => {
      const q = main.querySelector('#q').value.trim().toLowerCase(), cat = main.querySelector('#cat').value;
      const rows = K.products.filter(p => (f === 'off' ? !p.active : p.active) && (!cat || p.category === cat) &&
        (f === 'new' ? p.condition === 'new' : f === 'used' ? p.condition === 'used' && p.qty > 0 : f === 'low' ? p.qty < 0 || (p.min_qty > 0 && p.qty <= p.min_qty) : true) &&
        (!q || [p.name, p.barcode, p.serial_no, p.category].some(v => (v || '').toLowerCase().includes(q))));
      main.querySelector('#list').innerHTML = rows.slice(0, 400).map(p => `<a class="item" href="#product/${p.id}">
        <div class="grow"><div class="t">${esc(p.name)} ${p.condition === 'used' ? '<span class="badge b-gold">مستعمل</span>' : ''}</div>
        <div class="s">${esc(p.category)}${p.barcode ? ' · <span class="num">' + esc(p.barcode) + '</span>' : ''}${owner ? ` · تكلفة <span class="num">${money(K.costs[p.id] || 0)}</span>` : ''}</div></div>
        <div style="text-align:end"><div class="amt">${sar(p.price)}</div>${K.stockTag(p)}</div></a>`).join('') || '<div class="empty">لا منتجات — أضفها من زر «منتج» أو من فاتورة شراء</div>';
    };
    main.querySelector('#fc').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f;
      main.querySelectorAll('#fc .chip').forEach(c => c.classList.toggle('on', c === b)); draw(); });
    main.querySelector('#q').addEventListener('input', draw);
    main.querySelector('#cat').addEventListener('change', draw);
    draw();
  };

  K.views.product = async (main, id) => {
    const owner = K.isOwner();
    const isNew = id === 'new';
    const p = isNew ? { name: '', category: 'قطع غيار', price: 0, min_qty: 0, condition: 'new', active: true, qty: 0 }
      : await K.q(sb().from('products').select('*').eq('id', id).single());
    const moves = isNew ? [] : await K.q(sb().from('stock_moves').select('*').eq('product_id', id).order('created_at', { ascending: false }).limit(60));
    const cats = [...new Set([...K.CATEGORIES, ...K.products.map(x => x.category)])];
    main.innerHTML = `<div class="head"><div><h1>${isNew ? 'منتج جديد' : esc(p.name)}</h1>
      ${isNew ? '' : `<div class="muted">${K.stockTag(p)} ${p.condition === 'used' ? '<span class="badge b-gold">مستعمل</span>' : ''}</div>`}</div>
      <a class="btn" href="#products">كل المنتجات</a></div>
      <div class="split"><div class="card stack">
        <label class="field"><span>اسم المنتج <b>*</b></span><input id="nm" value="${esc(p.name)}"></label>
        <div class="grid g2"><label class="field"><span>القسم</span><input id="ct" list="cats" value="${esc(p.category)}"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
          <label class="field"><span>الباركود</span><input id="bc" dir="ltr" value="${esc(p.barcode || '')}"></label>
          <label class="field"><span>سعر البيع</span><input id="pr" inputmode="decimal" value="${Number(p.price) || ''}"></label>
          <label class="field"><span>حد التنبيه (أقل كمية)</span><input id="mq" inputmode="numeric" value="${p.min_qty || ''}"></label>
          ${owner || isNew ? `<label class="field"><span>سعر التكلفة</span><input id="cs" inputmode="decimal" value="${owner ? (K.costs[p.id] ?? '') : ''}"></label>` : ''}
          ${isNew ? '<label class="field"><span>الكمية الموجودة الآن</span><input id="oq" inputmode="numeric"></label>' : ''}
          ${p.condition === 'used' ? `<label class="field"><span>الرقم التسلسلي</span><input id="sr" dir="ltr" value="${esc(p.serial_no || '')}"></label>` : ''}</div>
        <label class="field"><span>ملاحظات</span><input id="nt" value="${esc(p.notes || '')}"></label>
        ${!isNew && owner ? `<label class="row"><input type="checkbox" id="ac" ${p.active ? 'checked' : ''}> المنتج نشط (يظهر في البيع)</label>` : ''}
        <button class="btn pri big" id="save">حفظ</button></div>
      ${isNew ? '' : `<div class="stack">${owner ? `<div class="card stack"><h2>تسوية الجرد</h2>
          <div class="row"><input id="nq" inputmode="numeric" placeholder="الكمية الفعلية" style="flex:1"><button class="btn" id="adj">تحديث الكمية</button></div></div>` : ''}
        <div class="card"><h2>حركة المنتج</h2><div class="list">${moves.map(m => `<a class="item" ${REF[m.ref_type] ? `href="${REF[m.ref_type]}${m.ref_id}"` : ''}>
          <div class="grow"><div class="t">${REASON[m.reason] || m.reason}</div><div class="s">${K.dt(m.created_at)} · ${esc(K.who(m.created_by))}${m.note ? ' · ' + esc(m.note) : ''}</div></div>
          <b class="num" style="color:${m.qty_change > 0 ? 'var(--green)' : 'var(--red)'}">${m.qty_change > 0 ? '+' : ''}${m.qty_change}</b></a>`).join('') || '<div class="empty">لا حركة بعد</div>'}</div></div></div>`}</div>`;
    const $ = s => main.querySelector(s);
    $('#save').onclick = e => K.busy(e.currentTarget, async () => {
      const body = { name: K.val(main, '#nm'), category: K.val(main, '#ct') || 'أخرى', barcode: K.digits(K.val(main, '#bc')) || K.val(main, '#bc'),
        price: n($('#pr').value), min_qty: Math.round(n($('#mq').value)), notes: K.val(main, '#nt') };
      if (!isNew) body.id = p.id;
      if ($('#cs') && $('#cs').value.trim() !== '') body.cost = n($('#cs').value);
      if ($('#oq')) body.qty = Math.round(n($('#oq').value));
      if ($('#sr')) body.serial_no = K.val(main, '#sr');
      if ($('#ac')) body.active = $('#ac').checked;
      const newId = await K.rpc('save_product', { p: body });
      await K.loadProducts();
      K.toast('حُفظ المنتج');
      K.go(`#product/${newId}`);
    });
    if ($('#adj')) $('#adj').onclick = e => K.busy(e.currentTarget, async () => {
      if ($('#nq').value.trim() === '') throw new Error('اكتب الكمية الفعلية');
      const note = await K.ask(`تعديل الكمية من ${p.qty} إلى ${Math.round(n($('#nq').value))}؟`, { ok: 'تعديل', input: 'السبب (جرد، تالف، مفقود…)' });
      if (note === null) return;
      await K.rpc('adjust_stock', { p_product: p.id, p_new_qty: Math.round(n($('#nq').value)), p_note: note });
      await K.loadProducts(); K.render();
    });
  };

  // ───────── activity log
  K.views.log = async main => {
    const d = K.today(); const to = K.dayKey(d);
    d.setDate(d.getDate() - 30); const from = K.dayKey(d);
    let kind = 'all';
    main.innerHTML = `<div class="head"><h1>سجل العمليات</h1></div>
      <div class="row" style="margin-bottom:12px"><div class="chips" id="kc">${[['all', 'الكل'], ['sale', 'مبيعات'], ['return', 'استرجاع'], ['installment', 'أقساط'], ['purchase', 'مشتريات'], ['tradein', 'استبدال ومستعمل'], ['job', 'صيانة'], ['expense', 'مصروفات']]
        .map(([k, t], i) => `<button class="chip ${i ? '' : 'on'}" data-k="${k}">${t}</button>`).join('')}</div></div>
      <div class="row" style="margin-bottom:12px"><label class="field"><span>من</span><input type="date" id="fr" value="${from}"></label>
        <label class="field"><span>إلى</span><input type="date" id="to" value="${to}"></label></div>
      <div class="card"><div id="sum" class="muted small" style="margin-bottom:6px"></div><div class="list" id="list"><div class="loading">…</div></div></div>`;
    const load = async () => {
      const fr = K.dayStart(K.dayOf(main.querySelector('#fr').value)), t = K.dayStart(K.dayOf(main.querySelector('#to').value), 1);
      let q = sb().from('activity').select('*').gte('created_at', fr.toISOString()).lt('created_at', t.toISOString())
        .order('created_at', { ascending: false }).limit(500);
      if (kind !== 'all') q = q.eq('kind', kind);
      const rows = await K.q(q);
      const total = rows.filter(r => r.amount != null).reduce((a, r) => a + Number(r.amount), 0);
      main.querySelector('#sum').innerHTML = `<span class="num">${rows.length}</span> عملية${kind !== 'all' ? ` · ${kind === 'job' ? 'المصنعية' : 'المجموع'} ${sar(total)}` : ''}`;
      main.querySelector('#list').innerHTML = rows.map(K.actItem).join('') || '<div class="empty">لا عمليات في هذه الفترة</div>';
    };
    main.querySelector('#kc').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; kind = b.dataset.k;
      main.querySelectorAll('#kc .chip').forEach(c => c.classList.toggle('on', c === b)); load().catch(err => K.toast(K.errText(err), true)); });
    ['#fr', '#to'].forEach(s => main.querySelector(s).addEventListener('change', () => load().catch(err => K.toast(K.errText(err), true))));
    await load();
  };

  // ───────── settings
  K.views.settings = async main => {
    const owner = K.isOwner();
    await K.loadProfiles();
    const s = K.settings;
    const d = K.today(); const to = K.dayKey(d); d.setDate(1); const from = K.dayKey(d);
    main.innerHTML = `<div class="head"><h1>الإعدادات</h1><button class="btn danger" id="out">تسجيل الخروج</button></div>
      <div class="grid g2">
      <div class="card stack"><h2>بيانات المحل</h2>
        <label class="field"><span>اسم المحل</span><input id="sn" value="${esc(s.shop_name || '')}" ${owner ? '' : 'disabled'}></label>
        <label class="field"><span>الجوال</span><input id="sp" dir="ltr" value="${esc(s.phone || '')}" ${owner ? '' : 'disabled'}></label>
        <label class="field"><span>العنوان</span><input id="sa" value="${esc(s.address || '')}" ${owner ? '' : 'disabled'}></label>
        <label class="field"><span>الرقم الضريبي (إن وجد)</span><input id="sv" dir="ltr" value="${esc(s.vat_number || '')}" ${owner ? '' : 'disabled'}></label>
        <label class="field"><span>ملاحظة أسفل الإيصال</span><input id="sr" value="${esc(s.receipt_note || '')}" ${owner ? '' : 'disabled'} placeholder="مثال: الاستبدال خلال 3 أيام بالفاتورة"></label>
        <div class="pair"><label class="field"><span>عمولة تابي %</span><input id="stb" inputmode="decimal" value="${Number(s.tabby_rate ?? 10)}" ${owner ? '' : 'disabled'}></label>
          <label class="field"><span>عمولة تمارا %</span><input id="stm" inputmode="decimal" value="${Number(s.tamara_rate ?? 10)}" ${owner ? '' : 'disabled'}></label></div>
        ${owner ? '<button class="btn pri" id="saveS">حفظ</button>' : ''}</div>
      <div class="card stack"><h2>كلمة المرور</h2>
        <div class="muted small">اسم الدخول: <b class="num">${esc(K.me.username)}</b></div>
        <label class="field"><span>كلمة مرور جديدة</span><input id="np" type="password" autocomplete="new-password" dir="ltr"></label>
        <button class="btn" id="chP">تغيير كلمة المرور</button></div>
      ${owner ? `<div class="card stack"><h2>المستخدمون</h2><div class="list">${Object.values(K.profiles).map(u => `<div class="item">
          <div class="grow"><div class="t">${esc(u.full_name)} ${u.active ? '' : '<span class="badge b-red">موقوف</span>'}</div>
          <div class="s"><span class="num">${esc(u.username)}</span> · ${u.role === 'owner' ? 'صاحب المحل' : 'عامل'}</div></div>
          ${u.id === K.me.id ? '' : `<button class="btn sm" data-pw="${u.id}">كلمة مرور</button><button class="btn sm ${u.active ? 'danger' : ''}" data-act="${u.id}">${u.active ? 'إيقاف' : 'تفعيل'}</button>`}</div>`).join('')}</div>
        <h3>إضافة مستخدم</h3><div class="grid g2"><label class="field"><span>الاسم</span><input id="un"></label>
          <label class="field"><span>اسم الدخول (إنجليزي)</span><input id="uu" dir="ltr" autocapitalize="none"></label>
          <label class="field"><span>كلمة المرور</span><input id="upw" dir="ltr"></label>
          <label class="field"><span>الصلاحية</span><select id="ur"><option value="worker">عامل</option><option value="owner">صاحب محل / مدير</option></select></label></div>
        <button class="btn" id="addU">إضافة</button></div>
      <div class="card stack"><h2>تصدير إلى Excel</h2><p class="muted small" style="margin:0">ملف فيه المبيعات والمشتريات والاستبدال والصيانة والمصروفات والمخزون. احفظ نسخة كل أسبوع.</p>
        <div class="row"><label class="field"><span>من</span><input type="date" id="ef" value="${from}"></label><label class="field"><span>إلى</span><input type="date" id="et" value="${to}"></label></div>
        <button class="btn pri" id="exp">تنزيل ملف Excel</button></div>` : ''}
      </div>`;
    const $ = q => main.querySelector(q);
    $('#out').onclick = K.signOut;
    if ($('#saveS')) $('#saveS').onclick = e => K.busy(e.currentTarget, async () => {
      await K.rpc('save_settings', { p: { shop_name: K.val(main, '#sn'), phone: K.val(main, '#sp'), address: K.val(main, '#sa'),
        vat_number: K.val(main, '#sv'), receipt_note: K.val(main, '#sr'),
        tabby_rate: K.n($('#stb').value), tamara_rate: K.n($('#stm').value) } });
      K.settings = await K.q(sb().from('settings').select('*').eq('id', 1).single());
      K.toast('حُفظت بيانات المحل');
    });
    $('#chP').onclick = e => K.busy(e.currentTarget, async () => {
      const pw = $('#np').value; if (pw.length < 6) throw new Error('كلمة المرور 6 خانات على الأقل');
      const { error } = await sb().auth.updateUser({ password: pw }); if (error) throw error;
      $('#np').value = ''; K.toast('تغيّرت كلمة المرور');
    });
    if (!owner) return;
    $('#addU').onclick = e => K.busy(e.currentTarget, async () => {
      await K.rpc('create_staff', { p_username: K.val(main, '#uu'), p_password: $('#upw').value, p_full_name: K.val(main, '#un'), p_role: $('#ur').value });
      K.toast('أُضيف المستخدم'); K.render();
    });
    main.querySelectorAll('[data-act]').forEach(b => b.onclick = () => K.busy(b, async () => {
      const u = K.profiles[b.dataset.act];
      await K.rpc('set_staff', { p_id: u.id, p_active: !u.active, p_password: null }); K.render();
    }));
    main.querySelectorAll('[data-pw]').forEach(b => b.onclick = async () => {
      const pw = await K.ask(`كلمة مرور جديدة لـ ${K.profiles[b.dataset.pw].full_name}`, { ok: 'حفظ', input: 'كلمة المرور (6 خانات على الأقل)' });
      if (!pw) return;
      await K.busy(b, async () => { await K.rpc('set_staff', { p_id: b.dataset.pw, p_active: true, p_password: pw }); K.toast('تغيّرت كلمة المرور'); });
    });
    $('#exp').onclick = e => K.busy(e.currentTarget, () => exportXlsx($('#ef').value, $('#et').value));
  };

  // ───────── Excel export (owner)
  const loadXlsx = () => window.XLSX ? Promise.resolve() : new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = res; s.onerror = () => rej(new Error('تعذر تحميل أداة Excel — تحقق من الإنترنت'));
    document.head.appendChild(s);
  });
  const exportXlsx = async (fromD, toD) => {
    await loadXlsx();
    const fr = K.dayStart(K.dayOf(fromD)).toISOString(), to = K.dayStart(K.dayOf(toD), 1).toISOString();
    const inRange = (tbl, sel = '*', col = 'created_at') => K.all(() => sb().from(tbl).select(sel).gte(col, fr).lt(col, to).order(col));
    const [sales, purchases, tradeins, jobs, moves, expenses] = await Promise.all([inRange('sales'), inRange('purchases'), inRange('tradeins'), inRange('jobs_view'), inRange('stock_moves'),
      K.all(() => sb().from('expenses').select('*').gte('expense_date', fromD).lte('expense_date', toD).order('expense_date'))]);
    const plans = await K.rpc('installments_list', {});
    const ids = sales.map(s => s.id), pids = purchases.map(p => p.id);
    const chunk = async (tbl, col, list, sel = '*') => {
      const out = [];
      for (let i = 0; i < list.length; i += 200) out.push(...await K.all(() => sb().from(tbl).select(sel).in(col, list.slice(i, i + 200))));
      return out;
    };
    const [items, pays, pitems, jpays] = await Promise.all([chunk('sale_items', 'sale_id', ids), chunk('sale_payments', 'sale_id', ids), chunk('purchase_items', 'purchase_id', pids),
      chunk('job_payments', 'job_id', jobs.map(j => j.id))]);
    const jSale = Object.fromEntries(sales.filter(s => s.job_id).map(s => [s.job_id, s])), jNo = Object.fromEntries(jobs.map(j => [j.id, j.no]));
    const costs = await chunk('sale_item_costs', 'sale_item_id', items.map(i => i.id));
    const cm = Object.fromEntries(costs.map(c => [c.sale_item_id, Number(c.unit_cost)]));
    const sNo = Object.fromEntries(sales.map(s => [s.id, s])), pNo = Object.fromEntries(purchases.map(p => [p.id, p.no]));
    const dt = d => d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' }) : '';
    const num = v => v == null ? '' : Number(v);
    const feeOf = id => pays.filter(p => p.sale_id === id).reduce((a, p) => a + Number(p.fee || 0), 0);
    const profitOf = s => items.filter(i => i.sale_id === s.id).reduce((a, i) => a + Number(i.line_total) - i.qty * (cm[i.id] || 0), 0) - Number(s.discount) - feeOf(s.id);
    const pm = id => pays.filter(p => p.sale_id === id).map(p => `${K.METHODS[p.method]} ${p.amount}`).join(' + ');
    const sheets = {
      'المبيعات': sales.map(s => ({ 'الرقم': s.no, 'التاريخ': dt(s.created_at), 'العميل': s.customer_name || '', 'الجوال': s.customer_phone || '',
        'المجموع': num(s.subtotal), 'الخصم': num(s.discount), 'الإجمالي': num(s.total), 'الدفع': pm(s.id), 'عمولة تابي وتمارا': feeOf(s.id), 'الصافي بعد العمولة': Number(s.total) - feeOf(s.id), 'الربح': profitOf(s), 'قطع صيانة': jNo[s.job_id] || '',
        'استرجاع من': s.return_of ? sNo[s.return_of]?.no || 'فاتورة سابقة' : '', 'سبب الاسترجاع': s.return_reason || '', 'الموظف': K.who(s.created_by) })),
      'أصناف المبيعات': items.map(i => ({ 'الفاتورة': sNo[i.sale_id]?.no, 'التاريخ': dt(sNo[i.sale_id]?.created_at), 'المنتج': i.name, 'الكمية': i.qty, 'السعر': num(i.price),
        'الإجمالي': num(i.line_total), 'الرقم التسلسلي': i.serial_no || '', 'تكلفة الوحدة': num(cm[i.id] ?? 0), 'الربح قبل الخصم والعمولة': Number(i.line_total) - i.qty * (cm[i.id] || 0) })),
      'المشتريات': purchases.map(p => ({ 'الرقم': p.no, 'التاريخ': dt(p.created_at), 'المورد': p.supplier || '', 'فاتورة المورد': p.invoice_ref || '',
        'المنتجات': num(p.items_total), 'مصاريف': num(p.extra), 'الإجمالي': num(p.total), 'الدفع': K.METHODS[p.pay_method] })),
      'أصناف المشتريات': pitems.map(i => ({ 'الفاتورة': pNo[i.purchase_id], 'المنتج': i.name, 'الكمية': i.qty, 'سعر الوحدة': num(i.unit_cost), 'التكلفة مع المصاريف': num(i.landed_cost), 'الإجمالي': num(i.line_total) })),
      'الاستبدال والمستعمل': tradeins.map(t => ({ 'الرقم': t.no, 'التاريخ': dt(t.created_at), 'النوع': t.kind === 'exchange' ? 'استبدال' : 'شراء مستعمل', 'الاسكوتر': t.device,
        'الرقم التسلسلي': t.serial_no || '', 'البائع': t.seller_name, 'الجوال': t.seller_phone || '', 'الهوية': t.seller_id_no || '', 'القيمة': num(t.value),
        'سعر البيع المتوقع': num(t.resale_price) })),
      'الصيانة': jobs.map(j => { const sl = jSale[j.id], parts = sl ? Number(sl.total) : num(j.parts_total);
        return { 'الرقم': j.no, 'التاريخ': dt(j.created_at), 'الاسكوتر': j.device, 'العطل': j.problem, 'المصنعية': num(j.labor),
          'قطع الغيار (ضمن المبيعات)': parts, 'فاتورة القطع': sl?.no || '', 'الإجمالي': Number(j.labor) + Number(parts || 0),
          'الدفع': [...new Set([...jpays.filter(p => p.job_id === j.id), ...pays.filter(p => sl && p.sale_id === sl.id)].map(p => K.METHODS[p.method]))].join(' + '),
          'عمولة المصنعية': jpays.filter(p => p.job_id === j.id).reduce((a, p) => a + Number(p.fee || 0), 0),
          'النوع': j.internal ? 'تجديد مستعمل' : 'صيانة', 'الحالة': j.internal ? K.JOB[j.status][0] : 'مكتملة', 'الموظف': K.who(j.created_by) }; }),
      'الأقساط (كل المفتوح والمسدد)': plans.map(x => ({ 'الفاتورة': x.no, 'التاريخ': dt(x.at), 'العميل': x.name, 'الجوال': x.phone || '', 'مبلغ الأقساط': num(x.debt), 'المدفوع منها': num(x.paid), 'الباقي': num(x.remain),
        'عدد الأقساط': x.n, 'الباقي منها': x.n_left, 'القسط القادم': x.due || '', 'المستحق الآن': num(x.due_now) })),
      'المصروفات': expenses.map(e => ({ 'الرقم': e.no, 'التاريخ': e.expense_date, 'يومي/شهري': e.kind === 'monthly' ? 'شهري' : 'يومي', 'الشهر': e.month ? e.month.slice(0, 7) : '', 'النوع': e.category, 'المبلغ': num(e.amount), 'الدفع': K.METHODS[e.pay_method],
        'ملاحظة': e.note || '', 'الموظف': K.who(e.created_by) })),
      'المخزون الحالي': K.products.map(p => ({ 'المنتج': p.name, 'القسم': p.category, 'الحالة': p.condition === 'used' ? 'مستعمل' : 'جديد', 'الباركود': p.barcode || '',
        'الكمية': p.qty, 'سعر البيع': num(p.price), 'التكلفة': num(K.costs[p.id] ?? 0), 'القيمة بالتكلفة': p.qty * (K.costs[p.id] || 0), 'نشط': p.active ? 'نعم' : 'لا' })),
      'حركة المخزون': moves.map(m => ({ 'التاريخ': dt(m.created_at), 'المنتج': K.product(m.product_id)?.name || m.product_id, 'الحركة': REASON[m.reason], 'الكمية': m.qty_change, 'ملاحظة': m.note || '', 'الموظف': K.who(m.created_by) }))
    };
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    for (const [name, rows] of Object.entries(sheets)) {
      const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '': 'لا بيانات' }]);
      ws['!cols'] = Object.keys(rows[0] || { '': '' }).map(() => ({ wch: 16 }));
      XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
    }
    XLSX.writeFile(wb, `kayan-mix_${fromD}_${toD}.xlsx`);
    K.toast('تم تنزيل الملف');
  };
})();
