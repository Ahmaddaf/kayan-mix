// Kayan Mix — expenses: daily (staff) and monthly fixed (owner)
(() => {
  const { esc, sar, n } = K;
  const sb = () => K.sb;
  K.EXP_DAILY = ['ضيافة', 'نقل وتوصيل', 'شحن', 'أدوات ومعدات', 'صيانة المحل', 'تسويق وإعلانات', 'مشتريات صغيرة', 'أخرى'];
  K.EXP_MONTHLY = ['إيجار', 'رواتب', 'كهرباء', 'مياه', 'إنترنت وجوال', 'اشتراكات وبرامج', 'رسوم حكومية', 'تأمين', 'أخرى'];
  const pad = v => String(v).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const monthStart = m => `${m}-01`;
  const nextMonth = m => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01-01` : `${y}-${pad(mo + 1)}-01`; };
  const monthName = m => new Date(m + '-15').toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { month: 'long', year: 'numeric' });

  const expItem = r => `<a class="item" href="#expense/${r.id}"><span class="ico expense">م</span><div class="grow">
    <div class="t">${esc(r.category)}${r.note ? ' — ' + esc(r.note) : ''}</div>
    <div class="s"><span class="num">${esc(r.no)}</span> · ${K.date(r.expense_date)} · ${K.METHODS[r.pay_method]} · ${esc(K.who(r.created_by))}</div></div>
    <div style="text-align:end"><div class="amt">${sar(r.amount)}</div>${r.status === 'void' ? '<span class="badge b-red">ملغى</span>' : ''}</div></a>`;
  const catBars = rows => {
    const by = Object.entries(rows.filter(r => r.status === 'done').reduce((m, r) => (m[r.category] = (m[r.category] || 0) + Number(r.amount), m), {})).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...by.map(x => x[1]));
    return by.length ? `<div class="bars">${by.map(([c, v]) => `<div class="bar"><div class="top2"><span>${esc(c)}</span><b>${sar(v)}</b></div>
      <div class="track"><div class="fill" style="width:${(v / max * 100).toFixed(1)}%"></div></div></div>`).join('')}</div>` : '<div class="empty">لا مصروفات</div>';
  };
  const tabs = active => `<div class="chips" style="margin-bottom:14px">
    <a class="chip ${active === 'daily' ? 'on' : ''}" href="#expenses">مصروفات يومية</a>
    ${K.isOwner() ? `<a class="chip ${active === 'monthly' ? 'on' : ''}" href="#expenses/monthly">مصروفات شهرية</a>` : ''}</div>`;

  K.views.expenses = async (main, tab) => (tab === 'monthly' && K.isOwner()) ? monthly(main) : daily(main);

  const daily = async main => {
    const m = today().slice(0, 7);
    const rows = await K.q(sb().from('expenses').select('*').eq('kind', 'daily').gte('expense_date', monthStart(m))
      .order('expense_date', { ascending: false }).order('created_at', { ascending: false }).limit(300));
    const total = rows.filter(r => r.status === 'done').reduce((a, r) => a + Number(r.amount), 0);
    const uid = K.uid();
    let cat = '';
    main.innerHTML = `<div class="head"><h1>المصروفات</h1></div>${tabs('daily')}
      <div class="split"><div class="card stack"><h2>تسجيل مصروف يومي</h2>
        <div class="chips" id="cats">${K.EXP_DAILY.map(c => `<button type="button" class="chip" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        <div class="grid g2"><label class="field"><span>المبلغ <b>*</b></span><input id="am" inputmode="decimal"></label>
          <label class="field"><span>التاريخ</span><input id="dt" type="date" value="${today()}"></label></div>
        <div><div class="field"><span>طريقة الدفع</span></div><div class="seg" id="pm">
          ${['cash', 'card', 'transfer'].map((x, i) => `<button type="button" data-v="${x}" class="${i ? '' : 'on'}">${K.METHODS[x]}</button>`).join('')}</div></div>
        <label class="field"><span>ملاحظة</span><input id="nt" placeholder="مثال: توصيل سكوتر لعميل"></label>
        <div><div class="field"><span>صورة الإيصال</span></div><div class="photos" id="ph"></div></div>
        <button class="btn pri big" id="save">حفظ المصروف</button></div>
      <div class="stack"><div class="card"><div class="between"><h2>المصروفات اليومية — ${esc(monthName(m))}</h2><b>${sar(total)}</b></div>${catBars(rows)}</div>
        <div class="card"><h2>آخر المصروفات</h2><div class="list">${rows.slice(0, 40).map(expItem).join('') || '<div class="empty">لا مصروفات بعد</div>'}</div></div></div></div>`;
    const $ = s => main.querySelector(s);
    const ph = K.photoPicker($('#ph')), pm = K.seg(main, '#pm');
    $('#cats').addEventListener('click', e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      cat = b.dataset.c; $('#cats').querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === b));
    });
    $('#save').onclick = e => K.busy(e.currentTarget, async () => {
      if (!cat) throw new Error('اختر نوع المصروف');
      if (!(n($('#am').value) > 0)) throw new Error('اكتب المبلغ');
      if (ph.pending()) throw new Error('انتظر حتى تكتمل الصور');
      const r = await K.rpc('create_expense', { p: { client_uid: uid, kind: 'daily', category: cat, amount: n($('#am').value), pay_method: pm(),
        expense_date: $('#dt').value, note: K.val(main, '#nt'), photos: ph.paths() } });
      K.toast(`حُفظ المصروف ${r.no}`);
      K.render();
    });
  };

  const monthly = async main => {
    let m = sessionStorage.getItem('kexpm') || today().slice(0, 7);
    const [tpls, rows] = await Promise.all([
      K.q(sb().from('expense_templates').select('*').order('id')),
      K.q(sb().from('expenses').select('*').eq('kind', 'monthly').eq('month', monthStart(m)).order('created_at', { ascending: false }))]);
    const done = rows.filter(r => r.status === 'done');
    const byTpl = Object.fromEntries(done.filter(r => r.template_id).map(r => [r.template_id, r]));
    const active = tpls.filter(t => t.active);
    const pending = active.filter(t => !byTpl[t.id]);
    const total = done.reduce((a, r) => a + Number(r.amount), 0);
    const fixedTotal = active.reduce((a, t) => a + Number(t.amount), 0);
    main.innerHTML = `<div class="head"><div><h1>المصروفات الشهرية</h1><div class="muted">الثابتة تُسجل مرة كل شهر، والربح اليومي يحسب حصة كل يوم منها.</div></div>
      <label class="field"><span>الشهر</span><input type="month" id="mm" value="${m}"></label></div>${tabs('monthly')}
      <div class="split"><div class="stack">
        <div class="card"><div class="between"><h2>المصروفات الثابتة — ${esc(monthName(m))}</h2>
          ${pending.length ? `<button class="btn pri sm" id="all">تسجيل الكل (${pending.length})</button>` : ''}</div>
          <div class="list">${active.map(t => { const r = byTpl[t.id]; return `<div class="item"><div class="grow">
            <div class="t">${esc(t.name)}</div><div class="s">${esc(t.category)} · المبلغ الثابت ${sar(t.amount)}</div></div>
            ${r ? `<a href="#expense/${r.id}" style="text-align:end;text-decoration:none;color:inherit"><div class="amt">${sar(r.amount)}</div><span class="badge b-green">مسجل</span></a>`
              : `<button class="btn sm" data-rec="${t.id}">تسجيل</button>`}
            <button class="btn sm ghost" data-ed="${t.id}" aria-label="تعديل">تعديل</button></div>`; }).join('')
            || '<div class="empty">أضف الإيجار والرواتب والفواتير الثابتة من النموذج تحت</div>'}</div>
          ${active.length ? `<div class="between small" style="margin-top:8px"><span class="muted">مجموع الثابت شهرياً</span><b>${sar(fixedTotal)}</b></div>` : ''}</div>
        <div class="card stack"><h2>إضافة مصروف ثابت</h2>
          <div class="grid g2"><label class="field"><span>الاسم</span><input id="tn" placeholder="مثال: إيجار المحل، راتب هشام"></label>
            <label class="field"><span>النوع</span><select id="tc">${K.EXP_MONTHLY.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
            <label class="field"><span>المبلغ الشهري</span><input id="ta" inputmode="decimal"></label></div>
          <button class="btn" id="addT">${K.I.plus} إضافة</button></div></div>
      <div class="stack"><div class="card stack"><h2>مصروف شهري متغير</h2><p class="muted small" style="margin:0">مثل فاتورة كهرباء يختلف مبلغها كل شهر.</p>
          <div class="grid g2"><label class="field"><span>النوع</span><select id="oc">${K.EXP_MONTHLY.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
            <label class="field"><span>المبلغ</span><input id="oa" inputmode="decimal"></label></div>
          <div class="seg" id="opm">${['cash', 'card', 'transfer'].map((x, i) => `<button type="button" data-v="${x}" class="${i ? '' : 'on'}">${K.METHODS[x]}</button>`).join('')}</div>
          <label class="field"><span>ملاحظة</span><input id="on"></label>
          <button class="btn pri" id="addO">تسجيل لشهر ${esc(monthName(m))}</button></div>
        <div class="card"><div class="between"><h2>المسجل لهذا الشهر</h2><b>${sar(total)}</b></div>
          <div class="list">${rows.map(expItem).join('') || '<div class="empty">لا شيء بعد</div>'}</div></div></div></div>`;
    const $ = s => main.querySelector(s);
    const opm = K.seg(main, '#opm');
    $('#mm').addEventListener('change', () => { if ($('#mm').value) { sessionStorage.setItem('kexpm', $('#mm').value); K.render(); } });
    const record = (t, amount, method = 'transfer') => K.rpc('create_expense', { p: { client_uid: K.uid(), kind: 'monthly', template_id: t.id,
      category: t.category, amount, pay_method: method, month: monthStart(m), note: t.name } });
    main.querySelectorAll('[data-rec]').forEach(b => b.onclick = async () => {
      const t = tpls.find(x => x.id === +b.dataset.rec);
      const a = await K.ask(`تسجيل «${t.name}» لشهر ${monthName(m)}`, { ok: 'تسجيل', input: `المبلغ (الثابت ${K.money(t.amount)})` });
      if (a === null) return;
      await K.busy(b, async () => { await record(t, n(a) || Number(t.amount)); K.toast('سُجل'); K.render(); });
    });
    main.querySelectorAll('[data-ed]').forEach(b => b.onclick = async () => {
      const t = tpls.find(x => x.id === +b.dataset.ed);
      const a = await K.ask(`تعديل «${t.name}» — اكتب المبلغ الجديد، أو 0 لإيقافه`, { ok: 'حفظ', input: `المبلغ الحالي ${K.money(t.amount)}` });
      if (a === null || a === '') return;
      await K.busy(b, async () => {
        await K.rpc('save_expense_template', { p: n(a) > 0 ? { id: t.id, amount: n(a) } : { id: t.id, active: false } });
        K.render();
      });
    });
    if ($('#all')) $('#all').onclick = e => K.busy(e.currentTarget, async () => {
      if (!(await K.ask(`تسجيل ${pending.length} مصروفات ثابتة بمبالغها لشهر ${monthName(m)}؟`, { ok: 'تسجيل الكل' }))) return;
      for (const t of pending) await record(t, Number(t.amount));
      K.toast('سُجلت'); K.render();
    });
    $('#addT').onclick = e => K.busy(e.currentTarget, async () => {
      if (!K.val(main, '#tn') || !(n($('#ta').value) > 0)) throw new Error('اكتب الاسم والمبلغ');
      await K.rpc('save_expense_template', { p: { name: K.val(main, '#tn'), category: $('#tc').value, amount: n($('#ta').value) } });
      K.render();
    });
    $('#addO').onclick = e => K.busy(e.currentTarget, async () => {
      if (!(n($('#oa').value) > 0)) throw new Error('اكتب المبلغ');
      await K.rpc('create_expense', { p: { client_uid: K.uid(), kind: 'monthly', category: $('#oc').value, amount: n($('#oa').value),
        pay_method: opm(), month: monthStart(m), note: K.val(main, '#on') } });
      K.toast('سُجل'); K.render();
    });
  };

  K.views.expense = async (main, id) => {
    const r = await K.q(sb().from('expenses').select('*').eq('id', id).single());
    main.innerHTML = `<div class="head"><div><h1>${esc(r.category)}</h1>
      <div class="muted"><span class="num">${esc(r.no)}</span> · ${r.kind === 'monthly' ? 'شهري — ' + esc(monthName(r.month.slice(0, 7))) : 'يومي — ' + K.date(r.expense_date)} · ${esc(K.who(r.created_by))}</div></div>
      <a class="btn" href="#expenses${r.kind === 'monthly' ? '/monthly' : ''}">كل المصروفات</a></div>
      ${r.status === 'void' ? `<div class="card" style="margin-bottom:14px;border-color:var(--red)">ملغى${r.void_reason ? ' — ' + esc(r.void_reason) : ''}</div>` : ''}
      <div class="card stack" style="max-width:560px">
        <div class="between"><span class="muted">المبلغ</span><b>${sar(r.amount)}</b></div>
        <div class="between"><span class="muted">طريقة الدفع</span><b>${K.METHODS[r.pay_method]}</b></div>
        <div class="between"><span class="muted">تاريخ الدفع</span><b>${K.date(r.expense_date)}</b></div>
        ${r.note ? `<div>${esc(r.note)}</div>` : ''}<div class="photos" id="ph"></div>
        ${K.isOwner() && r.status === 'done' ? '<button class="btn danger" id="void">إلغاء المصروف</button>' : ''}</div>`;
    K.showPhotos(main.querySelector('#ph'), r.photos);
    const v = main.querySelector('#void');
    if (v) v.onclick = async () => {
      const why = await K.ask('إلغاء هذا المصروف؟', { ok: 'إلغاء', danger: true, input: 'السبب' });
      if (why === null) return;
      await K.busy(v, async () => { await K.rpc('void_expense', { p_id: r.id, p_reason: why }); K.render(); });
    };
  };
})();
