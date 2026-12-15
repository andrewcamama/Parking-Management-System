import { Router } from 'express';
import pool from '../db.js';
import { handleDbError } from '../utils/dbError.js';

const router = Router();

// GET /api/slots - Full parking slot monitoring grouped with active occupant info
router.get('/', async (req, res) => {
  try {
    const zoneFilter = req.query.zone_id ? Number(req.query.zone_id) : null;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : null;

    const [zones] = await pool.query(`
      SELECT zone_id, zone_code, zone_name, floor_level, description
      FROM parking_zone
      WHERE is_active = 1
      ORDER BY zone_code ASC
    `);

    const conditions = ['pz.is_active = 1'];
    const params = [];

    if (zoneFilter && Number.isInteger(zoneFilter)) {
      conditions.push('ps.zone_id = ?');
      params.push(zoneFilter);
    }

    if (statusFilter && ['Available', 'Occupied', 'Maintenance'].includes(statusFilter)) {
      conditions.push('ps.status = ?');
      params.push(statusFilter);
    }

    const [slots] = await pool.query(
      `
      SELECT
        ps.slot_id,
        ps.zone_id,
        pz.zone_code,
        pz.zone_name,
        pz.floor_level,
        ps.slot_code,
        ps.slot_type,
        ps.capacity_weight_kg,
        ps.status,
        t.transaction_id,
        t.ticket_code,
        t.entry_time,
        TIMESTAMPDIFF(MINUTE, t.entry_time, NOW()) AS duration_minutes,
        v.plate_number,
        v.vehicle_type,
        IFNULL(c.full_name, 'Walk-in Driver') AS customer_name,
        (t.subscription_id IS NOT NULL) AS subscription_applied
      FROM parking_slot ps
      JOIN parking_zone pz ON pz.zone_id = ps.zone_id
      LEFT JOIN parking_transaction t
        ON t.slot_id = ps.slot_id
       AND t.status = 'Active'
      LEFT JOIN vehicle v ON v.vehicle_id = t.vehicle_id
      LEFT JOIN customer c ON c.customer_id = t.customer_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY pz.zone_code ASC, ps.slot_code ASC
      `,
      params
    );

    res.json({
      success: true,
      data: { zones, slots }
    });
  } catch (err) {
    return handleDbError(res, err, 'Failed to load parking slots.');
  }
});

// PATCH /api/slots/:id/status - Toggle slot between Available and Maintenance
router.patch('/:id/status', async (req, res) => {
  try {
    const slotId = Number(req.params.id);
    const nextStatus = req.body.status;

    if (!Number.isInteger(slotId) || slotId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid slot ID.' });
    }

    if (!['Available', 'Maintenance'].includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Only Available or Maintenance status can be set manually.'
      });
    }

    const [existing] = await pool.query(
      'SELECT slot_id, slot_code, status FROM parking_slot WHERE slot_id = ?',
      [slotId]
    );

    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Parking slot not found.' });
    }

    if (existing[0].status === 'Occupied') {
      return res.status(409).json({
        success: false,
        message: `Slot ${existing[0].slot_code} is currently Occupied. Process vehicle exit first.`
      });
    }

    await pool.query('UPDATE parking_slot SET status = ? WHERE slot_id = ?', [nextStatus, slotId]);

    res.json({
      success: true,
      message: `Slot ${existing[0].slot_code} updated to ${nextStatus}.`
    });
  } catch (err) {
    return handleDbError(res, err, 'Failed to update slot status.');
  }
});

export default router;
