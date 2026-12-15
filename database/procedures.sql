-- ============================================================================
-- ParkFlow Parking Management System - Stored Procedures
-- ============================================================================

USE parking_management_db;

DROP PROCEDURE IF EXISTS sp_AssignParkingSlot;
DROP PROCEDURE IF EXISTS sp_RegisterVehicleEntry;
DROP PROCEDURE IF EXISTS sp_ProcessVehicleExit;
DROP PROCEDURE IF EXISTS sp_RegisterSubscription;

DELIMITER //

-- ----------------------------------------------------------------------------
-- 1. sp_AssignParkingSlot
-- Assigns an Available slot matching the vehicle's type (and optional zone).
-- Records an Active slot_assignment row, firing trg_slot_occupied_after_assignment.
-- ----------------------------------------------------------------------------
CREATE PROCEDURE sp_AssignParkingSlot(
  IN  p_transaction_id INT,
  IN  p_vehicle_type   VARCHAR(20),
  IN  p_zone_id        INT,
  OUT p_slot_id        INT,
  OUT p_slot_code      VARCHAR(20)
)
BEGIN
  DECLARE v_tx_status      VARCHAR(20)  DEFAULT NULL;
  DECLARE v_tx_vehicle_id  INT          DEFAULT NULL;
  DECLARE v_actual_type    VARCHAR(20)  DEFAULT NULL;
  DECLARE v_type_slot_cnt  INT          DEFAULT 0;
  DECLARE v_zone_label     VARCHAR(80)  DEFAULT 'any active zone';
  DECLARE v_err_msg        VARCHAR(255) DEFAULT '';

  SELECT t.status, t.vehicle_id, v.vehicle_type
    INTO v_tx_status, v_tx_vehicle_id, v_actual_type
    FROM parking_transaction t
    JOIN vehicle v ON v.vehicle_id = t.vehicle_id
   WHERE t.transaction_id = p_transaction_id
   LIMIT 1;

  IF v_tx_status IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Assignment failed: Parking transaction not found.';
  END IF;

  IF v_tx_status <> 'Active' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Assignment failed: Cannot assign a slot to a closed transaction.';
  END IF;

  IF p_vehicle_type IS NOT NULL AND p_vehicle_type <> v_actual_type THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Vehicle type mismatch: Requested slot type does not match vehicle type.';
  END IF;

  IF p_zone_id IS NOT NULL THEN
    SET v_zone_label = NULL;

    SELECT CONCAT(zone_code, ' (', zone_name, ')')
      INTO v_zone_label
      FROM parking_zone
     WHERE zone_id = p_zone_id
       AND is_active = 1
     LIMIT 1;

    IF v_zone_label IS NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Selected parking zone does not exist or is inactive.';
    END IF;
  END IF;

  -- Lock and pick the first Available slot matching vehicle_type
  SELECT ps.slot_id, ps.slot_code
    INTO p_slot_id, p_slot_code
    FROM parking_slot ps
    JOIN parking_zone pz ON pz.zone_id = ps.zone_id
   WHERE pz.is_active = 1
     AND ps.status = 'Available'
     AND ps.slot_type = v_actual_type
     AND (p_zone_id IS NULL OR ps.zone_id = p_zone_id)
   ORDER BY pz.zone_code ASC, ps.slot_code ASC
   LIMIT 1
   FOR UPDATE;

  IF p_slot_id IS NULL THEN
    SELECT COUNT(*)
      INTO v_type_slot_cnt
      FROM parking_slot ps
      JOIN parking_zone pz ON pz.zone_id = ps.zone_id
     WHERE pz.is_active = 1
       AND ps.slot_type = v_actual_type
       AND (p_zone_id IS NULL OR ps.zone_id = p_zone_id);

    IF v_type_slot_cnt = 0 THEN
      SET v_err_msg = CONCAT('No ', v_actual_type, '-compatible slots exist in ', v_zone_label, '.');
    ELSE
      SET v_err_msg = CONCAT('No available ', v_actual_type, ' slots in ', v_zone_label, ' (zone is full).');
    END IF;

    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = v_err_msg;
  END IF;

  UPDATE parking_transaction
     SET slot_id = p_slot_id
   WHERE transaction_id = p_transaction_id;

  -- Trigger trg_slot_occupied_after_assignment sets parking_slot.status = 'Occupied'
  INSERT INTO slot_assignment (transaction_id, slot_id, assigned_at, assignment_status)
  VALUES (p_transaction_id, p_slot_id, NOW(), 'Active');
END //

