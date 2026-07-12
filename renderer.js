'use strict';
const $ = (sel) => document.querySelector(sel);

/* ============================================================
   THEME
============================================================ */
const themeToggle = $('#theme-toggle');
function applyTheme(mode) {
  document.body.classList.toggle('light', mode === 'light');
  themeToggle.querySelector('.theme-thumb').textContent = mode === 'light' ? '☀️' : '🌙';
  localStorage.setItem('theme', mode);
}
applyTheme(localStorage.getItem('theme') || 'dark');
themeToggle.addEventListener('click', () => {
  applyTheme(document.body.classList.contains('light') ? 'dark' : 'light');
});

/* install links can carry the Groq key once: https://…/#gk=gsk_xxx
   — stored locally, then stripped from the URL */
if (location.hash.startsWith('#gk=')) {
  localStorage.setItem('groq-key', decodeURIComponent(location.hash.slice(4)));
  history.replaceState(null, '', location.pathname + location.search);
}

/* ============================================================
   PANELS — collapse / hide / restore, persisted
============================================================ */
// fr-based widths so any subset of visible panels always fills the row;
// `fr` is the pure-fr equivalent used while the grid transition runs
const PANELS = [
  { id: 'calc-panel', name: 'Calculator', rest: 'minmax(320px, 1fr)', fr: '1fr' },
  { id: 'fx-panel', name: 'Currency', rest: 'minmax(280px, 0.8fr)', fr: '0.8fr' },
  { id: 'ask-panel', name: 'Ask', rest: 'minmax(340px, 1.5fr)', fr: '1.5fr' },
];
let panelState;
try { panelState = JSON.parse(localStorage.getItem('panel-state')) || {}; } catch (_) { panelState = {}; }
for (const p of PANELS) {
  const old = panelState[p.id] || {};
  panelState[p.id] = { min: !!(old.min || old.hidden || old.collapsed) };
}

const panelsEl = document.querySelector('.panels');
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasGsap = typeof gsap !== 'undefined' && !REDUCED_MOTION;
const isNarrow = () => window.matchMedia('(max-width: 960px)').matches;
let panelAnimLock = false;

const visiblePanels = () => PANELS.filter((p) => !panelState[p.id].min);
const setCols = (tracks) => panelsEl.style.setProperty('--cols', tracks.join(' ') || 'none');
// inline style (not the CSS var) so the grid transition reliably interpolates
const setColsInline = (tracks) => { panelsEl.style.gridTemplateColumns = tracks.join(' '); };
const clearColsInline = () => panelsEl.style.removeProperty('grid-template-columns');
const restingCols = () => setCols(visiblePanels().map((p) => p.rest));
const savePanelState = () => localStorage.setItem('panel-state', JSON.stringify(panelState));

function renderChips(popId) {
  const chips = $('#restore-chips');
  chips.innerHTML = '';
  for (const p of PANELS) {
    if (!panelState[p.id].min) continue;
    const chip = document.createElement('button');
    chip.className = 'restore-chip';
    chip.textContent = '+ ' + p.name;
    chip.title = 'Bring back ' + p.name;
    chip.addEventListener('click', () => restorePanel(p.id));
    chips.appendChild(chip);
    if (hasGsap && p.id === popId) gsap.from(chip, { scale: 0.3, opacity: 0, duration: 0.3, ease: 'back.out(2.5)' });
  }
}

function minimizePanel(id) {
  if (panelAnimLock || panelState[id].min) return;
  const el = document.getElementById(id);
  if (!hasGsap || isNarrow()) {
    panelState[id].min = true; savePanelState();
    el.classList.add('hidden-panel'); restingCols(); renderChips(id);
    return;
  }
  panelAnimLock = true;
  // switch to a pure-fr track list (visually identical), then tween this panel's track to 0
  const before = visiblePanels().map((p) => p.fr);
  setColsInline(before);
  void panelsEl.offsetWidth;
  panelState[id].min = true; savePanelState();
  panelsEl.classList.add('cols-anim');
  void panelsEl.offsetWidth;
  el.classList.add('squeezing');
  setColsInline(PANELS.filter((p) => !panelState[p.id].min || p.id === id).map((p) => (p.id === id ? '0fr' : p.fr)));
  setTimeout(() => {
    el.classList.add('hidden-panel');
    el.classList.remove('squeezing');
    panelsEl.classList.remove('cols-anim');
    clearColsInline();
    restingCols();
    renderChips(id);
    panelAnimLock = false;
  }, 400);
}

function restorePanel(id) {
  if (panelAnimLock || !panelState[id].min) return;
  const el = document.getElementById(id);
  panelState[id].min = false; savePanelState();
  if (!hasGsap || isNarrow()) {
    el.classList.remove('hidden-panel'); restingCols(); renderChips();
    return;
  }
  panelAnimLock = true;
  renderChips();
  // open from a zero-width track, then tween it up to size
  setColsInline(visiblePanels().map((p) => (p.id === id ? '0fr' : p.fr)));
  el.classList.remove('hidden-panel');
  el.classList.add('squeezing');
  void panelsEl.offsetWidth;
  panelsEl.classList.add('cols-anim');
  void panelsEl.offsetWidth;
  el.classList.remove('squeezing');
  setColsInline(visiblePanels().map((p) => p.fr));
  setTimeout(() => {
    panelsEl.classList.remove('cols-anim');
    clearColsInline();
    restingCols();
    panelAnimLock = false;
  }, 500);
}

document.querySelectorAll('.p-min').forEach((b) =>
  b.addEventListener('click', () => minimizePanel(b.dataset.panel))
);
for (const p of PANELS) document.getElementById(p.id).classList.toggle('hidden-panel', panelState[p.id].min);
restingCols();
renderChips();

