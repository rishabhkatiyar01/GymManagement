import { GYM } from './config.js';
import { api, goLogin } from './api.js';
import { h, toast, loading } from './ui.js';

import * as overview from './views/overview.js';
import * as members from './views/members.js';
import * as plans from './views/plans.js';
import * as charts from './views/charts.js';
import * as staff from './views/staff.js';
import * as activity from './views/activity.js';
import * as home from './views/home.js';
import * as account from './views/account.js';

// Which screens each role can open. The server enforces this too; hiding a link
// is a convenience, never the security.
const ROUTES = {
  admin: [
    ['overview', 'Overview', overview.admin],
    ['members', 'Members', members.list],
    ['plans', 'Plans', plans.view],
    ['charts', 'Workout charts', charts.library],
    ['staff', 'Staff', staff.view],
    ['activity', 'Activity log', activity.view],
  ],
  trainer: [
    ['overview', 'Overview', overview.trainer],
    ['members', 'My members', members.list],
    ['charts', 'My charts', charts.library],
  ],
  member: [
    ['home', 'My plan', home.view],
    ['charts', 'All charts', charts.library],
  ],
};
const SHARED = [['account', 'Account', account.view]];

let user;
const root = document.getElementById('root');

function routeFor(hash) {
  const parts = hash.replace(/^#\/?/, '').split('/');
  return { name: parts[0] || '', id: parts[1] || null };
}

async function render() {
  const { name, id } = routeFor(location.hash);
  const allowed = ROUTES[user.role];
  const entries = [...allowed, ...SHARED];

  // A temporary password can only be used to set a new one.
  if (user.mustChangePassword && name !== 'account') {
    location.hash = '#/account';
    return;
  }

  // Member detail is a sub-screen of "members".
  let entry = entries.find((e) => e[0] === name);
  let view = entry && entry[2];
  if (name === 'members' && id && user.role !== 'member') view = members.detail;
  if (!entry) {
    location.hash = `#/${allowed[0][0]}`;
    return;
  }

  const active = name;
  document.querySelectorAll('.side nav a').forEach((a) => {
    if (a.dataset.route === active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  document.title = `${entry[1]} | ${GYM.short}`;

  const main = document.getElementById('main');
  main.replaceChildren(loading());
  window.scrollTo(0, 0);
  try {
    const node = await view({ user, id, refreshUser, navigate: (hash) => (location.hash = hash) });
    main.replaceChildren(node);
    main.focus({ preventScroll: true });
  } catch (err) {
    main.replaceChildren(
      h('div', { class: 'empty' }, h('h2', null, 'This screen did not load'), h('p', { class: 'muted' }, err.message), h('button', { class: 'btn', onclick: render }, 'Try again'))
    );
  }
}

async function refreshUser() {
  user = (await api('/auth/me')).user;
  return user;
}

async function signOut() {
  try {
    await api('/auth/logout', { method: 'POST', retry: false });
  } finally {
    location.replace('/login');
  }
}

function shell() {
  const links = [...ROUTES[user.role], ...SHARED].map(([route, label]) =>
    h('a', { href: `#/${route}`, 'data-route': route }, label)
  );
  const roleLabel = { admin: 'Owner', trainer: 'Trainer', member: 'Member' }[user.role];
  root.replaceChildren(
    h(
      'div',
      { class: 'shell' },
      h(
        'aside',
        { class: 'side on-dark' },
        h('a', { class: 'wordmark', href: '#/' }, GYM.name),
        h('p', { class: 'who' }, `${user.name}, ${roleLabel}`),
        h('nav', { 'aria-label': 'Main' }, links),
        h('div', { class: 'side-foot' }, h('button', { class: 'btn small', onclick: signOut }, 'Sign out'))
      ),
      h('main', { id: 'main', class: 'main', tabindex: '-1' })
    )
  );
}

async function boot() {
  try {
    user = (await api('/auth/me')).user;
  } catch {
    return goLogin();
  }
  shell();
  window.addEventListener('hashchange', render);
  render();
}

boot().catch((err) => toast(err.message, 'error'));
