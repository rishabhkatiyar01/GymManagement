import { GYM } from './config.js';
import { api } from './api.js';
import { h, field, input, select, openForm, toast, fmtDate, inr } from './ui.js';

/** Normalize a member phone string into digits suitable for wa.me links. */
export function whatsappNumber(raw, defaultCode = GYM.countryCode || '91') {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (hasPlus) return digits;
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 && defaultCode) return `${defaultCode}${digits}`;
  return digits;
}

function buildTemplates({ member, membership }) {
  const firstName = String(member.name || 'there').trim().split(/\s+/)[0];
  const plan = membership?.planName || 'gym';
  const endStr = membership?.endDate ? fmtDate(membership.endDate) : null;
  const daysLeft = membership?.daysLeft;
  const due =
    membership && typeof membership.price === 'number' && typeof membership.paid === 'number'
      ? Math.max(0, membership.price - membership.paid)
      : 0;

  let deadlineMsg;
  if (membership?.state === 'expired') {
    deadlineMsg = `Hi ${firstName}, your ${plan} membership at ${GYM.name} ended on ${endStr}. Reply here or visit the front desk to renew and get back on the floor!`;
  } else if (membership?.state === 'frozen') {
    deadlineMsg = `Hi ${firstName}, your ${plan} membership at ${GYM.name} is currently paused (original end date: ${endStr}). Let us know when you'd like to resume!`;
  } else if (membership && endStr) {
    deadlineMsg =
      daysLeft === 0
        ? `Hi ${firstName}, reminder from ${GYM.name}: your ${plan} membership ends today (${endStr}). Visit the front desk or reply here to renew and keep your workout charts active!`
        : `Hi ${firstName}, reminder from ${GYM.name}: your ${plan} membership ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'} on ${endStr}. Visit the front desk or reply here to renew!`;
  } else {
    deadlineMsg = `Hi ${firstName}, greetings from ${GYM.name}! Let us know when you'd like to start or renew a membership plan.`;
  }

  const list = [
    ['deadline', 'Deadline reminder', deadlineMsg],
    [
      'expired',
      'Renewal / win-back',
      `Hi ${firstName}, we noticed your ${plan} membership at ${GYM.name}${endStr ? ` ended on ${endStr}` : ' has lapsed'}. Message us or stop by the front desk anytime to renew!`,
    ],
  ];
  if (due > 0) {
    list.push([
      'balance',
      'Pending balance',
      `Hi ${firstName}, friendly reminder from ${GYM.name}: your ${plan} membership${endStr ? ` (ends ${endStr})` : ''} has a pending balance of ${inr(due)}. Please clear it at the front desk on your next visit.`,
    ]);
  }
  list.push(['custom', 'Blank custom message', `Hi ${firstName}, `]);
  return list;
}

/** Open a modal where an admin can customize and send a WhatsApp deadline message. */
export function openWhatsAppComposer({ member, membership, onSent } = {}) {
  const memberId = member.id || member._id;
  const templates = buildTemplates({ member, membership });
  const byKey = Object.fromEntries(templates.map(([k, , msg]) => [k, msg]));

  const phoneInput = input('phone', {
    type: 'tel',
    value: member.phone || '',
    required: true,
    maxlength: 24,
    placeholder: 'e.g. 9876543210 or +91 98765 43210',
  });
  const phoneHint = h('span', { class: 'hint' });
  const updatePhoneHint = () => {
    const digits = whatsappNumber(phoneInput.value);
    phoneHint.textContent = digits.length >= 7 ? `Will open WhatsApp for +${digits}` : 'Enter a valid mobile number (country code defaults to +91 for 10 digits)';
  };
  phoneInput.addEventListener('input', updatePhoneHint);
  updatePhoneHint();

  const messageBox = h(
    'textarea',
    { name: 'message', rows: 5, maxlength: 2000, required: true },
    templates[0][2]
  );
  const countHint = h('span', { class: 'hint num' });
  const updateCount = () => {
    countHint.textContent = `${messageBox.value.length} / 2000 characters`;
  };
  messageBox.addEventListener('input', updateCount);
  updateCount();

  const templateSelect = select(
    'template',
    templates.map(([k, label]) => [k, label]),
    'deadline',
    {
      onchange: (e) => {
        messageBox.value = byKey[e.target.value] || '';
        updateCount();
        messageBox.focus();
      },
    }
  );

  const summaryText = membership
    ? `${member.name} · ${membership.planName} (${membership.state === 'expired' ? 'Ended' : 'Ends'} ${fmtDate(membership.endDate)})`
    : member.name;

  openForm({
    title: 'Send WhatsApp message',
    wide: true,
    submitLabel: 'Open in WhatsApp',
    build: () =>
      h(
        'div',
        { class: 'form-grid' },
        h('div', { class: 'notice full', style: 'margin-bottom:0' }, h('strong', null, summaryText)),
        field('Template', templateSelect),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'WhatsApp number'), phoneInput, phoneHint),
        h('label', { class: 'field full' }, h('span', { class: 'field-label' }, 'Message'), messageBox, countHint)
      ),
    onSubmit: async (fd) => {
      const digits = whatsappNumber(fd.get('phone'));
      if (digits.length < 7 || digits.length > 15) {
        throw new Error('Enter a valid phone number with 7 to 15 digits.');
      }
      const message = String(fd.get('message') || '').trim();
      if (!message) {
        throw new Error('Write a message before sending.');
      }

      const url = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
      window.open(url, '_blank', 'noopener,noreferrer');

      try {
        await api(`/members/${memberId}/whatsapp`, {
          method: 'POST',
          body: { phone: digits, message },
        });
      } catch (err) {
        if (err.status === 401) throw err;
      }

      toast('Opened WhatsApp');
      if (onSent) onSent();
    },
  });
}

