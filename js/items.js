// Kayan Mix — item analysis for the owner: what sells, what is slow, what should be cleared
(() => {
  const { esc, sar, money } = K;
  const LOC = 'ar-SA-u-ca-gregory-nu-latn';
  // state: [label, colour, advice, sort]
  const S = {
    hot: ['ماشي أكتر', 'green', 'زيد منه', x => -x.profit],
    ok: ['ماشي', 'blue', 'اطلب على قدر البيع', x => -x.profit],
    out: ['خلص', 'amber', 'اطلبه', x => -x.profit],
    slow: ['بطيء', 'amber', 'لا تطلب منه حتى ينقص', x => -x.stock_value],
    idle: ['ما اتحرك 30 يوم', 'amber', 'نزّل سعره واعرضه', x => -x.stock_value],
    dead: ['واقف', 'red', 'صفّيه ولا تجيب منه', x => -x.stock_value],
    early: ['تحت المتابعة', 'gray', '', x => -x.stock_value]
  };
  const pad = v => String(v).padStart(2, '0');
  // written report: "## " heading, "- " bullet, **bold**, everything else a paragraph
  const md = t => {
    const inl = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    let out = '', ul = false;
    String(t).split('\n').map(l => l.trim()).forEach(l => {
      if (ul && !l.startsWith('- ')) { out += '</ul>'; ul = false; }
      if (l.startsWith('## ')) out += `<h3>${inl(l.slice(3))}</h3>`;
      else if (l.startsWith('- ')) { if (!ul) { out += '<ul>'; ul = true; } out += `<li>${inl(l.slice(2))}</li>`; }
      else if (l) out += `<p>${inl(l)}</p>`;
    });
    return out + (ul ? '</ul>' : '');
  };

  K.views.items = async (main, arg, alive) => {
    if (!K.isOwner()) throw new Error('التحليل لصاحب المحل فقط');
    let off = 0, seq = 0;
    main.innerHTML = `<div class="head"><h1>تحليل الأصناف</h1></div><div id="an"><div class="loading">جاري التحميل…</div></div>`;
    const load = async () => {
      const my = ++seq, t = new Date(), m = off ? new Date(t.getFullYear(), t.getMonth() - off, 1) : null;
      const d = await K.rpc('item_report', { p_month: m ? `${m.getFullYear()}-${pad(m.getMonth() + 1)}-01` : null });
      if (!alive() || my !== seq) return;
      const by = k => d.items.filter(x => x.state === k), val = l => l.reduce((a, x) => a + Number(x.stock_value), 0);
      const first = d.first ? d.first.slice(0, 7) : null, prev = new Date(t.getFullYear(), t.getMonth() - off - 1, 1);
      const canPrev = first && `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}` >= first;
      const longest = Math.max(0, ...d.items.map(x => x.days)), keys = Object.keys(S).filter(k => by(k).length);
      let f = keys[0], all = false;
      const cats = Object.values(d.items.reduce((o, x) => {
        const c = o[x.category] = o[x.category] || { name: x.category, sold: 0, profit: 0, value: 0 };
        c.sold += x.sold; c.profit += Number(x.profit); c.value += Number(x.stock_value); return o;
      }, {})).sort((a, b) => b.profit - a.profit || b.value - a.value);
      main.querySelector('#an').innerHTML = `
        <div class="card" style="margin-bottom:14px"><div class="between"><button class="btn sm" id="prev" ${canPrev ? '' : 'disabled'}>الشهر السابق</button>
          <b>${m ? m.toLocaleDateString(LOC, { month: 'long', year: 'numeric' }) : 'آخر 30 يوم'}</b>
          <button class="btn sm" id="next" ${off ? '' : 'disabled'}>التالي</button></div></div>
        ${d.ai ? `<div class="card" style="margin-bottom:14px"><div class="between"><h2 style="margin:0">تقرير الذكاء الاصطناعي</h2><span class="small muted">${K.date(d.ai.created_at)}</span></div>
          <p style="margin:10px 0 0">${esc(d.ai.headline)}</p>
          <details class="ai"><summary>اقرأ التقرير كامل</summary>${md(d.ai.body)}</details></div>` : ''}
        ${!d.items.length ? '<div class="card"><div class="empty">لا أصناف في هذه الفترة</div></div>' : `
        ${longest < 30 ? `<div class="card small" style="margin-bottom:14px;color:var(--amber)">البيانات عمرها <span class="num">${longest}</span> يوم فقط. الحكم على الماشي يبدأ بعد 14 يوم، وعلى الواقف بعد 30 يوم.</div>` : ''}
        <div class="split"><div class="card"><div class="states" id="st">${keys.map(k => `<button type="button" data-k="${k}" class="${k === f ? 'on' : ''}">
            <span class="badge b-${S[k][1]}">${S[k][0]}</span><b class="num">${by(k).length}</b><small>مخزون ${sar(val(by(k)))}</small></button>`).join('')}</div>
          <div class="list" id="list"></div></div>
        <div class="card"><h2>الأقسام</h2><table class="rep"><thead><tr><th>القسم</th><th>البيع</th><th>الربح</th><th>قيمة المخزون</th></tr></thead>
          <tbody>${cats.map(c => `<tr><td>${esc(c.name)}</td><td class="num">${money(c.sold)}</td><td class="num">${money(Math.round(c.profit))}</td><td class="num">${money(Math.round(c.value))}</td></tr>`).join('')}
          <tr><td><b>المجموع</b></td><td class="num"><b>${money(cats.reduce((a, c) => a + c.sold, 0))}</b></td><td class="num"><b>${money(Math.round(cats.reduce((a, c) => a + c.profit, 0)))}</b></td><td class="num"><b>${money(Math.round(val(d.items)))}</b></td></tr></tbody></table></div></div>`}`;
      const $ = s => main.querySelector(s);
      const go = n => () => { off += n; load().catch(err => K.toast(K.errText(err), true)); };
      $('#prev').onclick = go(1); $('#next').onclick = go(-1);
      if (!d.items.length) return;
      const draw = () => {
        const rows = by(f).sort((a, b) => S[f][3](a) - S[f][3](b) || b.sold - a.sold), sells = ['hot', 'ok', 'out'].includes(f);
        $('#list').innerHTML = `${S[f][2] ? `<p class="advice">${S[f][2]}</p>` : ''}${rows.slice(0, all ? undefined : 30).map(x => `<a class="item" href="#product/${x.id}"><div class="grow"><div class="t">${esc(x.name)}</div>
            <div class="s">${x.sold ? `بيع <span class="num">${x.sold}</span>` : `بدون بيع منذ <span class="num">${x.idle}</span> يوم`} · مخزون <span class="num">${x.stock}</span>${x.cover && f !== 'early' ? ` · يكفي <span class="num">${money(x.cover)}</span> يوم` : ''}</div>
            ${x.need > 0 && sells ? `<div class="s" style="color:var(--green)">اطلب <span class="num">${x.need}</span> (تكفي 45 يوم)</div>` : ''}</div>
          <div style="text-align:end"><div class="amt">${sar(sells ? x.profit : x.stock_value)}</div><div class="small muted">${sells ? 'ربح' : 'قيمة المخزون'}</div></div></a>`).join('')}
          ${!all && rows.length > 30 ? `<button class="btn" id="more" style="width:100%;margin-top:12px">عرض الكل (${rows.length})</button>` : ''}`;
        if ($('#more')) $('#more').onclick = () => { all = true; draw(); };
      };
      $('#st').addEventListener('click', e => {
        const b = e.target.closest('[data-k]'); if (!b) return;
        f = b.dataset.k; all = false;
        main.querySelectorAll('#st button').forEach(c => c.classList.toggle('on', c === b)); draw();
        $('#list').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      draw();
    };
    await load();
  };
})();
