const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../src/Code.js'), 'utf8'));

const ts = Date.UTC(2026, 9, 5, 4, 5, 6); // 2026-10-05 12:05:06 台北
const group = { type: 'group', groupId: 'Cxxx' };

const events = [
  { type: 'message', source: group, message: { type: 'text', id: '1', text: 'hi' }, timestamp: ts },
  { type: 'message', source: { type: 'user', userId: 'U1' }, message: { type: 'image', id: '2' }, timestamp: ts },
  { type: 'message', source: group, message: { type: 'image', id: '3' }, timestamp: ts },
  { type: 'message', source: group, message: { type: 'file', id: '4', fileName: 'report.pdf' }, timestamp: ts },
  { type: 'join', source: group, timestamp: ts },
];

const picked = pickTargetEvents(events);
assert.deepStrictEqual(picked.map((e) => e.message.id), ['3', '4']);

assert.strictEqual(buildFileName(picked[0], 'image/jpeg'), '20261005_120506_3.jpg');
assert.strictEqual(buildFileName(picked[0], undefined), '20261005_120506_3');
assert.strictEqual(buildFileName(picked[1], 'application/pdf'), '20261005_120506_report.pdf');
assert.deepStrictEqual(pickTargetEvents(undefined), []);

// ---- 文字記錄 ----
assert.deepStrictEqual(pickTextEvents(events).map((e) => e.message.id), ['1']);
assert.deepStrictEqual(pickTextEvents(undefined), []);
assert.strictEqual(formatLogTime(ts), '2026-10-05 12:05:06');
assert.strictEqual(safeCell('=IMPORTXML("http://x","//a")'), '\'=IMPORTXML("http://x","//a")');
assert.strictEqual(safeCell('+886912'), "'+886912");
assert.strictEqual(safeCell('@助理 整理'), "'@助理 整理");
assert.strictEqual(safeCell('一般文字'), '一般文字');
assert.strictEqual(safeCell(undefined), '');

// ---- tag 判斷 ----
const mention = (text, mentionees) => ({
  type: 'message', source: { type: 'group', groupId: 'Cxxx', userId: 'U1' }, timestamp: ts,
  message: { type: 'text', id: '9', text, mention: { mentionees } },
});
const selfTag = mention('@備份小幫手 幫忙整理今天的討論', [{ index: 0, length: 6, type: 'user', userId: 'Ubot', isSelf: true }]);
const idTag = mention('請 @備份小幫手 整理', [{ index: 2, length: 6, type: 'user', userId: 'Ubot' }]);
const otherTag = mention('@Alice 妳看一下', [{ index: 0, length: 6, type: 'user', userId: 'Ualice', isSelf: false }]);
const allTag = mention('@All 開會', [{ index: 0, length: 4, type: 'all' }]);
assert.strictEqual(mentionsBot(selfTag, ''), true);
assert.strictEqual(mentionsBot(idTag, 'Ubot'), true);
assert.strictEqual(mentionsBot(idTag, ''), false);
assert.strictEqual(mentionsBot(otherTag, 'Ubot'), false);
assert.strictEqual(mentionsBot(allTag, 'Ubot'), false);
assert.strictEqual(mentionsBot(events[0], 'Ubot'), false);
assert.strictEqual(stripBotMention(selfTag, ''), '幫忙整理今天的討論');
assert.strictEqual(stripBotMention(idTag, 'Ubot'), '請 整理');
assert.strictEqual(stripBotMention(mention('@備份小幫手', [{ index: 0, length: 6, isSelf: true }]), ''), '');

// ---- 對話紀錄 ----
const rows = [
  ['2026-09-20 09:00:00', 'Alice', '太舊的訊息'],
  ['2026-10-04 10:00:00', 'Blair', '報價先抓 40 小時'],
  ['2026-10-05 11:00:00', 'Zoe', '第一行\n第二行'],
  ['2026-10-05 11:30:00', 'Willie', '   '],
  ['', '', ''],
];
assert.strictEqual(
  buildTranscript(rows, ts),
  '[10-04 10:00] Blair：報價先抓 40 小時\n[10-05 11:00] Zoe：第一行 第二行'
);
assert.strictEqual(buildTranscript([], ts), '');
assert.strictEqual(
  buildTranscript(rows, Date.parse('2026-10-05T11:30:00+08:00'), 60 * 60 * 1000),
  '[10-05 11:00] Zoe：第一行 第二行',
  '指定時間範圍時只留範圍內的訊息'
);
// 試算表把時間自動轉成日期時，要還原成文字，否則時間範圍和時間標示都會壞掉
const asDate = new Date(Date.UTC(2026, 9, 5, 3, 0, 0)); // 2026-10-05 11:00:00 台北
const fromSheet = toLogRows(
  [[asDate, 'x', 46000], ['2026-10-05 11:20:00', 'y', 'z'], ['', '', '']],
  [['2026/10/5 上午 11:00:00', 'Zoe', '12/6'], ['2026-10-05 11:20:00', 'Blair', '好'], ['', '', '']],
  (d) => formatLogTime(d.getTime())
);
assert.deepStrictEqual(fromSheet, [
  ['2026-10-05 11:00:00', 'Zoe', '12/6'],
  ['2026-10-05 11:20:00', 'Blair', '好'],
  ['', '', ''],
]);
assert.strictEqual(
  buildTranscript(fromSheet, Date.parse('2026-10-05T11:30:00+08:00'), 15 * 60 * 1000),
  '[10-05 11:20] Blair：好'
);
const many = [];
for (let i = 0; i < 400; i++) many.push(['2026-10-05 11:00:00', 'A', 'x'.repeat(200) + i]);
const big = buildTranscript(many, ts);
assert.ok(big.length <= TRANSCRIPT_MAX_CHARS);
assert.ok(big.endsWith('x399'), '超過長度時保留最新的訊息');

