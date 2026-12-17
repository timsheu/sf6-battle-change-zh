// 術語替換引擎：翻譯前把術語換成占位符，翻譯後再換回譯名。
// 這個檔案在建置時會被嵌入 translator.js（export 關鍵字會被移除），測試則直接 import。
//
// 流程：
//   protect('立ち強Pの硬直差を変更')  → { text: ' ZQA の ZQB を変更', used: ['站重拳', '硬直差'] }
//   （交給機翻）                       → ' ZQA 的 ZQB 已變更'
//   restore(結果, used)                → '站重拳的硬直差已變更'
//
// 內建保護：方向符號（↓↙← 等）一律原樣保留，避免機翻把指令改掉（實測會把 ↓ 改成 ↑）；
// 帶正負號、帶單位（F、%）或 3 位數以上的數值也換成占位符，避免被機翻當成年份。
//
// 短詞邊界規則（避免誤中其他詞）：
// - 3 字以內的純片假名詞，前後不能緊接片假名。例：「ターン」不會誤中「パターン」，「ロック」不會誤中「ブロック」。
// - 純平假名詞，前面不能緊接平假名。例：「ため」不會誤中「のため（為了）」。
export function createEngine(entries) {
  const KATAKANA = 'ァ-ヴー・';
  const HIRAGANA = 'ぁ-ゖ';
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isShortKatakana = new RegExp(`^[${KATAKANA}]{1,3}$`);
  const isHiragana = new RegExp(`^[${HIRAGANA}]+$`);

  const glossary = entries
    .map(({ ja, to }) => {
      let re = escapeRe(ja);
      if (isShortKatakana.test(ja)) re = `(?<![${KATAKANA}])${re}(?![${KATAKANA}])`;
      else if (isHiragana.test(ja)) re = `(?<![${HIRAGANA}])${re}`;
      return { ja, to, re: new RegExp(re, 'g') };
    })
    .sort((x, y) => y.ja.length - x.ja.length); // 長詞優先，避免被短詞截斷

  // 占位符：ZQA…ZQZ、ZXA…ZXZ，每行最多 52 個不同術語（超過的術語交給機翻）
  const TOKEN_PREFIX = ['ZQ', 'ZX'];
  const MAX_TOKENS = 26 * TOKEN_PREFIX.length;
  const tokenOf = (i) => TOKEN_PREFIX[Math.floor(i / 26)] + String.fromCharCode(65 + (i % 26));

  // ⇒ 是調整前後的分隔符號，機翻常把它整個吞掉（實測「-3F⇒-2F」→「-3F  -2F」），一併保護
  const ARROWS = /[←→↑↓↖↗↘↙⇒]+/g;

  function protect(s) {
    const used = [];
    // 全形英文字母轉半形（「ジャンプ弱Ｋ」→「ジャンプ弱K」），否則通常技表記比對不到
    s = s.replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    // 方向符號：每一段連續箭頭各用一個占位符，原樣還原
    s = s.replace(ARROWS, (m) => {
      if (used.length >= MAX_TOKENS) return m;
      used.push(m);
      return ` ${tokenOf(used.length - 1)} `;
    });
    // 數值：機翻會把孤立的數字當成年份（實測「1250から1750に」→「從 1250 年更改為 1750」），
    // 所以帶正負號、帶單位或 3 位數以上的數值換成占位符，還原時統一為半形。
    s = s.replace(NUMBER, (m, sign, digits, unit) => {
      if (used.length >= MAX_TOKENS || !isProtectedNumber(sign, digits, unit)) return m;
      used.push(normalizeNumber(m));
      return ` ${tokenOf(used.length - 1)} `;
    });
    // 「2段目」：機翻會譯成「2段」或「2步」，統一為「第 2 段」
    s = s.replace(/([0-9０-９]+)段目/g, (m, d) => {
      if (used.length >= MAX_TOKENS) return m;
      used.push(`第 ${normalizeNumber(d)} 段`);
      return ` ${tokenOf(used.length - 1)} `;
    });
    const firstTerm = used.length; // 之後的占位符才是術語（之前是箭頭與數值）
    for (const { ja, to, re } of glossary) {
      if (used.length >= MAX_TOKENS) break;
      if (!s.includes(ja)) continue; // 先用 includes 快速過濾，再跑 regex
      re.lastIndex = 0;
      if (!re.test(s)) continue;
      used.push(to);
      s = s.replace(re, ` ${tokenOf(used.length - 1)} `);
    }
    // 「弱ソニックブレイド」：招式名換成占位符後，前面的「弱」會被機翻譯成「較弱的」，
    // 所以把力度前綴併進同一個占位符（輕音速刃）
    // 前一個字是漢字時不算（「空中」「最強」）；「中」緊接在占位符後時是「〜中（期間）」，也不算
    s = s.replace(new RegExp(`(^|[^${KANJI}])(弱|中|強|OD) (Z[QX][A-Z]) `, 'g'), (m, pre, str, tok) => {
      const i = indexOf(tok);
      if (used.length >= MAX_TOKENS || i < firstTerm || (str === '中' && /\s/.test(pre))) return m;
      const to = used[i];
      used.push(STRENGTH[str] + (/^[\x20-\x7e]/.test(to) ? ' ' : '') + to);
      return `${pre} ${tokenOf(used.length - 1)} `;
    });
    // 只剩占位符與「の」「時」這類助詞時（「ガード時の硬直差」→「 ZQA 時の ZQB 」），
    // 直接組成中文。實測機翻處理這種短片語常把占位符弄丟或重複（「防禦在防禦」）
    const direct = used.length > 0 && TRIVIAL.test(s.replace(TOKEN_RE, ''));
    if (direct) s = s.replace(/の/g, '的').replace(/と/g, '與');
    return { text: s, used, direct };
  }

  const indexOf = (tok) => TOKEN_PREFIX.indexOf(tok.slice(0, 2).toUpperCase()) * 26 + tok.toUpperCase().charCodeAt(2) - 65;
  // 機翻結果裡每個占位符出現的次數是否和送翻前一致；不一致代表術語被吃掉或重複，呼叫端應改用 inline 重翻
  function tokensIntact(before, after) {
    const count = (x) => (x.match(TOKEN_RE) ?? []).map((t) => t.replace(/\s/g, '').toUpperCase()).sort().join();
    return count(before) === count(after);
  }
  // 備援：占位符直接換回譯名再送機翻（不保護），用在占位符被機翻弄壞的時候
  const inline = (text, used) => restore(text, used);

  // 機翻有時會把占位符轉成小寫（zqa），所以比對時不分大小寫
  function restore(s, used) {
    return s
      .replace(/\s*Z([QX])\s?([A-Z])\s*/gi, (m, p, c) => {
        const to = used[indexOf('Z' + p + c)];
        if (to == null) return m;
        return /^[\x20-\x7e]+$/.test(to) ? ` ${to} ` : to; // 英文術語前後留空白，中文術語不留
      })
      .replace(/ {2,}/g, ' ')
      .replace(/ ([，。、：；）」】])/g, '$1')
      .replace(/([（「【]) /g, '$1')
      .trim();
  }

  // 替換後若已不含日文（整行都是術語、符號或數字），就不必送去機翻；
  // 否則只剩占位符的行會被機翻音譯（實測「ZQA」會變成「茲卡」）
  const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff]/;
  // direct：protect 判定可直接組句（只剩占位符與助詞），也不必送翻
  const needsTranslation = (s, direct = false) => !direct && JAPANESE.test(s);

  return { protect, restore, needsTranslation, tokensIntact, inline, size: glossary.length };
}

