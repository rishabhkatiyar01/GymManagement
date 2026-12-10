import { api, openFile } from '../api.js';
import {
  h, field, input, select, openDialog, openForm, confirmDialog, toast, empty, loading, pager, debounce, entries, GOALS, LEVELS, fmtDate,
} from '../ui.js';

const MAX_BYTES = 8 * 1024 * 1024;
const fileUrl = (w, download) => `/api/workouts/${w.id}/file${download ? '?download=1' : ''}`;

// ---------- one chart, shown in a dialog ----------
export function openChart(w) {
  const isImage = w.file && w.file.mime && w.file.mime.startsWith('image/');
  const body = h(
    'div',
    { class: 'stack', style: 'gap:16px' },
    h('div', { class: 'spec' }, h('span', null, GOALS[w.goal]), h('span', null, LEVELS[w.level]), w.daysPerWeek ? h('span', null, `${w.daysPerWeek} days a week`) : null, w.durationWeeks ? h('span', null, `${w.durationWeeks} weeks`) : null),
    w.uploadedBy && w.uploadedBy.name ? h('p', { class: 'small muted' }, `Written by ${w.uploadedBy.name}, updated ${fmtDate(w.updatedAt)}`) : null,
    w.description ? h('div', { class: 'routine' }, w.description) : null,
    w.hasFile && isImage ? h('img', { class: 'preview-img', src: fileUrl(w), alt: `Chart image for ${w.title}` }) : null,
    w.hasFile && !isImage
      ? h(
          'div',
          null,
          h('p', { class: 'small muted', style: 'margin-bottom:10px' }, `${w.file.originalName} (${Math.max(1, Math.round(w.file.size / 1024))} KB, PDF)`),
          h('button', { class: 'btn primary', onclick: () => openFile(fileUrl(w)) }, 'Open PDF in a new tab')
        )
      : null
  );
  const actions = [];
  if (w.hasFile) actions.push(h('button', { class: 'btn', onclick: () => openFile(fileUrl(w, true)) }, 'Download'));
  actions.push(h('button', { class: 'btn primary', onclick: (e) => e.target.closest('dialog').close() }, 'Close'));
  openDialog({ title: w.title, body, actions, wide: true });
}

// ---------- chart card (also used on the member home screen) ----------
export function chartCard(w, { staff = false, onEdit, onToggle, onDelete } = {}) {
  const foot = h('div', { class: 'foot' }, h('button', { class: 'btn small primary', onclick: () => openChart(w) }, 'Open chart'));
  if (staff) {
    foot.append(
      h('button', { class: 'btn small', onclick: () => onEdit(w) }, 'Edit'),
      h('button', { class: 'btn small', onclick: () => onToggle(w) }, w.isPublished ? 'Hide' : 'Publish'),
      h('button', { class: 'btn small danger', onclick: () => onDelete(w) }, 'Delete')
    );
  }
  const shared = staff && ((w.assignedTo || []).length || (w.allowedPlans || []).length);
  return h(
    'article',
    { class: `chart${w.personal || (staff && (w.assignedTo || []).length) ? ' personal' : ''}` },
    h('div', { style: 'display:flex;justify-content:space-between;gap:10px;align-items:flex-start' }, h('h3', null, w.title), staff ? h('span', { class: `chip ${w.isPublished ? 'published' : 'draft'}` }, w.isPublished ? 'Live' : 'Draft') : null),
    h('div', { class: 'spec' }, h('span', null, GOALS[w.goal]), h('span', null, LEVELS[w.level]), w.daysPerWeek ? h('span', null, `${w.daysPerWeek} days a week`) : null, w.durationWeeks ? h('span', null, `${w.durationWeeks} weeks`) : null),
    w.reasons && w.reasons.length ? h('ul', { class: 'why' }, w.reasons.map((r) => h('li', null, r))) : null,
    w.tags && w.tags.length ? h('div', { class: 'tags' }, w.tags.map((t) => h('span', { class: 'tag' }, t))) : null,
    shared ? h('p', { class: 'small muted' }, (w.assignedTo || []).length ? `Shared with ${w.assignedTo.length} member${w.assignedTo.length === 1 ? '' : 's'} only` : `Limited to ${w.allowedPlans.length} plan${w.allowedPlans.length === 1 ? '' : 's'}`) : null,
    w.hasFile ? h('p', { class: 'small muted' }, `Includes ${w.file.mime === 'application/pdf' ? 'a PDF' : 'an image'}`) : null,
    foot
  );
}

