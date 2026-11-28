// Kayan Mix — maintenance workshop
(() => {
  const { esc, sar, money, n } = K;
  const sb = () => K.sb;
  const OPEN = ['received', 'checking', 'waiting_approval', 'waiting_parts', 'repairing', 'ready'];
  const TYPES = { paid: 'مدفوعة', warranty: 'ضمان', free: 'مجانية' };
  const today = () => new Date().toISOString().slice(0, 10);
  const late = j => j.expected_at && OPEN.includes(j.status) && j.status !== 'ready' && j.expected_at < today();

  K.views.jobs = async (main, filter) => {
    filter = filter || 'open';
    const [open, closed] = await Promise.all([
      K.q(sb().from('jobs_view').select('*').in('status', OPEN).order('created_at', { ascending: false }).limit(500)),
      K.q(sb().from('jobs_view').select('*').not('status', 'in', `(${OPEN.join(',')})`).order('updated_at', { ascending: false }).limit(100))]);
    const all = [...open, ...closed];
    const count = s => all.filter(j => j.status === s).length;
    const chips = [['open', 'المفتوحة', open.length], ...OPEN.map(s => [s, K.JOB[s][0], count(s)]),
      ['delivered', 'تم التسليم', count('delivered')], ['internal', 'تجديد مستعمل', all.filter(j => j.internal && OPEN.includes(j.status)).length],
      ['closed', 'ملغى / غير قابل', count('cancelled') + count('unrepairable')]];
    main.innerHTML = `<div class="head"><h1>الصيانة</h1><a class="btn pri" href="#job-new">${K.I.plus} استلام اسكوتر</a></div>
      <div class="steps" style="margin-bottom:12px">${chips.map(([k, t, c]) => `<button class="chip ${k === filter ? 'on' : ''}" data-f="${k}">${t} <span class="n num">${c}</span></button>`).join('')}</div>
      <div class="search" style="margin-bottom:12px">${K.I.search}<input id="q" placeholder="بحث بالاسم أو الجوال أو رقم الأمر أو الرقم التسلسلي"></div>
      <div class="card"><div class="list" id="list"></div></div>`;
    const draw = () => {
      const q = main.querySelector('#q').value.trim().toLowerCase(), qd = K.digits(q);
      let rows = all.filter(j => filter === 'open' ? OPEN.includes(j.status) : filter === 'internal' ? j.internal && OPEN.includes(j.status)
        : filter === 'closed' ? ['cancelled', 'unrepairable'].includes(j.status) : j.status === filter);
      if (q) rows = all.filter(j => [j.no, j.customer_name, j.customer_phone, j.serial_no, j.device].some(v => (v || '').toLowerCase().includes(q) || (qd && (v || '').includes(qd))));
      main.querySelector('#list').innerHTML = rows.map(j => `<a class="item" href="#job/${j.id}"><span class="ico job">ص</span>
        <div class="grow"><div class="t">${esc(j.device)} — ${esc(j.customer_name)}</div>
        <div class="s"><span class="num">${esc(j.no)}</span> · ${K.dt(j.created_at)}${j.customer_phone ? ` · <span class="num">${esc(j.customer_phone)}</span>` : ''}
        ${j.internal ? ' · تجديد' : j.job_type !== 'paid' ? ' · ' + TYPES[j.job_type] : ''}</div></div>
        <div style="text-align:end">${K.jobBadge(j.status)}${late(j) ? '<div class="small" style="color:var(--red)">متأخر</div>' : j.total > 0 ? `<div class="small">${sar(j.total)}</div>` : ''}</div></a>`).join('')
        || '<div class="empty">لا توجد اسكوترات هنا</div>';
    };
    main.querySelector('.steps').addEventListener('click', e => {
      const b = e.target.closest('[data-f]'); if (!b) return;
      filter = b.dataset.f; main.querySelector('#q').value = '';
      main.querySelectorAll('.steps .chip').forEach(c => c.classList.toggle('on', c === b));
      history.replaceState(null, '', `#jobs/${filter}`); draw();
    });
    main.querySelector('#q').addEventListener('input', draw);
    draw();
  };

  K.views['job-new'] = async main => {
    const uid = K.uid();
    main.innerHTML = `<div class="head"><h1>استلام اسكوتر للصيانة</h1></div>
      <div class="split"><div class="card stack">
        <div class="grid g2"><label class="field"><span>اسم العميل <b>*</b></span><input id="cn"></label>
          <label class="field"><span>الجوال</span><input id="cp" inputmode="tel" dir="ltr"></label>
          <label class="field"><span>الاسكوتر <b>*</b></span><input id="dv" placeholder="مثال: سكوتر Jawad Speed أسود"></label>
          <label class="field"><span>الرقم التسلسلي</span><input id="sr" dir="ltr"></label></div>
        <label class="field"><span>وصف العطل <b>*</b></span><textarea id="pb"></textarea></label>
        <div class="grid g2"><label class="field"><span>الملحقات المستلمة</span><input id="ac" placeholder="شاحن، مفتاح…"></label>
          <label class="field"><span>حالة الاسكوتر عند الاستلام</span><input id="cd" placeholder="خدوش، كسر…"></label></div>
        <div><div class="field"><span>صور الاسكوتر</span></div><div class="photos" id="ph"></div></div></div>
      <div class="card stack">
        <div><div class="field"><span>نوع الصيانة</span></div><div class="seg" id="tp">
          ${Object.entries(TYPES).map(([k, t], i) => `<button type="button" data-v="${k}" class="${i ? '' : 'on'}">${t}</button>`).join('')}</div></div>
        <label class="field"><span>التكلفة المتوقعة</span><input id="es" inputmode="decimal"></label>
        <label class="field"><span>موعد التسليم المتوقع</span><input id="ex" type="date"></label>
        <button class="btn pri big" id="save">حفظ وإصدار إيصال الاستلام</button></div></div>`;
    const $ = s => main.querySelector(s);
    const ph = K.photoPicker($('#ph')), tp = K.seg(main, '#tp');
    $('#save').onclick = e => K.busy(e.currentTarget, async () => {
      if (!K.val(main, '#cn') || !K.val(main, '#dv') || !K.val(main, '#pb')) throw new Error('اكتب اسم العميل والاسكوتر والعطل');
      if (ph.pending()) throw new Error('انتظر حتى تكتمل الصور');
      const r = await K.rpc('create_job', { p: { client_uid: uid, customer_name: K.val(main, '#cn'), customer_phone: K.val(main, '#cp'),
        device: K.val(main, '#dv'), serial_no: K.val(main, '#sr'), problem: K.val(main, '#pb'), accessories: K.val(main, '#ac'),
        condition_notes: K.val(main, '#cd'), photos: ph.paths(), job_type: tp(), estimate: n($('#es').value), expected_at: $('#ex').value } });
      K.toast(`تم الاستلام ${r.no}`);
      K.go(`#job/${r.id}`);
    });
  };

  const waText = (j, remaining) => {
    const shop = K.settings.shop_name || 'كيان مكس';
    const base = { received: `تم استلام اسكوترك (${j.device}) برقم ${j.no}. سنبلغك بعد الفحص.`,
      waiting_approval: `تم فحص اسكوترك (${j.device}) رقم ${j.no}.${j.estimate ? ` التكلفة المتوقعة ${money(j.estimate)} ر.س.` : ''} هل توافق على الإصلاح؟`,
      waiting_parts: `اسكوترك (${j.device}) رقم ${j.no} بانتظار وصول قطع الغيار، وسنبلغك فور وصولها.`,
      ready: `اسكوترك (${j.device}) رقم ${j.no} جاهز للاستلام.${remaining > 0 ? ` المبلغ المطلوب ${money(remaining)} ر.س.` : ''}`,
      delivered: `شكراً لك، تم تسليم اسكوترك (${j.device}).${j.warranty_days ? ` ضمان الإصلاح ${j.warranty_days} يوماً.` : ''}`,
      unrepairable: `نعتذر، اسكوترك (${j.device}) رقم ${j.no} غير قابل للإصلاح. يمكنك استلامه من المحل.` }[j.status]
      || `تحديث اسكوترك (${j.device}) رقم ${j.no}: ${K.JOB[j.status][0]}.`;
    return `${shop}\n${base}`;
  };

  K.views.job = async (main, id) => {
    const [j, parts, pays, evs] = await Promise.all([
      K.q(sb().from('jobs_view').select('*').eq('id', id).single()),
      K.q(sb().from('job_parts').select('*').eq('job_id', id).order('id')),
      K.q(sb().from('job_payments').select('*').eq('job_id', id).order('id')),
      K.q(sb().from('job_events').select('*').eq('job_id', id).order('created_at'))]);
    let cost = null;
    if (K.isOwner() && parts.length) {
      const c = await K.q(sb().from('job_part_costs').select('*').in('job_part_id', parts.map(p => p.id)));
      const cm = Object.fromEntries(c.map(x => [x.job_part_id, Number(x.unit_cost)]));
      cost = parts.reduce((a, p) => a + p.qty * (cm[p.id] || 0), 0);
    } else if (K.isOwner()) cost = 0;
    const closed = ['delivered', 'cancelled'].includes(j.status);
    const remaining = Math.round((Number(j.total) - Number(j.paid)) * 100) / 100;
    const statuses = j.internal ? ['received', 'repairing', 'delivered', 'cancelled'] : Object.keys(K.JOB);

    const receipt = final => `<div class="receipt">${K.receiptHead()}<hr>
      <div class="c"><b>${final ? 'فاتورة صيانة' : 'إيصال استلام اسكوتر'}</b> — <span class="num">${esc(j.no)}</span><br><span class="small">${K.dt(final ? (j.delivered_at || new Date()) : j.created_at)}</span></div><hr>
      <div>العميل: ${esc(j.customer_name)} ${j.customer_phone ? `<span class="num">${esc(j.customer_phone)}</span>` : ''}</div>
      <div>الاسكوتر: ${esc(j.device)}${j.serial_no ? ` — <span class="num">${esc(j.serial_no)}</span>` : ''}</div>
      ${final ? `<hr><table>${parts.map(p => `<tr><td>${esc(p.name)} × ${p.qty}</td><td class="r num">${money(p.qty * p.price)}</td></tr>`).join('')}
        ${Number(j.labor) ? `<tr><td>أجرة الصيانة</td><td class="r num">${money(j.labor)}</td></tr>` : ''}
        ${Number(j.discount) ? `<tr><td>خصم</td><td class="r num">− ${money(j.discount)}</td></tr>` : ''}
        <tr><td><b>الإجمالي</b></td><td class="r num"><b>${money(j.total)} ر.س</b></td></tr>
        <tr><td>المدفوع</td><td class="r num">${money(j.paid)}</td></tr></table>
        ${j.warranty_days ? `<div>ضمان الإصلاح: <span class="num">${j.warranty_days}</span> يوماً</div>` : ''}`
      : `<div>العطل: ${esc(j.problem)}</div>${j.accessories ? `<div>الملحقات: ${esc(j.accessories)}</div>` : ''}
        ${j.condition_notes ? `<div>الحالة: ${esc(j.condition_notes)}</div>` : ''}
        ${j.estimate ? `<div>التكلفة المتوقعة: <span class="num">${money(j.estimate)}</span> ر.س</div>` : ''}
        ${j.expected_at ? `<div>موعد التسليم المتوقع: ${K.date(j.expected_at)}</div>` : ''}
        <hr><div class="small">يرجى إحضار هذا الإيصال عند الاستلام.</div>`}
      ${K.settings.receipt_note ? `<hr><div class="c small">${esc(K.settings.receipt_note)}</div>` : ''}</div>`;

    main.innerHTML = `<div class="head"><div><h1>${esc(j.device)}</h1>
      <div class="muted"><span class="num">${esc(j.no)}</span> · ${j.internal ? 'تجديد اسكوتر مستعمل' : TYPES[j.job_type]} · استُلم ${K.dt(j.created_at)}</div></div>
      <div class="row">${K.jobBadge(j.status)}${late(j) ? '<span class="badge b-red">متأخر</span>' : ''}</div></div>
      <div class="card" style="margin-bottom:14px"><div class="field"><span>تغيير الحالة</span></div>
        <div class="steps">${statuses.map(s => `<button class="chip ${s === j.status ? 'on' : ''}" data-s="${s}">${K.JOB[s][0]}</button>`).join('')}</div></div>
      <div class="split"><div class="stack">
        <div class="card stack">
          ${j.internal ? '' : `<div class="between"><span class="muted">العميل</span><b>${esc(j.customer_name)}</b></div>
          ${j.customer_phone ? `<div class="between"><span class="muted">الجوال</span><span class="row"><b class="num">${esc(j.customer_phone)}</b>
            <a class="btn sm" target="_blank" rel="noopener" href="${esc(K.waLink(j.customer_phone, waText(j, remaining)))}">${K.I.wa} إرسال الحالة</a></span></div>` : ''}`}
          ${j.serial_no ? `<div class="between"><span class="muted">الرقم التسلسلي</span><b class="num">${esc(j.serial_no)}</b></div>` : ''}
          <div><span class="muted">العطل:</span> ${esc(j.problem)}</div>
          ${j.accessories ? `<div><span class="muted">الملحقات:</span> ${esc(j.accessories)}</div>` : ''}
          ${j.condition_notes ? `<div><span class="muted">الحالة عند الاستلام:</span> ${esc(j.condition_notes)}</div>` : ''}
          <div class="photos" id="ph"></div>
          <div class="row"><button class="btn sm" id="p1">${K.I.print} إيصال الاستلام</button>
            ${j.internal ? '' : `<button class="btn sm" id="p2">${K.I.print} فاتورة الصيانة</button>`}
            ${j.product_id ? `<a class="btn sm gold" href="#product/${j.product_id}">الاسكوتر في المخزون</a>` : ''}</div></div>
        <div class="card"><h2>قطع الغيار المستخدمة</h2>
          <div class="list">${parts.map(p => `<div class="item"><div class="grow"><div class="t">${esc(p.name)}</div>
            <div class="s"><span class="num">${p.qty}</span> × ${money(p.price)}</div></div><b class="num">${money(p.qty * p.price)}</b>
            ${closed ? '' : `<button class="btn sm danger" data-rp="${p.id}">إرجاع</button>`}</div>`).join('') || '<div class="empty">لا قطع</div>'}</div>
          ${closed ? '' : `<div class="search" style="margin-top:10px">${K.I.search}<input id="pq" placeholder="أضف قطعة من المخزون" autocomplete="off"></div><div id="pr" class="results hide"></div>`}
          ${j.internal ? '<p class="muted small">تكلفة القطع تُضاف لتكلفة الاسكوتر المستعمل.</p>' : ''}</div>
        <div class="card"><h2>السجل</h2><div class="timeline">${evs.map(e => `<div class="ev">${e.status ? K.jobBadge(e.status) : ''} ${e.note ? esc(e.note) : ''}
          <div class="small muted">${K.dt(e.created_at)} · ${esc(K.who(e.created_by))}</div></div>`).join('')}</div>
          <div class="row" style="margin-top:8px"><input id="note" placeholder="أضف ملاحظة" style="flex:1"><button class="btn" id="addNote">إضافة</button></div></div></div>
      <div class="stack">${j.internal ? '' : `<div class="card stack"><h2>الحساب</h2>
          <div class="grid g2"><label class="field"><span>أجرة الصيانة</span><input id="lb" inputmode="decimal" value="${Number(j.labor) || ''}" ${closed ? 'disabled' : ''}></label>
            <label class="field"><span>خصم</span><input id="ds" inputmode="decimal" value="${Number(j.discount) || ''}" ${closed ? 'disabled' : ''}></label>
            <label class="field"><span>التكلفة المتوقعة</span><input id="es" inputmode="decimal" value="${j.estimate || ''}" ${closed ? 'disabled' : ''}></label>
            <label class="field"><span>ضمان الإصلاح (أيام)</span><input id="wd" inputmode="numeric" value="${j.warranty_days || ''}" ${closed ? 'disabled' : ''}></label>
            <label class="field"><span>موعد التسليم</span><input id="ex" type="date" value="${j.expected_at || ''}" ${closed ? 'disabled' : ''}></label>
            <label class="field"><span>نوع الصيانة</span><select id="tp" ${closed ? 'disabled' : ''}>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${k === j.job_type ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
          ${closed ? '' : '<button class="btn" id="saveC">حفظ الحساب</button>'}
          <div class="total-box"><span>القطع</span><span>${sar(j.parts_total)}</span></div>
          <div class="total-box big"><span>الإجمالي</span><span>${sar(j.total)}</span></div>
          <div class="total-box"><span>المدفوع</span><span>${sar(j.paid)}</span></div>
          <div class="total-box"><span>${remaining >= 0 ? 'المتبقي' : 'زيادة'}</span><b style="color:${Math.abs(remaining) < 0.01 ? 'var(--green)' : 'var(--red)'}">${sar(Math.abs(remaining))}</b></div>
          ${cost != null ? `<div class="total-box"><span>تكلفة القطع</span><span>${sar(cost)}</span></div>
            <div class="total-box"><span>ربح العملية</span><b style="color:var(--green)">${sar(Number(j.total) - cost)}</b></div>` : ''}</div>
        <div class="card stack"><h2>الدفعات</h2>
          ${pays.map(p => `<div class="between"><span>${K.METHODS[p.method]} · <span class="small muted">${K.dt(p.created_at)}</span></span><b>${sar(p.amount)}</b></div>`).join('') || '<div class="muted small">لا دفعات بعد</div>'}
          <div class="seg" id="pm">${['cash', 'card', 'tabby', 'tamara', 'transfer'].map((m, i) => `<button type="button" data-v="${m}" class="${i ? '' : 'on'}">${K.METHODS[m]}</button>`).join('')}</div>
          <div class="row"><input id="pa" inputmode="decimal" placeholder="المبلغ" value="${remaining > 0 ? remaining : ''}" style="flex:1"><button class="btn pri" id="addPay">تسجيل دفعة</button></div></div>`}
        ${cost != null && j.internal ? `<div class="card"><div class="between"><span class="muted">تكلفة القطع المضافة للاسكوتر</span><b>${sar(cost)}</b></div></div>` : ''}</div></div>`;

    const $ = s => main.querySelector(s);
    K.showPhotos($('#ph'), j.photos);
    $('#p1').onclick = () => K.print(receipt(false));
    if ($('#p2')) $('#p2').onclick = () => K.print(receipt(true));

    main.querySelector('.steps').addEventListener('click', async e => {
      const b = e.target.closest('[data-s]'); if (!b || b.dataset.s === j.status) return;
      const s = b.dataset.s;
      if (s === 'delivered' && remaining > 0.009 && !(await K.ask(`متبقي ${K.sarT(remaining)} لم يُدفع. تسليم الاسكوتر رغم ذلك؟`, { ok: 'تسليم' }))) return;
      if (['cancelled', 'unrepairable'].includes(s) && parts.length && !(await K.ask('القطع المضافة ستبقى مخصومة من المخزون. أرجعها أولاً إن لم تُستخدم. متابعة؟'))) return;
      await K.busy(b, async () => {
        await K.rpc('update_job', { p_id: j.id, p: { status: s } });
        K.toast(`الحالة: ${K.JOB[s][0]}`);
        K.render();
      });
    });
    if ($('#pq')) K.productSearch($('#pq'), $('#pr'), async p => {
      const raw = await K.ask(`إضافة «${p.name}»`, { ok: 'إضافة', input: 'الكمية' });
      if (raw === null) return;
      const qty = Math.max(1, Math.round(n(raw)) || 1);
      try {
        await K.rpc('add_job_part', { p_job: j.id, p_product: p.id, p_qty: qty, p_price: Number(p.price) });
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
    if ($('#saveC')) $('#saveC').onclick = e => K.busy(e.currentTarget, async () => {
      await K.rpc('update_job', { p_id: j.id, p: { labor: n($('#lb').value), discount: n($('#ds').value), estimate: n($('#es').value),
        warranty_days: Math.round(n($('#wd').value)), expected_at: $('#ex').value, job_type: $('#tp').value } });
      K.toast('حُفظ'); K.render();
    });
    if ($('#addPay')) {
      const pm = K.seg(main, '#pm');
      $('#addPay').onclick = e => K.busy(e.currentTarget, async () => {
        const a = n($('#pa').value); if (!(a > 0)) throw new Error('اكتب المبلغ');
        await K.rpc('add_job_payment', { p_job: j.id, p_method: pm(), p_amount: a });
        K.toast('سُجلت الدفعة'); K.render();
      });
    }
  };
})();
