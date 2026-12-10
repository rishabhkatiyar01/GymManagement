import { api } from '../api.js';
import {
  h, field, input, select, openForm, confirmDialog, showCredentials, toast, empty, loading, pager, debounce, entries,
  GOALS, LEVELS, METHODS, STATE_LABEL, stateChip, initials, fmtDate, inr, planDuration,
} from '../ui.js';
import { chartCard } from './charts.js';
import { openWhatsAppComposer } from '../whatsapp.js';

const dateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

async function trainerOptions() {
  const { staff } = await api('/staff');
  return [['', 'No trainer yet'], ...staff.filter((s) => s.role === 'trainer' && s.status === 'active').map((s) => [s.id, s.name])];
}

const planOptions = (plans, blank) => [...(blank ? [['', blank]] : []), ...plans.filter((p) => p.isActive).map((p) => [p.id, `${p.name} (${planDuration(p, { short: true })}, ${inr(p.price)})`])];

// Picking a plan fills in its price as the amount, which the admin can overwrite.
function planAmountFields(plans, { blank, withStart = true } = {}) {
  const amount = input('amount', { type: 'number', min: 0, step: 1, placeholder: 'Plan price' });
  const sel = select('planId', planOptions(plans, blank), '', {
    onchange: (e) => {
      const p = plans.find((x) => x.id === e.target.value);
      amount.value = p ? p.price : '';
    },
  });
  if (!blank && plans.find((p) => p.isActive)) amount.value = plans.find((p) => p.isActive).price;
  return [
    field('Plan', sel, null, 'full'),
    withStart ? field('Starts on', input('startDate', { type: 'date' }), 'Leave blank to start today, or when the current plan ends') : null,
    field('Amount paid now', amount, 'Enter 0 if nothing was paid yet'),
    field('Paid by', select('method', entries(METHODS), 'cash')),
  ];
}