// ---------- create / edit ----------
async function editor(user, existing, onSaved) {
  const [{ plans }, memberData] = await Promise.all([api('/plans'), api('/members?limit=100')]);
  const members = memberData.items;
  const w = existing || {};
  const selectedPlans = new Set((w.allowedPlans || []).map(String));
  const selectedMembers = new Set((w.assignedTo || []).map(String));

  const memberBoxes = members.map((m) =>
    h('label', { class: 'check', dataset: { name: m.name.toLowerCase() } }, h('input', { type: 'checkbox', name: 'member', value: m.id, checked: selectedMembers.has(String(m.id)) }), `${m.name} (${m.memberCode})`)
  );
  const filter = h('input', {
    type: 'search', placeholder: 'Find a member', 'aria-label': 'Find a member',
    oninput: (e) => memberBoxes.forEach((b) => (b.style.display = b.dataset.name.includes(e.target.value.toLowerCase()) ? '' : 'none')),
  });

  openForm({
    title: existing ? 'Edit chart' : 'New workout chart',
    wide: true,
    submitLabel: existing ? 'Save chart' : 'Add chart',
    build: () =>
      h(
        'div',
        { class: 'form-grid' },
        field('Title', input('title', { value: w.title || '', required: true, minlength: 3, maxlength: 120, placeholder: 'Push, pull, legs for 8 weeks' }), null, 'full'),
        field('Goal', select('goal', entries(GOALS), w.goal || 'general')),
        field('Level', select('level', entries(LEVELS), w.level || 'beginner')),
        field('Days a week', input('daysPerWeek', { type: 'number', min: 1, max: 7, value: w.daysPerWeek ?? '' })),
        field('Length in weeks', input('durationWeeks', { type: 'number', min: 1, max: 52, value: w.durationWeeks ?? '' })),
        field('Tags', input('tags', { value: (w.tags || []).join(', '), placeholder: 'hypertrophy, mobility' }), 'Separate with commas', 'full'),
        field('Routine', h('textarea', { name: 'description', rows: 7, maxlength: 8000, placeholder: 'Write the sessions out here, or upload a file below. You can do both.' }, w.description || ''), 'Shown as written, line breaks kept', 'full'),
        field('Chart file', h('input', { type: 'file', name: 'file', accept: 'application/pdf,image/png,image/jpeg,image/webp' }), w.hasFile ? `Current file: ${w.file.originalName}. Choosing a new one replaces it.` : 'PDF, PNG, JPG or WebP, up to 8 MB', 'full'),
        w.hasFile ? h('label', { class: 'check full' }, h('input', { type: 'checkbox', name: 'removeFile' }), 'Remove the current file') : null,
        h(
          'fieldset',
          { class: 'full', style: 'border:1.5px solid #8d938a;border-radius:4px;padding:14px;margin:0' },
          h('legend', { class: 'field-label' }, 'Who can see it'),
          h('p', { class: 'hint', style: 'margin-bottom:10px' }, 'Leave both lists empty to show it to every member with a running plan. Choosing members makes it a private chart for them alone.'),
          plans.length ? h('div', { class: 'picker', style: 'margin-bottom:12px' }, h('strong', { class: 'small' }, 'Only these plans'), plans.map((p) => h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'plan', value: p.id, checked: selectedPlans.has(String(p.id)) }), p.name))) : null,
          h('div', { class: 'picker' }, h('strong', { class: 'small' }, user.role === 'trainer' ? 'Only these of your members' : 'Only these members'), filter, memberBoxes.length ? memberBoxes : h('span', { class: 'hint' }, 'No members to choose from yet.'))
        ),
        h('label', { class: 'check full' }, h('input', { type: 'checkbox', name: 'isPublished', checked: !!w.isPublished }), 'Publish now (members can see it straight away). Leave off to keep it as a draft.')
      ),
    onSubmit: async (fd) => {
      const file = fd.get('file');
      if (file && file.size > MAX_BYTES) throw new Error('That file is over 8 MB. Compress it or split it into two charts.');
      const out = new FormData();
      for (const k of ['title', 'goal', 'level', 'daysPerWeek', 'durationWeeks', 'tags', 'description']) out.append(k, fd.get(k) || '');
      out.append('isPublished', fd.get('isPublished') ? 'true' : 'false');
      out.append('allowedPlans', JSON.stringify(fd.getAll('plan')));
      out.append('assignedTo', JSON.stringify(fd.getAll('member')));
      if (file && file.size) out.append('file', file);
      if (fd.get('removeFile')) out.append('removeFile', 'true');
      await api(existing ? `/workouts/${existing.id}` : '/workouts', { method: existing ? 'PUT' : 'POST', form: out });
      toast(existing ? 'Chart saved' : 'Chart added');
      onSaved();
    },
  });
}

