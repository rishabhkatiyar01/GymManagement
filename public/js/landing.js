import { GYM } from './config.js';
import { h, inr } from './ui.js';

document.title = GYM.short;
document.querySelectorAll('[data-gym-name]').forEach((el) => (el.textContent = GYM.name));
document.querySelectorAll('[data-gym-short]').forEach((el) => (el.textContent = GYM.short));
document.querySelector('[data-area]').textContent = GYM.area;
document.querySelector('[data-contact]').textContent = `${GYM.phone}  |  ${GYM.email}`;
document.getElementById('hours').append(
  ...GYM.hours.flatMap(([days, time]) => [h('dt', null, days), h('dd', null, time)])
);

// IWF competition plate colours: 5 white, 10 green, 15 yellow, 20 blue, 25 red.
const PLATE_COLOURS = [
  { bg: '#f1f1ec', fg: '#1a1d1f', ring: '#bfc3ba' },
  { bg: '#2c6e49', fg: '#f6f6f2', ring: '#1f5237' },
  { bg: '#ebc81d', fg: '#1a1d1f', ring: '#b99a0d' },
  { bg: '#2f5d8a', fg: '#f6f6f2', ring: '#234666' },
  { bg: '#b23a2a', fg: '#f6f6f2', ring: '#862b1f' },
];

const bar = document.getElementById('plates');
const detail = document.getElementById('plan-detail');

function months(n) {
  return n === 12 ? 'a year' : n === 1 ? 'a month' : `${n} months`;
}

function showPlan(plan, kg) {
  const perMonth = Math.round(plan.price / plan.durationMonths);
  detail.replaceChildren(
    h(
      'div',
      { class: 'plan-card' },
      h('div', null, h('h3', null, plan.name), plan.description ? h('p', { class: 'muted' }, plan.description) : null),
      h('p', { class: 'price' }, h('span', { class: 'num' }, inr(plan.price)), h('span', { class: 'muted small' }, ` for ${months(plan.durationMonths)}`)),
      plan.durationMonths > 1 ? h('p', { class: 'small muted num' }, `Works out to ${inr(perMonth)} a month`) : null,
      plan.features.length ? h('ul', { class: 'ticks' }, plan.features.map((f) => h('li', null, f))) : null,
      h('p', { class: 'small' }, `Join at the front desk or call ${GYM.phone}.`)
    )
  );
}

async function init() {
  let plans = [];
  try {
    const res = await fetch('/api/public/plans');
    plans = (await res.json()).plans || [];
  } catch {
    /* handled below */
  }
  bar.replaceChildren();
  if (!plans.length) {
    bar.append(h('p', { class: 'muted' }, 'Plans are being updated. Call the front desk for current prices.'));
    return;
  }

  const n = plans.length;
  const buttons = plans.map((plan, i) => {
    const kg = 5 * (i + 1);
    const colour = PLATE_COLOURS[i % PLATE_COLOURS.length];
    const size = n === 1 ? 56 : Math.round(42 + (20 * i) / (n - 1)); // smallest to largest plate icon
    const perMonth = Math.round(plan.price / Math.max(1, plan.durationMonths));
    const btn = h(
      'button',
      {
        class: 'plate',
        type: 'button',
        'aria-pressed': 'false',
        'aria-label': `${plan.name}, ${inr(plan.price)}`,
        style: `--size:${size}px;--bg:${colour.bg};--fg:${colour.fg};--ring:${colour.ring}`,
        onclick: () => select(i),
      },
      h(
        'span',
        { class: 'plate-top' },
        h(
          'span',
          { class: 'plate-disc', 'aria-hidden': 'true' },
          h('span', { class: 'plate-hole' })
        ),
        h('span', { class: 'plate-kg num', 'aria-hidden': 'true' }, `${kg} kg`)
      ),
      h(
        'span',
        { class: 'plate-duration' },
        h('span', { class: 'plate-months num' }, String(plan.durationMonths)),
        h('span', { class: 'plate-unit' }, plan.durationMonths === 1 ? 'month' : 'months')
      ),
      h(
        'span',
        { class: 'plate-meta' },
        h('span', { class: 'plate-name' }, plan.name),
        h('span', { class: 'plate-price num' }, `${inr(perMonth)}/mo`)
      )
    );
    return btn;
  });

  function select(i) {
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
    showPlan(plans[i], 5 * (i + 1));
  }

  bar.append(...buttons);
  // Open on the plan most people pick: the middle one.
  select(Math.min(1, n - 1));
}

init();
