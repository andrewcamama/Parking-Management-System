/**
 * Shared frontend utilities for API requests, XSS-safe HTML escaping,
 * accessible alerts & toasts, confirmation dialogs, validation, and formatting.
 */

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function apiFetch(url, options = {}) {
  const config = {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  };

  const response = await fetch(url, config);
  let payload = null;

  try {
    payload = await response.json();
  } catch {
    payload = { success: false, message: `Server returned status ${response.status}.` };
  }

  if (!response.ok || payload?.success === false) {
    const error = new Error(payload?.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.code = payload?.code;
    throw error;
  }

  return payload;
}

function getToastContainer() {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  return container;
}

export function showToast(type, message) {
  const validType = ['success', 'warning', 'error'].includes(type) ? type : 'error';
  const labelPrefix =
    validType === 'success' ? 'Success: ' : validType === 'warning' ? 'Warning: ' : 'Error: ';

  const container = getToastContainer();
  const toast = document.createElement('div');
  toast.className = `toast toast-${validType}`;
  toast.setAttribute('role', 'status');
  toast.innerHTML = `
    <div><strong>${escapeHtml(labelPrefix)}</strong>${escapeHtml(message)}</div>
    <button type="button" class="alert-close" aria-label="Dismiss notification">&times;</button>
  `;

  const remove = () => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
  };

  toast.querySelector('.alert-close')?.addEventListener('click', remove);
  container.appendChild(toast);
  setTimeout(remove, 5000);
}

export function showAlert(type, message, containerId = 'alert-region', withToast = true) {
  const region = document.getElementById(containerId);
  const validType = ['success', 'warning', 'error'].includes(type) ? type : 'error';
  const labelPrefix =
    validType === 'success' ? 'Success: ' : validType === 'warning' ? 'Warning: ' : 'Error: ';

  if (region) {
    region.innerHTML = `
      <div class="alert alert-${validType}" role="alert">
        <div><strong>${escapeHtml(labelPrefix)}</strong>${escapeHtml(message)}</div>
        <button type="button" class="alert-close" aria-label="Dismiss message">&times;</button>
      </div>
    `;

    const closeBtn = region.querySelector('.alert-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        region.innerHTML = '';
      });
    }
  }

  if (withToast) {
    showToast(validType, message);
  }
}

export function clearAlert(containerId = 'alert-region') {
  const region = document.getElementById(containerId);
  if (region) region.innerHTML = '';
}

/**
 * Accessible in-app confirmation dialog (avoids window.confirm which iFrames block).
 */
export function confirmAction({
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false
}) {
  return new Promise((resolve) => {
    const previouslyFocused = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'confirm-modal-title');

    backdrop.innerHTML = `
      <div class="modal-card">
        <h2 id="confirm-modal-title" class="modal-title">${escapeHtml(title)}</h2>
        <p class="modal-body">${escapeHtml(message)}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-modal-cancel>${escapeHtml(cancelText)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-modal-confirm>${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;

    const cleanup = (result) => {
      document.removeEventListener('keydown', onKeyDown);
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        cleanup(false);
      }
    };

    document.addEventListener('keydown', onKeyDown);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) cleanup(false);
    });

    backdrop.querySelector('[data-modal-cancel]')?.addEventListener('click', () => cleanup(false));
    const confirmBtn = backdrop.querySelector('[data-modal-confirm]');
    confirmBtn?.addEventListener('click', () => cleanup(true));

    document.body.appendChild(backdrop);
    confirmBtn?.focus();
  });
}

/**
 * Validates standard plate formats (3 to 15 alphanumeric chars with optional hyphens/spaces).
 */
export function isValidPlateNumber(raw) {
  const plate = String(raw || '').trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9 -]{1,13}[A-Z0-9]$/.test(plate);
}

/**
 * Semantic SVG icons paired with text labels for color-blind accessibility.
 */
export function statusIconHtml(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'available' || s === 'active' || s === 'completed') {
    return '<svg class="status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.5"/><path d="M5.2 8.2L7.1 10.1L10.8 6.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  if (s === 'occupied' || s === 'expired' || s === 'invalid') {
    return '<svg class="status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.5"/><path d="M5.7 5.7L10.3 10.3M10.3 5.7L5.7 10.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  }
  if (s === 'maintenance' || s === 'warning') {
    return '<svg class="status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2.2L14 13H2L8 2.2Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.4V9.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.2" r="0.7" fill="currentColor"/></svg>';
  }
  return '';
}

export function formatCurrency(amount) {
  const num = Number(amount || 0);
  return `₱${num.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export function formatDuration(totalMinutes) {
  const mins = Math.max(0, Math.round(Number(totalMinutes || 0)));
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours === 0) return `${rem}m`;
  return `${hours}h ${String(rem).padStart(2, '0')}m`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-PH', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatDateOnly(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-PH', {
    year: 'numeric',
    month: 'short',
    day: '2-digit'
  });
}

export function formatSyncTime() {
  return new Date().toLocaleTimeString('en-PH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}
