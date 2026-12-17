# SF6 調整內容一鍵繁中

一鍵把 Street Fighter 6 官方網站 Buckler's Boot Camp 的 **Battle Change（調整內容）** 頁面，翻譯成繁體中文的書籤小工具（bookmarklet）。

官方網站的繁體中文版雖然有 `zh-hant` 頁面，但各角色的調整內容實際上仍是英文。本工具會讀取同一版本的**日文原文**（Capcom 的原始稿件），透過 Chrome 內建的 Translator API 在本機翻譯成繁體中文，一次處理全部角色。

> 本專案為非官方粉絲作品，與 CAPCOM 無關。Street Fighter 為 CAPCOM 的註冊商標。翻譯結果為機器翻譯，僅供參考，請以官方原文為準。

## 安裝

到安裝頁，把「SF6 繁中翻譯」按鈕拖曳到瀏覽器的書籤列即可：

**https://timsheu.github.io/sf6-battle-change-zh/**

書籤列沒有顯示的話，可以按 `⌘⇧B`（macOS）或 `Ctrl+Shift+B`（Windows / Linux）打開。

安裝頁提供兩種書籤：

| 版本 | 內容 | 適合 |
| --- | --- | --- |
| 線上版（預設） | 書籤只有一行載入程式，主程式從 GitHub Pages 讀取 | 一般使用。用語表更新後不必重裝書籤 |
| 離線版 | 整支程式與用語表都放在書籤裡（約 8 萬字元） | 不想依賴外部網站時使用。更新時要重新安裝 |

## 使用方式

1. 打開任一版本的 Battle Change 頁面，例如：
   - 最新版：`https://www.streetfighter.com/6/buckler/zh-hant/battle_change`
   - 指定版本：`https://www.streetfighter.com/6/buckler/zh-hant/battle_change/20261013`
2. 點擊書籤，畫面會出現翻譯面板，再按「開始翻譯」。
3. 第一次使用時，Chrome 會先下載日文→繁體中文的翻譯模型（約十幾秒）；之後翻譯整份內容約需一到兩分鐘。
4. 翻譯結果會快取在瀏覽器的 localStorage 中，同一版本再次開啟時會直接顯示，不需要重新翻譯。

## 功能

- **從日文原文翻譯**：比從英文轉譯更貼近原意。
- **術語保護**：用語表中的術語（系統用語、通常技表記、招式名、角色名等）會在翻譯前替換成占位符，翻譯後再換回指定譯名，確保整份文件用語一致。
- **指令保護**：`↓↙←` 這類方向符號一律原樣保留，避免機翻把指令改掉。
- **數值保護**：帶正負號、帶單位（`F`、`%`）或 3 位數以上的數值不交給機翻，避免 `1250` 被誤譯成「1250 年」；全形數字統一轉為半形。
- **固定句型範本**：依實際原文統計的常見句型，例如「〇〇を A⇒B に変更」「〇〇を NF 増加」「〇〇を前方に拡大」，句型部分直接組成「〇〇由 A 改為 B」「〇〇向前方擴大」等中文，只有名詞片語交給機翻。
- **條列標記與影格序數**：行首的「①」「※」原樣保留；「⇒」不交給機翻；「19F目」統一譯為「第 19F」。
- **匯出原文 JSON**：匯出同一版本的日文、英文原始資料，以及「日文行 → 目前譯文」的逐行對照，供人工或其他工具校對，作為日後預先翻譯的譯文來源。
- **英文原文對照**：勾選「顯示英文原文」，即可在每一條翻譯下方顯示官方英文版本。
- **匯出 Markdown**：一鍵下載整份翻譯結果。
- **角色快速跳轉**：從下拉選單直接跳到指定角色。

## 系統需求

- 桌機版 Chrome 138 以上（Translator API 目前不支援行動裝置、Firefox 與 Safari）。
- 翻譯模型在本機執行，不需要 API key，頁面內容也不會傳送到任何第三方伺服器。線上版書籤只會從 GitHub Pages 下載主程式。

## 運作原理

1. Buckler's Boot Camp 是以 Next.js 建置的網站，每個頁面都在 `<script id="__NEXT_DATA__">` 中內嵌了完整資料，所有角色的調整內容位於 `props.pageProps.adjust`。
2. 工具以同網域 `fetch` 讀取同一版本的 `ja-jp`（翻譯來源）與 `en`（對照用）頁面，解析其中的 JSON。
3. 逐行處理：符合固定句型範本的句子，只把名詞片語送去機翻，句型與數值直接組成中文；其餘句子先把方向符號、數值與用語表中的術語換成 `ZQA`、`ZQB`… 這類占位符，交給 `Translator` API 翻譯，再把占位符換回譯名。替換後若整行已不含日文（例如標題只有招式名），就不送去機翻，避免占位符被音譯。
4. 結果以獨立的覆蓋面板呈現，不修改原頁面的 DOM 結構。

