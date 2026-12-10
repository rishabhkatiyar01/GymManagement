import { api } from '../api.js';
import { h, fmtDate, empty, stateChip } from '../ui.js';
import { chartCard } from './charts.js';

const DAY = 864e5;

function pass(ms, user) {
  if (!ms) {
    return h('section', { class: 'pass off' }, h('div', { class: 'plan' }, 'No plan yet'), h('div', { class: 'big' }, 'Not started'), h('p', null, 'Ask at the front desk to start a membership. Your workout charts unlock as soon as it begins.'));
  }
  const total = Math.max(1, new Date(ms.endDate) - new Date(ms.startDate));
  const left = Math.max(0, new Date(ms.endDate) - Date.now());
  const pct = ms.state === 'expired' || ms.state === 'cancelled' ? 0 : Math.min(100, (left / total) * 100);
  const tone = ms.state === 'expiring' ? 'warn' : ['expired', 'cancelled'].includes(ms.state) ? 'bad' : ms.state === 'frozen' ? 'off' : '';

  const headline =
    ms.state === 'expired' ? h('div', { class: 'big' }, 'Lapsed') :
    ms.state === 'cancelled' ? h('div', { class: 'big' }, 'Cancelled') :
    h('div', { class: 'big num' }, String(ms.daysLeft), h('small', null, ms.daysLeft === 1 ? 'day left' : 'days left'));

  const note =
    ms.state === 'expiring' ? `Your plan ends on ${fmtDate(ms.endDate)}. Renew at the front desk to keep your charts.` :
    ms.state === 'expired' ? `Your plan ended on ${fmtDate(ms.endDate)}. Renew at the front desk to unlock your charts again.` :
    ms.state === 'frozen' ? 'Your plan is paused. The days you are away are added back when it resumes.' :
    ms.state === 'cancelled' ? 'This plan was cancelled. Ask the front desk about starting a new one.' : null;

  return h(
    'section',
    { class: `pass ${tone}` },
    h('div', { style: 'display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap' }, h('span', { class: 'plan' }, ms.planName), stateChip(ms.state)),
    headline,
    h('div', { class: 'ruler', role: 'img', 'aria-label': `${Math.round(pct)} percent of your plan remains` }, h('span', { style: `width:${pct}%` })),
    h('div', { class: 'meta num' }, h('span', null, `Started ${fmtDate(ms.startDate)}`), h('span', null, `Ends ${fmtDate(ms.endDate)}`), user.assignedTrainer ? h('span', null, `Trainer: ${user.assignedTrainer.name}`) : null),
    note ? h('p', null, note) : null
  );
}

export async function view({ user }) {
  const { user: me, membership } = await api('/me/summary');
  const usable = membership && ['active', 'expiring'].includes(membership.state);

  let picks = [];
  let blocked = null;
  if (usable) {
    try {
      picks = (await api('/workouts/suggested')).items;
    } catch (err) {
      blocked = err.message;
    }
  }

  return h(
    'div',
    { class: 'stack' },
    h('header', { class: 'page-head' }, h('div', null, h('h1', null, `Hi ${me.name.split(' ')[0]}`), h('p', { class: 'muted' }, `${me.memberCode}. Training for ${({ fat_loss: 'fat loss', muscle_gain: 'muscle gain', strength: 'strength', endurance: 'endurance', general: 'general fitness' })[me.goal]} at ${me.level} level.`)), h('a', { class: 'btn', href: '#/account' }, 'Change my goal')),
    pass(membership, me),
    usable
      ? h(
          'section',
          { class: 'stack', style: 'gap:16px' },
          h('div', { class: 'page-head', style: 'margin:0' }, h('div', null, h('h2', null, 'Picked for you'), h('p', { class: 'muted small' }, 'Matched to your goal and level, plus anything your trainer made just for you.')), h('a', { class: 'btn small', href: '#/charts' }, 'Browse all charts')),
          blocked
            ? h('div', { class: 'notice bad' }, blocked)
            : picks.length
            ? h('div', { class: 'grid' }, picks.map((w) => chartCard(w)))
            : empty('No matches yet', 'Your trainer has not published a chart for your goal and level. Browse all charts to see what is available, or change your goal on the Account screen.', h('a', { class: 'btn primary', href: '#/charts' }, 'Browse all charts'))
        )
      : null
  );
}
