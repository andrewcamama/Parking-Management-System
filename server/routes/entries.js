import { Router } from 'express';
import pool from '../db.js';
import { handleDbError } from '../utils/dbError.js';

const router = Router();

// GET /api/entries/meta - Options for entry form (zones, rates, customers)
router.get('/meta', async (_req, res) => {
  try {
    const [zones] = await pool.query(`
      SELECT
        pz.zone_id,
        pz.zone_code,
        pz.zone_name,
        pz.floor_level,
        SUM(CASE WHEN ps.status = 'Available' THEN 1 ELSE 0 END) AS available_slots
      FROM parking_zone pz
      LEFT JOIN parking_slot ps ON ps.zone_id = pz.zone_id
      WHERE pz.is_active = 1
      GROUP BY pz.zone_id, pz.zone_code, pz.zone_name, pz.floor_level
      ORDER BY pz.zone_code ASC
    `);

    const [rates] = await pool.query(`
      SELECT vehicle_type, base_hours, base_fee, hourly_rate, daily_max_fee, grace_minutes
      FROM rate
      ORDER BY FIELD(vehicle_type, 'Motorcycle', 'Car', 'SUV', 'Van', 'Truck')
    `);

    const [customers] = await pool.query(`
      SELECT
        c.customer_id,
        c.full_name,
        c.phone,
        fn_CheckSubscriptionStatus(c.customer_id, CURDATE()) AS subscription_status
      FROM customer c
      ORDER BY c.full_name ASC
    `);

    const [vehicles] = await pool.query(`
      SELECT vehicle_id, customer_id, plate_number, vehicle_type, brand_model
      FROM vehicle
      ORDER BY plate_number ASC
    `);

    res.json({
      success: true,
      data: { zones, rates, customers, vehicles }
    });
  } catch (err) {
    return handleDbError(res, err, 'Failed to load entry form options.');
  }
});

// GET /api/entries/check-customer/:customerId - Check live subscription status via MySQL function
router.get('/check-customer/:customerId', async (req, res) => {
  try {
    const customerId = Number(req.params.customerId);
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid customer ID.' });
    }

    const [rows] = await pool.query(
      `
      SELECT
        c.customer_id,
        c.full_name,
        fn_CheckSubscriptionStatus(c.customer_id, CURDATE()) AS subscription_status,
        s.plan_name,
        s.vehicle_type AS sub_vehicle_type,
        s.start_date,
        s.end_date
      FROM customer c
      LEFT JOIN subscription s
        ON s.customer_id = c.customer_id
       AND s.is_cancelled = 0
       AND CURDATE() BETWEEN s.start_date AND s.end_date
      WHERE c.customer_id = ?
      LIMIT 1
      `,
      [customerId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found.' });
    }

    const [custVehicles] = await pool.query(
      'SELECT vehicle_id, plate_number, vehicle_type, brand_model FROM vehicle WHERE customer_id = ? ORDER BY plate_number ASC',
      [customerId]
    );

    res.json({
      success: true,
      data: {
        ...rows[0],
        vehicles: custVehicles
      }
    });
  } catch (err) {
    return handleDbError(res, err, 'Failed to verify customer subscription.');
  }
});

// POST /api/entries - Calls sp_RegisterVehicleEntry stored procedure
router.post('/', async (req, res) => {
  try {
    const plateNumber = typeof req.body.plate_number === 'string' ? req.body.plate_number.trim() : '';
    const vehicleType = typeof req.body.vehicle_type === 'string' ? req.body.vehicle_type.trim() : '';
    const customerId = req.body.customer_id ? Number(req.body.customer_id) : null;
    const zoneId = req.body.zone_id ? Number(req.body.zone_id) : null;
    const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : null;

    if (!plateNumber || !vehicleType) {
      return res.status(400).json({
        success: false,
        message: 'Plate number and vehicle type are required.'
      });
    }

    const [resultSets] = await pool.query(
      'CALL sp_RegisterVehicleEntry(?, ?, ?, ?, ?)',
      [plateNumber, vehicleType, customerId, zoneId, notes]
    );

    const entryRecord = Array.isArray(resultSets) && Array.isArray(resultSets[0])
      ? resultSets[0][0]
      : null;

    res.status(201).json({
      success: true,
      message: entryRecord?.message || 'Vehicle entry registered successfully.',
      data: entryRecord
    });
  } catch (err) {
    return handleDbError(res, err, 'Unable to register vehicle entry.');
  }
});

export default router;
