-- ============================================================================
-- ParkFlow Parking Management System - Triggers
-- ============================================================================

USE parking_management_db;

DROP TRIGGER IF EXISTS trg_slot_occupied_after_assignment;
DROP TRIGGER IF EXISTS trg_slot_available_after_exit;

DELIMITER //

-- ----------------------------------------------------------------------------
-- Trigger 1: Set slot status to 'Occupied' when an active assignment is recorded
-- ----------------------------------------------------------------------------
CREATE TRIGGER trg_slot_occupied_after_assignment
AFTER INSERT ON slot_assignment
FOR EACH ROW
BEGIN
  IF NEW.assignment_status = 'Active' THEN
    UPDATE parking_slot
       SET status = 'Occupied'
     WHERE slot_id = NEW.slot_id;
  END IF;
END //

-- ----------------------------------------------------------------------------
-- Trigger 2: Set slot status to 'Available' after a valid vehicle exit
-- ----------------------------------------------------------------------------
CREATE TRIGGER trg_slot_available_after_exit
AFTER UPDATE ON parking_transaction
FOR EACH ROW
BEGIN
  IF OLD.status = 'Active'
     AND NEW.status = 'Completed'
     AND NEW.exit_time IS NOT NULL
     AND NEW.slot_id IS NOT NULL THEN
    UPDATE parking_slot
       SET status = 'Available'
     WHERE slot_id = NEW.slot_id;
  END IF;
END //

DELIMITER ;
