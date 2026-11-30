// Checks for book-a-call/wordpress-page.html, the LinkedIn campaign landing
// page that hands the visitor to Tracey's Calendly after an RT Gate submit.
//
// Package-free: static checks on the committed HTML, plus the page's own
// calendarUrl() executed in a vm sandbox.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');
const file = 'book-a-call/wordpress-page.html';
const text = fs.readFileSync(path.join(root, file), 'utf8');
const CAL = 'https://calendly.com/tknight-realtreasury/30min';

let failures = 0;
function check(label, cond) { if (!cond) { failures += 1; console.error('FAIL: ' + file + ': ' + label); } }

// --- config ---
check("assetSlug is 'book-a-call'", /assetSlug:\s*'book-a-call'/.test(text));
check('redirectUrl is Tracey\'s Calendly', text.includes("redirectUrl: '" + CAL + "'"));
check('contact_request is hidden and pre-set', /hiddenFields:\s*\{\s*contact_request:\s*'Yes, please contact me'\s*\}/.test(text));

// --- the mapping rule: form 2 by form_id alone fans out to the guide mapping ---
check('never fetches /form/{id} (form_id-only path removed)', !text.includes("'/form/'"));
check('no formId config knob', !/formId:/.test(text.split('</script>')[0]));
check('schema comes from /gate/{asset}', text.includes("fetch(API_BASE + '/gate/' + ASSET_SLUG)"));
check('refuses a schema without mapping_id', /if \(!s\.mapping_id\) throw/.test(text));
check('submit carries mapping_id', /payload\.mapping_id = Number\(schema\.mapping_id\)/.test(text));

// --- booking beats capture ---
const submitIdx = text.indexOf("API_BASE + '/submit'");
const catchIdx = text.indexOf('.catch(', submitIdx);
const catchBody = text.slice(catchIdx, text.indexOf('});', catchIdx));
check('submit failure still goes to the calendar', catchIdx !== -1 && /window\.location\.href = next/.test(catchBody));
check('schema failure renders the direct calendar button', /\.catch\(renderFallback\)/.test(text) && text.includes('rt-bac-direct'));

// --- WordPress texturize: && on an HTML-building line becomes &#038;&#038; ---
const risky = text.split('\n').filter(l => l.includes('&&') && /'<|<[a-z]+ /.test(l));
check('no && on HTML-building lines (texturize)', risky.length === 0);

// --- neutral palette: purple only as the one accent and its hover ---
const purples = (text.match(/#(7216f4|5b0acd|8f47f6|9d4edd|c77dff|281345)/gi) || []).map(s => s.toLowerCase());
check('only #7216f4 / #5b0acd appear, once each (the accent tokens)',
  purples.length === 2 && purples.includes('#7216f4') && purples.includes('#5b0acd'));

// --- calendarUrl() behaviour ---
function extractFunction(name) {
  const start = text.indexOf('function ' + name + '(');
  if (start === -1) return null;
  let depth = 0;
  for (let i = text.indexOf('{', start); i < text.length; i++) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') { depth -= 1; if (depth === 0) return text.slice(start, i + 1); }
  }
  return null;
}
const src = extractFunction('calendarUrl');
check('calendarUrl() found', !!src);
if (src) {
  function run(search, collected) {
    const sandbox = { CALENDAR_URL: CAL, URLSearchParams, encodeURIComponent, window: { location: { search } } };
    vm.createContext(sandbox);
    vm.runInContext(src + '\nresult = calendarUrl(' + JSON.stringify(collected) + ');', sandbox);
    return sandbox.result;
  }
  const u = new URL(run('?utm_source=linkedin&utm_campaign=q1-ads&utm_medium=paid&fbclid=x&email=evil@x.com',
    { first_name: 'Jane', last_name: 'Smith', email: 'jane@corp.com', company: 'Corp' }));
  assert.strictEqual(u.origin + u.pathname, CAL);
  check('prefills name', u.searchParams.get('name') === 'Jane Smith');
  check('prefills email from the form, not the query string', u.searchParams.get('email') === 'jane@corp.com');
  check('forwards utm_source/medium/campaign', u.searchParams.get('utm_source') === 'linkedin' && u.searchParams.get('utm_medium') === 'paid' && u.searchParams.get('utm_campaign') === 'q1-ads');
  check('does not forward non-utm params', !u.searchParams.has('fbclid'));
  check('does not forward company (only name/email/utm)', !u.searchParams.has('company'));
  check('bare URL when nothing to carry', run('', {}) === CAL);
  check('first name only, no trailing space', new URL(run('', { first_name: 'Jane' })).searchParams.get('name') === 'Jane');
}

if (failures) { console.error(failures + ' failure(s)'); process.exit(1); }
console.log('book-a-call page: all checks passed');