// ---------- list ----------
export async function list({ user }) {
  const isAdmin = user.role === 'admin';
  const state = { q: '', state: '', page: 1, pages: 1 };
  const results = h('div');
  const root = h('div', { class: 'stack' });

  async function load() {
    results.replaceChildren(loading());
    const params = new URLSearchParams({ page: state.page, limit: 15 });
    if (state.q) params.set('q', state.q);
    if (state.state) params.set('state', state.state);
    try {
      const data = await api(`/members?${params}`);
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
                  h('thead', null, h('tr', null, h('th', null, 'Member'), h('th', null, 'Plan'), h('th', null, 'Status'), h('th', null, 'Ends'), isAdmin ? h('th', null, 'Trainer') : null, isAdmin ? h('th', null, h('span', { class: 'sr-only' }, 'Actions')) : null)),
                  h(
                    'tbody',
                    null,
                    data.items.map((m) => {
                      const ms = m.membership;
                      return h(
                        'tr',
                        null,
                        h('td', null, h('div', { class: 'who-cell' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(m.name)), h('div', null, h('a', { class: 'row-link', href: `#/members/${m.id}` }, m.name), h('div', { class: 'small muted' }, `${m.memberCode}, ${m.email}`)))),
                        h('td', null, ms ? ms.planName : 'None'),
                        h('td', null, m.status === 'suspended' ? h('span', { class: 'chip suspended' }, 'Suspended') : stateChip(ms ? ms.state : 'none')),
                        h('td', { class: 'num', style: 'text-align:left' }, ms ? h('div', null, fmtDate(ms.endDate), h('div', { class: 'small muted' }, ms.state === 'expired' ? 'Lapsed' : ms.state === 'cancelled' ? 'Cancelled' : `${ms.daysLeft} days left`)) : 'Not set'),
                        isAdmin ? h('td', null, m.assignedTrainer ? m.assignedTrainer.name : h('span', { class: 'muted' }, 'Unassigned')) : null,
                        isAdmin ? h('td', { style: 'text-align:right;white-space:nowrap' }, h('button', { class: 'btn small wa', type: 'button', onclick: () => openWhatsAppComposer({ member: m, membership: ms }) }, 'WhatsApp')) : null
                      );
                    })
                  )
                )
              )
            )
          : state.q || state.state
          ? empty('No members match', 'Try a different name, or clear the status filter.')
          : empty('No members yet', isAdmin ? 'Add your first member to give them a login and a plan.' : 'Members assigned to you will appear here.', isAdmin ? h('button', { class: 'btn primary', onclick: add }, 'Add a member') : null),
        pager(state, (p) => {
          state.page = p;
          load();
        })
      );
    } catch (err) {
      results.replaceChildren(empty('Members did not load', err.message, h('button', { class: 'btn', onclick: load }, 'Try again')));
    }
  }

  async function add() {
    const [{ plans }, trainers] = await Promise.all([api('/plans'), trainerOptions()]);
    openForm({
      title: 'Add a member',
      wide: true,
      submitLabel: 'Create member',
      build: () =>
        h(
          'div',
          { class: 'form-grid' },
          field('Full name', input('name', { required: true, minlength: 2, maxlength: 80 })),
          field('Email', input('email', { type: 'email', required: true, autocomplete: 'off' }), 'They sign in with this'),
          field('Phone', input('phone', { type: 'tel', maxlength: 20 })),
          field('Trainer', select('assignedTrainer', trainers, '')),
          field('Goal', select('goal', entries(GOALS), 'general')),
          field('Level', select('level', entries(LEVELS), 'beginner')),
          h('h3', { class: 'full', style: 'margin-top:8px' }, 'First membership'),
          ...planAmountFields(plans, { blank: 'Decide later' })
        ),
      onSubmit: async (fd) => {
        const body = { name: fd.get('name'), email: fd.get('email'), phone: fd.get('phone') || '', goal: fd.get('goal'), level: fd.get('level') };
        if (fd.get('assignedTrainer')) body.assignedTrainer = fd.get('assignedTrainer');
        if (fd.get('planId')) {
          body.membership = { planId: fd.get('planId'), method: fd.get('method') };
          if (fd.get('startDate')) body.membership.startDate = fd.get('startDate');
          if (fd.get('amount') !== '') body.membership.amount = Number(fd.get('amount'));
        }
        const res = await api('/members', { method: 'POST', body });
        toast('Member created');
        load();
        setTimeout(() => showCredentials({ title: 'Sign-in details', name: res.member.name, email: res.member.email, password: res.tempPassword }), 250);
      },
    });
  }

  root.append(
    h(
      'header',
      { class: 'page-head' },
      h('div', null, h('h1', null, isAdmin ? 'Members' : 'My members'), h('p', { class: 'muted' }, isAdmin ? 'Everyone who trains here, with their plan and when it ends.' : 'Members assigned to you. Open one to see their plan and the charts we would suggest.')),
      isAdmin ? h('button', { class: 'btn primary', onclick: add }, 'Add a member') : null
    ),
    h(
      'div',
      { class: 'toolbar' },
      h('input', {
        type: 'search', class: 'grow', placeholder: 'Search by name, email, phone or member number', 'aria-label': 'Search members',
        oninput: debounce((e) => {
          state.q = e.target.value.trim();
          state.page = 1;
          load();
        }),
      }),
      select('state', [['', 'Any status'], ...entries(STATE_LABEL).filter(([k]) => ['active', 'expiring', 'expired', 'frozen', 'none'].includes(k))], '', {
        'aria-label': 'Filter by status',
        onchange: (e) => {
          state.state = e.target.value;
          state.page = 1;
          load();
        },
      })
    ),
    results
  );
  await load();
  return root;
}