/* ---------- phone tabs (one panel at a time, bottom bar) ---------- */
function setTab(id) {
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('tab-active', p.id === id));
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === id));
  localStorage.setItem('active-tab', id);
}
document.querySelectorAll('.tab-btn').forEach((b) =>
  b.addEventListener('click', () => setTab(b.dataset.tab))
);
setTab(localStorage.getItem('active-tab') || 'calc-panel');

/* ============================================================
   CALCULATOR
============================================================ */
let expr = '';
let ans = 0;
let degMode = true;
const historyList = [];

const exprEl = $('#calc-expr');
const resultEl = $('#calc-result');
const historyEl = $('#calc-history');

function fact(n) {
  n = Math.round(n);
  if (n < 0 || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

const FN = {
  sin: (x) => Math.sin(degMode ? (x * Math.PI) / 180 : x),
  cos: (x) => Math.cos(degMode ? (x * Math.PI) / 180 : x),
  tan: (x) => Math.tan(degMode ? (x * Math.PI) / 180 : x),
  ln: Math.log,
  log: Math.log10,
  sqrt: Math.sqrt,
  abs: Math.abs,
  fact,
  PI: Math.PI,
  E: Math.E,
};

function evalExpr(raw) {
  let s = String(raw)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'PI')
    .replace(/√/g, 'sqrt')
    .replace(/\be\b/g, 'E')
    .replace(/\^/g, '**');
  // factorial: 5! or )!  → fact(...)
  s = s.replace(/(\d+(?:\.\d+)?)!/g, 'fact($1)');
  // percent: 20% → (20/100)
  s = s.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
  // balance parentheses
  const open = (s.match(/\(/g) || []).length;
  const close = (s.match(/\)/g) || []).length;
  s += ')'.repeat(Math.max(0, open - close));
  // whitelist identifiers
  const ids = s.match(/[a-zA-Z]+/g) || [];
  for (const id of ids) {
    if (!(id in FN) && id !== 'ans') throw new Error('bad token: ' + id);
  }
  if (/[^0-9a-zA-Z+\-*/(). ]/.test(s.replace(/\*\*/g, ''))) throw new Error('bad chars');
  const f = new Function(...Object.keys(FN), 'ans', `"use strict"; return (${s});`);
  const v = f(...Object.values(FN), ans);
  if (typeof v !== 'number' || !isFinite(v)) throw new Error('not finite');
  return v;
}

function fmtNum(n) {
  if (!isFinite(n)) return 'Error';
  const r = Number(n.toPrecision(12));
  if (Math.abs(r) >= 1e15 || (Math.abs(r) < 1e-6 && r !== 0)) return r.toExponential(6);
  return r.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

function renderCalc() {
  exprEl.innerHTML = expr ? expr.replace(/</g, '&lt;') : '&nbsp;';
  historyEl.innerHTML = historyList
    .slice(-3)
    .map((h) => `<div>${h.expr} = ${h.result}</div>`)
    .join('');
  if (!expr) { resultEl.textContent = fmtNum(ans); return; }
  try {
    resultEl.textContent = fmtNum(evalExpr(expr));
  } catch (_) {
    /* keep last shown result while typing */
  }
}

function insertToken(tok) {
  expr += tok;
  renderCalc();
}

function commitEquals() {
  if (!expr) return;
  try {
    const v = evalExpr(expr);
    historyList.push({ expr, result: fmtNum(v) });
    ans = v;
    expr = '';
    renderCalc();
    resultEl.textContent = fmtNum(v);
    if (hasGsap) {
      gsap.fromTo(resultEl, { scale: 1.1, transformOrigin: 'right center' }, { scale: 1, duration: 0.25, ease: 'power2.out' });
    }
  } catch (_) {
    resultEl.textContent = 'Error';
  }
}

function toggleSign() {
  const m = expr.match(/\(-(\d+\.?\d*)\)?$/);
  if (m) {
    expr = expr.slice(0, m.index) + m[1];
  } else {
    const m2 = expr.match(/(\d+\.?\d*)$/);
    if (m2) expr = expr.slice(0, m2.index) + '(-' + m2[1] + ')';
    else if (!expr) expr = '(-';
  }
  renderCalc();
}

document.querySelectorAll('[data-ins]').forEach((btn) => {
  btn.addEventListener('click', () => insertToken(btn.dataset.ins));
});
$('#key-clear').addEventListener('click', () => { expr = ''; ans = 0; renderCalc(); resultEl.textContent = '0'; });
$('#key-back').addEventListener('click', () => { expr = expr.slice(0, -1); renderCalc(); });
$('#key-eq').addEventListener('click', commitEquals);
$('#key-sign').addEventListener('click', toggleSign);
$('#deg-toggle').addEventListener('click', function () {
  degMode = !degMode;
  this.textContent = degMode ? 'DEG' : 'RAD';
});

$('#mode-standard').addEventListener('click', function () {
  $('#sci-pad').classList.add('hidden');
  $('#calc-panel').classList.remove('sci');
  this.classList.add('active');
  $('#mode-scientific').classList.remove('active');
});
$('#mode-scientific').addEventListener('click', function () {
  $('#sci-pad').classList.remove('hidden');
  $('#calc-panel').classList.add('sci');
  this.classList.add('active');
  $('#mode-standard').classList.remove('active');
});

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (/^[0-9]$/.test(e.key)) insertToken(e.key);
  else if (['+', '(', ')', '.', '%', '^'].includes(e.key)) insertToken(e.key);
  else if (e.key === '-') insertToken('−');
  else if (e.key === '*') insertToken('×');
  else if (e.key === '/') { e.preventDefault(); insertToken('÷'); }
  else if (e.key === 'Enter' || e.key === '=') commitEquals();
  else if (e.key === 'Backspace') { expr = expr.slice(0, -1); renderCalc(); }
  else if (e.key === 'Escape') { expr = ''; renderCalc(); }
});