-- ----------------------------------------------------------------------------
-- 2. sp_RegisterVehicleEntry
-- Registers vehicle entry, blocks duplicate active sessions, recognizes
-- active subscriptions by date, and delegates slot assignment.
-- ----------------------------------------------------------------------------
CREATE PROCEDURE sp_RegisterVehicleEntry(
  IN p_plate_number VARCHAR(20),
  IN p_vehicle_type VARCHAR(20),
  IN p_customer_id  INT,
  IN p_zone_id      INT,
  IN p_notes        VARCHAR(255)
)
BEGIN
  DECLARE v_plate               VARCHAR(20);
  DECLARE v_vehicle_id          INT          DEFAULT NULL;
  DECLARE v_existing_type       VARCHAR(20)  DEFAULT NULL;
  DECLARE v_existing_cust_id    INT          DEFAULT NULL;
  DECLARE v_effective_cust_id   INT          DEFAULT NULL;
  DECLARE v_active_tx_count     INT          DEFAULT 0;
  DECLARE v_rate_exists         INT          DEFAULT 0;
  DECLARE v_customer_exists     INT          DEFAULT 0;
  DECLARE v_sub_status          VARCHAR(20)  DEFAULT 'Invalid';
  DECLARE v_subscription_id     INT          DEFAULT NULL;
  DECLARE v_sub_vehicle_type    VARCHAR(20)  DEFAULT NULL;
  DECLARE v_transaction_id      INT          DEFAULT NULL;
  DECLARE v_ticket_code         VARCHAR(30)  DEFAULT '';
  DECLARE v_slot_id             INT          DEFAULT NULL;
  DECLARE v_slot_code           VARCHAR(20)  DEFAULT NULL;
  DECLARE v_entry_message       VARCHAR(255) DEFAULT '';

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  SET v_plate = UPPER(TRIM(IFNULL(p_plate_number, '')));

  IF v_plate = '' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Plate number is required.';
  END IF;

  SELECT COUNT(*)
    INTO v_rate_exists
    FROM rate
   WHERE vehicle_type = p_vehicle_type;

  IF v_rate_exists = 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Invalid vehicle type selected.';
  END IF;

  IF p_customer_id IS NOT NULL THEN
    SELECT COUNT(*)
      INTO v_customer_exists
      FROM customer
     WHERE customer_id = p_customer_id;

    IF v_customer_exists = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Selected customer does not exist.';
    END IF;
  END IF;

  START TRANSACTION;

  -- Check if vehicle is already registered
  SELECT vehicle_id, vehicle_type, customer_id
    INTO v_vehicle_id, v_existing_type, v_existing_cust_id
    FROM vehicle
   WHERE plate_number = v_plate
   LIMIT 1;

  IF v_vehicle_id IS NOT NULL THEN
    IF v_existing_type <> p_vehicle_type THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Vehicle type mismatch: This plate is already registered under a different vehicle type.';
    END IF;

    SET v_effective_cust_id = IFNULL(p_customer_id, v_existing_cust_id);

    IF p_customer_id IS NOT NULL AND v_existing_cust_id IS NULL THEN
      UPDATE vehicle
         SET customer_id = p_customer_id
       WHERE vehicle_id = v_vehicle_id;
    END IF;
  ELSE
    SET v_effective_cust_id = p_customer_id;

    INSERT INTO vehicle (customer_id, plate_number, vehicle_type)
    VALUES (v_effective_cust_id, v_plate, p_vehicle_type);

    SET v_vehicle_id = LAST_INSERT_ID();
  END IF;

  -- Block duplicate active entry for the same vehicle
  SELECT COUNT(*)
    INTO v_active_tx_count
    FROM parking_transaction
   WHERE vehicle_id = v_vehicle_id
     AND status = 'Active';

  IF v_active_tx_count > 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Duplicate entry blocked: Vehicle already has an active parking transaction.';
  END IF;

  -- Compute subscription status by date if customer is linked
  IF v_effective_cust_id IS NOT NULL THEN
    SET v_sub_status = fn_CheckSubscriptionStatus(v_effective_cust_id, CURDATE());

    IF v_sub_status = 'Active' THEN
      SELECT subscription_id, vehicle_type
        INTO v_subscription_id, v_sub_vehicle_type
        FROM subscription
       WHERE customer_id = v_effective_cust_id
         AND is_cancelled = 0
         AND CURDATE() BETWEEN start_date AND end_date
       ORDER BY end_date DESC
       LIMIT 1;

      IF v_sub_vehicle_type <> p_vehicle_type THEN
        SET v_subscription_id = NULL;
        SET v_entry_message = CONCAT('Vehicle entered. Customer subscription is for ', v_sub_vehicle_type, '; standard rate applies for ', p_vehicle_type, '.');
      ELSE
        SET v_entry_message = 'Vehicle entered. Active subscription recognized — parking fee waived.';
      END IF;
    ELSEIF v_sub_status = 'Expired' THEN
      SET v_entry_message = 'Vehicle entered. Customer subscription is expired — standard hourly rate applies.';
    ELSE
      SET v_entry_message = 'Vehicle entered at standard hourly rate.';
    END IF;
  ELSE
    SET v_sub_status = 'None';
    SET v_entry_message = 'Walk-in vehicle entered at standard hourly rate.';
  END IF;

  SET v_ticket_code = CONCAT('TKT-', DATE_FORMAT(NOW(), '%y%m%d%H%i%s'), '-', LPAD(v_vehicle_id, 3, '0'));

  INSERT INTO parking_transaction (
    ticket_code,
    vehicle_id,
    customer_id,
    subscription_id,
    entry_time,
    status,
    notes
  )
  VALUES (
    v_ticket_code,
    v_vehicle_id,
    v_effective_cust_id,
    v_subscription_id,
    NOW(),
    'Active',
    NULLIF(TRIM(IFNULL(p_notes, '')), '')
  );

  SET v_transaction_id = LAST_INSERT_ID();

  -- Assign matching available parking slot (rolls back if unavailable)
  CALL sp_AssignParkingSlot(v_transaction_id, p_vehicle_type, p_zone_id, v_slot_id, v_slot_code);

  COMMIT;

  SELECT
    t.transaction_id,
    t.ticket_code,
    v.plate_number,
    v.vehicle_type,
    c.customer_id,
    IFNULL(c.full_name, 'Walk-in Driver') AS customer_name,
    ps.slot_id,
    ps.slot_code,
    pz.zone_code,
    pz.zone_name,
    t.entry_time,
    t.subscription_id,
    v_sub_status AS subscription_status,
    v_entry_message AS message
  FROM parking_transaction t
  JOIN vehicle v ON v.vehicle_id = t.vehicle_id
  LEFT JOIN customer c ON c.customer_id = t.customer_id
  JOIN parking_slot ps ON ps.slot_id = t.slot_id
  JOIN parking_zone pz ON pz.zone_id = ps.zone_id
  WHERE t.transaction_id = v_transaction_id;
