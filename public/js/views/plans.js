import { api } from '../api.js';
import { h, inr, planDuration, field, input, select, openForm, confirmDialog, toast, empty } from '../ui.js';

function planForm(plan = {}) {
  const unit = plan.durationUnit || 'month';
  const lengthInput = input('durationMonths', { type: 'number', min: 1, max: unit === 'day' ? 365 : 36, step: 1, value: plan.durationMonths ?? 1, required: true });
  const unitSelect = select('durationUnit', [['month', 'Months'], ['day', 'Days']], unit, {
    onchange: (e) => {
      lengthInput.max = e.target.value === 'day' ? 365 : 36;
    },
  });
  return () =>
    h(
      'div',
      { class: 'form-grid' },
      field('Plan name', input('name', { value: plan.name || '', required: true, maxlength: 60, placeholder: 'Quarterly' }), null, 'full'),
      field('Length', lengthInput),
      field('Unit', unitSelect),
      field('Price', input('price', { type: 'number', min: 0, step: 1, value: plan.price ?? '', required: true }), 'In rupees, for the whole plan', 'full'),
      field('Short description', input('description', { value: plan.description || '', maxlength: 300 }), null, 'full'),
      field('What is included', h('textarea', { name: 'features', rows: 4, placeholder: 'One item per line' }, (plan.features || []).join('\n')), 'One per line, up to 12', 'full'),
      h('label', { class: 'check full' }, h('input', { type: 'checkbox', name: 'isActive', checked: plan.isActive !== false }), 'Offer this plan (shown on the website and when adding members)')
    );
}

function planBody(fd) {
  return {
    name: fd.get('name'),
    description: fd.get('description') || '',
    durationUnit: fd.get('durationUnit') || 'month',
    durationMonths: Number(fd.get('durationMonths')),
    price: Number(fd.get('price')),
    features: String(fd.get('features') || '').split('\n').map((s) => s.trim()).filter(Boolean),
    isActive: !!fd.get('isActive'),
  };
}

export async function view() {
  const root = h('div', { class: 'stack' });

  async function load() {
    const { plans } = await api('/plans');
    root.replaceChildren(
      h(
        'header',
        { class: 'page-head' },
        h('div', null, h('h1', null, 'Plans'), h('p', { class: 'muted' }, 'The memberships you sell. Changing a price here does not change what existing members already paid.')),
        h('button', { class: 'btn primary', onclick: add }, 'Add a plan')
      ),
      h(
        'section',
        { class: 'panel' },
        plans.length
          ? h(
              'div',
              { class: 'table-wrap' },
              h(
                'table',
                null,
                h('thead', null, h('tr', null, h('th', null, 'Plan'), h('th', { class: 'num' }, 'Length'), h('th', { class: 'num' }, 'Price'), h('th', { class: 'num' }, 'Members'), h('th', null, 'Status'), h('th', null, h('span', { class: 'sr-only' }, 'Actions')))),
                h(
                  'tbody',
                  null,
                  plans.map((p) =>
                    h(
                      'tr',
                      null,
                      h('td', null, h('strong', null, p.name), p.description ? h('div', { class: 'small muted' }, p.description) : null),
                      h('td', { class: 'num' }, planDuration(p, { short: true })),
                      h('td', { class: 'num' }, inr(p.price)),
                      h('td', { class: 'num' }, p.memberCount),
                      h('td', null, h('span', { class: `chip ${p.isActive ? 'active' : 'none'}` }, p.isActive ? 'On sale' : 'Off')),
                      h('td', { style: 'text-align:right;white-space:nowrap' }, h('button', { class: 'btn small', onclick: () => edit(p) }, 'Edit'), ' ', h('button', { class: 'btn small danger', onclick: () => remove(p) }, 'Delete'))
                    )
                  )
                )
              )
            )
          : empty('No plans yet', 'Add the memberships you sell, such as monthly and annual.')
      )
    );
  }

  function add() {
    openForm({
      title: 'Add a plan',
      build: planForm(),
      submitLabel: 'Add plan',
      onSubmit: async (fd) => {
        await api('/plans', { method: 'POST', body: planBody(fd) });
        toast('Plan added');
        load();
      },
    });
  }

  function edit(p) {
    openForm({
      title: `Edit ${p.name}`,
      build: planForm(p),
      onSubmit: async (fd) => {
        await api(`/plans/${p.id}`, { method: 'PUT', body: planBody(fd) });
        toast('Plan saved');
        load();
      },
    });
  }

  async function remove(p) {
    if (!(await confirmDialog({ title: `Delete ${p.name}?`, message: 'This removes the plan for good. If members have bought it, you will be asked to turn it off instead.', confirmLabel: 'Delete plan', danger: true }))) return;
    try {
      await api(`/plans/${p.id}`, { method: 'DELETE' });
      toast('Plan deleted');
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  await load();
  return root;
}