const KANJI = '\u3400-\u9fff';
const TOKEN_RE = /Z[QX]\s?[A-Z]/gi;
const STRENGTH = { 弱: '輕', 中: '中', 強: '重', OD: 'OD' };
// 「の」「時」「と」、標點與空白：只剩這些時可以不經機翻直接組句
const TRIVIAL = /^[\sの時と・、]*$/;

// ===== 數值 =====
// 1～2 位數的純數字（例如「2段目」「1回」）不保護，交給機翻處理量詞，譯文較自然。
// 「19F目」這類影格序數一律保護並轉成「第 19F」（實測機翻會譯成「19F Eyes」）。
const DIGIT = '0-9０-９';
const UNIT = 'F目|Ｆ目|フレーム目|F|Ｆ|フレーム|%|％';
const NUMBER_SRC = `(?<![A-Za-z${DIGIT}.])([+＋\\-−－]?)([${DIGIT}]+(?:[.,][${DIGIT}]+)*)(${UNIT})?`;
const NUMBER = new RegExp(NUMBER_SRC, 'g');
const isProtectedNumber = (sign, digits, unit) => Boolean(sign || unit) || digits.replace(/[^0-9０-９]/g, '').length >= 3;
// 全形轉半形、「フレーム」統一為 F、「NF目」轉為「第 NF」，避免譯文混用
const normalizeNumber = (s) =>
  s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/フレーム|Ｆ/g, 'F')
    .replace(/％/g, '%')
    .replace(/＋/g, '+')
    .replace(/[−－]/g, '-')
    .replace(/([+-]?[0-9]+(?:[.,][0-9]+)*)F目/g, '第 $1F');

// ===== 條列標記 =====
// 「①」「※」「・」這類行首標記，機翻會改成「(1)」「*」「᧐」而且前後不一致，所以先拆下來、翻完再原樣接回。
// splitMarker('②前進距離を増加しました。') → { marker: '②', body: '前進距離を増加しました。' }
export function splitMarker(line) {
  const m = line.match(/^([①-⑳※・■]|[0-9]+[.．)）])\s*/);
  return m ? { marker: m[1], body: line.slice(m[0].length) } : { marker: '', body: line };
}

