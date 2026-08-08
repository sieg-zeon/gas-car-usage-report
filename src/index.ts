/**
 * Copyright 2023 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *       http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
const prop = PropertiesService.getScriptProperties().getProperties();

const ACCESS_TOKEN = prop.ACCESS_TOKEN;
const SPREADSHEET_ID = prop.SPREADSHEET_ID;
const GROUP_ID = prop.GROUP_ID;

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const doPost = (e: GoogleAppsScript.Events.DoPost) => {
  const event = JSON.parse(e.postData.contents).events[0];
  const user_id = event.source.userId as string; // ユーザーIDを取得
  const user_name = getUserProfile(user_id);
  const message_text = event.message.text; // メッセージテキストを取得
  const replyToken = event.replyToken; // 応答トークンの取得

  const text = (message_text || '').trim();

  // 記録修正系コマンド（修正 / 削除 / 追加）を優先的に判定する
  const correctTime = parseCommandTime(text, '修正');
  const addTime = parseCommandTime(text, '追加');

  if (correctTime !== null) {
    correctCarUsage(user_id, user_name, correctTime, replyToken);
    return;
  }

  if (isDeleteCommand(text)) {
    deleteCarUsage(user_id, user_name, replyToken);
    return;
  }

  if (addTime !== null) {
    addCarUsage(user_id, user_name, addTime, replyToken);
    return;
  }

  if (isValidInput(text)) {
    const time = Number(text);
    const response_message = createResponseMessage(user_name, time);
    sendLineMessage(response_message, replyToken);

    recordCarUsage(user_id, user_name, time);
  }
};

function isValidInput(input: string) {
  const number = Number(input);
  return !isNaN(number) && number >= 0.1;
}

// 「修正1」「追加2.5」のようなコマンドから利用時間を取り出す
// コマンドに一致しない、または時間が不正な場合は null を返す
function parseCommandTime(text: string, keyword: '修正' | '追加') {
  const match = text.match(new RegExp('^' + keyword + '(\\d+(?:\\.\\d+)?)$'));
  if (!match) return null;
  const time = Number(match[1]);
  return time >= 0.1 ? time : null;
}

// 「削除」コマンドかどうかを判定する（メッセージが「削除」と完全一致した場合のみ有効）
function isDeleteCommand(text: string) {
  return text === '削除';
}

function createResponseMessage(user_name: string, time: number) {
  const current_time = new Date();
  const unit = '時間';
  const times = 3600000;
  const end_time = new Date(current_time.getTime() + time * times);
  const response_message = `${user_name}さんが\n${formatDate(
    current_time
  )}から\n${formatDate(end_time)}まで\n${time}${unit}利用します。`;
  return response_message;
}

function formatDate(time: Date) {
  return Utilities.formatDate(time, 'JST', 'MM月dd日HH:mm分');
}

function sendLineMessage(message: string, replyToken: string) {
  const url = 'https://api.line.me/v2/bot/message/reply';
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer ' + ACCESS_TOKEN,
  };
  const postData = {
    replyToken: replyToken,
    messages: [
      {
        type: 'text',
        text: message,
      },
    ],
  };

  UrlFetchApp.fetch(url, {
    method: 'post',
    headers: headers,
    payload: JSON.stringify(postData),
  });
}

function getUserProfile(user_id: string) {
  try {
    const url = 'https://api.line.me/v2/bot/profile/' + user_id;
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + ACCESS_TOKEN,
    };

    const response = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true,
    });
    const user_profile = JSON.parse(response.getContentText());

    return user_profile.displayName; // ユーザーの表示名を返す
  } catch (e) {
    return '友達ではない名称不明';
  }
}

function recordCarUsage(user_id: string, user_name: string, time: number) {
  try {
    const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = spreadsheet.getActiveSheet();

    const current_time = new Date();
    const end_time = new Date(current_time.getTime() + time * 3600000);

    const timeRange = formatTimeRange(current_time, end_time);

    const rowData = [
      Utilities.formatDate(current_time, 'JST', 'yyyy/MM/dd HH:mm:ss'),
      user_name,
      time,
      timeRange,
      user_id,
    ];

    sheet.appendRow(rowData);
  } catch (e) {
    console.error('スプレッドシートへの記録に失敗しました:', e);
  }
}

// 利用時間帯（例: 08/08 10:00-08/08 12:00）を生成する
function formatTimeRange(start: Date, end: Date) {
  return `${Utilities.formatDate(start, 'JST', 'MM/dd HH:mm')}-${Utilities.formatDate(end, 'JST', 'MM/dd HH:mm')}`;
}

// 送信者と同じユーザーIDの記録のうち、最も新しい行のインデックスを返す
// 他者の記録が間にあっても無視し、自分の記録だけを対象にする
// 見つからない場合は -1 を返す（data の 0 番目はヘッダー行）
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function findLatestOwnRecordIndex(data: any[][], user_id: string) {
  for (let i = data.length - 1; i >= 1; i--) {
    if (String(data[i][4]) === String(user_id)) {
      return i;
    }
  }
  return -1;
}

// 「修正N」: 直前の自分の記録を N 時間に修正する
// 開始時刻（記録時の送信時刻）は固定し、終了時刻のみを変更する
function correctCarUsage(
  user_id: string,
  user_name: string,
  time: number,
  replyToken: string
) {
  try {
    const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = spreadsheet.getActiveSheet();
    const data = sheet.getDataRange().getValues();

    const index = findLatestOwnRecordIndex(data, user_id);
    if (index === -1) {
      sendLineMessage('修正できる記録が見つかりませんでした。', replyToken);
      return;
    }

    const row = data[index];
    const oldRange = row[3];
    const oldTime = row[2];

    // 開始時刻は記録時間（送信時刻）を採用し固定する
    const startTime = new Date(row[0]);
    const newEndTime = new Date(startTime.getTime() + time * 3600000);
    const newRange = formatTimeRange(startTime, newEndTime);

    const sheetRow = index + 1;
    sheet.getRange(sheetRow, 3).setValue(time);
    sheet.getRange(sheetRow, 4).setValue(newRange);

    const message = `${user_name}さんの${oldRange}(${oldTime}時間)の記録が\n${newRange}(${time}時間)に変更されました。`;
    sendLineMessage(message, replyToken);
  } catch (e) {
    console.error('記録の修正に失敗しました:', e);
  }
}

// 「削除」: 直前の自分の記録を削除する
function deleteCarUsage(
  user_id: string,
  user_name: string,
  replyToken: string
) {
  try {
    const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = spreadsheet.getActiveSheet();
    const data = sheet.getDataRange().getValues();

    const index = findLatestOwnRecordIndex(data, user_id);
    if (index === -1) {
      sendLineMessage('削除できる記録が見つかりませんでした。', replyToken);
      return;
    }

    const row = data[index];
    const range = row[3];
    const time = row[2];

    sheet.deleteRow(index + 1);

    const message = `${user_name}さんの${range}(${time}時間)の記録が削除されました。`;
    sendLineMessage(message, replyToken);
  } catch (e) {
    console.error('記録の削除に失敗しました:', e);
  }
}

// 「追加N」: 直前の自分の記録の後に新しい記録を追加する
// 送信時刻（今）を終了時刻とし、そこから N 時間逆算した時刻を開始時刻にする
function addCarUsage(
  user_id: string,
  user_name: string,
  time: number,
  replyToken: string
) {
  try {
    const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = spreadsheet.getActiveSheet();

    const endTime = new Date();
    const startTime = new Date(endTime.getTime() - time * 3600000);
    const timeRange = formatTimeRange(startTime, endTime);

    // 記録時間は既存記録と同様に利用開始時刻に揃える
    const rowData = [
      Utilities.formatDate(startTime, 'JST', 'yyyy/MM/dd HH:mm:ss'),
      user_name,
      time,
      timeRange,
      user_id,
    ];

    sheet.appendRow(rowData);

    const message = `${user_name}さんの最新の記録として、\n${timeRange}(${time}時間)の記録が追加されました。`;
    sendLineMessage(message, replyToken);
  } catch (e) {
    console.error('記録の追加に失敗しました:', e);
  }
}

// 月次レポートを生成してLINEグループに送信する関数
// この関数は毎月1日のGASトリガーで実行される
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function sendMonthlyReport() {
  try {
    const lastMonth = getLastMonth();
    sendPeriodReport(lastMonth, 'month');
  } catch (e) {
    console.error('月次レポートの送信に失敗しました:', e);
  }
}

// 年次レポートを生成してLINEグループに送信する関数
// この関数は毎月1日のGASトリガーで実行され、1月の場合のみ年次レポートを送信
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function sendYearlyReport() {
  try {
    const now = new Date();
    const currentMonth = now.getMonth() + 1; // 1月は1、12月は12

    // 1月以外の場合は何もしない
    if (currentMonth !== 1) {
      return;
    }

    const lastYear = getLastYear();
    sendPeriodReport(lastYear, 'year');
  } catch (e) {
    console.error('年次レポートの送信に失敗しました:', e);
  }
}

// 共通の期間レポート送信関数
function sendPeriodReport(
  targetPeriod: { year: number; month?: number },
  periodType: 'month' | 'year'
) {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = spreadsheet.getActiveSheet();

  const data = getPeriodData(sheet, targetPeriod, periodType);

  if (!data.length) return;

  const userUsage = aggregateUserUsage(data);

  const totalTime = Object.values(userUsage).reduce(
    (sum, userData) => sum + userData.time,
    0
  );

  const reportMessage = generatePeriodReportMessage(
    userUsage,
    totalTime,
    targetPeriod,
    periodType
  );

  sendLineGroupMessage(reportMessage);
}

function getLastMonth() {
  const now = new Date();
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return {
    year: lastMonth.getFullYear(),
    month: lastMonth.getMonth() + 1,
  };
}

function getLastYear() {
  const now = new Date();
  const lastYear = new Date(now.getFullYear() - 1, 0, 1);
  return {
    year: lastYear.getFullYear(),
  };
}

function getPeriodData(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  targetPeriod: { year: number; month?: number },
  periodType: 'month' | 'year'
) {
  const data = sheet.getDataRange().getValues();
  const periodData = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const recordDate = new Date(row[0]);

    if (periodType === 'month') {
      if (
        recordDate.getFullYear() === targetPeriod.year &&
        recordDate.getMonth() + 1 === targetPeriod.month
      ) {
        periodData.push({
          userName: row[1],
          usageTime: row[2],
          userId: row[4],
        });
      }
    } else if (periodType === 'year') {
      if (recordDate.getFullYear() === targetPeriod.year) {
        periodData.push({
          userName: row[1],
          usageTime: row[2],
          userId: row[4],
        });
      }
    }
  }

  return periodData;
}

function aggregateUserUsage(
  data: Array<{ userName: string; usageTime: number; userId: string }>
) {
  const userUsage: { [key: string]: { time: number; userName: string } } = {};

  data.forEach(record => {
    if (userUsage[record.userId]) {
      userUsage[record.userId].time += record.usageTime;
      // 最新のユーザー名で更新（最後に記録されたものが最新）
      userUsage[record.userId].userName = record.userName;
    } else {
      userUsage[record.userId] = {
        time: record.usageTime,
        userName: record.userName,
      };
    }
  });

  return userUsage;
}

function generatePeriodReportMessage(
  userUsage: { [key: string]: { time: number; userName: string } },
  totalTime: number,
  targetPeriod: { year: number; month?: number },
  periodType: 'month' | 'year'
) {
  let periodTitle = '';
  if (periodType === 'month') {
    periodTitle = `${targetPeriod.year}年${targetPeriod.month}月`;
  } else {
    periodTitle = `${targetPeriod.year}年`;
  }

  let message = `📊 ${periodTitle}の車利用レポート 📊\n\n`;
  message += `🚗 総利用時間: ${totalTime}時間\n`;
  message += `👥 利用者数: ${Object.keys(userUsage).length}名\n\n`;
  message += `📈 利用時間ランキング:\n`;

  const sortedUsers = Object.entries(userUsage).sort(
    ([, a], [, b]) => b.time - a.time
  );

  sortedUsers.forEach(([, { time, userName }], index) => {
    const percentage = totalTime > 0 ? Math.round((time / totalTime) * 100) : 0;
    const rank = index + 1;
    let rankEmoji = '';
    let usageEmoji = '';

    // ランキングに応じて絵文字を設定
    if (rank === 1) rankEmoji = '1️⃣';
    else if (rank === 2) rankEmoji = '2️⃣';
    else if (rank === 3) rankEmoji = '3️⃣';
    else rankEmoji = `${rank}️⃣`;

    // 利用時間に応じて絵文字を設定
    if (time >= 35)
      usageEmoji = '🚗'; // 35時間以上
    else if (time >= 20)
      usageEmoji = '🚙'; // 20時間以上
    else if (time >= 10)
      usageEmoji = '🚐'; // 10時間以上
    else usageEmoji = '🛵'; // 10時間未満

    message += `${rankEmoji} ${userName}さん: ${time}時間 (${percentage}%) ${usageEmoji}\n`;
  });

  message += `\n✨ 今月も安全運転でお願いします！ ✨`;

  return message;
}

function sendLineGroupMessage(message: string) {
  const url = 'https://api.line.me/v2/bot/message/push';
  const headers = {
    'Content-Type': 'application/json; charset=UTF-8',
    'Authorization': 'Bearer ' + ACCESS_TOKEN,
  };
  const postData = {
    to: GROUP_ID,
    messages: [
      {
        type: 'text',
        text: message,
      },
    ],
  };

  UrlFetchApp.fetch(url, {
    method: 'post',
    headers: headers,
    payload: JSON.stringify(postData),
  });
}

// スプレッドシートを初期化する関数（初回実行時のみ使用）
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function initializeSpreadsheet() {
  try {
    const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = spreadsheet.getActiveSheet();

    // ヘッダー行を設定
    const headers = [
      '記録時間',
      'ユーザー名',
      '利用時間(時間)',
      '利用時間帯',
      'ユーザーID',
    ];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);

    // ヘッダー行のスタイルを設定
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.getRange(1, 1, 1, headers.length).setBackground('#f0f0f0');

    console.log('スプレッドシートの初期化が完了しました');
  } catch (e) {
    console.error('スプレッドシートの初期化に失敗しました:', e);
  }
}
