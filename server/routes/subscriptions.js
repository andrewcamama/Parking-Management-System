import { Router } from 'express';
import pool from '../db.js';
import { handleDbError } from '../utils/dbError.js';

const router = Router();

// GET /api/subscriptions - List subscriptions with dynamic date-based status
router.get('/', async (_req, res) => {
  try {
    const [subscriptions] = await pool.query(`
      SELECT
        s.subscription_id,
        s.customer_id,
        c.full_name AS customer_name,
        c.phone,
        s.plan_name,
        s.vehicle_type,
        s.start_date,
        s.end_date,
        s.monthly_fee,
        s.is_cancelled,
        s.notes,
        CASE
          WHEN s.is_cancelled = 1 THEN 'Invalid'
          WHEN CURDATE() BETWEEN s.start_date AND s.end_date THEN 'Active'
          WHEN s.end_date < CURDATE() THEN 'Expired'
          ELSE 'Invalid'
        END AS plan_status,
        fn_CheckSubscriptionStatus(s.customer_id, CURDATE()) AS customer_overall_status
      FROM subscription s
      JOIN customer c ON c.customer_id = s.customer_id
      ORDER BY s.start_date DESC, s.subscription_id DESC
    `);

    const [customers] = await pool.query(`
      SELECT
        customer_id,
        full_name,
        phone,
        fn_CheckSubscriptionStatus(customer_id, CURDATE()) AS current_status
      FROM customer
      ORDER BY full_name ASC
    `);

    res.json({
      success: true,
      data: { subscriptions, customers }
    });
  } catch (err) {
    return handleDbError(res, err, 'Failed to load subscriptions.');
  }
});

// POST /api/subscriptions - Calls sp_RegisterSubscription stored procedure
router.post('/', async (req, res) => {
  try {
    const customerId = Number(req.body.customer_id);
    const planName = typeof req.body.plan_name === 'string' ? req.body.plan_name.trim() : '';
    const vehicleType = typeof req.body.vehicle_type === 'string' ? req.body.vehicle_type.trim() : '';
    const startDate = req.body.start_date || null;
    const endDate = req.body.end_date || null;
    const monthlyFee = req.body.monthly_fee !== undefined ? Number(req.body.monthly_fee) : NaN;
    const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : null;

    if (!Number.isInteger(customerId) || customerId <= 0) {
      return res.status(400).json({ success: false, message: 'Please select a valid customer.' });
    }

    if (!planName || !vehicleType || !startDate || !endDate || Number.isNaN(monthlyFee)) {
      return res.status(400).json({
        success: false,
        message: 'Plan name, vehicle type, start date, end date, and monthly fee are required.'
      });
    }

    const [resultSets] = await pool.query(
      'CALL sp_RegisterSubscription(?, ?, ?, ?, ?, ?, ?)',
      [customerId, planName, vehicleType, startDate, endDate, monthlyFee, notes]
    );

    const record = Array.isArray(resultSets) && Array.isArray(resultSets[0])
      ? resultSets[0][0]
      : null;

    res.status(201).json({
      success: true,
      message: record?.message || 'Subscription registered successfully.',
      data: record
    });
  } catch (err) {
    return handleDbError(res, err, 'Unable to register subscription.');
  }
});

// PATCH /api/subscriptions/:id/cancel - Mark subscription as cancelled
router.patch('/:id/cancel', async (req, res) => {
  try {
    const subId = Number(req.params.id);
    if (!Number.isInteger(subId) || subId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid subscription ID.' });
    }

    const [result] = await pool.query(
      'UPDATE subscription SET is_cancelled = 1 WHERE subscription_id = ? AND is_cancelled = 0',
      [subId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'Subscription not found or already cancelled.'
      });
    }

    res.json({
      success: true,
      message: 'Subscription cancelled. Status is now Invalid.'
    });
  } catch (err) {
    return handleDbError(res, err, 'Failed to cancel subscription.');
  }
});

export default router;
