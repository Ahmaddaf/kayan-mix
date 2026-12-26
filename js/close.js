// Kayan Mix — closing the day (9 in the morning to 2 at night): one paper with everything, for the POS printer and on A4
(() => {
  const { esc, sar, money } = K;
  const LOC = 'ar-SA-u-ca-gregory-nu-latn';
  const v2 = v => money(Math.round(Number(v || 0) * 100) / 100), rs = v => `${v2(v)} ر.س`;
  const time = d => new Date(d).toLocaleTimeString(LOC, { hour: 'numeric', minute: '2-digit' });
  const pay = p => (p || '').split('+').filter(Boolean).map(m => K.METHODS[m] || m).join(' + ');
  const sum = (l, k) => l.reduce((a, x) => a + Number(x[k]), 0);
  const HOURS = 'من 9 صباحاً إلى 2 صباحاً';
  const MAIN = ['cash', 'card', 'transfer', 'tabby', 'tamara'];

  const model = d => {
    const m = k => d.methods[k] || { amount: 0, fee: 0 };
    return { ...d, m, title: `${K.dayOf(d.day).toLocaleDateString(LOC, { weekday: 'long' })} ${K.dayOf(d.day).toLocaleDateString('en-GB')}`,
      debt: Number(m('installment').amount), swap: Number(m('tradein').amount), got: sum(d.collected, 'amount'), buy: sum(d.purchases, 'amount'),
      left: Number(d.cash.in) - Number(d.cash.expenses) - Number(d.cash.purchases) };
  };
  const mark = s => s.ret ? ` (استرجاع: ${s.ret})` : s.job ? ' (صيانة)' : '';

  // ───────── 80mm paper
  const receipt = x => {
    const row = (a, b, small) => `<tr><td>${a}${small ? `<br><small>${small}</small>` : ''}</td><td class="r"><span class="num">${b}</span></td></tr>`;
    const block = (title, rows, total) => `<hr><b>${title}</b><table>${rows || '<tr><td>لا يوجد</td></tr>'}${total == null ? '' : `<tr class="tot"><td><b>المجموع</b></td><td class="r"><b class="num">${v2(total)}</b></td></tr>`}</table>`;
    const num = t => `<span class="num">${esc(t)}</span>`;
    return `<div class="receipt close">${K.receiptHead()}<hr>
      <div class="c"><b class="big">تقفيل اليوم</b><br><b>${x.title}</b><br><small>${HOURS}</small></div>
      ${block(`المبيعات (<span class="num">${x.sales_n}</span> فاتورة)`, x.sales.map(s => (s.items || []).map((i, k) => row(`${esc(i.name)}${Math.abs(i.qty) > 1 ? ` × <span class="num">${Math.abs(i.qty)}</span>` : ''}${k ? '' : esc(mark(s))}`, v2(i.total),
        k === s.items.length - 1 ? `${num(s.no)} · ${time(s.at)} · ${pay(s.pay)}` : '')).join('')).join(''), x.sales.length ? x.sales_total : null)}
      ${block(`الصيانة — المصنعية (<span class="num">${x.jobs.length}</span>)`, x.jobs.map(j => row(`${esc(j.device)} — ${esc(j.problem)}`, v2(j.labor), `${num(j.no)} · ${pay(j.pay)}`)).join(''), x.jobs.length ? x.labor_total : null)}
      ${block('المصروفات اليومية', x.expenses.map(e => row(`${esc(e.category)}${e.note ? ` — ${esc(e.note)}` : ''}`, v2(e.amount), pay(e.pay))).join(''), x.expenses.length ? x.expenses_total : null)}
      ${x.collected.length ? block('أقساط مستلمة', x.collected.map(c => row(esc(c.name), v2(c.amount), `${num(c.no)} · ${pay(c.pay)}`)).join(''), x.got) : ''}
      ${x.purchases.length ? block('مشتريات', x.purchases.map(p => row(esc(p.name), v2(p.amount), `${num(p.no)} · ${pay(p.pay)}`)).join(''), x.buy) : ''}
      ${block('المقبوض حسب طريقة الدفع', MAIN.map(k => row(K.METHODS[k], v2(x.m(k).amount), Number(x.m(k).fee) ? `الصافي بعد العمولة ${num(v2(x.m(k).amount - x.m(k).fee))}` : '')).join('')
        + (x.swap ? row('استبدال (قيمة اسكوتر)', v2(x.swap)) : '') + row('باقي على أقساط (لم يُقبض)', v2(x.debt)))}
      <hr><table class="end">${row('المبيعات', v2(x.sales_total), Number(x.returned) ? `بعد خصم مسترجع ${num(v2(x.returned))}` : '')}${row('مصنعية الصيانة', v2(x.labor_total))}
        <tr class="tot"><td><b>دخل اليوم</b></td><td class="r"><b class="num">${v2(Number(x.sales_total) + Number(x.labor_total))}</b></td></tr>
        ${row('المصروفات اليومية', v2(x.expenses_total))}</table>
      <hr><table class="end">${row('كاش مقبوض', v2(x.cash.in))}${row('مصروفات كاش', `− ${v2(x.cash.expenses)}`)}${Number(x.cash.purchases) ? row('مشتريات كاش', `− ${v2(x.cash.purchases)}`) : ''}
        <tr class="tot"><td><b>صافي الكاش</b></td><td class="r"><b class="num big">${v2(x.left)}</b></td></tr></table>
      <hr><div class="c"><small>طبعه ${esc(K.me.full_name)} · ${K.dt(new Date())}</small></div></div>`;
  };

  // ───────── the same day on A4 (printing and PDF share this)
  const sheet = x => {
    const T = (title, cols, rows, total) => rows.length ? [{ title, cols, rows: [...rows.map((c, i) => ({ c: [i + 1, ...c] })), { kind: 'total', c: ['', ...total] }] }] : [];
    const no = { t: 'م', w: 8, num: 1 }, N = (t, w) => ({ t, w, num: 1 });
    const lines = x.sales.flatMap(s => (s.items || []).map(i => [time(s.at), s.no, i.name + mark(s), i.qty, v2(i.total), pay(s.pay)]));
    const ms = MAIN.map(k => [K.METHODS[k], v2(x.m(k).amount), v2(x.m(k).fee), v2(x.m(k).amount - x.m(k).fee)]), all = f => MAIN.reduce((a, k) => a + Number(x.m(k)[f]), 0);
    const ways = T('المقبوض حسب طريقة الدفع', [no, { t: 'الطريقة', w: 80 }, N('المبلغ', 34), N('العمولة', 34), N('الصافي', 34)], ms, ['المجموع', v2(all('amount')), v2(all('fee')), v2(all('amount') - all('fee'))]);
    [['استبدال (قيمة اسكوتر، ليس نقداً)', x.swap], ['باقي على أقساط (لم يُقبض)', x.debt]].forEach(([t, v]) => { if (v) ways[0].rows.push({ c: ['', t, v2(v), '', ''] }); });
    return { file: `kayan-mix-day-${x.day}.pdf`, title: 'تقفيل اليوم', sub: `${x.title} — ${HOURS}`,
      boxes: [['المبيعات', rs(x.sales_total)], ['مصنعية الصيانة', rs(x.labor_total)], ['المصروفات اليومية', rs(x.expenses_total)], ['باقي على أقساط', rs(x.debt)], ['صافي الكاش', rs(x.left), true]],
      tables: [
        ...ways,
        ...T('المبيعات', [no, { t: 'الوقت', w: 20 }, N('الفاتورة', 20), { t: 'الصنف', w: 78 }, N('العدد', 14), N('المبلغ', 24), { t: 'الدفع', w: 26 }], lines, ['', '', 'المجموع', '', v2(x.sales_total), '']),
        ...T('الصيانة', [no, { t: 'الوقت', w: 20 }, N('الرقم', 20), { t: 'الاسكوتر', w: 42 }, { t: 'العطل', w: 50 }, N('المصنعية', 24), { t: 'الدفع', w: 26 }], x.jobs.map(j => [time(j.at), j.no, j.device, j.problem, v2(j.labor), pay(j.pay)]), ['', '', 'المجموع', '', v2(x.labor_total), '']),
        ...T('المصروفات اليومية', [no, N('الرقم', 24), { t: 'النوع', w: 44 }, { t: 'الملاحظة', w: 62 }, N('المبلغ', 26), { t: 'الدفع', w: 26 }], x.expenses.map(e => [e.no, e.category, e.note || '', v2(e.amount), pay(e.pay)]), ['', 'المجموع', '', v2(x.expenses_total), '']),
        ...T('أقساط مستلمة', [no, N('الفاتورة', 24), { t: 'العميل', w: 106 }, N('المبلغ', 26), { t: 'الدفع', w: 26 }], x.collected.map(c => [c.no, c.name, v2(c.amount), pay(c.pay)]), ['', 'المجموع', v2(x.got), '']),
        ...T('مشتريات', [no, N('الرقم', 24), { t: 'المورد', w: 106 }, N('المبلغ', 26), { t: 'الدفع', w: 26 }], x.purchases.map(p => [p.no, p.name, v2(p.amount), pay(p.pay)]), ['', 'المجموع', v2(x.buy), '']),
        ...T('حساب الكاش', [no, { t: 'البند', w: 148 }, N('المبلغ', 34)], [['كاش مقبوض', v2(x.cash.in)], ['مصروفات يومية كاش', `− ${v2(x.cash.expenses)}`], ...(Number(x.cash.purchases) ? [['مشتريات كاش', `− ${v2(x.cash.purchases)}`]] : [])], ['صافي الكاش', v2(x.left)])] };
  };

  K.views.close = async (main, arg, alive) => {
    const today = K.dayKey(K.today());
    let day = /^\d{4}-\d\d-\d\d$/.test(arg || '') && arg <= today ? arg : today, x = null, seq = 0;
    main.innerHTML = `<div class="head"><h1>تقفيل اليوم</h1></div>
      <div class="split"><div class="card stack">
        <div class="between"><button class="btn sm" id="pv">السابق</button><input type="date" id="dy" max="${today}" aria-label="اليوم" style="max-width:190px"><button class="btn sm" id="nx">التالي</button></div>
        <button class="btn pri big" id="pos">${K.I.print} طباعة POS</button>
        <button class="btn big" id="a4">${K.I.print} طباعة A4</button>
        <div class="${K.canShare() ? 'pair' : 'grid'}"><button class="btn" id="pdf">تحميل PDF</button>${K.canShare() ? '<button class="btn" id="sh">مشاركة PDF</button>' : ''}</div></div>
      <div id="out"><div class="loading">جاري التحميل…</div></div></div>`;
    const $ = s => main.querySelector(s);
    const load = async () => {
      const my = ++seq; x = null;
      $('#dy').value = day; $('#nx').disabled = day >= today;
      const d = await K.rpc('day_sheet', { p_day: day });
      if (!alive() || my !== seq) return;
      x = model(d); $('#out').innerHTML = receipt(x);
    };
    const move = k => { const d = K.dayOf(day); d.setDate(d.getDate() + k); day = K.dayKey(d); if (day > today) day = today; go(); };
    const go = () => load().catch(e => K.toast(K.errText(e), true));
    const fresh = f => e => K.busy(e.currentTarget, async () => { await load(); if (x) await f(); });      // always the numbers of this moment
    $('#pv').onclick = () => move(-1); $('#nx').onclick = () => move(1);
    $('#dy').addEventListener('change', () => { if ($('#dy').value && $('#dy').value <= today) day = $('#dy').value; go(); });
    $('#pos').onclick = fresh(() => K.print(receipt(x)));
    $('#a4').onclick = fresh(() => K.printA4(sheet(x)));
    $('#pdf').onclick = fresh(async () => { K.saveFile(await K.pdf(sheet(x))); K.toast('نزل ملف PDF'); });
    if ($('#sh')) $('#sh').onclick = fresh(async () => K.shareFile(await K.pdf(sheet(x))));
    await load();
  };
})();
