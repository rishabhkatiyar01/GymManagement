// Tiny DOM helpers. Text is always added as text nodes, never as HTML,
// so member names, notes and chart descriptions can never inject markup.
import { GYM } from './config.js';

const NS = 'http://www.w3.org/2000/svg';

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let after = {};
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'value' || k === 'checked') after[k] = v; // set after <option>s exist
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  append(el, children);
  Object.assign(el, after);
  return el;
}

export function svg(tag, props, ...children) {
  const el = document.createElementNS(NS, tag);
  if (props) for (const [k, v] of Object.entries(props)) if (v != null) el.setAttribute(k, v);
  append(el, children);
  return el;
}

// ---------- formatting ----------
export const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString(GYM.locale, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not set';

export const inr = (n) =>
  new Intl.NumberFormat(GYM.locale, { style: 'currency', currency: GYM.currency, maximumFractionDigits: 0 }).format(n || 0);

export function planDuration(plan, { short = false } = {}) {
  const n = plan.durationMonths;
  if (plan.durationUnit === 'day') return `${n} ${n === 1 ? 'day' : 'days'}`;
  return short ? `${n} mo` : `${n} ${n === 1 ? 'month' : 'months'}`;
}

export const GOALS = {
  fat_loss: 'Fat loss',
  muscle_gain: 'Muscle gain',
  strength: 'Strength',
  endurance: 'Endurance',
  general: 'General fitness',
};
export const LEVELS = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
export const STATE_LABEL = {
  active: 'Active',
  expiring: 'Expiring soon',
  expired: 'Expired',
  frozen: 'Frozen',
  cancelled: 'Cancelled',
  none: 'No plan',
};
export const METHODS = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer', other: 'Other' };

export const entries = (obj) => Object.entries(obj);
export const stateChip = (state) => h('span', { class: `chip ${state}` }, STATE_LABEL[state] || state);

export function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

// ---------- form fields ----------
export const field = (label, control, hint, cls = '') =>
  h('label', { class: `field ${cls}` }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);

export const input = (name, opts = {}) => h('input', { name, type: 'text', autocomplete: 'off', ...opts });

export const select = (name, options, value, opts = {}) =>
  h('select', { name, value, ...opts }, options.map(([v, label]) => h('option', { value: v }, label)));

// ---------- toasts ----------
export function toast(message, kind = 'ok') {
  let box = document.getElementById('toasts');
  if (!box) {
    box = h('div', { id: 'toasts', 'aria-live': 'polite' });
    document.body.append(box);
  }
  const t = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  box.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3500);
}

// ---------- dialogs ----------
export function openDialog({ title, body, actions, wide, onClose }) {
  const dlg = h(
    'dialog',
    { class: `dlg${wide ? ' wide' : ''}`, 'aria-label': title },
    h('form', { method: 'dialog', class: 'dlg-head' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': 'Close' }, '×')),
    h('div', { class: 'dlg-body' }, body),
    actions && actions.length ? h('div', { class: 'dlg-actions' }, actions) : null
  );
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
  dlg.addEventListener('close', () => {
    dlg.remove();
    if (onClose) onClose();
  });
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

// A dialog around a form. onSubmit gets the FormData; throw to show an error and keep it open.
export function openForm({ title, build, submitLabel = 'Save', onSubmit, wide, danger }) {
  const id = `f${Math.random().toString(36).slice(2, 8)}`;
  const error = h('div', { class: 'form-error', role: 'alert' });
  const form = h('form', { id, novalidate: true }, error, build());
  const cancel = h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancel');
  const submit = h('button', { type: 'submit', form: id, class: `btn ${danger ? 'danger' : 'primary'}` }, submitLabel);
  const dlg = openDialog({ title, body: form, actions: [cancel, submit], wide });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    error.textContent = '';
    submit.disabled = true;
    try {
      await onSubmit(new FormData(form), form);
      dlg.close();
    } catch (err) {
      error.textContent = err.message || 'That did not work. Try again.';
      submit.disabled = false;
      error.scrollIntoView({ block: 'nearest' });
    }
  });
  setTimeout(() => form.querySelector('input:not([type=hidden]), select, textarea')?.focus(), 30);
  return dlg;
}

export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    const done = (v) => {
      answered = true;
      resolve(v);
      dlg.close();
    };
    const dlg = openDialog({
      title,
      body: h('p', null, message),
      actions: [
        h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'),
        h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => done(true) }, confirmLabel),
      ],
      onClose: () => !answered && resolve(false),
    });
  });
}

// Shows a one-time password to the admin.
export function showCredentials({ title, name, email, password }) {
  const copy = async (btn) => {
    try {
      await navigator.clipboard.writeText(password);
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'Select and copy it by hand';
    }
  };
  const copyBtn = h('button', { class: 'btn small', onclick: (e) => copy(e.currentTarget) }, 'Copy password');
  openDialog({
    title,
    body: h(
      'div',
      { class: 'creds' },
      h('p', null, `Give these sign-in details to ${name}. This password is shown once and is not stored anywhere readable. They will be asked to choose their own on first sign-in.`),
      h('dl', null, h('dt', null, 'Email'), h('dd', null, email), h('dt', null, 'Temporary password'), h('dd', { class: 'pw' }, password)),
      copyBtn
    ),
    actions: [h('button', { class: 'btn primary', onclick: (e) => e.target.closest('dialog').close() }, 'Done')],
  });
}

// ---------- states ----------
export const empty = (title, text, action) =>
  h('div', { class: 'empty' }, h('h3', null, title), text ? h('p', { class: 'muted' }, text) : null, action || null);

export const loading = () => h('div', { class: 'loading', role: 'status' }, 'Loading');

export function pager(state, onChange) {
  // Native replaceChildren()/append() stringify a bare null into the text "null",
  // unlike the h() helper above, so an empty string stands in for "nothing" here.
  if (state.pages <= 1) return '';
  return h(
    'nav',
    { class: 'pager', 'aria-label': 'Pages' },
    h('button', { class: 'btn small', disabled: state.page <= 1, onclick: () => onChange(state.page - 1) }, 'Previous'),
    h('span', { class: 'muted small num' }, `Page ${state.page} of ${state.pages}`),
    h('button', { class: 'btn small', disabled: state.page >= state.pages, onclick: () => onChange(state.page + 1) }, 'Next')
  );
}

export function debounce(fn, ms = 300) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}