renderCalc();

/* ============================================================
   CURRENCY
============================================================ */
const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'AED', 'JPY', 'CAD', 'AUD', 'SGD', 'CHF', 'CNY'];
const CUR_SYM = { USD: '$', INR: '₹', EUR: '€', GBP: '£', AED: 'د.إ', JPY: '¥', CAD: 'C$', AUD: 'A$', SGD: 'S$', CHF: 'Fr', CNY: '¥' };
// offline fallback, base USD (approximate)
const FALLBACK_RATES = { USD: 1, INR: 88.6, EUR: 0.91, GBP: 0.78, AED: 3.6725, JPY: 155, CAD: 1.36, AUD: 1.5, SGD: 1.33, CHF: 0.88, CNY: 7.2 };

const fx = { rates: FALLBACK_RATES, updated: null, live: false, source: null };

function convert(amount, from, to) {
  const r = fx.rates;
  if (!(from in r) || !(to in r)) return NaN;
  return (amount / r[from]) * r[to];
}

function fmtMoney(n, cur) {
  try {
    const locale = cur === 'INR' ? 'en-IN' : 'en-US';
    const opts = { style: 'currency', currency: cur };
    if (Math.abs(n) >= 100) opts.maximumFractionDigits = 0;
    else if (Math.abs(n) < 1) opts.maximumSignificantDigits = 4;
    return new Intl.NumberFormat(locale, opts).format(n);
  } catch (_) {
    return (CUR_SYM[cur] || cur + ' ') + fmtNum(n);
  }
}

function inWords(n, cur) {
  const a = Math.abs(n);
  if (cur === 'INR') {
    if (a >= 1e7) return trim1(n / 1e7) + ' crore';
    if (a >= 1e5) return trim1(n / 1e5) + ' lakh';
    if (a >= 1e3) return trim1(n / 1e3) + 'k';
  } else {
    if (a >= 1e9) return trim1(n / 1e9) + ' billion';
    if (a >= 1e6) return trim1(n / 1e6) + ' million';
    if (a >= 1e3) return trim1(n / 1e3) + 'k';
  }
  return '';
}
function trim1(x) { return Number(x.toFixed(2)).toString(); }

const fxAmount = $('#fx-amount');
const fxFrom = $('#fx-from');
const fxTo = $('#fx-to');

for (const sel of [fxFrom, fxTo]) {
  for (const c of CURRENCIES) {
    const o = document.createElement('option');
    o.value = c;
    o.textContent = c;
    sel.appendChild(o);
  }
}
fxFrom.value = 'INR';
fxTo.value = 'USD';

function renderFx() {
  const amt = parseFloat(String(fxAmount.value).replace(/,/g, '')) || 0;
  const from = fxFrom.value, to = fxTo.value;
  const out = convert(amt, from, to);
  $('#fx-result').textContent = isNaN(out) ? '—' : fmtMoney(out, to);
  const unit = convert(1, from, to);
  $('#fx-rate-line').textContent = `1 ${from} = ${unit.toFixed(4)} ${to}   •   1 ${to} = ${convert(1, to, from).toFixed(4)} ${from}`;
  const w1 = inWords(amt, from), w2 = inWords(out, to);
  $('#fx-words').textContent = w1 || w2 ? `${w1 ? w1 + ' ' + from : ''}${w1 && w2 ? ' ≈ ' : ''}${w2 ? w2 + ' ' + to : ''}` : '';
  const majors = ['USD', 'INR', 'EUR', 'GBP', 'AED'].filter((c) => c !== from);
  $('#fx-table').innerHTML = majors
    .map((c) => `<tr><td>1 ${from}</td><td>${convert(1, from, c).toFixed(4)} ${c}</td></tr>`)
    .join('');
  $('#fx-updated').textContent = fx.live
    ? `Live • ${fx.source} • refreshes every 60s • updated ${fx.updated ? new Date(fx.updated).toLocaleTimeString() : ''}`
    : 'Offline approximate rates — press ↻ to fetch live rates';
}

async function fetchCoinbase() {
  const res = await fetch('https://api.coinbase.com/v2/exchange-rates?currency=USD');
  const data = await res.json();
  const raw = data && data.data && data.data.rates;
  if (!raw || !raw.INR) throw new Error('bad response');
  const rates = { USD: 1 };
  for (const c of CURRENCIES) if (raw[c]) rates[c] = parseFloat(raw[c]);
  return rates;
}

async function fetchERApi() {
  const res = await fetch('https://open.er-api.com/v6/latest/USD');
  const data = await res.json();
  if (!data || data.result !== 'success' || !data.rates) throw new Error('bad response');
  return data.rates;
}

async function loadRates() {
  try {
    fx.rates = await fetchCoinbase();
    fx.source = 'Coinbase market rates';
  } catch (_) {
    try {
      fx.rates = await fetchERApi();
      fx.source = 'open.er-api.com (daily)';
    } catch (_) {
      const cached = localStorage.getItem('fx-cache');
      if (cached) {
        try {
          const c = JSON.parse(cached);
          fx.rates = c.rates; fx.updated = c.time; fx.live = true; fx.source = c.source + ', cached';
        } catch (_) {}
      }
      renderFx();
      return;
    }
  }
  fx.updated = Date.now();
  fx.live = true;
  localStorage.setItem('fx-cache', JSON.stringify({ rates: fx.rates, time: fx.updated, source: fx.source }));
  renderFx();
}

setInterval(loadRates, 60 * 1000);

fxAmount.addEventListener('input', renderFx);
fxFrom.addEventListener('change', renderFx);
fxTo.addEventListener('change', renderFx);
$('#fx-swap').addEventListener('click', () => {
  const t = fxFrom.value; fxFrom.value = fxTo.value; fxTo.value = t;
  renderFx();
});
$('#fx-refresh').addEventListener('click', () => loadRates());
renderFx();
loadRates();

