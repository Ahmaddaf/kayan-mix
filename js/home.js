// Kayan Mix — dashboard
(() => {
  const { esc, sar, money } = K;

  K.range = period => {
    const start = K.today();
    if (period === 'week') start.setDate(start.getDate() - 6);
    if (period === 'month') start.setDate(1);
    if (period === 'year') { start.setMonth(0, 1); }
    return { from: K.dayStart(start), to: K.dayStart(K.today(), 1) };
  };
  // money really received by method: what was paid with the invoices plus the installments collected later
  K.received = d => { const o = { ...(d.payments || {}) }; delete o.installment; Object.entries(d.collected || {}).forEach(([m, v]) => { o[m] = Number(o[m] || 0) + Number(v); }); return o; };
  K.creditNote = d => {
    const got = Object.values(d.collected || {}).reduce((a, v) => a + Number(v), 0), out = Number(d.payments?.installment || 0);
    return `${got ? `<div class="between small" style="margin-top:10px"><span>منها أقساط محصّلة</span><b>${sar(got)}</b></div>` : ''}${out ? `<div class="between small" style="margin-top:6px"><span>بيع باقي على أقساط</span><b>${sar(out)}</b></div>` : ''}`;
  };
  K.PERIODS = [['today', 'اليوم'], ['week', '7 أيام'], ['month', 'هذا الشهر'], ['year', 'هذه السنة']];

  K.actLink = a => ({ sale: `#receipt/${a.id}`, return: `#receipt/${a.id}`, installment: `#plan/${a.id}`, purchase: `#purchase/${a.id}`, tradein: `#tradein/${a.id}`, job: `#job/${a.id}`, expense: `#expense/${a.id}` })[a.kind];
  K.actItem = a => {
    const [label, ch] = K.KIND[a.kind];
    return `<a class="item" href="${K.actLink(a)}"><span class="ico ${a.kind}">${ch}</span>
      <div class="grow"><div class="t">${esc(a.title)}</div>
      <div class="s"><span class="num">${esc(a.no)}</span> · ${label} · ${K.dt(a.created_at)}${K.who(a.created_by) ? ' · ' + esc(K.who(a.created_by)) : ''}</div></div>
      <div style="text-align:end">${a.amount != null ? `<div class="amt">${sar(a.amount)}</div>` : ''}</div></a>`;
  };

  const bars = (obj, order, fees = {}) => {
    const rows = order.filter(k => Number(obj[k])).map(k => [k, Number(obj[k])]);
    const max = Math.max(1, ...rows.map(r => r[1]));
    return rows.length ? `<div class="bars">${rows.map(([k, v]) => `<div class="bar"><div class="top2"><span>${K.METHODS[k] || k}</span><b>${sar(v)}</b></div>
      <div class="track"><div class="fill" style="width:${(Math.max(0, v) / max * 100).toFixed(1)}%;${k === 'tradein' ? 'background:var(--gold)' : ''}"></div></div>
      ${Number(fees[k]) ? `<div class="small muted">الصافي بعد العمولة ${sar(v - fees[k])}</div>` : ''}</div>`).join('')}</div>`
      : '<div class="empty">لا توجد مدفوعات في هذه الفترة</div>';
  };

  const columns = (daily, period, range) => {
    const map = Object.fromEntries(daily.map(d => [d.d, Number(d.total)]));
    let cols = [];
    if (period === 'year') {
      const months = ['ينا', 'فبر', 'مار', 'أبر', 'ماي', 'يون', 'يول', 'أغس', 'سبت', 'أكت', 'نوف', 'ديس'];
      const sums = Array(12).fill(0);
      daily.forEach(d => { sums[Number(d.d.slice(5, 7)) - 1] += Number(d.total); });
      const m = K.today().getMonth();
      cols = sums.slice(0, m + 1).map((v, i) => ({ v, l: months[i], today: i === m }));
    } else {
      const todayKey = K.dayKey(K.today());
      for (let d = new Date(range.from); d < range.to; d.setDate(d.getDate() + 1)) {
        const k = K.dayKey(d); cols.push({ v: map[k] || 0, l: String(d.getDate()), today: k === todayKey });
      }
    }
    const max = Math.max(1, ...cols.map(c => c.v));
    return `<div class="cols">${cols.map(c => `<div class="c" title="${esc(c.l)}: ${money(c.v)} ر.س">
      <i class="${c.today ? 'today' : ''}" style="height:${(Math.max(0, c.v) / max * 100).toFixed(1)}%"></i><span>${esc(c.l)}</span></div>`).join('')}</div>`;
  };

  K.views.home = async (main, arg, alive) => {
    let period = sessionStorage.getItem('kperiod') || 'today';
    const owner = K.isOwner();
    const h = new Date().getHours();
    main.innerHTML = `<div class="head"><div><h1>${h >= K.DAY_HOUR && h < 12 ? 'صباح الخير' : 'مساء الخير'}، ${esc(K.me.full_name)}</h1>
      <div class="muted">${K.date(K.today())}</div></div>
      <div class="chips" id="per">${K.PERIODS.map(([k, t]) => `<button class="chip ${k === period ? 'on' : ''}" data-p="${k}">${t}</button>`).join('')}</div></div>
      <div class="row" style="margin-bottom:16px">
        <a class="btn pri" href="#sale">${K.I.sale} بيع جديد</a>
        <a class="btn" href="#installments">${K.I.installments} أقساط</a>
        <a class="btn" href="#jobs">${K.I.jobs} صيانة</a>
        <a class="btn" href="#tradein">${K.I.tradein} استبدال / شراء مستعمل</a>
        <a class="btn" href="#purchase">${K.I.purchase} فاتورة شراء</a>
        <a class="btn" href="#expenses">${K.I.expenses} مصروف</a>
        <a class="btn" id="cl" href="#close">${K.I.close} تقفيل اليوم</a></div>
      <div id="dash"><div class="loading">جاري التحميل…</div></div>`;

    const load = async () => {
      const r = K.range(period);
      const [d, act, pr] = await Promise.all([
        K.rpc('dashboard', { p_from: r.from.toISOString(), p_to: r.to.toISOString() }),
        K.q(K.sb.from('activity').select('*').neq('kind', 'expense').order('created_at', { ascending: false }).limit(12)),
        owner ? K.rpc('profit_summary', {}) : null]);
      if (!alive()) return;
      const s = d.sales, j = d.jobs, t = d.tradeins, p = d.purchases, st = d.stock;
      const margin = s.total > 0 && s.profit != null ? Math.round(s.profit / (s.total) * 100) : null;
      main.querySelector('#dash').innerHTML = `
      ${pr ? `<div class="card" style="margin-bottom:14px"><div class="between"><h2 style="margin:0">الربح</h2><a href="#reports" class="small">التقرير الكامل</a></div>
        <div class="pcards">${[['today', 'اليوم'], ['week', '7 أيام'], ['month', 'هذا الشهر'], ['quarter', 'هذا الربع'], ['all', 'تراكمي']].map(([k, t]) =>
          `<a href="#reports/${k === 'today' ? 'day' : k}"><span>${t}</span><b style="color:${pr[k] >= 0 ? 'var(--green)' : 'var(--red)'}">${sar(pr[k])}</b></a>`).join('')}</div></div>` : ''}
      <div class="grid g4">
        <a class="card kpi main" href="#log"><span class="lbl">المبيعات</span><span class="val">${sar(s.total)}</span>
          <span class="sub"><span class="num">${s.count}</span> فاتورة${s.returns > 0 ? ` · مسترجع <span class="num">${money(s.returns)}</span>` : ''}${owner && s.profit != null ? ` · ربح <b class="num">${money(s.profit)}</b>${margin != null ? ` (<span class="num">${margin}%</span>)` : ''}` : ''}</span></a>
        <a class="card kpi" href="#jobs"><span class="lbl">مصنعية الصيانة</span><span class="val">${sar(j.revenue)}</span>
          <span class="sub"><span class="num">${j.delivered}</span> صيانة · القطع ضمن المبيعات</span></a>
        <a class="card kpi" href="#tradein"><span class="lbl">الاستبدال والمستعمل</span><span class="val">${sar(t.value)}</span>
          <span class="sub"><span class="num">${t.exchange}</span> استبدال · <span class="num">${t.purchase}</span> شراء مستعمل</span></a>
        <a class="card kpi" href="#purchase"><span class="lbl">المشتريات</span><span class="val">${sar(p.total)}</span>
          <span class="sub"><span class="num">${p.count}</span> فاتورة${p.credit > 0 ? ` · آجل <span class="num">${money(p.credit)}</span>` : ''}</span></a>
      </div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h2>المقبوضات حسب طريقة الدفع</h2>${bars(K.received(d), ['cash', 'card', 'tabby', 'tamara', 'transfer', 'tradein'], d.fees)}
          ${K.creditNote(d)}<p class="muted small" style="margin:10px 0 0">تشمل المصنعية. الاستبدال قيمة اسكوترات وليس نقداً.</p></div>
        <div class="card"><h2>${period === 'today' ? 'الأكثر مبيعاً اليوم' : 'المبيعات حسب اليوم'}</h2>
          ${period === 'today' ? (d.top.length ? `<div class="list">${d.top.map(x => `<div class="item"><div class="grow t">${esc(x.name)}</div>
            <span class="muted num">×${x.qty}</span><b>${sar(x.total)}</b></div>`).join('')}</div>` : '<div class="empty">لا مبيعات بعد</div>')
            : columns(d.daily, period, r)}</div>
      </div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h2>نواقص المخزون</h2>
          ${st.low.length ? `<div class="list">${st.low.map(x => `<a class="item" href="#product/${x.id}"><div class="grow t">${esc(x.name)}</div>
            <span class="stock ${x.qty < 0 ? 'neg' : 'low'}">متوفر <span class="num">${x.qty}</span></span></a>`).join('')}</div>` : '<div class="empty">لا نواقص</div>'}</div>
        <div class="card"><div class="between"><h2>المخزون</h2>${owner ? '<span class="row"><a href="#stock" class="small">الجرد</a><a href="#items" class="small">تحليل الأصناف</a></span>' : ''}</div>
          <div class="between"><span class="muted">أصناف متوفرة</span><b class="num">${st.items}</b></div>
          <div class="between"><span class="muted">اسكوترات مستعملة للبيع</span><b class="num">${st.used_items}</b></div>
          ${owner ? `<div class="between"><span class="muted">القيمة بسعر البيع</span><b>${sar(st.value_price)}</b></div>
          <div class="between"><span class="muted">القيمة بالتكلفة</span><b>${sar(st.value_cost)}</b></div>
          <div class="between"><span class="muted">ربح متوقع</span><b class="pos" style="color:var(--green)">${sar(st.value_price - st.value_cost)}</b></div>` : ''}</div>
      </div>
      ${pr ? `<div class="card" style="margin-top:14px"><div class="between"><h2 style="margin:0">حساب ${K.today().toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { month: 'long' })}</h2><a href="#expenses/monthly" class="small">المصروفات</a></div>
        <div class="total-box"><span>ربح الشهر حتى اليوم</span><span>${sar(pr.month)}</span></div>
        <div class="total-box"><span>مصروفات الشهر كاملة</span><span>${pr.month_expenses > 0 ? '− ' : ''}${sar(pr.month_expenses)}</span></div>
        <div class="total-box big"><span>الباقي</span><span style="color:${pr.month >= pr.month_expenses ? 'var(--green)' : 'var(--red)'}">${sar(pr.month - pr.month_expenses)}</span></div></div>` : ''}
      <div class="card" style="margin-top:14px"><div class="between"><h2>آخر العمليات</h2><a href="#log" class="small">السجل الكامل</a></div>
        <div class="list">${act.map(K.actItem).join('') || '<div class="empty">لا عمليات بعد — ابدأ بأول بيع</div>'}</div></div>`;
    };

    main.querySelector('#per').addEventListener('click', e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      period = b.dataset.p; sessionStorage.setItem('kperiod', period);
      main.querySelectorAll('#per .chip').forEach(c => c.classList.toggle('on', c === b));
      load().catch(err => K.toast(K.errText(err), true));
    });
    await load();
    K.timer = setInterval(() => { if (!document.hidden && alive()) load().catch(() => {}); }, 90000);
  };
})();
