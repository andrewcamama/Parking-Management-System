import { Router } from 'express';
import pool from '../db.js';
import { handleDbError } from '../utils/dbError.js';

const router = Router();

// GET /api/dashboard - Overview counts, zone stats, active vehicles, and recent exits
router.get('/', async (_req, res) => {
  try {
    const [summaryRows] = await pool.query(`
      SELECT
        COUNT(*) AS total_slots,
        SUM(CASE WHEN ps.status = 'Available' THEN 1 ELSE 0 END) AS available_slots,
        SUM(CASE WHEN ps.status = 'Occupied' THEN 1 ELSE 0 END) AS occupied_slots,
        SUM(CASE WHEN ps.status = 'Maintenance' THEN 1 ELSE 0 END) AS maintenance_slots
      FROM parking_slot ps
      JOIN parking_zone pz ON pz.zone_id = ps.zone_id
      WHERE pz.is_active = 1
    `);

    const [zoneRows] = await pool.query(`
      SELECT
        pz.zone_id,
        pz.zone_code,
        pz.zone_name,
        pz.floor_level,
        COUNT(ps.slot_id) AS total_slots,
        SUM(CASE WHEN ps.status = 'Available' THEN 1 ELSE 0 END) AS available_slots,
        SUM(CASE WHEN ps.status = 'Occupied' THEN 1 ELSE 0 END) AS occupied_slots,
        SUM(CASE WHEN ps.status = 'Maintenance' THEN 1 ELSE 0 END) AS maintenance_slots
      FROM parking_zone pz
      LEFT JOIN parking_slot ps ON ps.zone_id = pz.zone_id
      WHERE pz.is_active = 1
      GROUP BY pz.zone_id, pz.zone_code, pz.zone_name, pz.floor_level
      ORDER BY pz.zone_code ASC
    `);

    const [activeVehicles] = await pool.query(`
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
        TIMESTAMPDIFF(MINUTE, t.entry_time, NOW()) AS duration_minutes,
        fn_CalculateParkingFee(v.vehicle_type, t.entry_time, NOW(), t.subscription_id) AS current_amount_due,
        CASE
          WHEN t.customer_id IS NULL THEN 'Walk-in'
          ELSE fn_CheckSubscriptionStatus(t.customer_id, CURDATE())
        END AS subscription_status,
        (t.subscription_id IS NOT NULL) AS subscription_applied
      FROM parking_transaction t
      JOIN vehicle v ON v.vehicle_id = t.vehicle_id
      LEFT JOIN customer c ON c.customer_id = t.customer_id
      LEFT JOIN parking_slot ps ON ps.slot_id = t.slot_id
      LEFT JOIN parking_zone pz ON pz.zone_id = ps.zone_id
      WHERE t.status = 'Active'
      ORDER BY t.entry_time DESC
    `);

    const [recentExits] = await pool.query(`
      SELECT
        t.transaction_id,
        t.ticket_code,
        v.plate_number,
        v.vehicle_type,
        ps.slot_code,
        t.entry_time,
        t.exit_time,
        t.duration_minutes,
        t.amount_due,
        t.amount_paid,
        t.payment_method
      FROM parking_transaction t
      JOIN vehicle v ON v.vehicle_id = t.vehicle_id
      LEFT JOIN parking_slot ps ON ps.slot_id = t.slot_id
      WHERE t.status = 'Completed'
      ORDER BY t.exit_time DESC
      LIMIT 8
    `);

    const [revenueRows] = await pool.query(`
      SELECT
        IFNULL(SUM(CASE WHEN DATE(exit_time) = CURDATE() THEN amount_due ELSE 0 END), 0.00) AS today_revenue,
        COUNT(CASE WHEN DATE(exit_time) = CURDATE() THEN 1 END) AS today_exits
      FROM parking_transaction
      WHERE status = 'Completed'
    `);

    res.json({
      success: true,
      data: {
        summary: summaryRows[0] || {
          total_slots: 0,
          available_slots: 0,
          occupied_slots: 0,
          maintenance_slots: 0
        },
        revenue: revenueRows[0] || { today_revenue: 0, today_exits: 0 },
        zones: zoneRows,
        activeVehicles,
        recentExits
      }
    });
  } catch (err) {
    return handleDbError(res, err, 'Failed to load dashboard metrics.');
  }
});

export default router;