/* ============================================================
   ASK — natural language chained calculations
============================================================ */
const UNIT_MULT = {
  lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5,
  crore: 1e7, crores: 1e7, cr: 1e7,
  k: 1e3, thousand: 1e3,
  million: 1e6, mn: 1e6, m: 1e6,
  billion: 1e9, bn: 1e9, b: 1e9,
};
const INR_UNITS = new Set(['lakh', 'lakhs', 'lac', 'lacs', 'crore', 'crores', 'cr']);
const CUR_WORDS = {
  usd: 'USD', dollar: 'USD', dollars: 'USD', '$': 'USD', buck: 'USD', bucks: 'USD',
  inr: 'INR', rupee: 'INR', rupees: 'INR', rs: 'INR', '₹': 'INR',
  eur: 'EUR', euro: 'EUR', euros: 'EUR', '€': 'EUR',
  gbp: 'GBP', pound: 'GBP', pounds: 'GBP', '£': 'GBP',
  aed: 'AED', dirham: 'AED', dirhams: 'AED',
  jpy: 'JPY', yen: 'JPY',
};
const CUR_ALT = 'usd|dollars?|bucks?|inr|rupees?|rs|eur|euros?|gbp|pounds?|aed|dirhams?|jpy|yen';
// unit alternates: longest first; m must not swallow "month"/"million" handled by order
const UNIT_ALT = 'lakhs?|lacs?|crores?|cr|thousand|million|billion|mn|bn|k|m(?!o)|b(?!u)';

const MONEY_RE = new RegExp(
  `(?:([$₹€£])\\s*)?(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${UNIT_ALT})?\\b\\s*(${CUR_ALT})?\\b`,
  'gi'
);

function parseMoneyAll(text) {
  const out = [];
  MONEY_RE.lastIndex = 0;
  let m;
  while ((m = MONEY_RE.exec(text)) !== null) {
    const [, sym, numStr, unit, curWord] = m;
    let value = parseFloat(numStr.replace(/,/g, ''));
    let currency = null;
    const u = unit ? unit.toLowerCase() : null;
    if (u && UNIT_MULT[u]) value *= UNIT_MULT[u];
    if (sym) currency = CUR_WORDS[sym];
    else if (curWord) currency = CUR_WORDS[curWord.toLowerCase()];
    else if (u && INR_UNITS.has(u)) currency = 'INR';
    out.push({ value, currency, index: m.index, raw: m[0].trim() });
  }
  return out;
}

function detectTargetCurrency(clause) {
  const re = new RegExp(`\\b(?:in|into|to)\\s+(${CUR_ALT})\\b`, 'i');
  const m = clause.match(re);
  return m ? CUR_WORDS[m[1].toLowerCase()] : null;
}

function detectPeriod(clause) {
  if (/\b(?:per|a|each|every)\s+month\b|\bmonthly\b|\/\s*month\b|\/\s*mo\b/i.test(clause)) return 'month';
  if (/\b(?:per|a|each|every)\s+week\b|\bweekly\b|\/\s*week\b/i.test(clause)) return 'week';
  if (/\b(?:per|a|each|every)\s+day\b|\bdaily\b|\/\s*day\b/i.test(clause)) return 'day';
  if (/\b(?:per|a|each|every)\s+year\b|\byearly\b|\bannually\b|\ban?num\b|\/\s*year\b|\/\s*yr\b/i.test(clause)) return 'year';
  return null;
}

const PERIODS_PER_YEAR = { year: 1, month: 12, week: 52, day: 365 };
const CLIENT_WORDS = 'clients?|customers?|users?|subscribers?|members?|deals?|sales|students?|orders?';
const CLIENT_RE = new RegExp(`\\b(${CLIENT_WORDS})\\b`, 'i');
// "20 clients" = a headcount, not a money amount
const CLIENT_COUNT_RE = new RegExp(`(\\d+(?:\\.\\d+)?)\\s+(?:${CLIENT_WORDS})\\b`, 'i');

// conversation context carried across queries
let askCtx = { value: null, currency: null, period: null };

function perPeriodValue(value, fromPeriod, toPeriod) {
  // value is "per fromPeriod" (null = treat as per year); convert to "per toPeriod"
  const from = fromPeriod || 'year';
  const yearly = value * PERIODS_PER_YEAR[from];
  return yearly / PERIODS_PER_YEAR[toPeriod];
}

function runQuery(text) {
  const steps = [];
  const st = { value: null, currency: null, period: null };
  const clean = text
    .toLowerCase()
    .replace(/(\d),(?=\d)/g, '$1') // strip thousand-separators like 30,00,000 before clause splitting
    .replace(/\?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const clauses = clean
    .split(/\s*(?:,|;|\band then\b|\bthen\b|\band\b)\s*/)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    try {
      handleClause(clause, st, steps);
    } catch (err) {
      steps.push({ error: true, label: 'Hmm', value: String(err.message || err), detail: `couldn't understand: “${clause}”` });
    }
  }
  if (st.value !== null) askCtx = { ...st };
  if (!steps.length) steps.push({ error: true, label: 'Hmm', value: "I couldn't parse that", detail: 'try something like “30 lac in usd per month”' });
  if (steps.length) steps[steps.length - 1].final = !steps[steps.length - 1].error;
  return steps;
}

