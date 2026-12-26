// Kayan Mix — A4 PDF sheets. Pages are drawn on a canvas (the browser shapes the Arabic) and stored in the PDF without quality loss.
// K.pdf({ file, title, sub, landscape, boxes: [[label, value]], tables: [{ title, cols: [{ t, w, num }], rows: [{ c: [], kind: 'total', lead }] }] }) → File
(() => {
  const DPI = 220, S = DPI / 25.4, FONT = '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif', PT = 0.3528;
  const RED = '#a12a1e', INK = '#1a1a1a', MUTED = '#5f5e5a', LINE = '#c9c8c3', HEAD = '#f1efe9', M = 10;

  K.pdf = async doc => {
    await Promise.all(['400', '600', '700'].map(w => document.fonts.load(`${w} 40px "IBM Plex Sans Arabic"`, 'أ1'))).catch(() => {});
    const W = doc.landscape ? 297 : 210, H = doc.landscape ? 210 : 297, R = W - M;
    const cv = document.createElement('canvas'); cv.width = Math.round(W * S); cv.height = Math.round(H * S);
    const g = cv.getContext('2d', { willReadFrequently: true });
    const logo = await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = 'logo.jpg'; });

    const font = (pt, w = 400) => { g.font = `${w} ${pt * PT * S}px ${FONT}`; };
    const width = t => g.measureText(t).width / S;
    const text = (t, x, y, { pt = 10, w = 400, c = INK, a = 'right', ltr = false } = {}) => {
      font(pt, w); g.fillStyle = c; g.textAlign = a; g.direction = ltr ? 'ltr' : 'rtl'; g.textBaseline = 'alphabetic'; g.fillText(t, x * S, y * S);
    };
    const rect = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x * S), Math.round(y * S), Math.round(w * S), Math.round(h * S)); };
    const rule = (x, y, w, c = LINE, t = 0.2) => rect(x, y, w, t, c);
    // cut a text into lines that fit; the last allowed line is shortened if needed
    const wrap = (t, max, lines) => {
      const words = String(t ?? '').split(/\s+/), out = []; let cur = '';
      for (const w of words) {
        const nx = cur ? `${cur} ${w}` : w;
        if (!cur || width(nx) <= max) cur = nx; else { out.push(cur); cur = w; }
      }
      out.push(cur);
      const keep = out.slice(0, lines);
      if (out.length > lines) keep[lines - 1] += ' …';
      return keep.map(l => { if (width(l) <= max) return l; while (l.length > 1 && width(l + '…') > max) l = l.slice(0, -1); return l + '…'; });
    };

    // ── layout: every page is a list of drawing steps
    const pages = []; let ops, y;
    const put = f => ops.push(f);
    const newPage = () => { ops = []; pages.push(ops); y = M; };
    const bottom = H - M - 7;
    newPage();
    const s = K.settings || {};
    put(() => {
      if (logo) g.drawImage(logo, (R - 16) * S, M * S, 16 * S, 16 * S);
      text(s.shop_name || 'كيان مكس', R - 19, M + 7, { pt: 14, w: 700 });
      const line = [s.address, s.phone].filter(Boolean).join(' · ');
      if (line) text(line, R - 19, M + 13, { pt: 10, c: MUTED });
      text(doc.title, M, M + 7, { pt: 14, w: 700, c: RED, a: 'left' });
      text(doc.sub, M, M + 13, { pt: 10.5, c: INK, a: 'left' });
      rule(M, M + 18.5, W - 2 * M, RED, 0.5);
    });
    y = M + 23;
    if (doc.boxes?.length) {
      const per = Math.min(doc.boxes.length, doc.landscape ? 8 : 5), gap = 2.5, bw = (W - 2 * M - gap * (per - 1)) / per;
      doc.boxes.forEach(([label, value, strong], i) => {
        const x = R - (i % per) * (bw + gap) - bw, by = y + Math.floor(i / per) * 16.5;
        put(() => {
          rect(x, by, bw, 14, strong ? '#fbebe9' : HEAD);
          text(label, x + bw - 2.5, by + 5.3, { pt: 9.5, c: MUTED });
          text(value, x + bw - 2.5, by + 11.3, { pt: 12, w: 700, c: strong ? RED : INK });
        });
      });
      y += Math.ceil(doc.boxes.length / per) * 16.5 + 3;
    }

    const pad = 1.3, lh = 4.6;
    for (const tb of doc.tables) {
      const k = (W - 2 * M) / tb.cols.reduce((a, c) => a + c.w, 0), cols = tb.cols.map(c => ({ ...c, w: c.w * k }));
      let x = R; cols.forEach(c => { c.r = x; x -= c.w; c.l = x; });
      font(9.5, 600);
      const heads = cols.map(c => wrap(c.t, c.w - 2 * pad, 2)), hh = Math.max(...heads.map(h => h.length)) * lh + 2.6;
      const header = () => {
        const top = y;
        put(() => {
          rect(M, top, W - 2 * M, hh, RED);
          cols.forEach((c, i) => heads[i].forEach((t, j) => text(t, c.num ? (c.l + c.r) / 2 : c.r - pad, top + 4.4 + j * lh + (hh - 2.6 - heads[i].length * lh) / 2, { pt: 9.5, w: 600, c: '#ffffff', a: c.num ? 'center' : 'right' })));
        });
        y += hh;
      };
      if (y + (tb.title ? 9 : 0) + hh + 14 > bottom) newPage();
      if (tb.title) { const ty = y + 5.5; put(() => text(tb.title, R, ty, { pt: 12, w: 700 })); y += 8.5; }
      header();
      tb.rows.forEach(row => {
        const tot = row.kind === 'total';
        font(10, tot ? 700 : 400);
        const cells = cols.map((c, i) => c.num ? [String(row.c[i] ?? '')] : wrap(row.c[i], c.w - 2 * pad, 2));
        const h = Math.max(...cells.map(c => c.length)) * lh + 2.4;
        if (y + h + (row.lead ? 8 : 0) > bottom) { newPage(); header(); }     // a section's heading row never ends a page
        const top = y;
        put(() => {
          if (tot) rect(M, top, W - 2 * M, h, HEAD);
          cols.forEach((c, i) => cells[i].forEach((t, j) => {
            const o = { pt: 10, w: tot || c.bold ? 700 : 400, a: c.num ? 'center' : 'right', ltr: !!c.num };
            const fit = c.num && (font(10, o.w), width(t)) > c.w - 1; if (fit) o.pt = 10 * (c.w - 1) / width(t);
            text(t, c.num ? (c.l + c.r) / 2 : c.r - pad, top + 4.3 + j * lh + (h - 2.4 - cells[i].length * lh) / 2, o);
          }));
          rule(M, top + h, W - 2 * M);
          if (tb.grid) cols.forEach(c => rect(c.l, top, 0.2, h, LINE));
        });
        y += h;
      });
      y += 7;
    }

    // ── draw page by page and store
    const parts = [], offs = []; let len = 0;
    const enc = new TextEncoder(), add = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); len += b.length; };
    const obj = (id, body) => { offs[id] = len; add(`${id} 0 obj\n`); body(); add('\nendobj\n'); };
    add('%PDF-1.4\n%\u00e2\u00e3\n');
    const n = pages.length, pw = (W / 25.4 * 72).toFixed(2), ph = (H / 25.4 * 72).toFixed(2), when = K.dt(new Date());
    obj(1, () => add('<</Type/Catalog/Pages 2 0 R>>'));
    obj(2, () => add(`<</Type/Pages/Count ${n}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
    for (let i = 0; i < n; i++) {
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      pages[i].forEach(f => f());
      rule(M, H - M - 4.5, W - 2 * M);
      text(`صفحة ${i + 1} من ${n}`, M, H - M, { pt: 9, c: MUTED, a: 'left' });
      text(`طُبع ${when}`, R, H - M, { pt: 9, c: MUTED });
      const px = g.getImageData(0, 0, cv.width, cv.height).data, rgb = new Uint8Array(cv.width * cv.height * 3);
      for (let a = 0, b = 0; a < px.length; a += 4) { rgb[b++] = px[a]; rgb[b++] = px[a + 1]; rgb[b++] = px[a + 2]; }
      const z = new Uint8Array(await new Response(new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
      const id = 3 + i * 3, cmd = `q ${pw} 0 0 ${ph} 0 0 cm /I Do Q`;
      obj(id, () => add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pw} ${ph}]/Resources<</XObject<</I ${id + 2} 0 R>>>>/Contents ${id + 1} 0 R>>`));
      obj(id + 1, () => add(`<</Length ${cmd.length}>>stream\n${cmd}\nendstream`));
      obj(id + 2, () => { add(`<</Type/XObject/Subtype/Image/Width ${cv.width}/Height ${cv.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode/Length ${z.length}>>stream\n`); add(z); add('\nendstream'); });
    }
    const xref = len, count = 3 + n * 3;
    add(`xref\n0 ${count}\n0000000000 65535 f \n${Array.from({ length: count - 1 }, (_, i) => `${String(offs[i + 1]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${count}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
    return new File(parts, doc.file, { type: 'application/pdf' });
  };

  // the same document printed straight to an A4 printer
  K.printA4 = doc => {
    const e = K.esc, s = K.settings || {}, cell = (c, v) => c.num ? `<td class="n"><span>${e(v ?? '')}</span></td>` : `<td>${e(v ?? '')}</td>`;
    K.print(`<div class="a4"><div class="ah"><img src="logo.jpg" alt=""><div><b>${e(s.shop_name || 'كيان مكس')}</b><br>${e([s.address, s.phone].filter(Boolean).join(' · '))}</div>
        <div class="at"><b>${e(doc.title)}</b><br>${e(doc.sub)}</div></div>
      <div class="ab">${doc.boxes.map(([t, v, strong]) => `<div class="${strong ? 'on' : ''}">${e(t)}<b>${e(v)}</b></div>`).join('')}</div>
      ${doc.tables.map(t => `<h3>${e(t.title || '')}</h3><table><colgroup>${t.cols.map(c => `<col style="width:${(c.w / t.cols.reduce((a, x) => a + x.w, 0) * 100).toFixed(2)}%">`).join('')}</colgroup>
        <thead><tr>${t.cols.map(c => `<th class="${c.num ? 'n' : ''}">${e(c.t)}</th>`).join('')}</tr></thead>
        <tbody>${t.rows.map(r => `<tr class="${r.kind || ''}">${t.cols.map((c, i) => cell(c, r.c[i])).join('')}</tr>`).join('')}</tbody></table>`).join('')}
      <div class="af">طُبع ${K.dt(new Date())}</div></div>`, true);
  };

  K.saveFile = f => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  K.canShare = () => { try { return !!navigator.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }); } catch { return false; } };
  K.shareFile = async f => {
    try { await navigator.share({ files: [f] }); }
    catch (e) { if (e.name !== 'AbortError') K.saveFile(f); }      // sharing refused by the phone: save it instead
  };
})();
