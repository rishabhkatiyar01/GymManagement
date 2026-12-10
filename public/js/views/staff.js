import { api } from '../api.js';
import { h, field, input, select, openForm, confirmDialog, showCredentials, toast, empty, fmtDate } from '../ui.js';

export async function view({ user }) {
  const root = h('div', { class: 'stack' });

  async function load() {
    const { staff } = await api('/staff');
    root.replaceChildren(
      h(
        'header',
        { class: 'page-head' },
        h('div', null, h('h1', null, 'Staff'), h('p', { class: 'muted' }, 'Trainers write the workout charts. Owners can manage everything. Staff accounts are only ever created here.')),
        h('button', { class: 'btn primary', onclick: add }, 'Add staff')
      ),
      h(
        'section',
        { class: 'panel' },
        staff.length
          ? h(
              'div',
              { class: 'table-wrap' },
              h(
                'table',
                null,
                h('thead', null, h('tr', null, h('th', null, 'Name'), h('th', null, 'Role'), h('th', { class: 'num' }, 'Members'), h('th', null, 'Last sign-in'), h('th', null, 'Status'), h('th', null, h('span', { class: 'sr-only' }, 'Actions')))),
                h(
                  'tbody',
                  null,
                  staff.map((s) =>
                    h(
                      'tr',
                      null,
                      h('td', null, h('strong', null, s.name), h('div', { class: 'small muted' }, s.email)),
                      h('td', null, s.role === 'admin' ? 'Owner' : 'Trainer'),
                      h('td', { class: 'num' }, s.role === 'trainer' ? s.memberCount : ''),
                      h('td', null, s.lastLoginAt ? fmtDate(s.lastLoginAt) : 'Never'),
                      h('td', null, h('span', { class: `chip ${s.status === 'active' ? 'active' : 'suspended'}` }, s.status === 'active' ? 'Active' : 'Suspended')),
                      h(
                        'td',
                        { style: 'text-align:right;white-space:nowrap' },
                        h('button', { class: 'btn small', onclick: () => reset(s) }, 'Reset password'),
                        ' ',
                        s.id !== user.id ? h('button', { class: 'btn small', onclick: () => toggle(s) }, s.status === 'active' ? 'Suspend' : 'Reactivate') : h('span', { class: 'small muted' }, 'You')
                      )
                    )
                  )
                )
              )
            )
          : empty('No staff yet')
      )
    );
  }

  function add() {
    openForm({
      title: 'Add staff',
      submitLabel: 'Create account',
      build: () =>
        h(
          'div',
          { class: 'form-grid' },
          field('Full name', input('name', { required: true, minlength: 2, maxlength: 80 })),
          field('Email', input('email', { type: 'email', required: true })),
          field('Phone', input('phone', { type: 'tel', maxlength: 20 })),
          field('Role', select('role', [['trainer', 'Trainer: writes charts, sees assigned members'], ['admin', 'Owner: full access']], 'trainer'), 'Give owner access sparingly')
        ),
      onSubmit: async (fd) => {
        const res = await api('/staff', { method: 'POST', body: { name: fd.get('name'), email: fd.get('email'), phone: fd.get('phone') || undefined, role: fd.get('role') } });
        toast('Account created');
        load();
        setTimeout(() => showCredentials({ title: 'Sign-in details', name: res.user.name, email: res.user.email, password: res.tempPassword }), 250);
      },
    });
  }

  async function reset(s) {
    if (!(await confirmDialog({ title: 'Reset password?', message: `${s.name} will be signed out everywhere and given a new temporary password.`, confirmLabel: 'Reset password' }))) return;
    try {
      const res = await api(`/staff/${s.id}/reset-password`, { method: 'POST' });
      showCredentials({ title: 'New temporary password', name: s.name, email: s.email, password: res.tempPassword });
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function toggle(s) {
    const next = s.status === 'active' ? 'suspended' : 'active';
    if (next === 'suspended' && !(await confirmDialog({ title: `Suspend ${s.name}?`, message: 'They are signed out and cannot sign in. Their charts stay as they are.', confirmLabel: 'Suspend' }))) return;
    try {
      await api(`/staff/${s.id}/status`, { method: 'PATCH', body: { status: next } });
      toast(next === 'suspended' ? 'Account suspended' : 'Account reactivated');
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  await load();
  return root;
}
