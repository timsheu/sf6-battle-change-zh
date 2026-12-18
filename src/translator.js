// SF6 Battle Change 繁中翻譯 bookmarklet
// 用法：在 streetfighter.com/6/buckler/*/battle_change 任一頁（含 /battle_change/20261217 這類版本頁）點書籤。
// 原理：抓同版本的 ja-jp 原文與 en 對照（同網域 fetch，讀 __NEXT_DATA__），以 Chrome 內建 Translator API（ja → zh-Hant，本機模型）翻譯。
// 需求：桌機版 Chrome 138 以上。翻譯結果會快取在 localStorage，同一版本第二次開啟不必重翻。
(async () => {
  'use strict';

  // ===== 用語表與替換引擎 =====
  // 用語表來自 src/glossary.json、引擎來自 src/engine.js，都由 scripts/build.mjs 在建置時注入，請勿直接修改這裡。
  /*__ENGINE__*/
  const { protect, restore, needsTranslation, tokensIntact, inline } = createEngine(/*__GLOSSARY__*/[]);
  const CATEGORY = { '調整': '調整', '不具合修正': '錯誤修正', '調整・不具合修正': '調整・錯誤修正', '新規': '新增' };
  // v6：術語表修正、占位符檢查、斷行合併，舊版快取的譯文不再沿用
  const CACHE_PREFIX = 'sf6-bc-zh-v6:';
  const PANEL_ID = 'sf6-bc-zh-panel';

  if (!/\/6\/buckler\/[^/]+\/battle_change/.test(location.pathname)) {
    alert('請在 SF6 Buckler 的 Battle Change 頁面使用這個書籤。');
    return;
  }
  document.getElementById(PANEL_ID)?.remove();

  // ===== 取得資料 =====
  const suffix = location.pathname.replace(/^.*\/battle_change/, ''); // '' 或 '/20261217'
  async function loadAdjust(lang) {
    const res = await fetch(`/6/buckler/${lang}/battle_change${suffix}`, { credentials: 'include' });
    if (!res.ok) throw new Error(`${lang} 頁面讀取失敗（HTTP ${res.status}）`);
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const raw = doc.getElementById('__NEXT_DATA__')?.textContent;
    if (!raw) throw new Error(`${lang} 頁面找不到 __NEXT_DATA__，網站結構可能已變更`);
    return JSON.parse(raw).props.pageProps.adjust;
  }
  // 以 <br> 分行，並移除其他 HTML 標籤（官網內文會夾 <div data-word="..."> 之類的標記）
  const brToLines = (s) =>
    String(s ?? '')
      .split(/<br\s*\/?>/i)
      .map((x) => x.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim());
  // 翻譯單位：官網常在句子中間換行（行尾是「、」），分開翻會變成兩個半句、意思跑掉，
  // 所以把行尾是「、」的行和下一行併成一句（下一行是空行或「①」「※」開頭的條列時不併）
  const toSegments = (s) =>
    brToLines(s).reduce((acc, line) => {
      const prev = acc[acc.length - 1];
      if (prev && /[、，]$/.test(prev) && line && !splitMarker(line).marker) acc[acc.length - 1] = prev + line;
      else acc.push(line);
      return acc;
    }, []);

  // ===== 介面 =====
  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.innerHTML = `
    <style>
      #${PANEL_ID}{position:fixed;inset:0;z-index:2147483647;background:#111;color:#eee;font:15px/1.7 system-ui,"PingFang TC","Noto Sans TC",sans-serif;display:flex;flex-direction:column}
      #${PANEL_ID} header{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 16px;background:#1d1d1d;border-bottom:1px solid #333}
      #${PANEL_ID} header h1{font-size:16px;margin:0 12px 0 0}
      #${PANEL_ID} button,#${PANEL_ID} select{background:#2c2c2c;color:#eee;border:1px solid #555;border-radius:6px;padding:4px 12px;font:inherit;cursor:pointer}
      #${PANEL_ID} button.primary{background:#d9480f;border-color:#d9480f}
      #${PANEL_ID} button:disabled{opacity:.5;cursor:default}
      #${PANEL_ID} .status{color:#aaa;font-size:13px;margin-left:auto}
      #${PANEL_ID} main{overflow:auto;padding:16px 24px 64px;max-width:960px;width:100%;margin:0 auto;box-sizing:border-box}
      #${PANEL_ID} h2{font-size:20px;border-bottom:2px solid #d9480f;padding-bottom:4px;margin:32px 0 12px}
      #${PANEL_ID} h3{font-size:16px;margin:18px 0 6px;color:#ffd8a8}
      #${PANEL_ID} .cat{display:inline-block;font-size:12px;background:#333;border-radius:4px;padding:0 6px;margin-right:6px}
      #${PANEL_ID} .zh{white-space:pre-wrap}
      #${PANEL_ID} .orig{white-space:pre-wrap;color:#888;font-size:13px;margin:2px 0 8px;display:none}
      #${PANEL_ID}.show-orig .orig{display:block}
      #${PANEL_ID} .item{margin:4px 0 10px}
    </style>
    <header>
      <h1>SF6 調整內容・繁中</h1>
      <button class="primary" data-act="run">開始翻譯</button>
      <select data-act="jump"><option value="">跳到角色…</option></select>
      <label><input type="checkbox" data-act="orig"> 顯示英文原文</label>
      <button data-act="md" disabled>下載 Markdown</button>
      <button data-act="export" disabled title="匯出日文與英文原文，以及目前的逐行譯文（JSON），供人工或其他工具校對">匯出原文 JSON</button>
      <button data-act="retranslate" disabled>清除快取重翻</button>
      <button data-act="close">關閉</button>
      <span class="status">讀取資料中…</span>
    </header>
    <main></main>`;
  document.body.appendChild(panel);
  const $ = (sel) => panel.querySelector(sel);
  const main = $('main');
  const setStatus = (t) => ($('.status').textContent = t);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  let ja, en;
  try {
    [ja, en] = await Promise.all([loadAdjust('ja-jp'), loadAdjust('en').catch(() => null)]);
  } catch (e) {
    setStatus('錯誤：' + e.message);
    return;
  }
  const version = ja.title || suffix || 'latest';
  const fileStem = `SF6-${version.replace(/\W+/g, '-')}`;
  setStatus(`${version}｜${ja.fighter.length} 位角色`);

  // ===== 預先譯文 =====
  // 維護者用 LLM 翻譯並校對後發佈在 GitHub Pages 的 translations/<版本>.json（格式見 README）。
  // 有對應的段落直接採用，沒有的段落才交給本機機翻；讀取失敗（離線、檔案不存在、格式不符）時全部改用機翻。
  const PRE_URL = new URL(`translations/${version.replace(/\W+/g, '-')}.json`, /*__HOMEPAGE__*/'https://example.invalid/').href;
  async function loadPre() {
    try {
      const res = await fetch(PRE_URL, { cache: 'no-cache' });
      if (!res.ok) return null;
      const data = await res.json();
      const valid =
        data?.format === 'sf6-bc-zh-pre/1' &&
        data.lines && typeof data.lines === 'object' &&
        Object.values(data.lines).every((v) => typeof v === 'string');
      if (!valid) { console.warn('SF6 繁中翻譯：預先譯文格式不符，改用機翻', PRE_URL); return null; }
      return data;
    } catch (e) {
      console.warn('SF6 繁中翻譯：讀取預先譯文失敗，改用機翻', e);
      return null;
    }
  }
  const pre = await loadPre();
  const preLines = pre?.lines ?? {};
  // 預先譯文更新（revision 改變）時，舊快取不再沿用
  const cacheKey = CACHE_PREFIX + version + (pre ? `:pre${pre.revision ?? 0}` : '');

  // ===== 翻譯 =====
  let translator = null;
  const memo = new Map();
  async function trPlain(s) {
    translator ??= await getTranslator();
    const { text: p, used, direct } = protect(s);
    if (!needsTranslation(p, direct)) return restore(p, used);
    const out = await translator.translate(p);
    if (tokensIntact(p, out)) return restore(out, used);
    // 機翻吃掉或複製了占位符（實測長句常發生），改成譯名直接寫進原文再翻一次
    return (await translator.translate(inline(p, used))).trim();
  }
  // 一行可能有多句；只要有一句符合固定句型，就逐句處理：符合的句子套範本，其餘照舊機翻。
  // 都不符合時整行一起機翻，保留句子之間的上下文。行首的「①」「※」先拆下來，翻完再接回。
  const JA = /[\u3040-\u30ff\u3400-\u9fff]/;
  const trPart = (x) => (JA.test(x) ? trPlain(x) : x); // 純數值片段不必送翻
  async function trSentence(x) {
    const t = matchTemplate(x);
    if (!t) return trPlain(x);
    const zh = [];
    for (const p of t.parts) zh.push(await trPart(p));
    return t.build(zh);
  }
  async function trLine(line) {
    const { marker, body } = splitMarker(line);
    const sentences = body.split(/(?<=。)/).filter((x) => x.trim());
    let out;
    if (!sentences.some((x) => matchTemplate(x))) out = await trPlain(body);
    else {
      const zh = [];
      for (const x of sentences) zh.push(await trSentence(x));
      out = zh.join('');
    }
    return marker + out;
  }
  async function tr(text) {
    const lines = toSegments(text);
    const out = [];
    for (const line of lines) {
      if (!line) { out.push(''); continue; }
      if (!memo.has(line)) memo.set(line, preLines[line] ?? (await trLine(line)));
      out.push(memo.get(line));
    }
    return out.join('\n');
  }
  async function getTranslator() {
    if (!('Translator' in self)) throw new Error('此瀏覽器不支援 Translator API（需桌機版 Chrome 138 以上）');
    const opts = { sourceLanguage: 'ja', targetLanguage: 'zh-Hant' };
    const avail = await Translator.availability(opts);
    if (avail === 'unavailable') throw new Error('Chrome 不支援日文 → 繁中翻譯語言包');
    return Translator.create({
      ...opts,
      monitor(m) {
        m.addEventListener('downloadprogress', (e) => setStatus(`下載翻譯模型 ${Math.round(e.loaded * 100)}%`));
      },
    });
  }

  // 結果結構：{ version, policy:[{title,text}], fighters:[{id, changes:[{move, items:[{category,text,orig}]}]}] }
  async function translateAll() {
    const total = ja.policy.length + ja.fighter.reduce((n, f) => n + f.detail.length, 0);
    let done = 0;
    const tick = () => setStatus(`翻譯中 ${++done}/${total}`);
    const result = { version, policy: [], fighters: [] };
    for (const [i, p] of ja.policy.entries()) {
      result.policy.push({ title: await tr(p.title), text: await tr(p.text), orig: en?.policy?.[i]?.text ?? '' });
      tick();
    }
    for (const [fi, f] of ja.fighter.entries()) {
      // 日文頁的 fighter_id 是日文名（ルーク），英文頁同位置的 fighter_id 才是英文名，所以依順序對應
      const enF = en?.fighter?.[fi];
      const fr = { id: enF?.fighter_id || f.fighter_id, changes: [] };
      for (const [di, d] of f.detail.entries()) {
        const enD = enF?.detail?.[di];
        fr.changes.push({
          move: await tr(d.title),
          moveOrig: enD ? brToLines(enD.title).join(' ') : '',
          items: await Promise.all(
            d.body.map(async (b, bi) => ({
              category: CATEGORY[b.category] ?? b.category,
              text: await tr(b.text),
              orig: enD?.body?.[bi] ? brToLines(enD.body[bi].text).join('\n') : '',
            }))
          ),
        });
        tick();
      }
      result.fighters.push(fr);
      render(result); // 逐角色顯示進度
    }
    result.lines = Object.fromEntries(memo); // 逐行譯文，供匯出與日後校對使用
    return result;
  }

  // ===== 匯出 =====
  // 匯出同一版本的日文、英文原始資料，以及「日文行 → 目前譯文」對照（未翻譯的行為空字串）。
  // 用途：交給人工或 LLM 校對後，作為預先翻譯的譯文來源。
  function collectJaLines() {
    const texts = [
      ...ja.policy.flatMap((p) => [p.title, p.text]),
      ...ja.fighter.flatMap((f) => f.detail.flatMap((d) => [d.title, ...d.body.map((b) => b.text)])),
    ];
    return [...new Set(texts.flatMap(toSegments).filter(Boolean))];
  }
  function toExport() {
    return {
      format: 'sf6-bc-zh-export/1',
      version,
      url: location.href,
      exportedAt: new Date().toISOString(),
      lines: Object.fromEntries(collectJaLines().map((l) => [l, memo.get(l) ?? ''])),
      ja,
      en,
    };
  }
  function download(content, type, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ===== 呈現 =====
  function render(r) {
    main.replaceChildren();
    const jump = $('[data-act="jump"]');
    jump.replaceChildren(new Option('跳到角色…', ''));
    if (r.policy.length) {
      main.appendChild(el('h2', null, '調整概要')).id = 'sf6zh-policy';
      for (const p of r.policy) {
        main.appendChild(el('h3', null, p.title));
        main.appendChild(el('div', 'zh', p.text));
        if (p.orig) main.appendChild(el('div', 'orig', brToLines(p.orig).join('\n')));
      }
      jump.appendChild(new Option('調整概要', 'sf6zh-policy'));
    }
    for (const f of r.fighters) {
      const h = main.appendChild(el('h2', null, f.id));
      h.id = 'sf6zh-' + f.id.replace(/\W/g, '');
      jump.appendChild(new Option(f.id, h.id));
      for (const c of f.changes) {
        main.appendChild(el('h3', null, c.move.replace(/\n/g, ' ')));
        if (c.moveOrig) main.appendChild(el('div', 'orig', c.moveOrig));
        for (const it of c.items) {
          const box = main.appendChild(el('div', 'item'));
          box.appendChild(el('span', 'cat', it.category));
          box.appendChild(el('span', 'zh', it.text));
          if (it.orig) box.appendChild(el('div', 'orig', it.orig));
        }
      }
    }
  }
  function toMarkdown(r) {
    const md = [`# SF6 ${r.version} 調整內容（繁中機翻）`, ''];
    if (r.policy.length) {
      md.push('## 調整概要', '');
      for (const p of r.policy) md.push(`### ${p.title}`, '', p.text, '');
    }
    for (const f of r.fighters) {
      md.push(`## ${f.id}`, '');
      for (const c of f.changes) {
        md.push(`### ${c.move.replace(/\n/g, ' ')}`, '');
        for (const it of c.items) md.push(`- **[${it.category}]** ${it.text.replace(/\n/g, '\n  ')}`);
        md.push('');
      }
    }
    return md.join('\n');
  }

  let result = null;
  try { result = JSON.parse(localStorage.getItem(cacheKey) || 'null'); } catch { /* 無法使用 localStorage 時略過快取 */ }
  const finish = (r) => {
    result = r;
    render(r);
    $('[data-act="md"]').disabled = false;
    $('[data-act="retranslate"]').disabled = false;
    $('[data-act="run"]').disabled = true;
  };
  $('[data-act="export"]').disabled = false;
  if (result) {
    for (const [k, v] of Object.entries(result.lines ?? {})) memo.set(k, v); // 讓匯出也帶入快取的譯文
    finish(result);
    setStatus(`${version}｜已載入快取翻譯`);
  } else if (pre && collectJaLines().every((l) => l in preLines)) run(); // 預先譯文涵蓋全部段落時不需機翻，直接顯示

  async function run() {
    const btn = $('[data-act="run"]');
    btn.disabled = true;
    try {
      // 有段落需要機翻時，先在按鈕點擊當下建立 translator（下載模型需要 user gesture）
      const missing = collectJaLines().filter((l) => !(l in preLines)).length;
      if (missing) translator ??= await getTranslator();
      const r = await translateAll();
      try { localStorage.setItem(cacheKey, JSON.stringify(r)); } catch { /* 快取失敗不影響結果 */ }
      finish(r);
      setStatus(`${version}｜翻譯完成${pre ? `（預先譯文${missing ? `，${missing} 段機翻` : ''}）` : '（機翻）'}`);
    } catch (e) {
      setStatus('錯誤：' + e.message);
      btn.disabled = false;
    }
  }

  panel.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'run') run(); // 按鈕點擊提供下載模型所需的 user gesture
    if (act === 'close') panel.remove();
    if (act === 'md' && result) download(toMarkdown(result), 'text/markdown', `${fileStem}-zh-Hant.md`);
    if (act === 'export') download(JSON.stringify(toExport(), null, 2), 'application/json', `${fileStem}-export.json`);
    if (act === 'retranslate') {
      try { localStorage.removeItem(cacheKey); } catch { /* 略過 */ }
      memo.clear();
      $('[data-act="run"]').disabled = false;
      run();
    }
  });
  panel.addEventListener('change', (e) => {
    const act = e.target.dataset.act;
    if (act === 'orig') panel.classList.toggle('show-orig', e.target.checked);
    if (act === 'jump' && e.target.value) document.getElementById(e.target.value)?.scrollIntoView({ behavior: 'smooth' });
  });
})();