function handleClause(clause, st, steps) {
  const isClientQ = CLIENT_RE.test(clause);
  const target = detectTargetCurrency(clause);
  const period = detectPeriod(clause);
  const monies = parseMoneyAll(clause);

  // ---- pure arithmetic (e.g. "2 + 2 * 8") takes priority over money parsing
  if (!isClientQ && !target && !period) {
    const mathish = clause.replace(/\b(what is|what's|calculate|compute|how much is|equals?)\b/g, '').trim();
    if (/^[\d\s+\-*/().^%!]+$/.test(mathish) && /[+\-*/^!]/.test(mathish) && /\d/.test(mathish)) {
      const v = evalExpr(mathish);
      steps.push({ label: mathish, value: fmtNum(v), detail: '' });
      ans = v;
      renderCalc();
      return;
    }
  }

  // ---- client / goal question: how many clients if each pays X per month
  if (isClientQ) {
    if (st.value === null && askCtx.value !== null) {
      st.value = askCtx.value; st.currency = askCtx.currency; st.period = askCtx.period;
    }
    // inverse question: "i have 20 clients, how much do i need from each?"
    const countMatch = clause.match(CLIENT_COUNT_RE);
    if (countMatch) {
      const count = parseFloat(countMatch[1]);
      const goalMoney = monies.find((mn) => mn.index !== countMatch.index);
      if (goalMoney && st.value === null) {
        st.value = goalMoney.value;
        st.currency = goalMoney.currency || st.currency || 'INR';
        st.period = null;
        steps.push({ label: 'Goal', value: fmtMoney(st.value, st.currency), detail: wordsDetail(st.value, st.currency) });
      }
      if (st.value === null) throw new Error('tell me the goal amount first');
      if (!(count > 0)) throw new Error('how many clients?');
      const goalMonthly = perPeriodValue(st.value, st.period, 'month');
      const per = goalMonthly / count;
      const assume = st.period ? '' : ' • assuming the goal is per year';
      steps.push({
        label: `Needed from each of ${count} clients`,
        value: `${fmtMoney(per, st.currency)} / month`,
        detail: `${fmtMoney(goalMonthly, st.currency)}/month ÷ ${count} clients${assume} ${wordsDetail(per, st.currency)}`,
      });
      return;
    }

    let rate = null;
    // rate = money mentioned near "each/pays/at/charges" or simply the last money in the clause
    const rateCue = clause.search(/\b(each|pays?|paying|has|gives?|at|charges?|charging|worth)\b/);
    for (const mn of monies) {
      if (rateCue >= 0 && mn.index >= rateCue) { rate = mn; break; }
    }
    if (!rate && monies.length) rate = monies[monies.length - 1];

    // any money clearly before the clients keyword sets the goal (e.g. "clients for 1 crore")
    const kwIdx = clause.search(CLIENT_RE);
    const goalMoney = monies.find((mn) => mn !== rate && mn.index !== (rate && rate.index));
    if (goalMoney && (st.value === null || goalMoney.index < kwIdx)) {
      st.value = goalMoney.value;
      st.currency = goalMoney.currency || st.currency || 'INR';
      st.period = null;
      steps.push({
        label: 'Goal',
        value: fmtMoney(st.value, st.currency),
        detail: wordsDetail(st.value, st.currency),
      });
    }

    if (st.value === null) throw new Error('tell me the goal amount first');
    if (!rate) throw new Error('how much does each client pay?');

    const rateCur = rate.currency || st.currency || 'USD';
    const ratePeriod = detectPeriod(clause.slice(rate.index)) || 'month';
    // goal per month in goal currency
    const goalMonthly = perPeriodValue(st.value, st.period, 'month');
    // client rate per month, converted into goal currency
    let rateMonthly = perPeriodValue(rate.value, ratePeriod, 'month');
    let convNote = '';
    if (rateCur !== st.currency) {
      const conv = convert(rateMonthly, rateCur, st.currency);
      convNote = ` (${fmtMoney(rateMonthly, rateCur)} ≈ ${fmtMoney(conv, st.currency)})`;
      rateMonthly = conv;
    }
    const exact = goalMonthly / rateMonthly;
    const needed = Math.ceil(exact - 1e-9);
    const assume = st.period ? '' : ' • assuming the goal is per year';
    steps.push({
      label: `Clients needed at ${fmtMoney(rate.value, rateCur)}/${ratePeriod}${convNote}`,
      value: `${needed} client${needed === 1 ? '' : 's'}`,
      detail: `${fmtMoney(goalMonthly, st.currency)}/month ÷ ${fmtMoney(rateMonthly, st.currency)}/month = ${exact.toFixed(2)}${assume}`,
    });
    return;
  }

  let did = false;

  // ---- new amount mentioned → becomes the working value
  if (monies.length) {
    const mn = monies[0];
    st.value = mn.value;
    st.currency = mn.currency || st.currency || (target && target !== 'INR' ? 'INR' : 'USD');
    steps.push({
      label: 'Amount',
      value: fmtMoney(st.value, st.currency),
      detail: wordsDetail(st.value, st.currency),
    });
    st.period = null;
    did = true;
  }

  // ---- continue from previous conversation if nothing set yet
  if (st.value === null && askCtx.value !== null) {
    st.value = askCtx.value; st.currency = askCtx.currency; st.period = askCtx.period;
  }

  // ---- currency conversion
  if (target) {
    if (st.value === null) throw new Error('convert what amount?');
    if (!st.currency) st.currency = target === 'INR' ? 'USD' : 'INR';
    if (target !== st.currency) {
      const out = convert(st.value, st.currency, target);
      const rate = convert(1, st.currency, target);
      steps.push({
        label: `${fmtMoney(st.value, st.currency)} → ${target}`,
        value: fmtMoney(out, target),
        detail: `rate 1 ${st.currency} = ${rate.toFixed(4)} ${target}${fx.live ? '' : ' (offline approx)'} ${wordsDetail(out, target)}`,
      });
      st.value = out;
      st.currency = target;
    }
    did = true;
  }

  // ---- per month / week / day / year
  if (period) {
    if (st.value === null) throw new Error('per-' + period + ' of what amount?');
    const from = st.period || 'year';
    if (from !== period) {
      const out = perPeriodValue(st.value, st.period, period);
      steps.push({
        label: `Per ${period}${st.period ? '' : ' (assuming the amount is per year)'}`,
        value: `${fmtMoney(out, st.currency || 'USD')} / ${period}`,
        detail: `${fmtMoney(st.value, st.currency || 'USD')} per ${from} ÷ ${(PERIODS_PER_YEAR[period] / PERIODS_PER_YEAR[from]).toLocaleString()} ${wordsDetail(out, st.currency || 'USD')}`,
      });
      st.value = out;
      st.period = period;
    }
    did = true;
  }

  // ---- plain arithmetic fallback
  if (!did) {
    const mathish = clause.replace(/\b(what is|what's|calculate|compute|how much is|equals?)\b/g, '').trim();
    if (/^[\d\s+\-*/().^%!]+$/.test(mathish) && /\d/.test(mathish)) {
      const v = evalExpr(mathish);
      steps.push({ label: mathish, value: fmtNum(v), detail: '' });
      ans = v;
      renderCalc();
      did = true;
    }
  }

  if (!did && monies.length === 0) throw new Error("didn't catch a number here");
}

function wordsDetail(v, cur) {
  const w = inWords(v, cur);
  return w ? `≈ ${w} ${cur}` : '';
}

/* ============================================================
   AI ENGINES — Apple Intelligence (on-device) / Groq, plan executor
   The LLM only translates the question into a JSON plan; all math
   runs locally against live FX rates.
============================================================ */
const AI_SYS = `You are the planner inside a calculator app. Convert the user's money/math question into a JSON plan. Output ONLY a JSON object, no explanations, no markdown fences.
Schema: {"steps":[step,...]} where each step is one of:
{"op":"set","value":<number>,"currency":"USD|INR|EUR|GBP|AED|JPY|CAD|AUD|SGD|CHF|CNY","period":"year|month|week|day" or null}
{"op":"use_context"}
{"op":"convert","to":"<currency>"}
{"op":"per","period":"month|week|day|year"}
{"op":"clients_needed","rate":<number>,"currency":"<currency, optional>","period":"month|week|day|year"}
{"op":"per_client","count":<number>}
{"op":"math","expr":"<plain arithmetic expression>"}
Rules: lakh/lac = 100000, crore/cr = 10000000, k = 1000, million = 1000000. Amounts given in lakh/crore/cr are always INR (30 lac -> value 3000000 currency INR; 3cr -> value 30000000 currency INR). "value" must be the fully expanded number. Use clients_needed when the user asks how many clients/customers are needed given what each pays; use per_client when the user says how many clients they have and asks how much each must pay. Emit exactly one of clients_needed or per_client, never both. Never do currency conversion or division yourself - emit steps and the app computes them with live rates. If the user refers to the previous result ("that", "it", or gives no amount), start with use_context.`;

let appleAvailable = null;
async function checkApple() {
  if (!window.ai) return false;
  if (appleAvailable !== null) return appleAvailable;
  try { appleAvailable = !!(await window.ai.check()).ok; } catch (_) { appleAvailable = false; }
  return appleAvailable;
}
const getEngineSetting = () => localStorage.getItem('ai-engine') || 'auto';
let configGroqKey = '';
const getGroqKey = () => (localStorage.getItem('groq-key') || '').trim() || configGroqKey;
if (window.appConfig) {
  window.appConfig.get().then((c) => {
    configGroqKey = (c && c.groqKey) || '';
    if (typeof updateAiStatus === 'function') updateAiStatus();
  }).catch(() => {});
}

function extractJson(s) {
  const m = String(s).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('no JSON in AI response');
  return JSON.parse(m[0]);
}

async function aiPlanApple(user) {
  const r = await window.ai.ask({ system: AI_SYS, user });
  if (r.error) throw new Error(r.error);
  return extractJson(r.content);
}

async function aiPlanGroq(user) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + getGroqKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      temperature: 0,
      max_tokens: 400,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: AI_SYS }, { role: 'user', content: user }],
    }),
  });
  if (!res.ok) throw new Error('Groq HTTP ' + res.status);
  const data = await res.json();
  return extractJson(data.choices[0].message.content);
}

