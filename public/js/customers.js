import {
  apiFetch,
  clearAlert,
  confirmAction,
  escapeHtml,
  isValidPlateNumber,
  showAlert,
  statusIconHtml
} from '/js/api.js';

const customersBody = document.getElementById('customers-body');
const searchInput = document.getElementById('customer-search');
const form = document.getElementById('customer-form');
const formTitle = document.getElementById('customer-form-title');
const editIdInput = document.getElementById('edit-customer-id');
const nameInput = document.getElementById('cust-name');
const phoneInput = document.getElementById('cust-phone');
const emailInput = document.getElementById('cust-email');
const addressInput = document.getElementById('cust-address');
const plateInput = document.getElementById('cust-plate');
const vtypeSelect = document.getElementById('cust-vtype');
const vehicleFieldsWrap = document.getElementById('initial-vehicle-fields');
const cancelEditBtn = document.getElementById('btn-cancel-edit');
const saveBtn = document.getElementById('btn-save-customer');

let customerCache = [];

function statusClass(status) {
  if (status === 'Active') return 'status-active';
  if (status === 'Expired') return 'status-expired';
  return 'status-neutral';
}

async function loadCustomers(query = '') {
  try {
    const q = query ? `?q=${encodeURIComponent(query)}` : '';
    const res = await apiFetch(`/api/customers${q}`);
    customerCache = res.data;

    if (customerCache.length === 0) {
      customersBody.innerHTML =
        '<tr><td colspan="5" class="empty-state">No customers found.</td></tr>';
      return;
    }

    customersBody.innerHTML = customerCache
      .map(
        (c) => `
        <tr>
          <td>
            <strong>${escapeHtml(c.full_name)}</strong>
            <div style="font-size:0.78rem; color:var(--text-muted);">${escapeHtml(c.address || 'No address')}</div>
          </td>
          <td>
            <div class="mono" style="font-size:0.84rem;">${escapeHtml(c.phone)}</div>
            <div style="font-size:0.78rem; color:var(--text-muted);">${escapeHtml(c.email || '—')}</div>
          </td>
          <td style="font-size:0.83rem;">${escapeHtml(c.vehicles_summary || 'None')}</td>
          <td>
            <span class="status-with-icon ${statusClass(c.subscription_status)}">${statusIconHtml(c.subscription_status)}${escapeHtml(c.subscription_status)}</span>
          </td>
          <td class="text-right">
            <div class="btn-row" style="justify-content:flex-end;">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-id="${Number(c.customer_id)}">Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-delete-id="${Number(c.customer_id)}" data-delete-name="${escapeHtml(c.full_name)}">Delete</button>
            </div>
          </td>
        </tr>
      `
      )
      .join('');

    customersBody.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-edit-id'));
        const cust = customerCache.find((x) => Number(x.customer_id) === id);
        if (cust) startEdit(cust);
      });
    });

    customersBody.querySelectorAll('[data-delete-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-delete-id'));
        const fullName = btn.getAttribute('data-delete-name');
        await deleteCustomer(id, fullName);
      });
    });
  } catch (err) {
    showAlert('error', err.message, 'alert-region', false);
  }
}

function startEdit(cust) {
  editIdInput.value = String(cust.customer_id);
  nameInput.value = cust.full_name || '';
  phoneInput.value = cust.phone || '';
  emailInput.value = cust.email || '';
  addressInput.value = cust.address || '';
  vehicleFieldsWrap.hidden = true;
  cancelEditBtn.hidden = false;
  formTitle.textContent = `Edit Customer #${cust.customer_id}`;
  saveBtn.textContent = 'Update Customer';
  nameInput.focus();
}

function resetForm() {
  editIdInput.value = '';
  form.reset();
  plateInput.classList.remove('input-invalid');
  vehicleFieldsWrap.hidden = false;
  cancelEditBtn.hidden = true;
  formTitle.textContent = 'Add New Customer';
  saveBtn.textContent = 'Save Customer';
}

async function deleteCustomer(id, fullName) {
  const confirmed = await confirmAction({
    title: `Delete Customer "${fullName}"?`,
    message: 'This will remove the customer record and their subscription history. Active parked vehicles will block deletion.',
    confirmText: 'Delete Customer',
    danger: true
  });
  if (!confirmed) return;

  try {
    clearAlert();
    const res = await apiFetch(`/api/customers/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    showAlert('success', res.message || `Customer "${fullName}" deleted.`);
    if (Number(editIdInput.value) === id) resetForm();
    await loadCustomers(searchInput.value.trim());
  } catch (err) {
    showAlert('error', err.message);
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearAlert();

  const editingId = editIdInput.value ? Number(editIdInput.value) : null;
  const payload = {
    full_name: nameInput.value.trim(),
    phone: phoneInput.value.trim(),
    email: emailInput.value.trim(),
    address: addressInput.value.trim()
  };

  if (!payload.full_name || !payload.phone) {
    showAlert('warning', 'Full name and phone number are required.');
    return;
  }

  if (!editingId && plateInput.value.trim()) {
    const cleanPlate = plateInput.value.trim().toUpperCase();
    if (!isValidPlateNumber(cleanPlate)) {
      plateInput.classList.add('input-invalid');
      showAlert('warning', 'Initial vehicle plate must be 3–15 alphanumeric characters (e.g. DEF-5678).');
      plateInput.focus();
      return;
    }
    plateInput.classList.remove('input-invalid');
    payload.plate_number = cleanPlate;
    payload.vehicle_type = vtypeSelect.value;
    if (!payload.vehicle_type) {
      showAlert('warning', 'Please select a vehicle type for the plate number.');
      vtypeSelect.focus();
      return;
    }
  }

  saveBtn.disabled = true;
  saveBtn.textContent = 'Saving...';

  try {
    const url = editingId ? `/api/customers/${encodeURIComponent(editingId)}` : '/api/customers';
    const method = editingId ? 'PUT' : 'POST';

    const res = await apiFetch(url, {
      method,
      body: JSON.stringify(payload)
    });

    showAlert('success', res.message);
    resetForm();
    await loadCustomers(searchInput.value.trim());
  } catch (err) {
    showAlert('error', err.message);
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = editIdInput.value ? 'Update Customer' : 'Save Customer';
  }
});

cancelEditBtn.addEventListener('click', resetForm);

let searchTimer = null;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    loadCustomers(searchInput.value.trim());
  }, 220);
});

loadCustomers();
