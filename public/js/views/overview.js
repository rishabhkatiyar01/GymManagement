import { api } from '../api.js';
import { GYM } from '../config.js';
import { h, inr, fmtDate, empty } from '../ui.js';
import { openWhatsAppComposer } from '../whatsapp.js';

const compact = new Intl.NumberFormat(GYM.locale, { notation: 'compact', maximumFractionDigits: 1 });

function monthName(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(GYM.locale, { month: 'short' });
}

function revenueBars(months) {
  const max = Math.max(...months.map((m) => m.total), 1);
  const nowKey = new Date().toLocaleDateString('en-CA').slice(0, 7);
  if (months.every((m) => m.total === 0)) {
    return empty('No payments yet', 'Payments you record against memberships will show up here.');
  }
  return h(
    'div',
    { class: 'bars', role: 'img', 'aria-label': `Revenue by month: ${months.map((m) => `${monthName(m.month)} ${inr(m.total)}`).join(', ')}` },
    months.map((m) =>
      h(
        'div',
        { class: `col${m.month === nowKey ? ' now' : ''}` },
        h('div', { class: 'stem', style: `height:${Math.max(2, (m.total / max) * 100)}%` }, h('span', { class: 'val' }, m.total ? compact.format(m.total) : '')),
        h('span', { class: 'muted' }, monthName(m.month))
      )
    )
  );
}

export async function admin({ user }) {
  const d = await api('/dashboard/admin');
  const m = d.members;
  const maxPlan = Math.max(...d.byPlan.map((p) => p.count), 1);

  return h(
    'div',
    { class: 'stack' },
    h('header', { class: 'page-head' }, h('div', null, h('h1', null, 'Overview'), h('p', { class: 'muted' }, `Good to see you, ${user.name.split(' ')[0]}. Here is who is training, who needs a call, and what came in.`))),

    h(
      'section',
      { class: 'board', 'aria-label': 'Key numbers' },
      h('div', null, h('div', { class: 'figure num' }, m.total), h('div', { class: 'label' }, 'Members')),
      h('div', null, h('div', { class: 'figure num' }, m.active), h('div', { class: 'label' }, 'Active plans')),
      h('div', null, h('div', { class: `figure num${m.expiring ? ' warn' : ''}` }, m.expiring), h('div', { class: 'label' }, 'Ending within 7 days')),
      h('div', null, h('div', { class: `figure num${m.expired ? ' bad' : ''}` }, m.expired), h('div', { class: 'label' }, 'Lapsed')),
      h('div', null, h('div', { class: 'figure num' }, inr(d.revenue.thisMonth)), h('div', { class: 'label' }, 'Collected this month'))
    ),

    h(
      'div',
      { class: 'cols' },
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'Needs a call this week'), h('a', { class: 'btn small', href: '#/members' }, 'All members')),
        d.expiringSoon.length
          ? h(
              'ul',
              { class: 'rows' },
              d.expiringSoon.map((e) =>
                h(
                  'li',
                  null,
                  h('div', null, h('a', { class: 'row-link', href: `#/members/${e.memberId}` }, e.name), h('div', { class: 'small muted' }, `${e.planName}, ends ${fmtDate(e.endDate)}`)),
                  h(
                    'div',
                    { style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end' },
                    h('div', { style: 'text-align:right' }, h('div', { class: 'small num' }, e.daysLeft === 0 ? 'Ends today' : `${e.daysLeft} day${e.daysLeft === 1 ? '' : 's'} left`), e.phone ? h('a', { class: 'small', href: `tel:${e.phone.replace(/[^\d+]/g, '')}` }, e.phone) : null),
                    h(
                      'button',
                      {
                        class: 'btn small wa',
                        type: 'button',
                        onclick: () =>
                          openWhatsAppComposer({
                            member: { id: e.memberId, name: e.name, phone: e.phone },
                            membership: { planName: e.planName, endDate: e.endDate, daysLeft: e.daysLeft, state: e.state || 'expiring', price: e.price, paid: e.paid },
                          }),
                      },
                      'WhatsApp'
                    )
                  )
                )
              )
            )
          : empty('No one is about to lapse', 'Memberships ending in the next 7 days will be listed here with phone numbers.')
      ),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'Money collected, last six months')), revenueBars(d.revenue.months))
    ),

    h(
      'div',
      { class: 'cols' },
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'Who is on which plan')),
        d.byPlan.length
          ? h('div', { class: 'hbars' }, d.byPlan.map((p) => h('div', { class: 'hbar' }, h('span', null, p.plan), h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${(p.count / maxPlan) * 100}%` })), h('span', { class: 'num' }, p.count))))
          : empty('No running memberships yet')
      ),
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, 'The gym right now')),
        h(
          'dl',
          { class: 'facts' },
          h('dt', null, 'New this month'), h('dd', { class: 'num' }, m.newThisMonth),
          h('dt', null, 'Frozen plans'), h('dd', { class: 'num' }, m.frozen),
          h('dt', null, 'Active trainers'), h('dd', { class: 'num' }, d.trainers),
          h('dt', null, 'Workout charts'), h('dd', { class: 'num' }, d.workouts)
        )
      )
    )
  );
}

export async function trainer({ user }) {
  const d = await api('/dashboard/trainer');
  return h(
    'div',
    { class: 'stack' },
    h('header', { class: 'page-head' }, h('div', null, h('h1', null, 'Overview'), h('p', { class: 'muted' }, `Hi ${user.name.split(' ')[0]}. Your members and the charts you have written.`))),
    h(
      'section',
      { class: 'board' },
      h('div', null, h('div', { class: 'figure num' }, d.myMembers), h('div', { class: 'label' }, 'Members assigned to you')),
      h('div', null, h('div', { class: 'figure num' }, d.published), h('div', { class: 'label' }, 'Charts live')),
      h('div', null, h('div', { class: `figure num${d.drafts ? ' warn' : ''}` }, d.drafts), h('div', { class: 'label' }, 'Drafts not yet visible'))
    ),
    h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Recently edited'), h('a', { class: 'btn small', href: '#/charts' }, 'Open my charts')),
      d.recent.length
        ? h('ul', { class: 'rows' }, d.recent.map((w) => h('li', null, h('div', null, h('strong', null, w.title), h('div', { class: 'small muted' }, `Edited ${fmtDate(w.updatedAt)}`)), h('span', { class: `chip ${w.isPublished ? 'published' : 'draft'}` }, w.isPublished ? 'Live' : 'Draft'))))
        : empty('You have not written a chart yet', 'Charts you upload appear here.', h('a', { class: 'btn primary', href: '#/charts' }, 'Add your first chart'))
    )
  );
}