// ---------- library ----------
export async function library({ user }) {
  const isStaff = user.role !== 'member';
  const state = { q: '', goal: '', level: '', page: 1, pages: 1 };
  const results = h('div');
  const root = h('div', { class: 'stack' });

  async function load() {
    results.replaceChildren(loading());
    const params = new URLSearchParams({ page: state.page, limit: 12 });
    for (const k of ['q', 'goal', 'level']) if (state[k]) params.set(k, state[k]);
    try {
      const data = await api(`/workouts?${params}`);
      state.pages = data.pages;
      const cards = data.items.map((w) => chartCard(w, { staff: isStaff, onEdit: (c) => editor(user, c, load), onToggle: toggle, onDelete: remove }));
      results.replaceChildren(
        cards.length
          ? h('div', { class: 'grid' }, cards)
          : state.q || state.goal || state.level
          ? empty('Nothing matches those filters', 'Try a different goal or level.')
          : isStaff
          ? empty('No charts yet', 'Add a chart and publish it so members can see it.', h('button', { class: 'btn primary', onclick: () => editor(user, null, load) }, 'New workout chart'))
          : empty('No charts available yet', 'Your trainer has not published a chart for your plan yet. Check back soon.'),
        pager(state, (p) => {
          state.page = p;
          load();
        })
      );
    } catch (err) {
      results.replaceChildren(
        err.code === 'MEMBERSHIP_INACTIVE'
          ? h('div', { class: 'notice bad' }, err.message)
          : empty('Charts did not load', err.message, h('button', { class: 'btn', onclick: load }, 'Try again'))
      );
    }
  }

  async function toggle(w) {
    try {
      await api(`/workouts/${w.id}/publish`, { method: 'PATCH', body: { isPublished: !w.isPublished } });
      toast(w.isPublished ? 'Chart hidden from members' : 'Chart published');
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function remove(w) {
    if (!(await confirmDialog({ title: `Delete "${w.title}"?`, message: 'The chart and its file are removed for everyone. This cannot be undone.', confirmLabel: 'Delete chart', danger: true }))) return;
    try {
      await api(`/workouts/${w.id}`, { method: 'DELETE' });
      toast('Chart deleted');
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  const search = h('input', {
    type: 'search', class: 'grow', placeholder: 'Search by title or tag', 'aria-label': 'Search charts',
    oninput: debounce((e) => {
      state.q = e.target.value.trim();
      state.page = 1;
      load();
    }),
  });
  const onFilter = (key) => (e) => {
    state[key] = e.target.value;
    state.page = 1;
    load();
  };

  root.append(
    h(
      'header',
      { class: 'page-head' },
      h('div', null, h('h1', null, isStaff ? (user.role === 'admin' ? 'Workout charts' : 'My charts') : 'All charts'), h('p', { class: 'muted' }, isStaff ? 'Upload a chart, choose who can see it, and publish it when it is ready.' : 'Every chart open to your plan. Your picks on the My plan screen are the best place to start.')),
      isStaff ? h('button', { class: 'btn primary', onclick: () => editor(user, null, load) }, 'New workout chart') : null
    ),
    h(
      'div',
      { class: 'toolbar' },
      search,
      select('goal', [['', 'Any goal'], ...entries(GOALS)], '', { 'aria-label': 'Filter by goal', onchange: onFilter('goal') }),
      select('level', [['', 'Any level'], ...entries(LEVELS)], '', { 'aria-label': 'Filter by level', onchange: onFilter('level') })
    ),
    results
  );
  await load();
  return root;
}
