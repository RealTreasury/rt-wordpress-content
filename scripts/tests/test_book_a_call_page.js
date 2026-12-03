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
check('submit failure still goes to the calendar', catchIdx !== -1 && /goToCalendar\(next\)/.test(catchBody));
check('schema failure renders the direct calendar button', /\.catch\(renderFallback\)/.test(text) && text.includes('rt-bac-direct'));
const fbBody = text.slice(text.indexOf('function renderFallback'), text.indexOf('// Always via /gate/'));
check('fallback opens the calendar inline (goToCalendar), not a link off-site',
  /goToCalendar\(calendarUrl\(\{\}\)\)/.test(fbBody) && !/<a /.test(fbBody) && !/href/.test(fbBody));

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

// --- the submit handler, run end to end in a vm sandbox with a stub DOM ---
// Runs both of the page's <script> blocks (config + IIFE), lets the gate fetch
// render the form, fires submit, and checks the /submit payload and redirect.
function scriptBlocks() {
  const out = [];
  const re = /<script>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1]);
  return out;
}

async function runSubmit(failSubmit) {
  const schema = {
    form_id: 2,
    mapping_id: '17',
    consent_text: 'I agree to the privacy policy',
    fields: [
      { key: 'first_name', type: 'text', label: 'First name', required: true },
      { key: 'last_name', type: 'text', label: 'Last name', required: true },
      { key: 'email', type: 'email', label: 'Email', required: true },
      { key: 'company', type: 'company', label: 'Company' },
      { key: 'contact_request', type: 'radio', label: 'Contact me?', required: true,
        options: ['Yes, please contact me', 'No thanks'] },
    ],
  };
  const values = { first_name: 'Jane', last_name: 'Smith', email: 'jane@corp.com', company: 'Corp' };
  const classList = () => ({ add() {}, remove() {} });
  let submitHandler = null;
  const form = {
    addEventListener(type, fn) { if (type === 'submit') submitHandler = fn; },
    querySelectorAll() { return []; },
    querySelector(sel) {
      if (sel === '[name="_rtg_hp"]') return { value: '' };
      if (sel === '.rtg-submit-btn') return { disabled: false };
      const m = /^\[name="([^"]+)"\](:checked)?$/.exec(sel);
      if (!m) return null;
      if (m[2]) return null; // no radio is checked: contact_request is hidden, not rendered
      return Object.prototype.hasOwnProperty.call(values, m[1]) ? { value: values[m[1]], classList: classList() } : null;
    },
  };
  const container = { innerHTML: '' };
  const els = {
    rtBacFormContainer: container,
    rtBacForm: form,
    rtBacConsent: { checked: true, classList: classList() },
    rtBacResponse: { className: '', textContent: '' },
  };
  const document = {
    getElementById(id) { return els[id] || null; },
    createElement() {
      let t = '';
      return { appendChild(n) { t += n.data; }, get innerHTML() { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); } };
    },
    createTextNode(data) { return { data }; },
  };
  const calls = [];
  function fetch(url, opts) {
    calls.push({ url, opts });
    if (failSubmit && url.endsWith('/submit')) return Promise.reject(new Error('network down'));
    const body = url.endsWith('/gate/book-a-call') ? schema : { success: true, redirect: 'https://example.invalid/ignored' };
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(body)) });
  }
  const tracked = [];
  const events = [];
  const window = {
    location: { search: '?utm_source=linkedin&utm_campaign=q1-ads', href: '', pathname: '/book-a-call/', hostname: 'realtreasury.com' },
    RTGLeadEvents: { getSource: () => ({ utm_source: 'linkedin' }), trackLead: (o) => tracked.push(o) },
    rtTrack: (n, p) => events.push([n, p]),
    console: { warn() {} },
  };
  const sandbox = { window, document, fetch, URLSearchParams, encodeURIComponent, JSON, Number, Object, String, Promise, console };
  vm.createContext(sandbox);
  for (const src of scriptBlocks()) vm.runInContext(src, sandbox);

  const settle = async (cond) => { for (let i = 0; i < 50 && !cond(); i++) await new Promise(r => setImmediate(r)); };
  await settle(() => submitHandler);
  check('form renders from the gate schema', !!submitHandler);
  if (!submitHandler) return;
  check('contact_request is not rendered as a visible field', !container.innerHTML.includes('name="contact_request"'));

  submitHandler({ preventDefault() {} });
  await settle(() => /<iframe/.test(container.innerHTML));
  const m = /<iframe[^>]* src="([^"]+)"/.exec(container.innerHTML);
  const frameSrc = m ? m[1].replace(/&amp;/g, '&') : '';
  check('calendar renders inline, no full-page redirect', !!frameSrc && window.location.href === '');
  // A full-page redirect can never deliver calendly.event_scheduled to the site.

  const ctaFired = events.length === 1 && events[0][0] === 'cta_click'
    && events[0][1].cta === 'book-a-call-calendar' && events[0][1].location === '/book-a-call/';
  if (failSubmit) {
    check('failed submit fires cta_click (cta=book-a-call-calendar) once', ctaFired);
    const failDest = frameSrc ? new URL(frameSrc) : null;
    check('failed submit still opens the calendar', !!failDest && failDest.origin + failDest.pathname === CAL);
    check('failed submit does not fire trackLead', tracked.length === 0);
    return;
  }
  check('submit fires cta_click (cta=book-a-call-calendar) once when the calendar opens', ctaFired);
  const submit = calls.find(c => c.url.endsWith('/submit'));
  check('submit POSTs to /submit', !!submit && submit.opts.method === 'POST');
  if (!submit) return;
  const payload = JSON.parse(submit.opts.body);
  check('payload carries form_id', payload.form_id === 2);
  check('payload carries numeric mapping_id from the gate', payload.mapping_id === 17);
  check("payload sends contact_request as 'Yes, please contact me'", payload.fields.contact_request === 'Yes, please contact me');
  check('payload carries the visible fields', payload.fields.first_name === 'Jane' && payload.fields.last_name === 'Smith'
    && payload.fields.email === 'jane@corp.com' && payload.fields.company === 'Corp');
  check('payload carries consent and lead source', payload.consent === true && payload.source.utm_source === 'linkedin');
  check('trackLead fires once after a successful submit', tracked.length === 1);
  const dest = frameSrc ? new URL(frameSrc) : null;
  check('opens the calendar inline after submit (not the /submit redirect)', !!dest && dest.origin + dest.pathname === CAL);
  check('embed carries embed_domain and inline type', !!dest && dest.searchParams.get('embed_domain') === 'realtreasury.com' && dest.searchParams.get('embed_type') === 'Inline');
  check('embed carries name, email and utm tags', !!dest && dest.searchParams.get('name') === 'Jane Smith'
    && dest.searchParams.get('email') === 'jane@corp.com' && dest.searchParams.get('utm_campaign') === 'q1-ads');
}

runSubmit(false).then(() => runSubmit(true))
  .catch((err) => { failures += 1; console.error('FAIL: ' + file + ': submit handler threw: ' + (err && err.stack || err)); })
  .then(() => {
    if (failures) { console.error(failures + ' failure(s)'); process.exit(1); }
    console.log('book-a-call page: all checks passed');
  });