const VALID_PERIODS = ['year', 'month', 'week', 'day'];

// when the user's own words pin down the currency for an amount, trust that
// over the LLM's label (e.g. "3cr" is INR even if the model says USD)
function textCurrencyFor(value, text) {
  try {
    const monies = parseMoneyAll(String(text).toLowerCase().replace(/(\d),(?=\d)/g, '$1'));
    const m = monies.find((mn) => mn.currency && Math.abs(mn.value - value) <= Math.max(1, Math.abs(value)) * 0.01);
    return m ? m.currency : null;
  } catch (_) { return null; }
}

function executePlan(plan, text) {
  if (!plan || !Array.isArray(plan.steps) || !plan.steps.length) throw new Error('empty plan');
  let planSteps = plan.steps.slice(0, 12);
  // guard: models sometimes emit both client ops — keep the one the text asked for
  if (planSteps.some((s) => s.op === 'clients_needed') && planSteps.some((s) => s.op === 'per_client')) {
    const drop = CLIENT_COUNT_RE.test(String(text || '')) ? 'clients_needed' : 'per_client';
    planSteps = planSteps.filter((s) => s.op !== drop);
  }
  const steps = [];
  const st = { value: null, currency: null, period: null };
  const cur = (c, dflt) => {
    c = String(c || '').toUpperCase();
    return c && c in fx.rates ? c : dflt;
  };
  for (const s of planSteps) {
    if (s.op === 'set') {
      const v = Number(s.value);
      if (!isFinite(v)) throw new Error('bad amount in plan');
      st.value = v;
      st.currency = textCurrencyFor(v, text) || cur(s.currency, st.currency || 'INR');
      st.period = VALID_PERIODS.includes(s.period) ? s.period : null;
      steps.push({ label: 'Amount' + (st.period ? ` (per ${st.period})` : ''), value: fmtMoney(v, st.currency), detail: wordsDetail(v, st.currency) });
    } else if (s.op === 'use_context') {
      if (st.value === null) {
        if (askCtx.value === null) throw new Error('no previous amount to build on');
        st.value = askCtx.value; st.currency = askCtx.currency; st.period = askCtx.period;
      }
    } else if (s.op === 'convert') {
      if (st.value === null) throw new Error('convert what amount?');
      const to = cur(s.to, null);
      if (!to) throw new Error('unknown currency in plan');
      if (!st.currency) st.currency = to === 'INR' ? 'USD' : 'INR';
      if (to !== st.currency) {
        const out = convert(st.value, st.currency, to);
        const rate = convert(1, st.currency, to);
        steps.push({
          label: `${fmtMoney(st.value, st.currency)} → ${to}`,
          value: fmtMoney(out, to),
          detail: `rate 1 ${st.currency} = ${rate.toFixed(4)} ${to}${fx.live ? '' : ' (offline approx)'} ${wordsDetail(out, to)}`,
        });
        st.value = out; st.currency = to;
      }
    } else if (s.op === 'per') {
      if (st.value === null) throw new Error('per-period of what amount?');
      const period = VALID_PERIODS.includes(s.period) ? s.period : 'month';
      const from = st.period || 'year';
      if (from !== period) {
        const out = perPeriodValue(st.value, st.period, period);
        steps.push({
          label: `Per ${period}${st.period ? '' : ' (assuming the amount is per year)'}`,
          value: `${fmtMoney(out, st.currency || 'USD')} / ${period}`,
          detail: `${fmtMoney(st.value, st.currency || 'USD')} per ${from} ${wordsDetail(out, st.currency || 'USD')}`,
        });
        st.value = out; st.period = period;
      }
    } else if (s.op === 'clients_needed') {
      if (st.value === null) throw new Error('tell me the goal amount first');
      const rateVal = Number(s.rate);
      if (!isFinite(rateVal) || rateVal <= 0) throw new Error('bad client rate in plan');
      const rateCur = cur(s.currency, st.currency || 'USD');
      const ratePeriod = VALID_PERIODS.includes(s.period) ? s.period : 'month';
      const goalMonthly = perPeriodValue(st.value, st.period, 'month');
      let rateMonthly = perPeriodValue(rateVal, ratePeriod, 'month');
      let convNote = '';
      if (rateCur !== st.currency) {
        const conv = convert(rateMonthly, rateCur, st.currency);
        convNote = ` (${fmtMoney(rateMonthly, rateCur)} ≈ ${fmtMoney(conv, st.currency)})`;
        rateMonthly = conv;
      }
      const exact = goalMonthly / rateMonthly;
      const needed = Math.ceil(exact - 1e-9);
      steps.push({
        label: `Clients needed at ${fmtMoney(rateVal, rateCur)}/${ratePeriod}${convNote}`,
        value: `${needed} client${needed === 1 ? '' : 's'}`,
        detail: `${fmtMoney(goalMonthly, st.currency)}/month ÷ ${fmtMoney(rateMonthly, st.currency)}/month = ${exact.toFixed(2)}${st.period ? '' : ' • assuming the goal is per year'}`,
      });
    } else if (s.op === 'per_client') {
      if (st.value === null) throw new Error('tell me the goal amount first');
      const count = Number(s.count);
      if (!isFinite(count) || count <= 0) throw new Error('bad client count in plan');
      const goalMonthly = perPeriodValue(st.value, st.period, 'month');
      const per = goalMonthly / count;
      steps.push({
        label: `Needed from each of ${count} clients`,
        value: `${fmtMoney(per, st.currency)} / month`,
        detail: `${fmtMoney(goalMonthly, st.currency)}/month ÷ ${count} clients${st.period ? '' : ' • assuming the goal is per year'} ${wordsDetail(per, st.currency)}`,
      });
    } else if (s.op === 'math') {
      const v = evalExpr(String(s.expr));
      steps.push({ label: String(s.expr), value: fmtNum(v), detail: '' });
      ans = v;
      renderCalc();
    } else {
      throw new Error('unknown plan step: ' + s.op);
    }
  }
  if (!steps.length) throw new Error('plan produced no steps');
  if (st.value !== null) askCtx = { ...st };
  steps[steps.length - 1].final = true;
  return steps;
}

