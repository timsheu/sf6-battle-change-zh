// 術語替換引擎測試：npm test
// 用真正的 src/glossary.json 跑，確認譯名有套用、短詞沒有誤中其他詞。
// 機翻那一步用「原樣回傳」代替，所以結果是「日文 + 已替換的譯名」，只檢查術語部分。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEngine, matchTemplate, splitMarker } from '../src/engine.js';

const glossary = JSON.parse(await readFile(new URL('../src/glossary.json', import.meta.url), 'utf8'));
const { protect, restore, needsTranslation, tokensIntact, inline } = createEngine(Object.values(glossary).flat());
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
  assert.match(run('ターンが'), /攻守/);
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

test('3 位數以上的數值換成占位符，機翻看不到孤立數字', () => {
  const { text, used } = protect('増加量を1250から1750に');
  assert.doesNotMatch(text, /1250|1750/);
  assert.equal(restore(text, used), '增加量を 1250 から 1750 に');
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

test('「NF目」轉成「第 NF」', () => {
  const { text, used } = protect('動作19F目');
  assert.equal(restore(text, used), '動作第 19F');
});

test('⇒ 不交給機翻', () => {
  const { text, used } = protect('硬直差が-3F⇒-2Fとなる');
  assert.doesNotMatch(text, /⇒/);
  assert.match(restore(text, used), /-3F ?⇒ ?-2F/);
});

// ===== 條列標記 =====

test('行首的 ①、※ 拆下來，翻完再接回', () => {
  assert.deepEqual(splitMarker('②前進距離を増加しました。'), { marker: '②', body: '前進距離を増加しました。' });
  assert.deepEqual(splitMarker('※OD版は対象となります。'), { marker: '※', body: 'OD版は対象となります。' });
  assert.deepEqual(splitMarker('前進距離'), { marker: '', body: '前進距離' });
});

// ===== 句型範本 =====
// 範例句取自 2026.12.17 版本的實際日文原文。
// 呼叫端會把 parts 逐一翻譯後交給 build；這裡用固定譯文代替機翻。
const build = (sentence, zh) => {
  const t = matchTemplate(sentence);
  assert.ok(t, `應符合範本：${sentence}`);
  return { parts: t.parts, out: t.build(zh ?? t.parts) };
};

test('「A⇒B に変更」：數值片段不送翻，只翻名詞片語', () => {
  const { parts, out } = build('ガード時の硬直差を+2F⇒+3Fに変更しました。', ['防禦時的硬直差', '+2F', '+3F']);
  assert.deepEqual(parts, ['ガード時の硬直差', '+2F', '+3F']);
  assert.equal(out, '防禦時的硬直差由 +2F 改為 +3F。');
});

test('「A⇒B に変更」：括號內的分段數值原樣保留', () => {
  const s = 'パニッシュカウンター時のドライブゲージ減少量を8000(0+0+8000)⇒10000(1000+1000+8000)に変更しました。';
  const { parts, out } = build(s, ['Punish Counter 時的 Drive Gauge 減少量', '8000(0+0+8000)', '10000(1000+1000+8000)']);
  assert.equal(parts[1], '8000(0+0+8000)');
  assert.equal(out, 'Punish Counter 時的 Drive Gauge 減少量由 8000(0+0+8000) 改為 10000(1000+1000+8000)。');
});

test('「A⇒B に変更」：「〜から」譯成「起」，影格序數轉成「第 NF」', () => {
  const a = build('必殺技キャンセル可能タイミングを攻撃持続2Fから⇒1Fからに変更しました。', ['必殺技 cancel 可能時機', '攻擊持續 2F', '1F']);
  assert.deepEqual(a.parts, ['必殺技キャンセル可能タイミング', '攻撃持続2F', '1F']);
  assert.equal(a.out, '必殺技 cancel 可能時機由 攻擊持續 2F 起 改為 1F 起。');
  const b = build('ガード待機判定が発生するタイミングを動作19F目⇒14F目に変更しました。', ['防禦待機判定發生的時機', '動作第 19F', '14F目']);
  assert.equal(b.out, '防禦待機判定發生的時機由 動作第 19F 改為 第 14F。');
});

test('「A 延長／増加」與沒有數值的「増加／減少／拡大」', () => {
  assert.equal(build('のけぞり時間を2F増加しました。', ['硬直時間', '2F']).out, '硬直時間增加 2F。');
  assert.equal(build('前進距離を増加しました。', ['前進距離']).out, '前進距離增加。');
  assert.equal(build('ヒットバックを減少しました。', ['擊中推距']).out, '擊中推距減少。');
});

test('「A→B に変更」與「〇〇を前方に拡大」', () => {
  assert.equal(build('全体硬直を30F→33Fに変更しました。', ['整體硬直', '30F', '33F']).out, '整體硬直由 30F 改為 33F。');
  assert.equal(build('攻撃判定を前方に拡大しました。', ['攻擊判定']).out, '攻擊判定向前方擴大。');
  assert.equal(build('空振り時のやられ判定を前方・上方向に拡大しました。', ['空振時的受擊判定']).out, '空振時的受擊判定向前方與上方擴大。');
});

test('不符合句型的句子回傳 null，照舊整句機翻', () => {
  assert.equal(matchTemplate('ハードノックダウンに変更しました。'), null);
  assert.equal(matchTemplate('始動補正20%を追加しました。'), null);
  assert.equal(matchTemplate('不具合を修正しました。'), null);
});

// ===== 2026.12.17 逐句審查後的修正 =====

test('長詞擋住短詞誤中：バトルバランス、選択、隙間、空中攻撃', () => {
  assert.equal(run('全体のバトルバランス'), '全体の對戰平衡'); // 不會變成「バ拐袋魔ス」
  assert.equal(run('選択肢'), '選項');
  assert.doesNotMatch(run('隙間'), /破綻/);
  assert.equal(run('空中攻撃'), '空中攻擊');
});

test('「N段目」轉成「第 N 段」', () => {
  assert.equal(run('2段目'), '第 2 段');
});

test('力度前綴併進招式名，「空中」「〜中」不受影響', () => {
  assert.equal(run('弱ソニックブレイド'), '輕音速刃');
  assert.match(run('空中ソニックブレイド'), /空中\s?音速刃/);
});

test('全形 Ｐ／Ｋ 轉半形後套用通常技表記', () => {
  assert.match(run('しゃがみ中Ｋ'), /蹲中腳/);
});

test('只剩占位符與「の」「時」時直接組句，不必送翻', () => {
  const { text, used, direct } = protect('ガード時の硬直差');
  assert.equal(direct, true);
  assert.equal(needsTranslation(text, direct), false);
  assert.equal(restore(text, used), '防禦時的硬直差');
});

test('占位符數量檢查：被吃掉或重複都判定為不完整', () => {
  const { text, used } = protect('ドライブインパクトをジャストパリィした');
  assert.equal(tokensIntact(text, text), true);
  assert.equal(tokensIntact(text, text.replace(/ZQA/, '')), false); // 吃掉
  assert.equal(tokensIntact(text, text + ' ZQB'), false); // 重複
  assert.match(inline(text, used), /Drive Impact.*Perfect Parry/);
});

test('行首「・」「■」拆成條列標記', () => {
  assert.deepEqual(splitMarker('・フェイスブレイカー'), { marker: '・', body: 'フェイスブレイカー' });
});

test('範本：助詞「も」、「は〜となります」、句子未結束', () => {
  const t1 = matchTemplate('相手のドライブゲージ増加量も5000⇒3000に変更しています。');
  assert.equal(t1.build(['對手的 Drive Gauge 增加量', '5000', '3000']), '對手的 Drive Gauge 增加量也由 5000 改為 3000。');
  const t2 = matchTemplate('※パニッシュカウンター時の減少量は5000⇒5200となります。');
  assert.equal(t2.build(['Punish Counter 時的減少量', '5000', '5200']), 'Punish Counter 時的減少量由 5000 改為 5200。');
  const t3 = matchTemplate('ヒット時の硬直差を+24F⇒+23Fに変更し、他のキャラクターと同等の有利状況にしました。');
  assert.deepEqual(t3.parts.slice(1, 3), ['+24F', '+23F']);
  assert.equal(t3.build(['擊中時的硬直差', '+24F', '+23F', '與其他角色相同的有利狀況。']), '擊中時的硬直差由 +24F 改為 +23F，與其他角色相同的有利狀況。');
});
