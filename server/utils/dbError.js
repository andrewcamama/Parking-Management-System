/**
 * Translates MySQL stored procedure SIGNAL errors and connection errors
 * into clean HTTP status codes and user-readable messages.
 */
export function handleDbError(res, err, fallbackMessage = 'Database operation failed.') {
  console.error('[DB Error]', err?.code || err?.errno, err?.sqlMessage || err?.message);

  // User-defined SIGNAL SQLSTATE '45000' from stored procedures/triggers
  if (err?.sqlState === '45000' || err?.errno === 1644) {
    return res.status(400).json({
      success: false,
      code: 'BUSINESS_RULE_VIOLATION',
      message: err.sqlMessage || err.message
    });
  }

  // Unique constraint violations (e.g., duplicate email or plate)
  if (err?.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_RECORD',
      message: 'A record with this unique value already exists.'
    });
  }

  // Foreign key restriction
  if (err?.code === 'ER_ROW_IS_REFERENCED_2' || err?.code === 'ER_NO_REFERENCED_ROW_2') {
    return res.status(409).json({
      success: false,
      code: 'CONSTRAINT_ERROR',
      message: 'Operation blocked because this record is linked to active parking records.'
    });
  }

  // MySQL connectivity / setup errors
  if (
    err?.code === 'ECONNREFUSED' ||
    err?.code === 'ER_ACCESS_DENIED_ERROR' ||
    err?.code === 'ER_BAD_DB_ERROR' ||
    err?.code === 'ENOTFOUND'
  ) {
    return res.status(503).json({
      success: false,
      code: 'DB_UNAVAILABLE',
      message:
        'Cannot connect to MySQL. Ensure XAMPP/MySQL is running, parking_management_db is imported, and .env credentials are configured.'
    });
  }

  return res.status(500).json({
    success: false,
    code: 'SERVER_ERROR',
    message: err?.sqlMessage || fallbackMessage
  });
}
