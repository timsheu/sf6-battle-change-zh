// 術語替換引擎：翻譯前把術語換成占位符，翻譯後再換回譯名。
// 這個檔案在建置時會被嵌入 translator.js（export 關鍵字會被移除），測試則直接 import。
//
// 流程：
//   protect('立ち強Pの硬直差を変更')  → { text: ' ZQA の ZQB を変更', used: ['站重拳', '硬直差'] }
//   （交給機翻）                       → ' ZQA 的 ZQB 已變更'
//   restore(結果, used)                → '站重拳的硬直差已變更'
//
// 內建保護：方向符號（↓↙← 等）一律原樣保留，避免機翻把指令改掉（實測會把 ↓ 改成 ↑）。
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