END //

-- ----------------------------------------------------------------------------
-- 3. sp_ProcessVehicleExit
-- Calculates duration and fee via fn_CalculateParkingFee, records payment,
-- closes transaction, and triggers slot release back to Available.
-- ----------------------------------------------------------------------------
CREATE PROCEDURE sp_ProcessVehicleExit(
  IN p_plate_number   VARCHAR(20),
  IN p_payment_method VARCHAR(20),
  IN p_amount_paid    DECIMAL(10,2)
)
BEGIN
  DECLARE v_plate            VARCHAR(20);
  DECLARE v_tx_id            INT           DEFAULT NULL;
  DECLARE v_slot_id          INT           DEFAULT NULL;
  DECLARE v_vehicle_type     VARCHAR(20)   DEFAULT NULL;
  DECLARE v_sub_id           INT           DEFAULT NULL;
  DECLARE v_entry_time       DATETIME      DEFAULT NULL;
  DECLARE v_exit_time        DATETIME      DEFAULT NULL;
  DECLARE v_duration_min     INT           DEFAULT 0;
  DECLARE v_amount_due       DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_final_paid       DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_final_method     VARCHAR(20)   DEFAULT 'Cash';

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  SET v_plate = UPPER(TRIM(IFNULL(p_plate_number, '')));

  IF v_plate = '' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Plate number is required to process exit.';
  END IF;

  START TRANSACTION;

  SELECT t.transaction_id, t.slot_id, v.vehicle_type, t.subscription_id, t.entry_time
    INTO v_tx_id, v_slot_id, v_vehicle_type, v_sub_id, v_entry_time
    FROM parking_transaction t
    JOIN vehicle v ON v.vehicle_id = t.vehicle_id
   WHERE v.plate_number = v_plate
     AND t.status = 'Active'
   ORDER BY t.entry_time DESC
   LIMIT 1
   FOR UPDATE;

  IF v_tx_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'No active parking transaction found for this plate number.';
  END IF;

  SET v_exit_time = NOW();
  SET v_duration_min = TIMESTAMPDIFF(MINUTE, v_entry_time, v_exit_time);
  SET v_amount_due = fn_CalculateParkingFee(v_vehicle_type, v_entry_time, v_exit_time, v_sub_id);

  IF v_sub_id IS NOT NULL AND v_amount_due = 0.00 THEN
    SET v_final_method = 'Subscription';
    SET v_final_paid = 0.00;
  ELSE
    SET v_final_method = IF(p_payment_method IN ('Cash', 'Card', 'GCash'), p_payment_method, 'Cash');
    SET v_final_paid = IFNULL(p_amount_paid, v_amount_due);

    IF v_final_paid < v_amount_due THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Insufficient payment: Amount paid is less than the amount due.';
    END IF;
  END IF;

  -- Mark slot assignment as Released
  UPDATE slot_assignment
     SET assignment_status = 'Released',
         released_at = v_exit_time
   WHERE transaction_id = v_tx_id
     AND assignment_status = 'Active';

  -- Complete transaction (fires trg_slot_available_after_exit)
  UPDATE parking_transaction
     SET exit_time        = v_exit_time,
         duration_minutes = v_duration_min,
         amount_due       = v_amount_due,
         amount_paid      = v_final_paid,
         payment_method   = v_final_method,
         status           = 'Completed'
   WHERE transaction_id = v_tx_id;

  COMMIT;

  SELECT
    t.transaction_id,
    t.ticket_code,
    v.plate_number,
    v.vehicle_type,
    IFNULL(c.full_name, 'Walk-in Driver') AS customer_name,
    ps.slot_code,
    pz.zone_name,
    t.entry_time,
    t.exit_time,
    t.duration_minutes,
    t.amount_due,
    t.amount_paid,
    ROUND(GREATEST(t.amount_paid - t.amount_due, 0), 2) AS change_amount,
    t.payment_method,
    (t.subscription_id IS NOT NULL AND t.amount_due = 0.00) AS subscription_applied,
    'Exit processed successfully. Slot released to Available.' AS message
  FROM parking_transaction t
  JOIN vehicle v ON v.vehicle_id = t.vehicle_id
  LEFT JOIN customer c ON c.customer_id = t.customer_id
  LEFT JOIN parking_slot ps ON ps.slot_id = t.slot_id
  LEFT JOIN parking_zone pz ON pz.zone_id = ps.zone_id
  WHERE t.transaction_id = v_tx_id;
