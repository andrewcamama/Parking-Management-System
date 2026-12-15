import {
  apiFetch,
  clearAlert,
  escapeHtml,
  formatCurrency,
  formatDateOnly,
  formatDateTime,
  isValidPlateNumber,
  showAlert
} from '/js/api.js';

const form = document.getElementById('entry-form');
const plateInput = document.getElementById('plate-number');
const plateError = document.getElementById('plate-error');
const vehicleTypeSelect = document.getElementById('vehicle-type');
const customerSelect = document.getElementById('customer-id');
const zoneSelect = document.getElementById('zone-id');
const subHint = document.getElementById('subscription-check-hint');
const quickVehiclesDiv = document.getElementById('customer-vehicles-quick');
const ratesBody = document.getElementById('rates-body');
const ticketPanel = document.getElementById('ticket-panel');
const ticketDetails = document.getElementById('ticket-details');
const submitBtn = document.getElementById('btn-submit-entry');

let registeredVehicles = [];

function validatePlateField() {
  const value = plateInput.value.trim().toUpperCase();
  if (!value) {
    plateInput.classList.remove('input-invalid');
    plateError.hidden = true;
    return false;
  }
  if (!isValidPlateNumber(value)) {
    plateInput.classList.add('input-invalid');
    plateError.textContent = 'Enter a valid plate (3–15 alphanumeric chars, e.g. ABC-1234).';
    plateError.hidden = false;
    return false;
  }
  plateInput.classList.remove('input-invalid');
  plateError.hidden = true;
  return true;
}

async function loadMeta() {
  try {
    const res = await apiFetch('/api/entries/meta');
    const { zones, rates, customers, vehicles } = res.data;
    registeredVehicles = vehicles || [];

    zoneSelect.innerHTML =
      '<option value="">Auto-assign any available matching zone</option>' +
      zones
        .map(
          (z) =>
            `<option value="${Number(z.zone_id)}">${escapeHtml(z.zone_code)} — ${escapeHtml(z.zone_name)} (${Number(z.available_slots || 0)} available)</option>`
        )
        .join('');

    customerSelect.innerHTML =
      '<option value="">Walk-in Driver (No Customer Account)</option>' +
      customers
        .map((c) => {
          const custPlates = registeredVehicles
            .filter((v) => Number(v.customer_id) === Number(c.customer_id))
            .map((v) => v.plate_number)
            .join(', ');
          const plateInfo = custPlates ? ` · ${custPlates}` : '';
          return `<option value="${Number(c.customer_id)}">${escapeHtml(c.full_name)}${escapeHtml(plateInfo)} [${escapeHtml(c.subscription_status)}]</option>`;
        })
        .join('');

    ratesBody.innerHTML = rates
      .map(
        (r) => `
        <tr>
          <td><strong>${escapeHtml(r.vehicle_type)}</strong></td>
          <td class="text-right mono">${formatCurrency(r.base_fee)}</td>
          <td class="text-right mono">${formatCurrency(r.hourly_rate)}</td>
          <td class="text-right mono">${formatCurrency(r.daily_max_fee)}</td>
          <td class="text-right mono">${Number(r.grace_minutes)}m</td>
        </tr>
      `
      )
      .join('');
  } catch (err) {
    showAlert('error', err.message, 'alert-region', false);
  }
}

