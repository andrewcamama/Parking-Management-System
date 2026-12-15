import {
  apiFetch,
  clearAlert,
  confirmAction,
  escapeHtml,
  formatCurrency,
  formatDateTime,
  formatDuration,
  isValidPlateNumber,
  showAlert,
  statusIconHtml
} from '/js/api.js';

const searchForm = document.getElementById('exit-search-form');
const plateInput = document.getElementById('search-plate');
const previewSection = document.getElementById('exit-preview-section');
const previewDetails = document.getElementById('exit-preview-details');
const processForm = document.getElementById('exit-process-form');
const paymentMethodSelect = document.getElementById('payment-method');
const amountPaidInput = document.getElementById('amount-paid');
const paymentFeedback = document.getElementById('payment-feedback');
const confirmExitBtn = document.getElementById('btn-confirm-exit');
const receiptPanel = document.getElementById('receipt-panel');
const receiptDetails = document.getElementById('receipt-details');
const activeExitList = document.getElementById('active-exit-list');
const refreshActiveBtn = document.getElementById('btn-refresh-active');

let currentPreview = null;

function validatePaymentAmount() {
  if (!currentPreview) return false;
  const due = Number(currentPreview.amount_due || 0);

  if (currentPreview.subscription_applied && due === 0) {
    paymentFeedback.className = 'field-hint text-success';
    paymentFeedback.textContent = 'Waived via active subscription.';
    amountPaidInput.classList.remove('input-invalid');
    confirmExitBtn.disabled = false;
    return true;
  }

  const paid = Number(amountPaidInput.value);
  if (Number.isNaN(paid) || paid < due) {
    amountPaidInput.classList.add('input-invalid');
    paymentFeedback.className = 'field-error';
    paymentFeedback.textContent = `Insufficient payment: must be at least ${formatCurrency(due)}.`;
    confirmExitBtn.disabled = true;
    return false;
  }

  const change = Math.max(0, paid - due);
  amountPaidInput.classList.remove('input-invalid');
  paymentFeedback.className = 'field-hint text-success';
  paymentFeedback.textContent = `Change due: ${formatCurrency(change)}`;
  confirmExitBtn.disabled = false;
  return true;
}

async function loadActiveVehicles() {
  refreshActiveBtn.disabled = true;
  refreshActiveBtn.textContent = 'Refreshing...';

  try {
    const res = await apiFetch('/api/exits/active');
    const rows = res.data;

    if (rows.length === 0) {
      activeExitList.innerHTML =
        '<tr><td colspan="5" class="empty-state">No active parked vehicles right now.</td></tr>';
      return;
    }

    activeExitList.innerHTML = rows
      .map(
        (r) => `
        <tr>
          <td class="mono"><strong>${escapeHtml(r.plate_number)}</strong><br><span style="font-size:0.78rem; color:var(--text-muted);">${escapeHtml(r.vehicle_type)}</span></td>
          <td class="mono">${escapeHtml(r.slot_code || '—')}</td>
          <td class="text-right mono">${formatDuration(r.duration_minutes)}</td>
          <td class="text-right mono">${formatCurrency(r.amount_due)}</td>
          <td class="text-right">
            <button type="button" class="btn btn-secondary btn-sm" data-pick-plate="${escapeHtml(r.plate_number)}">Select</button>
          </td>
        </tr>
      `
      )
      .join('');

    activeExitList.querySelectorAll('[data-pick-plate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const plate = btn.getAttribute('data-pick-plate');
        plateInput.value = plate;
        lookupPlate(plate);
      });
    });
  } catch (err) {
    showAlert('error', err.message, 'alert-region', false);
  } finally {
    refreshActiveBtn.disabled = false;
    refreshActiveBtn.textContent = 'Refresh';
  }
}

