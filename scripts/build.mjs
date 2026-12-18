// 建置腳本：注入用語表 → 壓縮 → 產生 bookmarklet 與安裝頁
// 輸出：
//   dist/sf6-translator.js   未壓縮、已注入用語表，可直接貼到 DevTools Console 測試
//   dist/sf6-translator.min.js  壓縮版主程式（線上版書籤會從 GitHub Pages 載入這個檔）
//   dist/bookmarklet.txt     線上版書籤（只負責載入主程式）
//   dist/bookmarklet-standalone.txt  離線版書籤（整支程式都在書籤裡）
//   dist/index.html          安裝頁（GitHub Pages 部署用）
//   dist/translations/*.json 預先譯文（從 data/translations/ 驗證後複製）
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { minify } from 'terser';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

const pkg = JSON.parse(await read('package.json'));
const glossary = JSON.parse(await read('src/glossary.json'));

// ===== 驗證用語表 =====
const entries = Object.entries(glossary).flatMap(([group, list]) => {
  if (!Array.isArray(list)) throw new Error(`glossary.json 的「${group}」必須是陣列`);
  return list.map((item, i) => {
    if (typeof item?.ja !== 'string' || !item.ja || typeof item?.to !== 'string' || !item.to) {
      throw new Error(`glossary.json 的「${group}」第 ${i + 1} 筆缺少 ja 或 to`);
    }
    return { ja: item.ja, to: item.to };
  });
});
const seen = new Map();
for (const { ja, to } of entries) {
  if (seen.has(ja) && seen.get(ja) !== to) throw new Error(`用語表重複定義「${ja}」：${seen.get(ja)} / ${to}`);
  seen.set(ja, to);
}
const unique = [...seen].map(([ja, to]) => ({ ja, to }));

// ===== 注入並壓縮 =====
const source = await read('src/translator.js');
const MARK = '/*__GLOSSARY__*/[]';
if (!source.includes(MARK)) throw new Error(`src/translator.js 找不到注入點 ${MARK}`);
const ENGINE_MARK = '/*__ENGINE__*/';
if (!source.includes(ENGINE_MARK)) throw new Error(`src/translator.js 找不到注入點 ${ENGINE_MARK}`);
const engine = (await read('src/engine.js')).replace(/^export /gm, '');
const HOMEPAGE_MARK = "/*__HOMEPAGE__*/'https://example.invalid/'";
if (!source.includes(HOMEPAGE_MARK)) throw new Error(`src/translator.js 找不到注入點 ${HOMEPAGE_MARK}`);
const homepageUrl = String(pkg.homepage ?? '').replace(/\/?$/, '/');
const bundled = source
  .replace(ENGINE_MARK, () => engine)
  .replace(MARK, () => JSON.stringify(unique))
  .replace(HOMEPAGE_MARK, () => JSON.stringify(homepageUrl));

// ascii_only：非 ASCII 字元輸出成 \uXXXX（6 字元），比 URL 編碼的 %XX%XX%XX（9 字元）短
const { code } = await minify(bundled, { compress: true, mangle: true, format: { comments: false, ascii_only: true } });
// 只編碼 URL 中有特殊意義的字元，其餘 ASCII 原樣保留以縮短長度
const toBookmarklet = (js) =>
  'javascript:' +
  js.replace(/[%#\s"<>`{}|\\^]|[^\x00-\x7f]+/g, (c) =>
    c.length === 1 && c.charCodeAt(0) < 128 ? '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0') : encodeURIComponent(c)
  );

// 離線版：整支程式放在書籤裡
const standalone = toBookmarklet(code);

// 線上版：書籤只負責載入 GitHub Pages 上的主程式，之後更新不必重裝書籤
const homepage = String(pkg.homepage ?? '').replace(/\/?$/, '/');
if (!/^https:\/\//.test(homepage)) throw new Error('package.json 的 homepage 必須是 https 網址（GitHub Pages 位置）');
const scriptUrl = new URL('sf6-translator.min.js', homepage).href;
const loader = toBookmarklet(
  `(()=>{const s=document.createElement('script');s.src=${JSON.stringify(scriptUrl)}+'?t='+Date.now();` +
    `s.onerror=()=>alert('SF6 繁中翻譯：主程式載入失敗，請檢查網路，或改用離線版書籤');document.body.append(s)})()`
);

// ===== 安裝頁 =====
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const repoUrl = (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '')
  .replace(/^git\+/, '')
  .replace(/\.git$/, '');
// 取代值用函式傳入，避免程式碼中的 $& 等字串被當成特殊取代語法
const page = (await read('site/index.template.html'))
  .replaceAll('{{BOOKMARKLET_ATTR}}', () => esc(loader))
  .replaceAll('{{BOOKMARKLET_TEXT}}', () => esc(loader))
  .replaceAll('{{STANDALONE_TEXT}}', () => esc(standalone))
  .replaceAll('{{REPO_URL}}', () => esc(repoUrl))
  .replaceAll('{{VERSION}}', () => esc(pkg.version));
if (/\{\{[A-Z_]+\}\}/.test(page)) throw new Error('安裝頁範本還有未替換的 {{…}} 變數');

await mkdir(new URL('dist/', root), { recursive: true });
await writeFile(new URL('dist/sf6-translator.js', root), bundled);
await writeFile(new URL('dist/sf6-translator.min.js', root), code);

// 預先譯文：data/translations/*.json 驗證後複製到 dist/translations/
const preDir = new URL('data/translations/', root);
const preFiles = (await readdir(preDir).catch(() => [])).filter((f) => f.endsWith('.json'));
await mkdir(new URL('dist/translations/', root), { recursive: true });
for (const f of preFiles) {
  const data = JSON.parse(await read(`data/translations/${f}`));
  if (data.format !== 'sf6-bc-zh-pre/1' || !data.lines || Object.values(data.lines).some((v) => typeof v !== 'string')) {
    throw new Error(`data/translations/${f} 格式不符（需要 format: sf6-bc-zh-pre/1 與 lines 物件）`);
  }
  await writeFile(new URL(`dist/translations/${f}`, root), JSON.stringify(data));
}
await writeFile(new URL('dist/bookmarklet.txt', root), loader + '\n');
await writeFile(new URL('dist/bookmarklet-standalone.txt', root), standalone + '\n');
await writeFile(new URL('dist/index.html', root), page);

console.log(`用語表 ${unique.length} 筆｜線上版書籤 ${loader.length} 字元｜離線版書籤 ${standalone.length} 字元｜輸出至 dist/`);
