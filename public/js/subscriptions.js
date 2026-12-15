import {
  apiFetch,
  clearAlert,
  confirmAction,
  escapeHtml,
  formatCurrency,
  formatDateOnly,
  showAlert,
  statusIconHtml
} from '/js/api.js';

const subsBody = document.getElementById('subscriptions-body');
const filterButtons = Array.from(document.querySelectorAll('.seg-btn[data-sub-filter]'));
const form = document.getElementById('subscription-form');
const customerSelect = document.getElementById('sub-customer');
const planInput = document.getElementById('sub-plan');
const vtypeSelect = document.getElementById('sub-vtype');
const startInput = document.getElementById('sub-start');
const endInput = document.getElementById('sub-end');
const feeInput = document.getElementById('sub-fee');
const notesInput = document.getElementById('sub-notes');
const registerBtn = document.getElementById('btn-register-sub');

let allSubscriptions = [];
let statusFilter = '';

function toIsoDate(date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function setDefaultDates(days = 30) {
  const start = startInput.value ? new Date(startInput.value) : new Date();
  if (!startInput.value) {
    startInput.value = toIsoDate(start);
  }
  const end = new Date(start);
  end.setDate(end.getDate() + days);
  endInput.value = toIsoDate(end);
  validateDates();
}

function validateDates() {
  if (startInput.value && endInput.value && endInput.value < startInput.value) {
    endInput.classList.add('input-invalid');
    registerBtn.disabled = true;
    return false;
  }
  endInput.classList.remove('input-invalid');
  registerBtn.disabled = false;
  return true;
}

function renderSubscriptions() {
  const filtered = statusFilter
    ? allSubscriptions.filter((s) => s.plan_status === statusFilter)
    : allSubscriptions;

  if (filtered.length === 0) {
    subsBody.innerHTML =
      '<tr><td colspan="6" class="empty-state">No subscriptions match this filter.</td></tr>';
    return;
  }

  subsBody.innerHTML = filtered
    .map((s) => {
      const cls =
        s.plan_status === 'Active'
          ? 'status-active'
          : s.plan_status === 'Expired'
            ? 'status-expired'
            : 'status-invalid';

      const canCancel = Number(s.is_cancelled) === 0 && s.plan_status !== 'Expired';

      return `
        <tr>
          <td>
            <strong>${escapeHtml(s.customer_name)}</strong>
            <div class="mono" style="font-size:0.78rem; color:var(--text-muted);">${escapeHtml(s.phone)}</div>
          </td>
          <td>
            <div>${escapeHtml(s.plan_name)}</div>
            <div style="font-size:0.78rem; color:var(--text-muted);">${escapeHtml(s.vehicle_type)}</div>
          </td>
          <td class="mono" style="font-size:0.82rem;">
            ${formatDateOnly(s.start_date)}<br>to ${formatDateOnly(s.end_date)}
          </td>
          <td class="text-right mono">${formatCurrency(s.monthly_fee)}</td>
          <td><span class="status-with-icon ${cls}">${statusIconHtml(s.plan_status)}${escapeHtml(s.plan_status)}</span></td>
          <td class="text-right">
            ${
              canCancel
                ? `<button type="button" class="btn btn-danger btn-sm" data-cancel-sub="${Number(s.subscription_id)}" data-cancel-name="${escapeHtml(s.customer_name)}">Cancel</button>`
                : '<span style="font-size:0.8rem; color:var(--text-muted);">—</span>'
            }
          </td>
        </tr>
      `;
    })
    .join('');

  subsBody.querySelectorAll('[data-cancel-sub]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-cancel-sub');
      const name = btn.getAttribute('data-cancel-name');
      await cancelSubscription(id, name);
    });
  });
}

async function loadSubscriptions() {
  try {
    const res = await apiFetch('/api/subscriptions');
    const { subscriptions, customers } = res.data;
    allSubscriptions = subscriptions;

    customerSelect.innerHTML =
      '<option value="">Select customer...</option>' +
      customers
        .map(
          (c) =>
            `<option value="${Number(c.customer_id)}">${escapeHtml(c.full_name)} · ${escapeHtml(c.phone)} [${escapeHtml(c.current_status)}]</option>`
        )
        .join('');

    renderSubscriptions();
  } catch (err) {
    showAlert('error', err.message, 'alert-region', false);
  }
}

async function cancelSubscription(subId, customerName) {
  const confirmed = await confirmAction({
    title: `Cancel Subscription for ${customerName}?`,
    message: 'Cancelling sets the plan status to Invalid immediately. Future entries will be billed at standard hourly rates.',
    confirmText: 'Cancel Subscription',
    danger: true
  });
  if (!confirmed) return;

  try {
    clearAlert();
    const res = await apiFetch(`/api/subscriptions/${encodeURIComponent(subId)}/cancel`, {
      method: 'PATCH'
    });
    showAlert('warning', res.message);
    await loadSubscriptions();
  } catch (err) {
    showAlert('error', err.message);
  }
}

startInput.addEventListener('change', validateDates);
endInput.addEventListener('change', validateDates);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearAlert();

  if (!validateDates()) {
    showAlert('warning', 'End date must be on or after start date.');
    return;
  }

  const payload = {
    customer_id: Number(customerSelect.value),
    plan_name: planInput.value.trim(),
    vehicle_type: vtypeSelect.value,
    start_date: startInput.value,
    end_date: endInput.value,
    monthly_fee: Number(feeInput.value),
    notes: notesInput.value.trim()
  };

  if (!payload.customer_id || !payload.plan_name || !payload.start_date || !payload.end_date) {
    showAlert('warning', 'Please fill in all required subscription fields.');
    return;
  }

  registerBtn.disabled = true;
  registerBtn.textContent = 'Registering...';

  try {
    const res = await apiFetch('/api/subscriptions', {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    showAlert('success', res.message);
    notesInput.value = '';
    await loadSubscriptions();
  } catch (err) {
    showAlert('error', err.message);
  } finally {
    registerBtn.disabled = false;
    registerBtn.textContent = 'Register Subscription';
  }
});

filterButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    filterButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    statusFilter = btn.getAttribute('data-sub-filter') || '';
    renderSubscriptions();
  });
});

document.querySelectorAll('[data-preset-days]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const days = Number(btn.getAttribute('data-preset-days') || 30);
    setDefaultDates(days);
  });
});

setDefaultDates(30);
loadSubscriptions();
