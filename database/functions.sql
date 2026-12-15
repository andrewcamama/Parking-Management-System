-- ============================================================================
-- ParkFlow Parking Management System - Stored Functions
-- ============================================================================

USE parking_management_db;

DROP FUNCTION IF EXISTS fn_CheckSubscriptionStatus;
DROP FUNCTION IF EXISTS fn_CalculateParkingFee;

DELIMITER //

-- ----------------------------------------------------------------------------
-- fn_CheckSubscriptionStatus
-- Computes subscription status dynamically by date (no trigger dependency).
-- Returns: 'Active' | 'Expired' | 'Invalid'
-- ----------------------------------------------------------------------------
CREATE FUNCTION fn_CheckSubscriptionStatus(
  p_customer_id INT,
  p_check_date  DATE
)
RETURNS VARCHAR(20)
READS SQL DATA
BEGIN
  DECLARE v_customer_exists INT DEFAULT 0;
  DECLARE v_active_count    INT DEFAULT 0;
  DECLARE v_expired_count   INT DEFAULT 0;
  DECLARE v_effective_date  DATE;

  IF p_customer_id IS NULL THEN
    RETURN 'Invalid';
  END IF;

  SET v_effective_date = IFNULL(p_check_date, CURDATE());

  SELECT COUNT(*)
    INTO v_customer_exists
    FROM customer
   WHERE customer_id = p_customer_id;

  IF v_customer_exists = 0 THEN
    RETURN 'Invalid';
  END IF;

  -- Check for an active non-cancelled subscription covering the check date
  SELECT COUNT(*)
    INTO v_active_count
    FROM subscription
   WHERE customer_id = p_customer_id
     AND is_cancelled = 0
     AND v_effective_date BETWEEN start_date AND end_date;

  IF v_active_count > 0 THEN
    RETURN 'Active';
  END IF;

  -- Check if the customer had at least one past subscription that has ended
  SELECT COUNT(*)
    INTO v_expired_count
    FROM subscription
   WHERE customer_id = p_customer_id
     AND is_cancelled = 0
     AND end_date < v_effective_date;

  IF v_expired_count > 0 THEN
    RETURN 'Expired';
  END IF;

  -- No valid active or expired subscription found (cancelled, future-only, or none)
  RETURN 'Invalid';
END //

-- ----------------------------------------------------------------------------
-- fn_CalculateParkingFee
-- Computes parking fee from duration, vehicle type rates, grace period,
-- daily max cap, and active subscription coverage.
-- ----------------------------------------------------------------------------
CREATE FUNCTION fn_CalculateParkingFee(
  p_vehicle_type    VARCHAR(20),
  p_entry_time      DATETIME,
  p_exit_time       DATETIME,
  p_subscription_id INT
)
RETURNS DECIMAL(10,2)
READS SQL DATA
BEGIN
  DECLARE v_sub_valid      INT           DEFAULT 0;
  DECLARE v_base_hours     INT           DEFAULT 2;
  DECLARE v_base_fee       DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_hourly_rate    DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_daily_max_fee  DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_grace_minutes  INT           DEFAULT 15;
  DECLARE v_total_minutes  INT           DEFAULT 0;
  DECLARE v_billed_hours   INT           DEFAULT 0;
  DECLARE v_full_days      INT           DEFAULT 0;
  DECLARE v_rem_hours      INT           DEFAULT 0;
  DECLARE v_rem_fee        DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_total_fee      DECIMAL(10,2) DEFAULT 0.00;

  IF p_entry_time IS NULL OR p_exit_time IS NULL OR p_exit_time < p_entry_time THEN
    RETURN 0.00;
  END IF;

  -- Verify if attached subscription covers this session by date & vehicle type
  IF p_subscription_id IS NOT NULL THEN
    SELECT COUNT(*)
      INTO v_sub_valid
      FROM subscription
     WHERE subscription_id = p_subscription_id
       AND is_cancelled = 0
       AND vehicle_type = p_vehicle_type
       AND DATE(p_entry_time) BETWEEN start_date AND end_date;

    IF v_sub_valid > 0 THEN
      RETURN 0.00;
    END IF;
  END IF;

  -- Fetch rate configuration for the vehicle type
  SELECT base_hours, base_fee, hourly_rate, daily_max_fee, grace_minutes
    INTO v_base_hours, v_base_fee, v_hourly_rate, v_daily_max_fee, v_grace_minutes
    FROM rate
   WHERE vehicle_type = p_vehicle_type
   LIMIT 1;

  SET v_total_minutes = TIMESTAMPDIFF(MINUTE, p_entry_time, p_exit_time);

  -- Free exit within grace period
  IF v_total_minutes <= v_grace_minutes THEN
    RETURN 0.00;
  END IF;

  SET v_billed_hours = CEIL(v_total_minutes / 60.0);

  IF v_billed_hours <= 24 THEN
    IF v_billed_hours <= v_base_hours THEN
      SET v_total_fee = v_base_fee;
    ELSE
      SET v_total_fee = v_base_fee + ((v_billed_hours - v_base_hours) * v_hourly_rate);
    END IF;

    IF v_total_fee > v_daily_max_fee THEN
      SET v_total_fee = v_daily_max_fee;
    END IF;
  ELSE
    -- Multi-day calculation capped per 24-hour block
    SET v_full_days = FLOOR(v_billed_hours / 24);
    SET v_rem_hours = MOD(v_billed_hours, 24);

    IF v_rem_hours = 0 THEN
      SET v_rem_fee = 0.00;
    ELSEIF v_rem_hours <= v_base_hours THEN
      SET v_rem_fee = v_base_fee;
    ELSE
      SET v_rem_fee = v_base_fee + ((v_rem_hours - v_base_hours) * v_hourly_rate);
    END IF;

    IF v_rem_fee > v_daily_max_fee THEN
      SET v_rem_fee = v_daily_max_fee;
    END IF;

    SET v_total_fee = (v_full_days * v_daily_max_fee) + v_rem_fee;
  END IF;

  RETURN ROUND(v_total_fee, 2);
END //

DELIMITER ;