customerSelect.addEventListener('change', async () => {
  const customerId = customerSelect.value;
  quickVehiclesDiv.hidden = true;
  quickVehiclesDiv.innerHTML = '';

  if (!customerId) {
    subHint.className = 'field-hint';
    subHint.textContent = 'Walk-in driver selected — standard hourly rate applies.';
    return;
  }

  try {
    const res = await apiFetch(`/api/entries/check-customer/${encodeURIComponent(customerId)}`);
    const data = res.data;
    if (data.subscription_status === 'Active') {
      subHint.className = 'field-hint text-success';
      subHint.textContent = `Active subscription: ${data.plan_name} (${data.sub_vehicle_type}, valid until ${formatDateOnly(data.end_date)}).`;
    } else if (data.subscription_status === 'Expired') {
      subHint.className = 'field-hint text-warning';
      subHint.textContent = 'Subscription expired — standard hourly rate will apply.';
    } else {
      subHint.className = 'field-hint';
      subHint.textContent = 'No active subscription — standard hourly rate will apply.';
    }

    const vehicles = data.vehicles || [];
    if (vehicles.length > 0) {
      quickVehiclesDiv.hidden = false;
      quickVehiclesDiv.innerHTML = vehicles
        .map(
          (v) =>
            `<button type="button" class="btn btn-secondary btn-sm" data-fill-plate="${escapeHtml(v.plate_number)}" data-fill-type="${escapeHtml(v.vehicle_type)}">Use ${escapeHtml(v.plate_number)} (${escapeHtml(v.vehicle_type)})</button>`
        )
        .join('');

      quickVehiclesDiv.querySelectorAll('[data-fill-plate]').forEach((btn) => {
        btn.addEventListener('click', () => {
          plateInput.value = btn.getAttribute('data-fill-plate') || '';
          vehicleTypeSelect.value = btn.getAttribute('data-fill-type') || '';
          validatePlateField();
        });
      });

      // Auto-fill if form plate is currently blank and customer has 1 vehicle
      if (!plateInput.value.trim() && vehicles.length === 1) {
        plateInput.value = vehicles[0].plate_number;
        vehicleTypeSelect.value = vehicles[0].vehicle_type;
        validatePlateField();
      }
    }
  } catch (err) {
    subHint.className = 'field-hint text-danger';
    subHint.textContent = err.message;
  }
});

plateInput.addEventListener('input', validatePlateField);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearAlert();

  const plateNumber = plateInput.value.trim().toUpperCase();
  const vehicleType = vehicleTypeSelect.value;
  const customerId = customerSelect.value ? Number(customerSelect.value) : null;
  const zoneId = zoneSelect.value ? Number(zoneSelect.value) : null;
  const notes = document.getElementById('entry-notes').value.trim();

  if (!plateNumber || !isValidPlateNumber(plateNumber)) {
    plateInput.classList.add('input-invalid');
    plateError.textContent = 'Enter a valid plate number (e.g. ABC-1234).';
    plateError.hidden = false;
    showAlert('warning', 'Please enter a valid plate number before submitting.');
    plateInput.focus();
    return;
  }

  if (!vehicleType) {
    showAlert('warning', 'Please select a vehicle type.');
    vehicleTypeSelect.focus();
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Assigning Slot...';

  try {
    const res = await apiFetch('/api/entries', {
      method: 'POST',
      body: JSON.stringify({
        plate_number: plateNumber,
        vehicle_type: vehicleType,
        customer_id: customerId,
        zone_id: zoneId,
        notes
      })
    });

    const ticket = res.data;
    const isWarning = ticket?.subscription_status === 'Expired';
    showAlert(isWarning ? 'warning' : 'success', res.message);

    if (ticket) {
      ticketPanel.hidden = false;
      ticketDetails.innerHTML = `
        <dt>Ticket Code</dt>
        <dd class="mono">${escapeHtml(ticket.ticket_code)}</dd>
        <dt>Plate Number</dt>
        <dd class="mono">${escapeHtml(ticket.plate_number)}</dd>
        <dt>Vehicle Type</dt>
        <dd>${escapeHtml(ticket.vehicle_type)}</dd>
        <dt>Assigned Slot</dt>
        <dd class="mono">${escapeHtml(ticket.slot_code)} (${escapeHtml(ticket.zone_name)})</dd>
        <dt>Customer</dt>
        <dd>${escapeHtml(ticket.customer_name)}</dd>
        <dt>Subscription Status</dt>
        <dd>${escapeHtml(ticket.subscription_status)}</dd>
        <dt>Entry Time</dt>
        <dd class="mono">${formatDateTime(ticket.entry_time)}</dd>
      `;
    }

    form.reset();
    plateInput.classList.remove('input-invalid');
    plateError.hidden = true;
    quickVehiclesDiv.hidden = true;
    quickVehiclesDiv.innerHTML = '';
    subHint.className = 'field-hint';
    subHint.textContent = 'Select a customer to verify subscription status by today\'s date.';
    await loadMeta();
  } catch (err) {
    showAlert('error', err.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Register Entry & Assign Slot';
  }
});

form.addEventListener('reset', () => {
  plateInput.classList.remove('input-invalid');
  plateError.hidden = true;
  quickVehiclesDiv.hidden = true;
  quickVehiclesDiv.innerHTML = '';
  subHint.className = 'field-hint';
  subHint.textContent = 'Select a customer to verify subscription status by today\'s date.';
});

loadMeta();
