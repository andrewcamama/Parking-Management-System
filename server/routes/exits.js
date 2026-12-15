import { Router } from 'express';
import pool from '../db.js';
import { handleDbError } from '../utils/dbError.js';

const router = Router();

// GET /api/exits/active - List all currently parked vehicles for quick selection
router.get('/active', async (_req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        t.transaction_id,
        t.ticket_code,
        v.plate_number,
        v.vehicle_type,
        ps.slot_code,
        pz.zone_name,
        IFNULL(c.full_name, 'Walk-in Driver') AS customer_name,
        t.entry_time,
        TIMESTAMPDIFF(MINUTE, t.entry_time, NOW()) AS duration_minutes,
        fn_CalculateParkingFee(v.vehicle_type, t.entry_time, NOW(), t.subscription_id) AS amount_due,
        (t.subscription_id IS NOT NULL) AS subscription_applied
      FROM parking_transaction t
      JOIN vehicle v ON v.vehicle_id = t.vehicle_id
      LEFT JOIN customer c ON c.customer_id = t.customer_id
      LEFT JOIN parking_slot ps ON ps.slot_id = t.slot_id
      LEFT JOIN parking_zone pz ON pz.zone_id = ps.zone_id
      WHERE t.status = 'Active'
      ORDER BY t.entry_time ASC
    `);

    res.json({ success: true, data: rows });
  } catch (err) {
    return handleDbError(res, err, 'Failed to load active parked vehicles.');
  }
});

// GET /api/exits/preview?plate=... - Preview duration and fee computed by MySQL function
router.get('/preview', async (req, res) => {
  try {
    const plate = typeof req.query.plate === 'string' ? req.query.plate.trim().toUpperCase() : '';
    if (!plate) {
      return res.status(400).json({ success: false, message: 'Please enter a plate number.' });
    }

    const [rows] = await pool.query(
      `
      SELECT
        t.transaction_id,
        t.ticket_code,
        v.plate_number,
        v.vehicle_type,
        c.customer_id,
        IFNULL(c.full_name, 'Walk-in Driver') AS customer_name,
        ps.slot_code,
        pz.zone_code,
        pz.zone_name,
        t.entry_time,
        NOW() AS preview_exit_time,
        TIMESTAMPDIFF(MINUTE, t.entry_time, NOW()) AS duration_minutes,
        fn_CalculateParkingFee(v.vehicle_type, t.entry_time, NOW(), t.subscription_id) AS amount_due,
        CASE
          WHEN t.customer_id IS NULL THEN 'Walk-in'
          ELSE fn_CheckSubscriptionStatus(t.customer_id, CURDATE())
        END AS subscription_status,
        (t.subscription_id IS NOT NULL) AS subscription_applied,
        r.base_hours,
        r.base_fee,
        r.hourly_rate,
        r.daily_max_fee,
        r.grace_minutes
      FROM parking_transaction t
      JOIN vehicle v ON v.vehicle_id = t.vehicle_id
      JOIN rate r ON r.vehicle_type = v.vehicle_type
      LEFT JOIN customer c ON c.customer_id = t.customer_id
      LEFT JOIN parking_slot ps ON ps.slot_id = t.slot_id
      LEFT JOIN parking_zone pz ON pz.zone_id = ps.zone_id
      WHERE v.plate_number = ?
        AND t.status = 'Active'
      ORDER BY t.entry_time DESC
      LIMIT 1
      `,
      [plate]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: `No active parking session found for plate "${plate}".`
      });
    }

    res.json({ success: true, data: rows[0] });
  } catch (err) {
    return handleDbError(res, err, 'Failed to calculate exit preview.');
  }
});

// POST /api/exits/process - Calls sp_ProcessVehicleExit stored procedure
router.post('/process', async (req, res) => {
  try {
    const plateNumber = typeof req.body.plate_number === 'string' ? req.body.plate_number.trim() : '';
    const paymentMethod = typeof req.body.payment_method === 'string' ? req.body.payment_method.trim() : 'Cash';
    const amountPaid =
      req.body.amount_paid === undefined || req.body.amount_paid === null || req.body.amount_paid === ''
        ? null
        : Number(req.body.amount_paid);

    if (!plateNumber) {
      return res.status(400).json({ success: false, message: 'Plate number is required.' });
    }

    if (amountPaid !== null && Number.isNaN(amountPaid)) {
      return res.status(400).json({ success: false, message: 'Amount paid must be a valid number.' });
    }

    const [resultSets] = await pool.query(
      'CALL sp_ProcessVehicleExit(?, ?, ?)',
      [plateNumber, paymentMethod, amountPaid]
    );

    const receipt = Array.isArray(resultSets) && Array.isArray(resultSets[0])
      ? resultSets[0][0]
      : null;

    res.json({
      success: true,
      message: receipt?.message || 'Vehicle exit processed successfully.',
      data: receipt
    });
  } catch (err) {
    return handleDbError(res, err, 'Unable to process vehicle exit.');
  }
});

export default router;
