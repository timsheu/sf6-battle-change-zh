// 術語替換引擎測試：npm test
// 用真正的 src/glossary.json 跑，確認譯名有套用、短詞沒有誤中其他詞。
// 機翻那一步用「原樣回傳」代替，所以結果是「日文 + 已替換的譯名」，只檢查術語部分。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEngine, matchTemplate } from '../src/engine.js';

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

// ===== 數值保護 =====
// 範例句是依官網英文版內容推測的日文句型，取得實際原文後應以真實句子補測。

test('3 位數以上的數值換成占位符，機翻看不到孤立數字', () => {
  const { text, used } = protect('増加量を1250から1750に');
  assert.doesNotMatch(text, /1250|1750/);
  assert.equal(restore(text, used), '増加量を 1250 から 1750 に');
});

test('帶正負號或單位的數值換成占位符，並統一為半形', () => {
  const { text, used } = protect('硬直差を－４Ｆから＋２フレームに');
  assert.doesNotMatch(text, /[0-9０-９]/);
  assert.match(restore(text, used), /-4F から \+2F に/);
});

test('1～2 位數的純數字與英數混合詞不保護', () => {
  assert.equal(protect('2回').text, '2回');
  assert.equal(protect('Lv1').text, 'Lv1');
  assert.equal(protect('SA3').text, 'SA3');
});

// ===== 句型範本 =====

test('「A から B に変更」套範本，只把前面的名詞片語交給機翻', () => {
  const t = matchTemplate('ヒット時のドライブゲージ増加量を1250から1750に変更しました。');
  assert.equal(t.head, 'ヒット時のドライブゲージ増加量');
  assert.equal(t.build('擊中時的 Drive Gauge 增加量'), '擊中時的 Drive Gauge 增加量由 1250 改為 1750。');
});

test('硬直差這類帶符號與單位的數值', () => {
  const t = matchTemplate('ガード時の硬直差を－４Ｆから－２Ｆに変更');
  assert.equal(t.build('防禦時的硬直差。'), '防禦時的硬直差由 -4F 改為 -2F。');
});

test('「A 延長／短縮」與「A に変更」', () => {
  assert.equal(matchTemplate('持続を2F延長しました。').build('持續'), '持續延長 2F。');
  assert.equal(matchTemplate('全体硬直を1F短縮').build('整體硬直'), '整體硬直縮短 1F。');
  assert.equal(matchTemplate('ダメージを900に変更しました。').build('傷害'), '傷害改為 900。');
});

test('不符合句型的句子回傳 null，照舊整句機翻', () => {
  assert.equal(matchTemplate('攻撃判定を前方に拡大しました。'), null);
  assert.equal(matchTemplate('不具合を修正しました。'), null);
});