async function aiSteps(text) {
  const engine = getEngineSetting();
  const ctxNote = askCtx.value !== null
    ? ` (previous result: ${askCtx.value} ${askCtx.currency || ''}${askCtx.period ? ' per ' + askCtx.period : ''})`
    : '';
  const user = text + ctxNote;
  // Groq's 70B is markedly more reliable than the on-device 3B model, so Auto tries it first
  if ((engine === 'groq' || engine === 'auto') && getGroqKey()) {
    try { return { steps: executePlan(await aiPlanGroq(user), text), engine: 'Groq · llama-3.3-70b' }; }
    catch (e) { if (engine === 'groq') throw e; }
  }
  if ((engine === 'apple' || engine === 'auto') && (await checkApple())) {
    try { return { steps: executePlan(await aiPlanApple(user), text), engine: 'Apple Intelligence (on-device)' }; }
    catch (e) { if (engine === 'apple') throw e; }
  }
  return null;
}

/* ---------- ask UI ---------- */
const askLog = $('#ask-log');
const askInput = $('#ask-input');

function addQueryBubble(text) {
  const d = document.createElement('div');
  d.className = 'ask-query';
  d.textContent = text;
  askLog.appendChild(d);
  if (hasGsap) gsap.from(d, { x: 16, opacity: 0, duration: 0.28, ease: 'power2.out' });
}