END //

-- ----------------------------------------------------------------------------
-- 4. sp_RegisterSubscription
-- Registers a new subscription while blocking invalid dates and overlapping plans.
-- ----------------------------------------------------------------------------
CREATE PROCEDURE sp_RegisterSubscription(
  IN p_customer_id  INT,
  IN p_plan_name    VARCHAR(80),
  IN p_vehicle_type VARCHAR(20),
  IN p_start_date   DATE,
  IN p_end_date     DATE,
  IN p_monthly_fee  DECIMAL(10,2),
  IN p_notes        VARCHAR(255)
)
BEGIN
  DECLARE v_customer_exists INT DEFAULT 0;
  DECLARE v_rate_exists     INT DEFAULT 0;
  DECLARE v_overlap_count   INT DEFAULT 0;
  DECLARE v_new_sub_id      INT DEFAULT NULL;

  SELECT COUNT(*)
    INTO v_customer_exists
    FROM customer
   WHERE customer_id = p_customer_id;

  IF v_customer_exists = 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Customer does not exist.';
  END IF;

  SELECT COUNT(*)
    INTO v_rate_exists
    FROM rate
   WHERE vehicle_type = p_vehicle_type;

  IF v_rate_exists = 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Invalid vehicle type for subscription.';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Invalid subscription period: End date must be on or after start date.';
  END IF;

  IF p_monthly_fee IS NULL OR p_monthly_fee < 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Subscription fee cannot be negative.';
  END IF;

  -- Prevent overlapping non-cancelled subscriptions for the same customer
  SELECT COUNT(*)
    INTO v_overlap_count
    FROM subscription
   WHERE customer_id = p_customer_id
     AND is_cancelled = 0
     AND NOT (end_date < p_start_date OR start_date > p_end_date);

  IF v_overlap_count > 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Overlapping subscription blocked: Customer already has a subscription within the selected date range.';
  END IF;

  INSERT INTO subscription (
    customer_id,
    plan_name,
    vehicle_type,
    start_date,
    end_date,
    monthly_fee,
    notes
  )
  VALUES (
    p_customer_id,
    TRIM(IFNULL(NULLIF(p_plan_name, ''), 'Monthly Pass')),
    p_vehicle_type,
    p_start_date,
    p_end_date,
    p_monthly_fee,
    NULLIF(TRIM(IFNULL(p_notes, '')), '')
  );

  SET v_new_sub_id = LAST_INSERT_ID();

  SELECT
    s.subscription_id,
    s.customer_id,
    c.full_name,
    s.plan_name,
    s.vehicle_type,
    s.start_date,
    s.end_date,
    s.monthly_fee,
    CASE
      WHEN s.is_cancelled = 1 THEN 'Invalid'
      WHEN CURDATE() BETWEEN s.start_date AND s.end_date THEN 'Active'
      WHEN s.end_date < CURDATE() THEN 'Expired'
      ELSE 'Invalid'
    END AS computed_status,
    'Subscription registered successfully.' AS message
  FROM subscription s
  JOIN customer c ON c.customer_id = s.customer_id
  WHERE s.subscription_id = v_new_sub_id;
END //

DELIMITER ;
