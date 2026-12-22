import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    addDaysToDateString,
    baseIdOf,
    chooseTextColor,
    diffDaysBetween,
    formatDateString,
    hexToRgb,
    hexToRgba,
    markdownToHtml,
    parseDateString
} from '../src/utils';

test('parseDateString parses YYYY-MM-DD as local midnight (no UTC off-by-one)', () => {
    // Run with TZ=America/New_York in the test runner: `new Date('2026-01-05')`
    // would report Jan 4 here, while the local parser must stay on Jan 5.
    const d = parseDateString('2026-01-05');
    assert.ok(d);
    assert.equal(d.getFullYear(), 2026);
    assert.equal(d.getMonth(), 0);
    assert.equal(d.getDate(), 5);
    assert.equal(d.getHours(), 0);
});

test('parseDateString rejects impossible dates and empty input', () => {
    assert.equal(parseDateString('2026-02-30'), null);
    assert.equal(parseDateString('not-a-date'), null);
    assert.equal(parseDateString(''), null);
});

test('formatDateString pads month and day', () => {
    assert.equal(formatDateString(new Date(2026, 0, 5)), '2026-01-05');
    assert.equal(formatDateString(new Date(2026, 11, 31)), '2026-12-31');
});

test('addDaysToDateString handles month/year boundaries and DST transitions', () => {
    assert.equal(addDaysToDateString('2026-01-31', 1), '2026-02-01');
    assert.equal(addDaysToDateString('2026-12-31', 1), '2027-01-01');
    assert.equal(addDaysToDateString('2026-03-08', 1), '2026-03-09');
    assert.equal(addDaysToDateString('2026-03-07', 2), '2026-03-09');
    assert.equal(addDaysToDateString('bad', 1), null);
});

test('diffDaysBetween is a whole-day difference and DST-safe', () => {
    assert.equal(diffDaysBetween('2026-01-10', '2026-01-07'), 3);
    assert.equal(diffDaysBetween('2026-03-09', '2026-03-08'), 1);
    assert.equal(diffDaysBetween('2026-01-01', '2026-01-01'), 0);
});

test('baseIdOf strips only the occurrence date suffix', () => {
    assert.equal(baseIdOf('ev-123-2026-01-05'), 'ev-123');
    assert.equal(baseIdOf('ev-123'), 'ev-123');
    assert.equal(baseIdOf('abc-2026-01-05-2026-01-06'), 'abc-2026-01-05');
});

test('color helpers convert hex and pick contrasting text colors', () => {
    assert.deepEqual(hexToRgb('#ff8000'), { r: 255, g: 128, b: 0 });
    assert.equal(hexToRgba('#000000', 0.5), 'rgba(0, 0, 0, 0.5)');
    assert.equal(hexToRgba('invalid', 0.5), 'invalid');
    assert.equal(chooseTextColor('#000000'), '#ffffff');
    assert.equal(chooseTextColor('#ffffff'), '#000000');
});

test('markdownToHtml renders blockquotes', () => {
    assert.match(markdownToHtml('> quoted text'), /<blockquote>quoted text<\/blockquote>/);
});

test('markdownToHtml protects code from inline markdown and escapes HTML inside code', () => {
    const inline = markdownToHtml('use `**not bold**` here');
    assert.match(inline, /<code class="dayble-inline-code">\*\*not bold\*\*<\/code>/);
    assert.doesNotMatch(inline, /<strong>/);

    const fenced = markdownToHtml('```\n<b>x</b> **y**\n```');
    assert.match(fenced, /<pre class="dayble-code-block"><code>\n?&lt;b&gt;x&lt;\/b&gt; \*\*y\*\*\n?<\/code><\/pre>/);
    assert.doesNotMatch(fenced, /<strong>/);
});

test('markdownToHtml renders headings, emphasis and line breaks', () => {
    const html = markdownToHtml('# Title\n**bold** _italic_ ~~gone~~ ==mark==\nnext');
    assert.match(html, /<h1>Title<\/h1>/);
    assert.match(html, /<strong>bold<\/strong>/);
    assert.match(html, /<em>italic<\/em>/);
    assert.match(html, /<del>gone<\/del>/);
    assert.match(html, /<mark>mark<\/mark>/);
    assert.match(html, /<br>next/);
});

test('markdownToHtml resolves wiki images and escapes link attributes', () => {
    const html = markdownToHtml('![[pic one.png|200]] [[My "Note"|alias <b>]]');
    assert.match(html, /<img src="pic one\.png" alt="pic one\.png\|200"/);
    assert.match(html, /data-href="My &quot;Note&quot;">alias &lt;b&gt;<\/a>/);
});

test('markdownToHtml drops unsafe link protocols', () => {
    const html = markdownToHtml('[click](javascript:alert)');
    assert.match(html, /href="#"/);
    assert.doesNotMatch(html, /javascript:/);
});
