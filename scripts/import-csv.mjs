// 把術語對照 CSV（data/glossary.csv）轉成 src/glossary.json
// 由 npm run build／npm test 自動執行（prebuild、pretest），平常不需要手動跑。
// 手動執行：node scripts/import-csv.mjs [CSV 檔路徑]，預設為 data/glossary.csv
//
// CSV 需要有「類別」「日文」「譯名」三個欄位（其他欄位會被忽略，「備註」會保留到 note）。
// 「譯名」留空的列會跳過；同一個日文詞出現多次且譯名不同時會直接報錯。
import { readFile, writeFile } from 'node:fs/promises';

const file = process.argv[2] ?? new URL('../data/glossary.csv', import.meta.url);

// 簡易 CSV parser：支援雙引號包住的欄位、欄位內的逗號、換行與 "" 跳脫
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

// CSV 類別 → glossary.json 分組
const GROUPS = {
  '現有用語表': 'system',
  '遊戲術語': 'system',
  '官方術語': 'system',
  '片假名術語': 'katakana',
  '角色名（現有）': 'characters',
  '角色名': 'characters',
  '通常技表記': 'notation',
  '分類標記': 'tags',
  '標題片語': 'phrases',
  '招式／項目名': 'moves',
};

const text = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '');
const [header, ...rows] = parseCsv(text);
const col = (name) => {
  const i = header.indexOf(name);
  if (i < 0) throw new Error(`CSV 缺少「${name}」欄位`);
  return i;
};
const [iCat, iJa, iTo] = [col('類別'), col('日文'), col('譯名')];
const iNote = header.indexOf('備註');

const out = {};
const seen = new Map();
let skipped = 0;
for (const [n, r] of rows.entries()) {
  const ja = r[iJa]?.trim();
  const to = r[iTo]?.trim();
  if (!ja || !to) { skipped++; continue; }
  if (seen.has(ja)) {
    if (seen.get(ja) !== to) throw new Error(`第 ${n + 2} 列：「${ja}」重複，且譯名不同（${seen.get(ja)} / ${to}）`);
    continue;
  }
  seen.set(ja, to);
  const group = GROUPS[r[iCat]?.trim()] ?? 'other';
  const entry = { ja, to };
  const note = iNote >= 0 ? r[iNote]?.trim() : '';
  if (note) entry.note = note;
  (out[group] ??= []).push(entry);
}

await writeFile(new URL('../src/glossary.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(`匯入 ${seen.size} 筆（略過 ${skipped} 筆空白譯名）：${Object.entries(out).map(([k, v]) => `${k} ${v.length}`).join('、')}`);
