import { Router } from 'express';
import pool from '../db.js';
import { handleDbError } from '../utils/dbError.js';

const router = Router();

// GET /api/customers - List all customers with vehicle count and computed subscription status
router.get('/', async (req, res) => {
  try {
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const params = [];
    let whereClause = '';

    if (search) {
      whereClause = 'WHERE c.full_name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?';
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    const [customers] = await pool.query(
      `
      SELECT
        c.customer_id,
        c.full_name,
        c.phone,
        c.email,
        c.address,
        c.created_at,
        fn_CheckSubscriptionStatus(c.customer_id, CURDATE()) AS subscription_status,
        GROUP_CONCAT(
          CONCAT(v.plate_number, ' (', v.vehicle_type, ')')
          ORDER BY v.plate_number ASC
          SEPARATOR ', '
        ) AS vehicles_summary,
        COUNT(DISTINCT v.vehicle_id) AS vehicle_count
      FROM customer c
      LEFT JOIN vehicle v ON v.customer_id = c.customer_id
      ${whereClause}
      GROUP BY c.customer_id, c.full_name, c.phone, c.email, c.address, c.created_at
      ORDER BY c.customer_id DESC
      `,
      params
    );

    res.json({ success: true, data: customers });
  } catch (err) {
    return handleDbError(res, err, 'Failed to load customers.');
  }
});

// POST /api/customers - Create customer (and optional vehicle)
router.post('/', async (req, res) => {
  const conn = await pool.getConnection().catch((err) => {
    handleDbError(res, err, 'Cannot connect to database.');
    return null;
  });
  if (!conn) return;

  try {
    const fullName = typeof req.body.full_name === 'string' ? req.body.full_name.trim() : '';
    const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
    const email = typeof req.body.email === 'string' && req.body.email.trim() ? req.body.email.trim() : null;
    const address = typeof req.body.address === 'string' && req.body.address.trim() ? req.body.address.trim() : null;
    const plateNumber = typeof req.body.plate_number === 'string' ? req.body.plate_number.trim().toUpperCase() : '';
    const vehicleType = typeof req.body.vehicle_type === 'string' ? req.body.vehicle_type.trim() : '';
    const brandModel = typeof req.body.brand_model === 'string' && req.body.brand_model.trim() ? req.body.brand_model.trim() : null;

    if (!fullName || !phone) {
      return res.status(400).json({
        success: false,
        message: 'Full name and phone number are required.'
      });
    }

    await conn.beginTransaction();

    const [custResult] = await conn.query(
      'INSERT INTO customer (full_name, phone, email, address) VALUES (?, ?, ?, ?)',
      [fullName, phone, email, address]
    );

    const customerId = custResult.insertId;

    if (plateNumber) {
      if (!vehicleType) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          message: 'Vehicle type is required when registering a plate number.'
        });
      }

      await conn.query(
        'INSERT INTO vehicle (customer_id, plate_number, vehicle_type, brand_model) VALUES (?, ?, ?, ?)',
        [customerId, plateNumber, vehicleType, brandModel]
      );
    }

    await conn.commit();

    res.status(201).json({
      success: true,
      message: `Customer "${fullName}" created successfully.`,
      data: { customer_id: customerId }
    });
  } catch (err) {
    await conn.rollback().catch(() => {});
    return handleDbError(res, err, 'Failed to create customer.');
  } finally {
    conn.release();
  }
});

// PUT /api/customers/:id - Update customer contact info
router.put('/:id', async (req, res) => {
  try {
    const customerId = Number(req.params.id);
    const fullName = typeof req.body.full_name === 'string' ? req.body.full_name.trim() : '';
    const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
    const email = typeof req.body.email === 'string' && req.body.email.trim() ? req.body.email.trim() : null;
    const address = typeof req.body.address === 'string' && req.body.address.trim() ? req.body.address.trim() : null;

    if (!Number.isInteger(customerId) || customerId <= 0 || !fullName || !phone) {
      return res.status(400).json({
        success: false,
        message: 'Valid customer ID, full name, and phone are required.'
      });
    }

    const [result] = await pool.query(
      'UPDATE customer SET full_name = ?, phone = ?, email = ?, address = ? WHERE customer_id = ?',
      [fullName, phone, email, address, customerId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found.' });
    }

    res.json({
      success: true,
      message: `Customer "${fullName}" updated successfully.`
    });
  } catch (err) {
    return handleDbError(res, err, 'Failed to update customer.');
  }
});

// DELETE /api/customers/:id - Delete customer
router.delete('/:id', async (req, res) => {
  try {
    const customerId = Number(req.params.id);
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid customer ID.' });
    }

    const [activeRows] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM parking_transaction WHERE customer_id = ? AND status = "Active"',
      [customerId]
    );

    if (activeRows[0].cnt > 0) {
      return res.status(409).json({
        success: false,
        message: 'Cannot delete customer while they have an active parked vehicle.'
      });
    }

    const [result] = await pool.query('DELETE FROM customer WHERE customer_id = ?', [customerId]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found.' });
    }

    res.json({ success: true, message: 'Customer deleted successfully.' });
  } catch (err) {
    return handleDbError(res, err, 'Failed to delete customer.');
  }
});

export default router;