function addStepCard(step) {
  const d = document.createElement('div');
  d.className = 'step-card' + (step.error ? ' error' : '') + (step.final ? ' final' : '');
  d.innerHTML = `
    <div class="step-label"></div>
    <div class="step-value"></div>
    <div class="step-detail"></div>`;
  d.querySelector('.step-label').textContent = step.label;
  d.querySelector('.step-value').textContent = step.value;
  d.querySelector('.step-detail').textContent = step.detail || '';
  askLog.appendChild(d);
  if (hasGsap) {
    const i = askLog.querySelectorAll('.step-card').length;
    gsap.from(d, { y: 14, opacity: 0, duration: 0.3, delay: Math.min(i * 0.06, 0.3), ease: 'power2.out' });
  }
}

async function submitAsk(text) {
  text = (text || '').trim();
  if (!text) return;
  const hint = askLog.querySelector('.ask-hint');
  if (hint) hint.remove();
  addQueryBubble(text);
  askInput.value = '';

  let steps = null;
  let engineName = null;
  const engineSetting = getEngineSetting();
  if (engineSetting !== 'rules') {
    const thinker = document.createElement('div');
    thinker.className = 'step-card thinking';
    thinker.textContent = 'thinking…';
    askLog.appendChild(thinker);
    askLog.scrollTop = askLog.scrollHeight;
    try {
      const r = await aiSteps(text);
      if (r) { steps = r.steps; engineName = r.engine; }
    } catch (_) {
      // AI failed — fall through to the rule-based parser
    }
    thinker.remove();
  }
  if (!steps) {
    steps = runQuery(text);
    if (engineSetting !== 'rules') engineName = 'built-in parser';
  }
  steps.forEach(addStepCard);
  if (engineName) {
    const note = document.createElement('div');
    note.className = 'engine-note';
    note.textContent = '✦ ' + engineName;
    askLog.appendChild(note);
  }
  askLog.scrollTop = askLog.scrollHeight;
  if ($('#speak-answers').checked && 'speechSynthesis' in window) {
    const last = steps[steps.length - 1];
    if (last && !last.error) {
      const u = new SpeechSynthesisUtterance(`${last.label}. ${last.value}`);
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }
  }
}

$('#ask-go').addEventListener('click', () => submitAsk(askInput.value));
askInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitAsk(askInput.value); });
document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => submitAsk(c.textContent)));

/* ---------- AI settings ---------- */
$('#ask-settings-btn').addEventListener('click', () => $('#ask-settings').classList.toggle('hidden'));
const engineSel = $('#ai-engine');
const groqKeyInput = $('#groq-key');
engineSel.value = getEngineSetting();
groqKeyInput.value = getGroqKey();
engineSel.addEventListener('change', () => { localStorage.setItem('ai-engine', engineSel.value); updateAiStatus(); });
groqKeyInput.addEventListener('input', () => { localStorage.setItem('groq-key', groqKeyInput.value.trim()); updateAiStatus(); });
async function updateAiStatus() {
  const apple = window.ai ? await checkApple() : false;
  $('#ai-status').textContent =
    `Apple Intelligence: ${window.ai ? (apple ? 'available ✓' : 'unavailable on this Mac') : 'Mac app only'}` +
    ` • Groq key: ${getGroqKey() ? 'set ✓' : 'not set'} • fallback: built-in parser`;
}
updateAiStatus();

/* ============================================================
   VOICE — native Swift helper (Electron) → Web Speech API → none
============================================================ */
const micBtn = $('#mic-btn');
const micStatus = $('#mic-status');
let voiceMode = 'none';
let listening = false;
let webRec = null;

async function setupVoice() {
  if (window.speech && (await window.speech.available())) {
    voiceMode = 'native';
    window.speech.onData((msg) => {
      if (msg.type === 'partial') { askInput.value = msg.text; micStatus.textContent = 'listening…'; }
      else if (msg.type === 'final') { askInput.value = msg.text; }
      else if (msg.type === 'error') { micStatus.textContent = '⚠︎ ' + msg.text + ' — you can type, or use macOS dictation (fn fn)'; }
      else if (msg.type === 'end') {
        setListening(false);
        if (askInput.value.trim()) submitAsk(askInput.value);
      }
    });
  } else if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
    voiceMode = 'web';
  } else {
    voiceMode = 'none';
    micBtn.style.opacity = 0.4;
    micBtn.title = 'Voice not available — use macOS dictation (fn fn) in the text box';
  }
}

function setListening(on) {
  listening = on;
  micBtn.classList.toggle('listening', on);
  micStatus.textContent = on ? 'listening… (click mic again to stop)' : '';
}

micBtn.addEventListener('click', async () => {
  if (voiceMode === 'none') {
    micStatus.textContent = 'Voice not available here — click the box and use dictation (fn fn) instead.';
    return;
  }
  if (listening) {
    if (voiceMode === 'native') await window.speech.stop();
    if (webRec) webRec.stop();
    setListening(false);
    return;
  }
  setListening(true);
  if (voiceMode === 'native') {
    const ok = await window.speech.start();
    if (!ok) { setListening(false); micStatus.textContent = 'could not start voice helper'; }
  } else {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    webRec = new Rec();
    webRec.lang = 'en-IN';
    webRec.interimResults = true;
    webRec.continuous = false;
    webRec.onresult = (e) => {
      let text = '';
      for (const r of e.results) text += r[0].transcript;
      askInput.value = text;
    };
    webRec.onend = () => {
      setListening(false);
      if (askInput.value.trim()) submitAsk(askInput.value);
    };
    webRec.onerror = (e) => { setListening(false); micStatus.textContent = '⚠︎ voice error: ' + e.error; };
    webRec.start();
  }
});

setupVoice();

/* ============================================================
   PWA service worker (web/mobile only — skipped under file://)
============================================================ */
if (location.protocol.startsWith('http') && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
