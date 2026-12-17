// 術語替換引擎測試：npm test
// 用真正的 src/glossary.json 跑，確認譯名有套用、短詞沒有誤中其他詞。
// 機翻那一步用「原樣回傳」代替，所以結果是「日文 + 已替換的譯名」，只檢查術語部分。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEngine } from '../src/engine.js';

const glossary = JSON.parse(await readFile(new URL('../src/glossary.json', import.meta.url), 'utf8'));
const { protect, restore, needsTranslation } = createEngine(Object.values(glossary).flat());
const run = (s) => {
  const { text, used } = protect(s);
  return restore(text, used); // 不經機翻，直接還原
};

test('通常技表記套用譯名', () => {
  assert.match(run('立ち強Pの硬直差を変更しました'), /站重拳.*硬直差/);
  assert.match(run('しゃがみ中K'), /蹲中腳/);
});

test('長詞優先：「強Pホールド」不會被拆成「強」＋「長按P」', () => {
  assert.equal(run('強Pホールド'), '長按重拳');
});

test('長詞優先：「通常投げ」不會變成「通常」＋「投技」', () => {
  assert.equal(run('通常投げ'), '一般投技');
});

test('短片假名詞不會誤中較長的片假名詞', () => {
  assert.equal(run('パターン'), 'パターン'); // ターン
  assert.equal(run('ブロック'), 'ブロック'); // ロック
  assert.equal(run('グループ'), 'グループ'); // ループ
});

test('短片假名詞單獨出現時仍會替換', () => {
  assert.match(run('ターンが'), /轉身/);
  assert.match(run('ヒット時'), /擊中/);
});

test('平假名「ため」不會誤中「のため（為了）」', () => {
  assert.doesNotMatch(run('調整のため'), /蓄力/);
  assert.match(run('ため時間'), /蓄力/);
});

test('英文譯名前後保留空白，中文譯名不留', () => {
  assert.equal(run('ドライブインパクトを'), 'Drive Impact を');
  assert.equal(run('画面端で'), '牆邊で');
});

test('占位符可以處理超過 26 個不同術語的長句', () => {
  const terms = Object.values(glossary).flat().filter((e) => e.ja.length >= 4).slice(0, 40);
  const line = terms.map((e) => e.ja).join('、');
  const { text, used } = protect(line);
  assert.equal(used.length, terms.length);
  const out = restore(text, used);
  for (const e of terms) assert.ok(out.includes(e.to), `缺少譯名：${e.to}`);
});

test('方向符號原樣保留，不交給機翻', () => {
  const { text, used } = protect('(↓↙←+中攻撃)');
  assert.doesNotMatch(text, /[←↓↙]/);
  assert.match(restore(text, used), /↓↙←/);
});

test('機翻把占位符轉成小寫時仍能還原', () => {
  const { text, used } = protect('立ち強Pの');
  assert.match(restore(text.toLowerCase(), used), /站重拳/);
});

test('只剩術語的行不需要機翻', () => {
  assert.equal(needsTranslation(protect('立ち中K').text), false);
  assert.equal(needsTranslation(protect('【中】フラッシュナックル').text), false);
  assert.equal(needsTranslation(protect('立ち中Kの硬直差を変更').text), true);
});
