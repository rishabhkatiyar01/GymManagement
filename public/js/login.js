import { GYM } from './config.js';
import { api } from './api.js';

document.title = `Sign in | ${GYM.short}`;
document.querySelectorAll('[data-gym-name]').forEach((el) => (el.textContent = GYM.name));

const form = document.getElementById('form');
const error = document.getElementById('error');
const submit = document.getElementById('submit');
const pw = document.getElementById('password');
const toggle = document.getElementById('toggle');

toggle.addEventListener('click', () => {
  const show = pw.type === 'password';
  pw.type = show ? 'text' : 'password';
  toggle.textContent = show ? 'Hide' : 'Show';
});

// Only ever return to a page inside this app (prevents open-redirect tricks).
function destination() {
  const next = new URLSearchParams(location.search).get('next') || '';
  return /^\/app(#[\w\/-]*)?$/.test(next) ? next : '/app';
}

// Already signed in? Skip the form.
api('/auth/me', { quiet: true })
  .then(() => location.replace(destination()))
  .catch(() => {});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  error.textContent = '';
  if (!form.reportValidity()) return;
  submit.disabled = true;
  submit.textContent = 'Signing in';
  try {
    const data = new FormData(form);
    await api('/auth/login', { method: 'POST', body: { email: data.get('email'), password: data.get('password') } });
    location.replace(destination());
  } catch (err) {
    error.textContent = err.message;
    submit.disabled = false;
    submit.textContent = 'Sign in';
    pw.select();
  }
});