若官方網站改版、資料結構變更，工具可能會失效，歡迎回報 issue。

## 調整術語（貢獻方式）

所有術語對照都集中在 [`data/glossary.csv`](data/glossary.csv)，用 Excel、Numbers 或 Google 試算表都能直接編輯（UTF-8 with BOM）。主要欄位：

| 欄位 | 說明 |
| --- | --- |
| 類別 | 分組用，例如「遊戲術語」「通常技表記」「招式／項目名」 |
| 日文 | 日文原文中出現的詞（完全比對，區分全形與半形） |
| 英文參考 | 官方英文版對應的名稱，僅供參考 |
| 目前機翻 | 不套用用語表時，機翻會翻成什麼，用來判斷是否需要處理 |
| 譯名 | 希望呈現的譯名。**留空的列會被略過** |
| 備註 | 自由填寫，例如「自譯，待確認」 |

### 比對規則

- **長詞優先**：「立ち強P」會先於「強P」比對，「硬直差」不會被「硬直」截斷。
- **短片假名詞的邊界**：3 字以內的純片假名詞（例如「ターン」「ロック」），前後不能緊接其他片假名，所以不會誤中「パターン」「ブロック」。
- **平假名詞的邊界**：純平假名詞（例如「ため」），前面不能緊接平假名，所以不會誤中「のため（為了）」。
- 其他短詞（例如「差し」「置き」）沒有自動邊界保護，加入前請確認不會誤中一般用語。

### 修改流程

```bash
npm install
npm test        # 檢查用語表格式，並測試術語替換
npm run build   # 產生安裝頁與書籤
```

`npm test` 與 `npm run build` 都會先把 CSV 轉成 `src/glossary.json`。同一個日文詞若出現兩次且譯名不同，會直接報錯。

確認沒問題後發 Pull Request 即可。

### 本機測試

建置後會產生 `dist/sf6-translator.js`（未壓縮、已注入用語表）。在 Battle Change 頁面打開 DevTools Console，貼上檔案內容執行，即可測試修改結果，不需要重新安裝書籤。

如果修改了用語表，記得在面板上按「清除快取重翻」，否則會顯示舊的快取結果。

## 專案結構

```
data/glossary.csv           術語對照表（唯一來源）
src/translator.js           主程式：讀取官網資料、翻譯面板
src/engine.js               術語替換引擎：占位符保護、邊界規則、方向符號保護
scripts/import-csv.mjs      CSV → src/glossary.json（建置與測試前自動執行）
scripts/build.mjs           建置：注入引擎與用語表、壓縮、產生書籤與安裝頁
site/index.template.html    安裝頁範本
test/engine.test.mjs        術語替換測試
.github/workflows/pages.yml 推送到 main 後自動測試、建置並部署到 GitHub Pages
```

建置輸出（`dist/`，不納入版本控制）：

| 檔案 | 用途 |
| --- | --- |
| `dist/index.html` | 安裝頁 |
| `dist/sf6-translator.min.js` | 壓縮版主程式，線上版書籤會載入這個檔 |
| `dist/bookmarklet.txt` | 線上版書籤 |
| `dist/bookmarklet-standalone.txt` | 離線版書籤 |
| `dist/sf6-translator.js` | 未壓縮版本，供 Console 測試 |

### 匯出檔格式

面板上的「匯出原文 JSON」會下載 `SF6-<版本>-export.json`：

| 欄位 | 內容 |
| --- | --- |
| `format` | 格式版本，目前為 `sf6-bc-zh-export/1` |
| `version`、`url`、`exportedAt` | 版本名稱、匯出時的網址與時間 |
| `lines` | 該版本所有不重複的日文行 → 目前譯文。尚未翻譯的行為空字串，先按「開始翻譯」再匯出即可帶入機翻結果 |
| `ja`、`en` | 官網 `__NEXT_DATA__` 中 `props.pageProps.adjust` 的原始資料 |

### 新增句型範本

範本定義在 `src/engine.js` 的 `TEMPLATES`。可以先用「匯出原文 JSON」取得實際日文句子，挑出常見句型後新增範本，並在 `test/engine.test.mjs` 補上對應測試。

### 開源前的設定

1. 把 `package.json` 的 `homepage`、`repository`，以及本文件安裝網址中的帳號 `timsheu`，換成自己的 GitHub 帳號（fork 時才需要）。線上版書籤會從 `homepage` 載入主程式。
2. 到 repo 的 Settings → Pages，把 Source 設為「GitHub Actions」。

## 授權

[MIT](LICENSE)
