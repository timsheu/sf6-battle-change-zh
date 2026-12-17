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

  const ARROWS = /[←→↑↓↖↗↘↙]+/g;

  function protect(s) {
    const used = [];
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
    for (const { ja, to, re } of glossary) {
      if (used.length >= MAX_TOKENS) break;
      if (!s.includes(ja)) continue; // 先用 includes 快速過濾，再跑 regex
      re.lastIndex = 0;
      if (!re.test(s)) continue;
      used.push(to);
      s = s.replace(re, ` ${tokenOf(used.length - 1)} `);
    }
    return { text: s, used };
  }

  // 機翻有時會把占位符轉成小寫（zqa），所以比對時不分大小寫
  function restore(s, used) {
    return s
      .replace(/\s*Z([QX])\s?([A-Z])\s*/gi, (m, p, c) => {
        const to = used[TOKEN_PREFIX.indexOf('Z' + p.toUpperCase()) * 26 + c.toUpperCase().charCodeAt(0) - 65];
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
  const needsTranslation = (s) => JAPANESE.test(s);

  return { protect, restore, needsTranslation, size: glossary.length };
}

// ===== 數值 =====
// 1～2 位數的純數字（例如「2段目」「1回」）不保護，交給機翻處理量詞，譯文較自然。
const DIGIT = '0-9０-９';
const NUMBER_SRC = `(?<![A-Za-z${DIGIT}.])([+＋\\-−－]?)([${DIGIT}]+(?:[.,][${DIGIT}]+)*)(F|Ｆ|フレーム|%|％)?`;
const NUMBER = new RegExp(NUMBER_SRC, 'g');
const isProtectedNumber = (sign, digits, unit) => Boolean(sign || unit) || digits.replace(/[^0-9０-９]/g, '').length >= 3;
// 全形轉半形、「フレーム」統一為 F，避免譯文混用
const normalizeNumber = (s) =>
  s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/フレーム|Ｆ/g, 'F')
    .replace(/％/g, '%')
    .replace(/＋/g, '+')
    .replace(/[−－]/g, '-');

// ===== 固定句型範本 =====
// 調整內容大多是「〇〇を A から B に変更」這類固定句型。比對到範本的句子，句型部分直接組成中文，
// 只把前面的名詞片語（例如「ヒット時のドライブゲージ増加量」）交給機翻，數值與動詞不經機翻。
//
// matchTemplate('ダメージを800から900に変更しました。')
//   → { head: 'ダメージ', build: (zh) => `${zh}由 800 改為 900。` }
// 比對不到時回傳 null，整句照舊交給機翻。
const N = `[+＋\\-−－]?[${DIGIT}]+(?:[.,][${DIGIT}]+)*(?:F|Ｆ|フレーム|%|％)?`;
const END = '(?:しました|します|されました|されます)?[。．]?$';
const VERB = { 延長: '延長', 短縮: '縮短', 増加: '增加', 減少: '減少' };
const TEMPLATES = [
  {
    // 「〇〇を A から B に変更／増加／短縮…」：方向由數值本身表達，一律譯為「由 A 改為 B」
    re: new RegExp(`^(.+)を(${N})から(${N})に(?:変更|増加|減少|延長|短縮|上昇|低下)${END}`),
    build: (head, [a, b]) => `${head}由 ${normalizeNumber(a)} 改為 ${normalizeNumber(b)}。`,
  },
  {
    // 「〇〇を A 延長／短縮／増加／減少」
    re: new RegExp(`^(.+)を(${N})(延長|短縮|増加|減少)${END}`),
    build: (head, [a, verb]) => `${head}${VERB[verb]} ${normalizeNumber(a)}。`,
  },
  {
    // 「〇〇を A に変更」
    re: new RegExp(`^(.+)を(${N})に変更${END}`),
    build: (head, [a]) => `${head}改為 ${normalizeNumber(a)}。`,
  },
];

export function matchTemplate(sentence) {
  const s = sentence.trim();
  for (const t of TEMPLATES) {
    const m = s.match(t.re);
    if (m) {
      const [, head, ...rest] = m;
      return { head, build: (headZh) => t.build(headZh.replace(/[。．.\s]+$/, ''), rest) };
    }
  }
  return null;
}
