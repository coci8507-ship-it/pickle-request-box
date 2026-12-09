/**
 * 피클 요청함 — Google 스프레드시트(피클 요청함)에 붙여 넣어 쓰는 서버 코드
 *
 * 설치 (한 번만):
 *   1) 스프레드시트 "피클 요청함"을 연다.
 *   2) 확장 프로그램 → Apps Script 를 누르고, 기본으로 있는 코드를 지운 뒤 이 파일 전체를 붙여 넣는다.
 *   3) 아래 APP_PASSWORD 를 원하는 비밀번호로 바꾼다. (예: 1234 → 영문+숫자 조합 권장)
 *   4) 저장(Ctrl+S) → 배포 → 새 배포 → 유형 "웹 앱"
 *        · 설명: pickle-request-box
 *        · 다음 사용자로 실행: 나
 *        · 액세스 권한: 모든 사용자
 *      → 배포 → 나오는 "웹 앱 URL"(…/exec) 을 복사해 웹페이지 "연결 설정"에 넣는다.
 *   5) 코드를 고칠 때마다 배포 → 배포 관리 → 수정(연필) → 버전 "새 버전" → 배포.
 *
 * 보안:
 *   · 비밀번호 검사는 이 서버 코드에서만 한다. 웹페이지(GitHub 공개 파일)에는 비밀번호도,
 *     시트 ID도, 개인정보도 들어가지 않는다.
 *   · 비밀번호를 코드에 남기고 싶지 않으면: 프로젝트 설정(톱니) → 스크립트 속성에
 *     PASSWORD 라는 이름으로 값을 추가하면 그 값이 우선 사용된다.
 */

// ★★★ 여기에 원하는 비밀번호를 넣으세요. 배포 후에는 웹페이지 비밀번호와 같게 유지하세요.
var APP_PASSWORD = '1234';

// 데이터를 쌓을 시트(탭) 이름. 없으면 첫 번째 시트를 사용한다.
var SHEET_NAME = '요청목록';
var HEADER = ['작성시각', '요청내용', '상태', '비고'];
var TIMEZONE = 'Asia/Seoul';
var MAX_CONTENT = 4000;
var MAX_ITEMS = 500; // 웹페이지로 돌려줄 최근 항목 수

/* ------------------------------------------------------------------ */
/* 웹앱 진입점                                                          */
/* ------------------------------------------------------------------ */

// POST (웹페이지 기본 경로): 본문이 JSON 문자열(text/plain)로 온다.
function doPost(e) {
  var req = {};
  try {
    if (e && e.postData && e.postData.contents) {
      req = JSON.parse(e.postData.contents) || {};
    }
  } catch (err) {
    return out_({ ok: false, error: 'bad_request' }, null);
  }
  return out_(handle_(req), req.callback);
}

// GET: 브라우저에서 주소만 열었을 때는 안내 페이지, JSONP(callback=) 요청이면 JSONP 응답.
function doGet(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  if (!p.action) {
    return HtmlService.createHtmlOutput(
      '<div style="font-family:sans-serif;padding:24px;line-height:1.7">' +
      '<h2 style="margin:0 0 8px">피클 요청함 서버</h2>' +
      '<p style="color:#666;margin:0">정상적으로 배포되었습니다. 이 주소를 웹페이지 “연결 설정”에 넣어 주세요.</p>' +
      '</div>');
  }
  return out_(handle_(p), p.callback);
}

/* ------------------------------------------------------------------ */
/* 요청 처리                                                            */
/* ------------------------------------------------------------------ */

function handle_(req) {
  try {
    var action = String(req.action || '');
    if (String(req.password || '') !== getPassword_()) {
      return { ok: false, error: 'wrong_password' };
    }
    if (action === 'verify') {
      return { ok: true, verified: true };
    }
    if (action === 'list') {
      return { ok: true, items: listItems_() };
    }
    if (action === 'add') {
      var content = String(req.content == null ? '' : req.content).trim();
      if (!content) return { ok: false, error: 'empty_content' };
      if (content.length > MAX_CONTENT) content = content.slice(0, MAX_CONTENT);
      addItem_(content);
      return { ok: true, items: listItems_() };
    }
    return { ok: false, error: 'unknown_action' };
  } catch (err) {
    return { ok: false, error: 'server_error', message: String(err && err.message ? err.message : err) };
  }
}

function out_(obj, callback) {
  var json = JSON.stringify(obj);
  var cb = String(callback || '');
  if (/^[A-Za-z_$][A-Za-z0-9_$]{0,60}$/.test(cb)) {
    return ContentService
      .createTextOutput(cb + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function getPassword_() {
  var fromProps = PropertiesService.getScriptProperties().getProperty('PASSWORD');
  return (fromProps && fromProps.length) ? fromProps : APP_PASSWORD;
}

/* ------------------------------------------------------------------ */
/* 시트 읽기 / 쓰기                                                     */
/* ------------------------------------------------------------------ */

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('스프레드시트에 붙인 스크립트에서만 동작합니다.');
  var sh = ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
  ensureHeader_(sh);
  return sh;
}

function ensureHeader_(sh) {
  var first = sh.getRange(1, 1, 1, HEADER.length).getValues()[0];
  var empty = true;
  for (var i = 0; i < first.length; i++) {
    if (String(first[i]).trim() !== '') { empty = false; break; }
  }
  if (empty) {
    sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]);
    sh.getRange(1, 1, 1, HEADER.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else {
    // 헤더 글자가 어긋나 있으면 그대로 두고, 상태 열만 확보한다.
    if (String(sh.getRange(1, 3).getValue()).trim() === '') sh.getRange(1, 3).setValue('상태');
    if (String(sh.getRange(1, 4).getValue()).trim() === '') sh.getRange(1, 4).setValue('비고');
  }
}

function listItems_() {
  var sh = getSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var start = Math.max(2, last - MAX_ITEMS + 1);
  var values = sh.getRange(start, 1, last - start + 1, HEADER.length).getValues();
  var items = [];
  for (var i = 0; i < values.length; i++) {
    var content = String(values[i][1] == null ? '' : values[i][1]);
    if (!content.trim()) continue;
    items.push({
      time: formatTime_(values[i][0]),
      content: content,
      status: String(values[i][2] == null ? '' : values[i][2]) || '대기중',
      note: String(values[i][3] == null ? '' : values[i][3])
    });
  }
  return items;
}

function addItem_(content) {
  var sh = getSheet_();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var row = [formatTime_(new Date()), content, '대기중', ''];
    sh.appendRow(row);
    var r = sh.getLastRow();
    sh.getRange(r, 1, 1, HEADER.length).setVerticalAlignment('top');
    sh.getRange(r, 2).setWrap(true);
  } finally {
    lock.releaseLock();
  }
}

function formatTime_(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  }
  return String(v == null ? '' : v);
}
