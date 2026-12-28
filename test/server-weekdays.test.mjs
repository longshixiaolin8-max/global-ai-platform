import test from 'node:test';
import assert from 'node:assert/strict';
import {LANGUAGES, dayOf} from '../server/dates.mjs';
import {weekdaysSupported, wrongWeekdays} from '../server/weekdays.mjs';

const TODAY = dayOf(2026, 12, 27), DAY_MS = 86_400_000;
const found = text => wrongWeekdays(text, TODAY).map(({written, date}) => `${written} = ${date}`);

test('weekdays that do not fit their date are found, as models write them', () => {
  for (const [text, ...expected] of [
    ['See you on Monday, December 29, 2026 at 9.', 'Monday, December 29, 2026 = 2026-12-29'],
    ['**Tuesday**, 28 December: legs', 'Tuesday, 28 December = 2026-12-28'],
    ['* January 3, 2027 (Monday): read chapter 1', 'January 3, 2027 (Monday) = 2027-01-03'],
    ['- Montag, den 3. Januar: Bad\n- Dienstag, 4. Januar: Küche', 'Montag, den 3. Januar = 2027-01-03', 'Dienstag, 4. Januar = 2027-01-04'],
    ['Mon. 29 Dec 2026', 'Mon. 29 Dec 2026 = 2026-12-29'],
    ['jueves 13 de enero de 2027', 'jueves 13 de enero de 2027 = 2027-01-13'],
    ['2026年12月28日（火曜日）の15時', '2026年12月28日(火曜日) = 2026-12-28'],
    ['12月28日(火)、12/29（水）', '12月28日(火) = 2026-12-28', '12/29(水) = 2026-12-29'],
    ['2026年12月28日星期二', '2026年12月28日星期二 = 2026-12-28'],
    ['12월 28일 화요일', '12월 28일 화요일 = 2026-12-28'],
    ['2026-12-28 (Tue)', '2026-12-28 (Tue) = 2026-12-28'],
  ]) assert.deepEqual(found(text), expected, text);
});

test('right and unclear weekdays are left alone', () => {
  for (const text of [
    'Monday, 28 December 2026', 'Thursday 24 December was the last day', 'Friday, 24 December 2027', // last and next one
    'Monday to Friday, 28 December to 1 January', 'Saturday and Sunday, 2 January and 3 January', '28 December to 1 January (Monday to Friday)',
    '月曜日から金曜日（12月28日〜1月1日）', '月〜金曜日（12月28日〜1月1日）', '12月28日(月)〜1月1日(金)', '1月11日(月・祝)',
    '12月28日\n火曜日：魚', 'We are closed on Monday.\n29 December: open', 'We are closed on Monday. 29 December is fine', '12月28日、火曜日の会議は中止です',
    'By 28 December, Tuesday will be planned', 'Tuesday, 3/4/2026', 'Tuesday, 30 February 2027', 'Sunday, 4 July 1776',
    'In 1969 the rocket started on Wednesday, 16 July, and landed on Sunday, 20 July.', 'The sun, 3 May flowers and 12 March hares', 'Wednesday', '28 December', '',
  ]) assert.deepEqual(found(text), [], text);
});

test('no date that Intl writes is called wrong, in any language', () => {
  const caught = [], languages = [...LANGUAGES, 'en-US', 'ja', 'ko', 'zh', 'zh-TW'];
  for (const language of languages) {
    const format = new Intl.DateTimeFormat(language, {dateStyle: 'full', timeZone: 'UTC'});
    for (let n = -400; n < 800; n++) {
      const right = format.format(TODAY.getTime() + n * DAY_MS);
      assert.deepEqual(found(right), [], right);
    }
    const [monday, tuesday] = [28, 29].map(day => format.formatToParts(dayOf(2026, 12, day)));
    const wrong = monday.map((part, i) => part.type === 'weekday' ? tuesday[i].value : part.value).join('');
    if (found(wrong).length) caught.push(language);
  }
  assert.ok(caught.length >= 20, `${caught}`);
  for (const language of ['en', 'en-US', 'de', 'fr', 'es', 'pt', 'it', 'ja', 'ko', 'zh']) assert.ok(caught.includes(language), language);
});

test('without a day to compare with, only dates with a year count', () => {
  assert.deepEqual(wrongWeekdays('Tuesday, 28 December. In 2025: Monday, 29 December 2026.'), [{written: 'Monday, 29 December 2026', date: '2026-12-29'}]);
  assert.deepEqual(wrongWeekdays('On Monday, 16 July 1970 it began.'), [{written: 'Monday, 16 July 1970', date: '1970-07-16'}]);
});

test('a sentence must give the weekday of its source, or the one of the calendar', () => {
  for (const [claim, source, expected] of [
    ['Tuesday, 5 March', 'Wednesday, 5 March', false], ['Mittwoch, 5. März', 'Wednesday, 5 March', true], ['3月5日（水）', '5 March 2025 (Wednesday)', true],
    ['Friday, 5 March 2027', 'on 5 March', true], ['Monday, 5 March 2027', 'on 5 March', false], ['Monday, 5 March', 'on 5 March 2027', false],
    ['Monday, 5 March', 'on 5 March', true], ['Monday, 5 March', 'Friday, 5 March 2027 and Monday, 5 March 2029', true], ['Monday, 5 March 2027', 'Monday, 5 March 2029', false],
    ['Monday, 5 March 2027', 'Monday, 5 March 2027', true], // a mistake of the file is kept and named
    ['5 March 2027', 'Friday, 5 March 2027', true], ['We meet on Monday', 'We meet on Tuesday', true],
  ]) assert.equal(weekdaysSupported(claim, source), expected, `${claim} / ${source}`);
});

test('a long text is read quickly', () => {
  const started = performance.now();
  wrongWeekdays('Monday, 28 December 2026 and some more words, 日月火水木金土. '.repeat(1500), TODAY);
  wrongWeekdays('* ( , '.repeat(16_000), TODAY);
  assert.ok(performance.now() - started < 1500);
});