// ---------- detail ----------
export async function detail({ user, id }) {
  const isAdmin = user.role === 'admin';
  const root = h('div', { class: 'stack' });

  async function load() {
    const data = await api(`/members/${id}`);
    const { member, membership: ms, history } = data;
    const [{ plans }] = isAdmin ? await Promise.all([api('/plans')]) : [{ plans: [] }];

    // ---- membership actions ----
    const act = (path, msg, method = 'POST', body) => async () => {
      try {
        await api(`/members/${id}${path}`, { method, body });
        toast(msg);
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    const renew = () =>
      openForm({
        title: ms ? 'Renew or change plan' : 'Start a membership',
        submitLabel: 'Start plan',
        build: () => h('div', { class: 'form-grid' }, ...planAmountFields(plans)),
        onSubmit: async (fd) => {
          const body = { planId: fd.get('planId'), method: fd.get('method') };
          if (fd.get('startDate')) body.startDate = fd.get('startDate');
          if (fd.get('amount') !== '') body.amount = Number(fd.get('amount'));
          await api(`/members/${id}/membership`, { method: 'POST', body });
          toast('Membership started');
          load();
        },
      });

    const pay = () =>
      openForm({
        title: 'Record a payment',
        submitLabel: 'Save payment',
        build: () =>
          h(
            'div',
            { class: 'form-grid' },
            field('Amount', input('amount', { type: 'number', min: 1, step: 1, required: true })),
            field('Paid by', select('method', entries(METHODS), 'cash')),
            field('Note', input('note', { maxlength: 200, placeholder: 'Balance for the quarterly plan' }), null, 'full')
          ),
        onSubmit: async (fd) => {
          await api(`/members/${id}/payments`, { method: 'POST', body: { amount: Number(fd.get('amount')), method: fd.get('method'), note: fd.get('note') || undefined } });
          toast('Payment recorded');
          load();
        },
      });

    const edit = async () => {
      const trainers = await trainerOptions();
      openForm({
        title: 'Edit member',
        wide: true,
        build: () =>
          h(
            'div',
            { class: 'form-grid' },
            field('Full name', input('name', { value: member.name, required: true, minlength: 2 })),
            field('Email', input('email', { type: 'email', value: member.email, required: true })),
            field('Phone', input('phone', { type: 'tel', value: member.phone || '' })),
            field('Date of birth', input('dob', { type: 'date', value: dateInput(member.dob) })),
            field('Goal', select('goal', entries(GOALS), member.goal)),
            field('Level', select('level', entries(LEVELS), member.level)),
            field('Trainer', select('assignedTrainer', trainers, member.assignedTrainer ? member.assignedTrainer.id || member.assignedTrainer._id : ''), null, 'full'),
            field('Emergency contact', input('ecName', { value: (member.emergencyContact || {}).name || '' })),
            field('Emergency phone', input('ecPhone', { type: 'tel', value: (member.emergencyContact || {}).phone || '' })),
            field('Health notes', h('textarea', { name: 'healthNotes', rows: 3, maxlength: 1000 }, member.healthNotes || ''), 'Injuries or conditions the trainers should know about', 'full')
          ),
        onSubmit: async (fd) => {
          await api(`/members/${id}`, {
            method: 'PATCH',
            body: {
              name: fd.get('name'), email: fd.get('email'), phone: fd.get('phone') || '', dob: fd.get('dob') || undefined,
              goal: fd.get('goal'), level: fd.get('level'), assignedTrainer: fd.get('assignedTrainer') || null,
              emergencyContact: { name: fd.get('ecName') || '', phone: fd.get('ecPhone') || '' },
              healthNotes: fd.get('healthNotes') || '',
            },
          });
          toast('Member saved');
          load();
        },
      });
    };

    const reset = async () => {
      if (!(await confirmDialog({ title: 'Reset password?', message: `${member.name} will be signed out everywhere and given a new temporary password.`, confirmLabel: 'Reset password' }))) return;
      try {
        const res = await api(`/members/${id}/reset-password`, { method: 'POST' });
        showCredentials({ title: 'New temporary password', name: member.name, email: member.email, password: res.tempPassword });
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    const suspend = async () => {
      const next = member.status === 'active' ? 'suspended' : 'active';
      if (next === 'suspended' && !(await confirmDialog({ title: 'Suspend this member?', message: 'They are signed out and cannot sign in until you reactivate them. Their plan and history are kept.', confirmLabel: 'Suspend' }))) return;
      await act('/status', next === 'suspended' ? 'Member suspended' : 'Member reactivated', 'PATCH', { status: next })();
    };

    const remove = async () => {
      if (!(await confirmDialog({ title: `Delete ${member.name}?`, message: 'This permanently removes the member, their plans and their payment history. If you only want to stop them signing in, suspend them instead.', confirmLabel: 'Delete member', danger: true }))) return;
      try {
        await api(`/members/${id}`, { method: 'DELETE' });
        toast('Member deleted');
        location.hash = '#/members';
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    // ---- membership panel ----
    const membershipPanel = h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Membership'), ms ? stateChip(ms.state) : null),
      ms
        ? h(
            'div',
            { class: 'stack', style: 'gap:18px' },
            h(
              'dl',
              { class: 'facts' },
              h('dt', null, 'Plan'), h('dd', null, ms.planName),
              h('dt', null, 'Runs'), h('dd', { class: 'num' }, `${fmtDate(ms.startDate)} to ${fmtDate(ms.endDate)}`),
              h('dt', null, 'Time left'), h('dd', { class: 'num' }, ms.state === 'expired' ? 'Lapsed' : ms.state === 'cancelled' ? 'Cancelled' : `${ms.daysLeft} days${ms.state === 'frozen' ? ' (paused)' : ''}`),
              h('dt', null, 'Paid'), h('dd', { class: 'num' }, `${inr(ms.paid)} of ${inr(ms.price)}`, ms.paid < ms.price ? h('span', { class: 'chip expiring', style: 'margin-left:10px' }, `${inr(ms.price - ms.paid)} due`) : null)
            ),
            isAdmin
              ? h(
                  'div',
                  { class: 'head-actions' },
                  h('button', { class: 'btn small primary', onclick: renew }, 'Renew or change plan'),
                  h('button', { class: 'btn small', onclick: pay }, 'Record payment'),
                  h('button', { class: 'btn small wa', type: 'button', onclick: () => openWhatsAppComposer({ member, membership: ms }) }, 'WhatsApp reminder'),
                  ms.state === 'frozen'
                    ? h('button', { class: 'btn small', onclick: act('/membership/unfreeze', 'Membership resumed') }, 'Resume')
                    : ['active', 'expiring'].includes(ms.state)
                    ? h('button', { class: 'btn small', onclick: act('/membership/freeze', 'Membership frozen') }, 'Freeze')
                    : null,
                  ms.state !== 'cancelled' ? h('button', { class: 'btn small danger', onclick: async () => (await confirmDialog({ title: 'Cancel this membership?', message: 'The member loses access to charts straight away. You can start a new plan later.', confirmLabel: 'Cancel membership', danger: true })) && act('/membership/cancel', 'Membership cancelled')() }, 'Cancel plan') : null
                )
              : null
          )
        : empty('No membership yet', isAdmin ? 'Start a plan so this member can see workout charts.' : 'This member has not bought a plan.', isAdmin ? h('button', { class: 'btn primary', onclick: renew }, 'Start a membership') : null)
    );

    const payments = history.flatMap((hm) => (hm.payments || []).map((p) => ({ ...p, planName: hm.planName }))).sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt));
    const paymentsPanel = h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Payments')),
      payments.length
        ? h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'For'), h('th', null, 'Paid by'), h('th', { class: 'num' }, 'Amount'))), h('tbody', null, payments.map((p) => h('tr', null, h('td', null, fmtDate(p.paidAt)), h('td', null, p.planName, p.note ? h('div', { class: 'small muted' }, p.note) : null), h('td', null, METHODS[p.method] || p.method), h('td', { class: 'num' }, inr(p.amount)))))))
        : h('p', { class: 'muted' }, 'No payments recorded.')
    );

    const profilePanel = h(
      'section',
      { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'Profile')),
      h(
        'dl',
        { class: 'facts' },
        h('dt', null, 'Member no.'), h('dd', null, member.memberCode),
        h('dt', null, 'Email'), h('dd', null, member.email),
        h('dt', null, 'Phone'),
        h(
          'dd',
          null,
          member.phone
            ? h('span', { style: 'display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap' }, h('a', { href: `tel:${member.phone.replace(/[^\d+]/g, '')}` }, member.phone), isAdmin ? h('button', { class: 'btn small wa', type: 'button', onclick: () => openWhatsAppComposer({ member, membership: ms }) }, 'WhatsApp') : null)
            : isAdmin
            ? h('button', { class: 'btn small wa', type: 'button', onclick: () => openWhatsAppComposer({ member, membership: ms }) }, 'Send WhatsApp')
            : 'Not given'
        ),
        h('dt', null, 'Goal'), h('dd', null, GOALS[member.goal]),
        h('dt', null, 'Level'), h('dd', null, LEVELS[member.level]),
        h('dt', null, 'Born'), h('dd', null, fmtDate(member.dob)),
        h('dt', null, 'Trainer'), h('dd', null, member.assignedTrainer ? member.assignedTrainer.name : 'Not assigned'),
        h('dt', null, 'Emergency'), h('dd', null, (member.emergencyContact || {}).name ? `${member.emergencyContact.name}, ${member.emergencyContact.phone || 'no phone'}` : 'Not given'),
        h('dt', null, 'Health notes'), h('dd', null, member.healthNotes || 'None recorded'),
        h('dt', null, 'Joined'), h('dd', null, fmtDate(member.createdAt)),
        h('dt', null, 'Last sign-in'), h('dd', null, member.lastLoginAt ? fmtDate(member.lastLoginAt) : 'Never')
      )
    );

    // Suggested charts, so trainers can see what this member would be shown.
    const suggestBox = h('div', null, loading());
    api(`/workouts/suggested?memberId=${id}`)
      .then(({ items }) => suggestBox.replaceChildren(items.length ? h('div', { class: 'grid' }, items.map((w) => chartCard(w))) : empty('Nothing to suggest yet', 'Publish charts that match this member’s goal and level, or share one with them directly.')))
      .catch((err) => suggestBox.replaceChildren(h('p', { class: 'muted' }, err.code === 'MEMBERSHIP_INACTIVE' ? 'Suggestions appear once this member has a running plan.' : err.message)));

    root.replaceChildren(
      h('a', { class: 'back', href: '#/members' }, 'Back to members'),
      h(
        'header',
        { class: 'page-head' },
        h('div', { style: 'display:flex;align-items:center;gap:16px' }, h('span', { class: 'avatar', style: 'width:56px;height:56px;font-size:1.125rem', 'aria-hidden': 'true' }, initials(member.name)), h('div', null, h('h1', null, member.name), h('p', { class: 'muted small' }, member.status === 'suspended' ? 'Suspended: cannot sign in' : member.memberCode))),
        isAdmin
          ? h(
              'div',
              { class: 'head-actions' },
              h('button', { class: 'btn small', onclick: edit }, 'Edit details'),
              h('button', { class: 'btn small', onclick: reset }, 'Reset password'),
              h('button', { class: 'btn small', onclick: suspend }, member.status === 'active' ? 'Suspend' : 'Reactivate'),
              h('button', { class: 'btn small danger', onclick: remove }, 'Delete')
            )
          : null
      ),
      h('div', { class: 'cols wide-left' }, h('div', { class: 'stack' }, membershipPanel, paymentsPanel), profilePanel),
      h('section', { class: 'stack' }, h('h2', null, `Charts we would suggest for ${member.name.split(' ')[0]}`), suggestBox)
    );
  }

  await load();
  return root;
}
