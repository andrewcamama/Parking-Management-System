import {
  apiFetch,
  clearAlert,
  confirmAction,
  escapeHtml,
  formatDuration,
  showAlert,
  statusIconHtml
} from '/js/api.js';

const zoneFilter = document.getElementById('filter-zone');
const statusButtons = Array.from(document.querySelectorAll('.seg-btn[data-status]'));
const slotsContainer = document.getElementById('slots-container');
const refreshBtn = document.getElementById('btn-refresh-slots');

let activeStatus = '';
let zonesPopulated = false;

async function loadSlots() {
  refreshBtn.disabled = true;
  refreshBtn.textContent = 'Refreshing...';

  try {
    const params = new URLSearchParams();
    if (zoneFilter.value) params.set('zone_id', zoneFilter.value);
    if (activeStatus) params.set('status', activeStatus);

    const query = params.toString() ? `?${params.toString()}` : '';
    const res = await apiFetch(`/api/slots${query}`);
    const { zones, slots } = res.data;

    if (!zonesPopulated) {
      zoneFilter.innerHTML =
        '<option value="">All Zones</option>' +
        zones
          .map(
            (z) =>
              `<option value="${Number(z.zone_id)}">${escapeHtml(z.zone_code)} — ${escapeHtml(z.zone_name)}</option>`
          )
          .join('');
      zonesPopulated = true;
    }

    if (slots.length === 0) {
      slotsContainer.innerHTML =
        '<div class="empty-state">No parking slots match the selected filter.</div>';
      return;
    }

    const grouped = new Map();
    for (const slot of slots) {
      const key = `${slot.zone_code} · ${slot.zone_name} (${slot.floor_level})`;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(slot);
    }

    let html = '';
    for (const [zoneTitle, zoneSlots] of grouped.entries()) {
      const availCount = zoneSlots.filter((s) => s.status === 'Available').length;
      const occCount = zoneSlots.filter((s) => s.status === 'Occupied').length;

      html += `
        <div class="zone-section">
          <div class="zone-heading">
            <h2 class="zone-title">${escapeHtml(zoneTitle)}</h2>
            <span class="zone-meta mono">${availCount} Available · ${occCount} Occupied · ${zoneSlots.length} Shown</span>
          </div>
          <div class="slot-grid">
            ${zoneSlots.map(renderSlotTile).join('')}
          </div>
        </div>
      `;
    }

    slotsContainer.innerHTML = html;

    slotsContainer.querySelectorAll('[data-toggle-slot]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const slotId = btn.getAttribute('data-toggle-slot');
        const slotCode = btn.getAttribute('data-slot-code');
        const targetStatus = btn.getAttribute('data-next-status');
        await toggleSlotStatus(slotId, slotCode, targetStatus);
      });
    });
  } catch (err) {
    showAlert('error', err.message, 'alert-region', false);
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = 'Refresh Slots';
  }
}

function renderSlotTile(slot) {
  const statusLower = slot.status.toLowerCase();
  const statusClass = `slot-${statusLower}`;
  const labelClass = `status-${statusLower}`;

  let occupantHtml = '<div class="slot-occupant">Empty bay ready for assignment.</div>';
  let actionHtml = `<button type="button" class="btn btn-secondary btn-sm" data-toggle-slot="${Number(slot.slot_id)}" data-slot-code="${escapeHtml(slot.slot_code)}" data-next-status="Maintenance">Set Maintenance</button>`;

  if (slot.status === 'Occupied') {
    occupantHtml = `
      <div class="slot-occupant">
        <div><strong class="mono">${escapeHtml(slot.plate_number || 'Unknown')}</strong> (${escapeHtml(slot.vehicle_type || slot.slot_type)})</div>
        <div style="font-size:0.8rem; color:var(--text-secondary);">${escapeHtml(slot.customer_name || 'Walk-in Driver')} · ${formatDuration(slot.duration_minutes)}</div>
      </div>
    `;
    actionHtml = slot.plate_number
      ? `<a href="/exit?plate=${encodeURIComponent(slot.plate_number)}" class="btn btn-secondary btn-sm">Checkout</a>`
      : '';
  } else if (slot.status === 'Maintenance') {
    occupantHtml = '<div class="slot-occupant">Bay temporarily offline for maintenance.</div>';
    actionHtml = `<button type="button" class="btn btn-secondary btn-sm" data-toggle-slot="${Number(slot.slot_id)}" data-slot-code="${escapeHtml(slot.slot_code)}" data-next-status="Available">Mark Available</button>`;
  }

  return `
    <article class="slot-tile ${statusClass}">
      <div>
        <div class="slot-top">
          <span class="slot-code">${escapeHtml(slot.slot_code)}</span>
          <span class="status-with-icon ${labelClass}">${statusIconHtml(slot.status)}${escapeHtml(slot.status)}</span>
        </div>
        <div class="slot-type">${escapeHtml(slot.slot_type)} Bay · Max ${Number(slot.capacity_weight_kg)} kg</div>
      </div>
      ${occupantHtml}
      <div class="slot-actions">
        <span class="mono" style="font-size:0.78rem; color:var(--text-muted);">${escapeHtml(slot.ticket_code || 'No active ticket')}</span>
        ${actionHtml}
      </div>
    </article>
  `;
}

async function toggleSlotStatus(slotId, slotCode, nextStatus) {
  if (nextStatus === 'Maintenance') {
    const confirmed = await confirmAction({
      title: `Set Slot ${slotCode} to Maintenance?`,
      message: `Slot ${slotCode} will be excluded from automatic vehicle assignments until marked Available again.`,
      confirmText: 'Set Maintenance'
    });
    if (!confirmed) return;
  }

  try {
    clearAlert();
    const res = await apiFetch(`/api/slots/${encodeURIComponent(slotId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus })
    });
    showAlert('success', res.message);
    await loadSlots();
  } catch (err) {
    showAlert('error', err.message);
  }
}

zoneFilter.addEventListener('change', loadSlots);
refreshBtn.addEventListener('click', loadSlots);

statusButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    statusButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeStatus = btn.getAttribute('data-status') || '';
    loadSlots();
  });
});

loadSlots();
