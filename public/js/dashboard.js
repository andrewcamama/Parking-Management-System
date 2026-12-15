import {
  apiFetch,
  clearAlert,
  escapeHtml,
  formatCurrency,
  formatDateTime,
  formatDuration,
  formatSyncTime,
  showAlert,
  statusIconHtml
} from '/js/api.js';

const kpiTotal = document.getElementById('kpi-total');
const kpiAvailable = document.getElementById('kpi-available');
const kpiOccupied = document.getElementById('kpi-occupied');
const kpiMaintenance = document.getElementById('kpi-maintenance');
const kpiOccupancyRate = document.getElementById('kpi-occupancy-rate');
const kpiRevenue = document.getElementById('kpi-revenue');
const kpiExits = document.getElementById('kpi-exits');
const activeCountLabel = document.getElementById('active-count-label');
const activeBody = document.getElementById('active-vehicles-body');
const zonesBody = document.getElementById('zones-body');
const recentExitsBody = document.getElementById('recent-exits-body');
const refreshBtn = document.getElementById('btn-refresh');
const syncLabel = document.getElementById('dashboard-sync');

async function loadDashboard() {
  refreshBtn.disabled = true;
  refreshBtn.textContent = 'Refreshing...';

  try {
    clearAlert();
    const res = await apiFetch('/api/dashboard');
    const { summary, revenue, zones, activeVehicles, recentExits } = res.data;

    const total = Number(summary.total_slots || 0);
    const available = Number(summary.available_slots || 0);
    const occupied = Number(summary.occupied_slots || 0);
    const maintenance = Number(summary.maintenance_slots || 0);
    const occupancyPct = total > 0 ? Math.round((occupied / total) * 100) : 0;

    kpiTotal.textContent = String(total);
    kpiAvailable.textContent = String(available);
    kpiOccupied.textContent = String(occupied);
    kpiMaintenance.textContent = `Maintenance: ${maintenance}`;
    kpiOccupancyRate.textContent = `Occupancy: ${occupancyPct}%`;
    kpiRevenue.textContent = formatCurrency(revenue.today_revenue);
    kpiExits.textContent = `Completed exits today: ${Number(revenue.today_exits || 0)}`;
    if (syncLabel) syncLabel.textContent = `· Synced ${formatSyncTime()}`;

    activeCountLabel.textContent = `${activeVehicles.length} active vehicle${activeVehicles.length === 1 ? '' : 's'}`;

    if (activeVehicles.length === 0) {
      activeBody.innerHTML =
        '<tr><td colspan="7" class="empty-state">No vehicles currently parked.</td></tr>';
    } else {
      activeBody.innerHTML = activeVehicles
        .map((row) => {
          const passText = row.subscription_applied
            ? `<span class="status-with-icon status-active">${statusIconHtml('Active')}Pass Active</span>`
            : row.subscription_status === 'Expired'
              ? `<span class="status-with-icon status-expired">${statusIconHtml('Expired')}Expired</span>`
              : `<span class="status-label status-neutral">${escapeHtml(row.subscription_status)}</span>`;

          return `
            <tr>
              <td class="mono"><strong>${escapeHtml(row.plate_number)}</strong></td>
              <td>${escapeHtml(row.vehicle_type)}</td>
              <td class="mono">${escapeHtml(row.slot_code || '—')}</td>
              <td>
                <div>${escapeHtml(row.customer_name)}</div>
                <div style="font-size:0.78rem;">${passText}</div>
              </td>
              <td class="text-right mono">${formatDuration(row.duration_minutes)}</td>
              <td class="text-right mono">${formatCurrency(row.current_amount_due)}</td>
              <td class="text-right">
                <a href="/exit?plate=${encodeURIComponent(row.plate_number)}" class="btn btn-secondary btn-sm">Checkout</a>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    if (zones.length === 0) {
      zonesBody.innerHTML = '<tr><td colspan="5" class="empty-state">No zones configured.</td></tr>';
    } else {
      zonesBody.innerHTML = zones
        .map(
          (z) => `
          <tr>
            <td><strong>${escapeHtml(z.zone_code)}</strong> · ${escapeHtml(z.zone_name)}</td>
            <td>${escapeHtml(z.floor_level)}</td>
            <td class="text-right mono text-success">${Number(z.available_slots || 0)}</td>
            <td class="text-right mono text-danger">${Number(z.occupied_slots || 0)}</td>
            <td class="text-right mono">${Number(z.total_slots || 0)}</td>
          </tr>
        `
        )
        .join('');
    }

    if (recentExits.length === 0) {
      recentExitsBody.innerHTML =
        '<tr><td colspan="8" class="empty-state">No completed exits recorded yet.</td></tr>';
    } else {
      recentExitsBody.innerHTML = recentExits
        .map(
          (tx) => `
          <tr>
            <td class="mono">${escapeHtml(tx.ticket_code)}</td>
            <td class="mono"><strong>${escapeHtml(tx.plate_number)}</strong></td>
            <td>${escapeHtml(tx.vehicle_type)}</td>
            <td class="mono">${escapeHtml(tx.slot_code || '—')}</td>
            <td class="mono">${formatDateTime(tx.exit_time)}</td>
            <td class="text-right mono">${formatDuration(tx.duration_minutes)}</td>
            <td class="text-right mono">${formatCurrency(tx.amount_due)}</td>
            <td>${escapeHtml(tx.payment_method)}</td>
          </tr>
        `
        )
        .join('');
    }
  } catch (err) {
    showAlert('error', err.message, 'alert-region', false);
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = 'Refresh Data';
  }
}

refreshBtn.addEventListener('click', loadDashboard);
loadDashboard();
