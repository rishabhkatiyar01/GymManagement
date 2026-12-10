import { api } from '../api.js';
import { GYM } from '../config.js';
import { h, empty, loading, pager } from '../ui.js';

const WORDS = {
  'login.success': 'Signed in',
  'login.failed': 'Failed sign-in',
  'password.changed': 'Changed password',
  'member.created': 'Added a member',
  'member.updated': 'Edited a member',
  'member.deleted': 'Deleted a member',
  'member.suspended': 'Suspended a member',
  'member.active': 'Reactivated a member',
  'member.password_reset': 'Reset a member’s password',
  'membership.started': 'Started a membership',
  'membership.frozen': 'Froze a membership',
  'membership.unfrozen': 'Resumed a membership',
  'membership.cancelled': 'Cancelled a membership',
  'payment.recorded': 'Recorded a payment',
  'plan.created': 'Added a plan',
  'plan.updated': 'Edited a plan',
  'plan.deleted': 'Deleted a plan',
  'staff.created': 'Added staff',
  'staff.password_reset': 'Reset staff password',
  'staff.suspended': 'Suspended staff',
  'staff.active': 'Reactivated staff',
  'workout.created': 'Added a chart',
  'workout.updated': 'Edited a chart',
  'workout.deleted': 'Deleted a chart',
  'workout.published': 'Published a chart',
  'workout.unpublished': 'Hid a chart',
  'profile.updated': 'Updated their profile',
  'whatsapp.sent': 'Sent WhatsApp reminder',
};

const when = (d) => new Date(d).toLocaleString(GYM.locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export async function view() {
  const state = { page: 1, pages: 1 };
  const results = h('div');

  async function load() {
    results.replaceChildren(loading());
    try {
      const data = await api(`/audit?page=${state.page}&limit=30`);
      state.pages = data.pages;
      results.replaceChildren(
        data.items.length
          ? h(
              'div',
              { class: 'panel', style: 'padding:6px 8px' },
              h(
                'div',
                { class: 'table-wrap' },
                h(
                  'table',
                  null,
                  h('thead', null, h('tr', null, h('th', null, 'When'), h('th', null, 'Who'), h('th', null, 'What'), h('th', null, 'About'))),
                  h(
                    'tbody',
                    null,
                    data.items.map((e) =>
                      h(
                        'tr',
                        null,
                        h('td', { class: 'num', style: 'text-align:left;white-space:nowrap' }, when(e.createdAt)),
                        h('td', null, e.actorName || 'Unknown', e.actorRole ? h('span', { class: 'small muted' }, ` (${e.actorRole})`) : null),
                        h('td', null, h('span', { class: e.action === 'login.failed' ? 'chip expired' : '' }, WORDS[e.action] || e.action)),
                        h('td', null, e.targetLabel || '', e.ip ? h('div', { class: 'small muted' }, e.ip) : null)
                      )
                    )
                  )
                )
              )
            )
          : empty('Nothing logged yet'),
        pager(state, (p) => {
          state.page = p;
          load();
        })
      );
    } catch (err) {
      results.replaceChildren(empty('The log did not load', err.message, h('button', { class: 'btn', onclick: load }, 'Try again')));
    }
  }

  const root = h('div', { class: 'stack' }, h('header', { class: 'page-head' }, h('div', null, h('h1', null, 'Activity log'), h('p', { class: 'muted' }, 'Who did what, and every failed sign-in. Entries are kept for 180 days.'))), results);
  await load();
  return root;
}