async function lookupPlate(plateRaw) {
  const plate = (plateRaw || '').trim().toUpperCase();
  if (!plate || !isValidPlateNumber(plate)) {
    plateInput.classList.add('input-invalid');
    showAlert('warning', 'Please enter a valid plate number (e.g. XYZ-9876).');
    plateInput.focus();
    return;
  }

  plateInput.classList.remove('input-invalid');
  clearAlert();
  receiptPanel.hidden = true;

  try {
    const res = await apiFetch(`/api/exits/preview?plate=${encodeURIComponent(plate)}`);
    const d = res.data;
    currentPreview = d;
    previewSection.hidden = false;

    const passLabel = d.subscription_applied
      ? `<span class="status-with-icon status-active">${statusIconHtml('Active')}Active Subscription (Fee Waived)</span>`
      : d.subscription_status === 'Expired'
        ? `<span class="status-with-icon status-expired">${statusIconHtml('Expired')}Expired Subscription (Standard Rate)</span>`
        : `<span class="status-label status-neutral">${escapeHtml(d.subscription_status)}</span>`;

    previewDetails.innerHTML = `
      <dt>Ticket Code</dt>
      <dd class="mono">${escapeHtml(d.ticket_code)}</dd>
      <dt>Plate &amp; Vehicle</dt>
      <dd><span class="mono">${escapeHtml(d.plate_number)}</span> · ${escapeHtml(d.vehicle_type)}</dd>
      <dt>Customer</dt>
      <dd>${escapeHtml(d.customer_name)}</dd>
      <dt>Pass Coverage</dt>
      <dd>${passLabel}</dd>
      <dt>Assigned Slot</dt>
      <dd class="mono">${escapeHtml(d.slot_code || '—')} (${escapeHtml(d.zone_name || '')})</dd>
      <dt>Entry Time</dt>
      <dd class="mono">${formatDateTime(d.entry_time)}</dd>
      <dt>Current Time</dt>
      <dd class="mono">${formatDateTime(d.preview_exit_time)}</dd>
      <dt>Total Duration</dt>
      <dd class="mono">${formatDuration(d.duration_minutes)} (${Number(d.duration_minutes)} mins)</dd>
      <div class="kv-divider"></div>
      <dt>Amount Due</dt>
      <dd class="amount-highlight">${formatCurrency(d.amount_due)}</dd>
    `;

    const dueNum = Number(d.amount_due || 0);
    amountPaidInput.value = dueNum.toFixed(2);
    if (d.subscription_applied && dueNum === 0) {
      paymentMethodSelect.disabled = true;
      amountPaidInput.disabled = true;
    } else {
      paymentMethodSelect.disabled = false;
      amountPaidInput.disabled = false;
    }
    validatePaymentAmount();
  } catch (err) {
    previewSection.hidden = true;
    currentPreview = null;
    showAlert('error', err.message);
  }
}

amountPaidInput.addEventListener('input', validatePaymentAmount);

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  lookupPlate(plateInput.value);
});

processForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentPreview) {
    showAlert('warning', 'Lookup an active plate number first.');
    return;
  }

  if (!validatePaymentAmount()) {
    showAlert('warning', 'Amount tendered must cover the amount due.');
    return;
  }

  const method = paymentMethodSelect.disabled ? 'Subscription' : paymentMethodSelect.value;
  const paidNum = amountPaidInput.disabled ? 0 : Number(amountPaidInput.value);

  const confirmed = await confirmAction({
    title: `Confirm Exit for ${currentPreview.plate_number}?`,
    message: `Duration: ${formatDuration(currentPreview.duration_minutes)} | Amount Due: ${formatCurrency(currentPreview.amount_due)} | Payment: ${method} (${formatCurrency(paidNum)}). Slot ${currentPreview.slot_code || ''} will be released to Available.`,
    confirmText: 'Confirm Exit & Release Slot'
  });

  if (!confirmed) return;

  clearAlert();
  confirmExitBtn.disabled = true;
  confirmExitBtn.textContent = 'Processing Exit...';

  try {
    const payload = {
      plate_number: currentPreview.plate_number,
      payment_method: method,
      amount_paid: paidNum
    };

    const res = await apiFetch('/api/exits/process', {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    const r = res.data;
    showAlert('success', res.message);
    previewSection.hidden = true;
    currentPreview = null;
    plateInput.value = '';

    if (r) {
      receiptPanel.hidden = false;
      receiptDetails.innerHTML = `
        <dt>Ticket Code</dt>
        <dd class="mono">${escapeHtml(r.ticket_code)}</dd>
        <dt>Plate Number</dt>
        <dd class="mono">${escapeHtml(r.plate_number)} (${escapeHtml(r.vehicle_type)})</dd>
        <dt>Released Slot</dt>
        <dd class="mono">${escapeHtml(r.slot_code || '—')}</dd>
        <dt>Entry Time</dt>
        <dd class="mono">${formatDateTime(r.entry_time)}</dd>
        <dt>Exit Time</dt>
        <dd class="mono">${formatDateTime(r.exit_time)}</dd>
        <dt>Duration</dt>
        <dd class="mono">${formatDuration(r.duration_minutes)}</dd>
        <div class="kv-divider"></div>
        <dt>Amount Due</dt>
        <dd class="mono">${formatCurrency(r.amount_due)}</dd>
        <dt>Amount Paid (${escapeHtml(r.payment_method)})</dt>
        <dd class="mono">${formatCurrency(r.amount_paid)}</dd>
        <dt>Change</dt>
        <dd class="mono">${formatCurrency(r.change_amount)}</dd>
      `;
    }

    await loadActiveVehicles();
  } catch (err) {
    showAlert('error', err.message);
  } finally {
    confirmExitBtn.disabled = false;
    confirmExitBtn.textContent = 'Confirm Exit & Release Slot';
  }
});

refreshActiveBtn.addEventListener('click', loadActiveVehicles);

const initialPlate = new URLSearchParams(window.location.search).get('plate');
if (initialPlate) {
  plateInput.value = initialPlate.toUpperCase();
  lookupPlate(initialPlate);
}

loadActiveVehicles();
