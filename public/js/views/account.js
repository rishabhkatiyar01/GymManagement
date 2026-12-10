import { api } from '../api.js';
import { h, field, input, select, openForm, toast, entries, GOALS, LEVELS, fmtDate } from '../ui.js';

export async function view({ user, refreshUser, navigate }) {
  const root = h('div', { class: 'stack' });
  const forced = user.mustChangePassword;

  function editProfile() {
    openForm({
      title: 'Edit my details',
      wide: true,
      build: () =>
        h(
          'div',
          { class: 'form-grid' },
          field('Phone', input('phone', { type: 'tel', value: user.phone || '', maxlength: 20 })),
          field('My goal', select('goal', entries(GOALS), user.goal), 'This decides which charts we suggest'),
          field('My level', select('level', entries(LEVELS), user.level), 'Be honest, you can change it any time'),
          h('span'),
          field('Emergency contact', input('ecName', { value: (user.emergencyContact || {}).name || '', maxlength: 80 })),
          field('Emergency phone', input('ecPhone', { type: 'tel', value: (user.emergencyContact || {}).phone || '', maxlength: 20 })),
          field('Health notes', h('textarea', { name: 'healthNotes', rows: 3, maxlength: 1000 }, user.healthNotes || ''), 'Injuries or conditions your trainer should know about', 'full')
        ),
      onSubmit: async (fd) => {
        await api('/me/profile', {
          method: 'PATCH',
          body: {
            phone: fd.get('phone') || '', goal: fd.get('goal'), level: fd.get('level'),
            emergencyContact: { name: fd.get('ecName') || '', phone: fd.get('ecPhone') || '' },
            healthNotes: fd.get('healthNotes') || '',
          },
        });
        toast('Details saved');
        await refreshUser();
        navigate('#/home');
      },
    });
  }

  const error = h('div', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, 'Change password');
  const form = h(
    'form',
    { class: 'stack', style: 'gap:16px;max-width:420px', novalidate: true },
    error,
    field('Current password', input('currentPassword', { type: 'password', required: true, autocomplete: 'current-password' }), forced ? 'Use the temporary password you were given' : null),
    field('New password', input('newPassword', { type: 'password', required: true, minlength: 10, maxlength: 72, autocomplete: 'new-password' }), 'At least 10 characters with a lowercase letter, a capital and a number'),
    field('Confirm new password', input('confirm', { type: 'password', required: true, autocomplete: 'new-password' })),
    submit
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.textContent = '';
    const fd = new FormData(form);
    if (!form.reportValidity()) return;
    if (fd.get('newPassword') !== fd.get('confirm')) {
      error.textContent = 'The two new passwords are not the same.';
      return;
    }
    submit.disabled = true;
    try {
      await api('/auth/change-password', { method: 'POST', body: { currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') } });
      toast('Password changed. Other devices were signed out.');
      form.reset();
      await refreshUser();
      navigate(user.role === 'member' ? '#/home' : '#/overview');
    } catch (err) {
      error.textContent = err.message;
    } finally {
      submit.disabled = false;
    }
  });

  root.append(
    h('header', { class: 'page-head' }, h('div', null, h('h1', null, forced ? 'Choose your own password' : 'Account'), h('p', { class: 'muted' }, forced ? 'You signed in with a temporary password. Set a new one to continue.' : `${user.name}, ${user.email}`))),
    forced ? h('div', { class: 'notice' }, 'Nothing else in the app opens until you have chosen a new password.') : null,
    h(
      'div',
      { class: 'cols' },
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'Password')), form),
      !forced && user.role === 'member'
        ? h(
            'section',
            { class: 'panel' },
            h('div', { class: 'panel-head' }, h('h2', null, 'My details'), h('button', { class: 'btn small', onclick: editProfile }, 'Edit')),
            h('dl', { class: 'facts' }, h('dt', null, 'Phone'), h('dd', null, user.phone || 'Not given'), h('dt', null, 'Goal'), h('dd', null, GOALS[user.goal]), h('dt', null, 'Level'), h('dd', null, LEVELS[user.level]), h('dt', null, 'Emergency'), h('dd', null, (user.emergencyContact || {}).name ? `${user.emergencyContact.name}, ${user.emergencyContact.phone || 'no phone'}` : 'Not given'), h('dt', null, 'Health notes'), h('dd', null, user.healthNotes || 'None'), h('dt', null, 'Member since'), h('dd', null, fmtDate(user.createdAt)))
          )
        : null
    )
  );
  return root;
}