// ---- 切成 LINE 訊息 ----
assert.deepStrictEqual(splitForLine('短訊息'), ['短訊息']);
const long = Array.from({ length: 30 }, (_, i) => `${i}:` + '字'.repeat(400)).join('\n');
const parts = splitForLine(long);
assert.ok(parts.length > 1 && parts.length <= LINE_MAX_MESSAGES);
assert.ok(parts.every((c) => c.length <= LINE_TEXT_LIMIT));
const huge = splitForLine('字'.repeat(LINE_TEXT_LIMIT * 7));
assert.strictEqual(huge.length, LINE_MAX_MESSAGES);
assert.ok(huge.every((c) => c.length <= LINE_TEXT_LIMIT));
assert.ok(huge[LINE_MAX_MESSAGES - 1].endsWith('（內容過長，已截斷）'));

// ---- 模型拒答 ----
assert.strictEqual(isRefusal("⚠️ Anthropic's safety filter refused this request"), true);
assert.strictEqual(isRefusal('結論：報價先不送'), false);

// ---- 非文字訊息也留一行 ----
assert.deepStrictEqual(pickGroupMessages(events).map((e) => e.message.id), ['1', '3', '4']);
const msg = (message) => ({ type: 'message', source: group, timestamp: ts, message });
assert.strictEqual(describeMessage(msg({ type: 'text', id: '1', text: 'hi' })), 'hi');
assert.strictEqual(describeMessage(msg({ type: 'image', id: '3' }), '20261005_120506_3.jpg'), '[圖片] 20261005_120506_3.jpg');
assert.strictEqual(describeMessage(msg({ type: 'file', id: '4', fileName: 'report.pdf' }), ''), '[檔案] report.pdf');
assert.strictEqual(describeMessage(msg({ type: 'video', id: '5' }), ''), '[影片] （備份失敗）');
assert.strictEqual(describeMessage(msg({ type: 'audio', id: '6' }), 'a.m4a'), '[語音] a.m4a');
assert.strictEqual(describeMessage(msg({ type: 'sticker', id: '7', keywords: ['OK', '讚', 'a', 'b', 'c', 'd'] })), '[貼圖] OK、讚、a、b、c');
assert.strictEqual(describeMessage(msg({ type: 'sticker', id: '7', text: '辛苦了', keywords: ['x'] })), '[貼圖] 辛苦了');
assert.strictEqual(describeMessage(msg({ type: 'sticker', id: '7' })), '[貼圖]');
assert.strictEqual(describeMessage(msg({ type: 'location', id: '8', title: '客戶公司', address: '台北市' })), '[位置] 客戶公司 台北市');
assert.strictEqual(describeMessage(msg({ type: 'location', id: '8' })), '[位置]');
assert.strictEqual(describeMessage(msg({ type: 'unknown-new-type', id: '9' })), null);

// ---- 圖片一起帶給助理 ----
const withImages = [
  '[10-04 10:00] Blair：[圖片] a.jpg',
  '[10-04 10:01] Blair：這是舊的架構圖',
  '[10-05 09:00] Zoe：[檔案] 20261005_090000_報價.pdf',
  '[10-05 09:01] Zoe：[圖片] b.png',
  '[10-05 09:02] Zoe：[圖片] （備份失敗）',
  '[10-05 09:03] Alice：我打字寫 [圖片] c.jpg 不算',
  '[10-05 09:04] Alice：[圖片] d.jpg',
  '[10-05 09:05] Alice：[圖片] b.png',
].join('\n');
assert.deepStrictEqual(pickImageNames(withImages, 5), ['a.jpg', 'b.png', 'd.jpg']);
assert.deepStrictEqual(pickImageNames(withImages, 2), ['b.png', 'd.jpg']);
assert.deepStrictEqual(pickImageNames('', 5), []);
assert.strictEqual(
  buildUserContent('T', [], 'Zoe', '整理', ts),
  '對話紀錄：\nT\n\n現在時間：2026-10-05 12:05\nZoe 的要求：整理'
);
const content = buildUserContent('T', [{ name: 'b.png', mime: 'image/png', base64: 'QUJD' }], 'Zoe', '看圖', ts);
assert.deepStrictEqual(content.map((c) => c.type), ['text', 'text', 'image_url', 'text']);
assert.strictEqual(content[1].text, '圖片 b.png：');
assert.strictEqual(content[2].image_url.url, 'data:image/png;base64,QUJD');
assert.strictEqual(content[3].text, '現在時間：2026-10-05 12:05\nZoe 的要求：看圖');

console.log('ok');