// ===== 固定句型範本 =====
// 依實際原文（2026.12.17 版本匯出檔）統計的常見句型。比對到範本的句子，句型部分直接組成中文，
// 只把名詞片語等需要翻譯的片段交給機翻，數值與動詞不經機翻。
//
// matchTemplate('ガード時の硬直差を+2F⇒+3Fに変更しました。')
//   → { parts: ['ガード時の硬直差', '+2F', '+3F'], build: ([head, a, b]) => `${head}由 ${a} 改為 ${b}。` }
// parts 由呼叫端逐一翻譯（不含日文的片段不必送翻），再交給 build 組句。比對不到時回傳 null，整句照舊機翻。
const N = `[+＋\\-−－]?[${DIGIT}]+(?:[.,][${DIGIT}]+)*(?:${UNIT})?`;
const END = '(?:しました|します|しています|されました|されます)?[。．]?$';
// 「…に変更し、他のキャラクターと同等の有利状況にしました。」：後半另外送機翻
const REST = '(?:し|して)、(.+)$';
// 助詞「も」表示「〜也」：「増加量も5000⇒3000に変更」→「增加量也由 5000 改為 3000」
const ALSO = (p) => (p === 'も' ? '也' : '');
const VERB = { 延長: '延長', 短縮: '縮短', 増加: '增加', 減少: '減少', 拡大: '擴大', 縮小: '縮小' };
const DIRECTION = { 前方: '前方', 後方: '後方', 上方向: '上方', 下方向: '下方', '前方・上方向': '前方與上方', '前方・下方向': '前方與下方' };
const clean = (s) => normalizeNumber(s).replace(/[。．.\s]+$/, '').trim();
// 「攻撃持続2Fから⇒1Fから」：「から」表示「從某影格起」，拆下來改成「起」，只翻前面的部分
const FROM = /から$/;
const changed = (a, ra, b, rb) =>
  `由 ${clean(a)}${FROM.test(ra) ? ' 起' : ''} 改為 ${clean(b)}${FROM.test(rb) ? ' 起' : ''}`;
const TEMPLATES = [
  {
    // 「〇〇を A⇒B に変更」：調整內容最常見的句型（少數寫成「A→B」，助詞也可能是「も」）
    re: new RegExp(`^(.+?)([をも])([^をも。]+?)[⇒→]([^。]+?)に変更${END}`),
    parts: ([head, , a, b]) => [head, a.replace(FROM, ''), b.replace(FROM, '')],
    build: ([head, a, b], [, p, ra, rb]) => `${clean(head)}${ALSO(p)}${changed(a, ra, b, rb)}。`,
  },
  {
    // 同上，但句子沒有結束：「〇〇を A⇒B に変更し、（後半）」
    re: new RegExp(`^(.+?)([をも])([^をも。]+?)[⇒→]([^。]+?)に変更${REST}`),
    parts: ([head, , a, b, rest]) => [head, a.replace(FROM, ''), b.replace(FROM, ''), rest],
    build: ([head, a, b, rest], [, p, ra, rb]) => `${clean(head)}${ALSO(p)}${changed(a, ra, b, rb)}，${rest.trim()}`,
  },
  {
    // 「〇〇は A⇒B となります」
    re: new RegExp(`^(.+?)([はも])([^はも。]+?)[⇒→]([^。]+?)(?:となります|になります|となりました|になりました|です)[。．]?$`),
    parts: ([head, , a, b]) => [head, a, b],
    build: ([head, a, b], [, p, ra, rb]) => `${clean(head)}${ALSO(p)}${changed(a, ra, b, rb)}。`,
  },
  {
    // 「〇〇を A 延長／短縮／増加／減少」
    re: new RegExp(`^(.+)を(${N})(延長|短縮|増加|減少)${END}`),
    parts: ([head, a]) => [head, a],
    build: ([head, a], [, , verb]) => `${clean(head)}${VERB[verb]} ${clean(a)}。`,
  },
  {
    // 「〇〇を前方に拡大」「〇〇を下方向に縮小」
    re: new RegExp(`^(.+)を(${Object.keys(DIRECTION).join('|')})に(拡大|縮小)${END}`),
    parts: ([head]) => [head],
    build: ([head], [, dir, verb]) => `${clean(head)}向${DIRECTION[dir]}${VERB[verb]}。`,
  },
  {
    // 「〇〇を増加／減少／拡大…しました」（沒有數值）
    re: new RegExp(`^(.+)を(増加|減少|拡大|縮小|短縮|延長)${END}`),
    parts: ([head]) => [head],
    build: ([head], [, verb]) => `${clean(head)}${VERB[verb]}。`,
  },
];

export function matchTemplate(sentence) {
  const s = sentence.trim();
  for (const t of TEMPLATES) {
    const m = s.match(t.re);
    if (m) {
      const raw = m.slice(1);
      return { parts: t.parts(raw), build: (zhParts) => t.build(zhParts, raw) };
    }
  }
  return null;
}
