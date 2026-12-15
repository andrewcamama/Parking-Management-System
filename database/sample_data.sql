-- ============================================================================
-- ParkFlow Parking Management System - Sample Data & Business Rule Test Cases
-- ============================================================================

USE parking_management_db;

-- 1. Rates (PHP currency or generic currency units)
INSERT INTO rate (vehicle_type, base_hours, base_fee, hourly_rate, daily_max_fee, grace_minutes) VALUES
  ('Motorcycle', 2,  30.00, 15.00, 180.00, 15),
  ('Car',        2,  50.00, 25.00, 350.00, 15),
  ('SUV',        2,  65.00, 30.00, 420.00, 15),
  ('Van',        2,  80.00, 35.00, 500.00, 15),
  ('Truck',      2, 120.00, 50.00, 800.00, 10);

-- 2. Parking Zones
INSERT INTO parking_zone (zone_code, zone_name, floor_level, description, is_active) VALUES
  ('Z-A', 'Zone A — Main Ground',     'Level 1', 'Primary passenger car and motorcycle bays near North Gate', 1),
  ('Z-B', 'Zone B — Covered Deck',    'Level 2', 'Covered sedan and SUV bays with direct elevator access', 1),
  ('Z-C', 'Zone C — Heavy & Utility', 'Ground',  'High-clearance bays for vans and light commercial trucks', 1);

-- 3. Parking Slots (Notice Z-C has only 1 Van slot and 1 Truck slot to demonstrate full-zone tests)
INSERT INTO parking_slot (zone_id, slot_code, slot_type, capacity_weight_kg, status) VALUES
  -- Zone A (Motorcycle & Car)
  (1, 'A-M01', 'Motorcycle', 400,  'Available'),
  (1, 'A-M02', 'Motorcycle', 400,  'Available'),
  (1, 'A-M03', 'Motorcycle', 400,  'Available'),
  (1, 'A-C01', 'Car',        2200, 'Available'),
  (1, 'A-C02', 'Car',        2200, 'Available'),
  (1, 'A-C03', 'Car',        2200, 'Available'),
  (1, 'A-C04', 'Car',        2200, 'Available'),
  -- Zone B (Car & SUV)
  (2, 'B-C01', 'Car',        2200, 'Available'),
  (2, 'B-C02', 'Car',        2200, 'Available'),
  (2, 'B-S01', 'SUV',        3000, 'Available'),
  (2, 'B-S02', 'SUV',        3000, 'Available'),
  (2, 'B-S03', 'SUV',        3000, 'Maintenance'),
  -- Zone C (Van & Truck - small capacity to easily test Full Zone scenario)
  (3, 'C-V01', 'Van',        3800, 'Available'),
  (3, 'C-T01', 'Truck',      7500, 'Available');

-- 4. Customers
INSERT INTO customer (full_name, phone, email, address) VALUES
  ('Marco Santos',      '0917-555-0101', 'marco.santos@example.com',    '14 Mabini St, Quezon City'),
  ('Clarisse Mendoza',  '0918-555-0142', 'clarisse.mendoza@example.com','88 Ayala Ave, Makati'),
  ('Rafael Villanueva', '0920-555-0198', 'rafael.v@example.com',        '27 Katipunan Ave, Quezon City'),
  ('Hannah Reyes',      '0919-555-0211', 'hannah.reyes@example.com',    '5 Shaw Blvd, Mandaluyong'),
  ('Devon Cruz',        '0927-555-0277', 'devon.cruz@example.com',      '102 Ortigas Center, Pasig');

-- 5. Vehicles
INSERT INTO vehicle (customer_id, plate_number, vehicle_type, brand_model, color) VALUES
  (1, 'ABC-1234', 'Car',        'Toyota Vios',      'Silver'),
  (2, 'XYZ-9876', 'SUV',        'Mazda CX-5',       'Soul Red'),
  (3, 'MOT-4521', 'Motorcycle', 'Yamaha NMAX 155',  'Matte Black'),
  (4, 'VAN-7740', 'Van',        'Toyota Hiace',     'White'),
  (5, 'TRK-3310', 'Truck',      'Isuzu Elf',        'Blue');

-- 6. Subscriptions
-- Customer 1: Active subscription (covers today)
-- Customer 2: Expired subscription (ended 10 days ago - computed dynamically by date)
-- Customer 4: Active subscription for Van
INSERT INTO subscription (customer_id, plan_name, vehicle_type, start_date, end_date, monthly_fee, notes) VALUES
  (1, 'Monthly Commuter Pass', 'Car', DATE_SUB(CURDATE(), INTERVAL 10 DAY), DATE_ADD(CURDATE(), INTERVAL 20 DAY), 2500.00, 'Active weekday & weekend pass'),
  (2, 'Executive SUV Pass',    'SUV', DATE_SUB(CURDATE(), INTERVAL 40 DAY), DATE_SUB(CURDATE(), INTERVAL 10 DAY), 3200.00, 'Expired pass for date-check testing'),
  (4, 'Fleet Van Monthly',     'Van', DATE_SUB(CURDATE(), INTERVAL 5 DAY),  DATE_ADD(CURDATE(), INTERVAL 25 DAY), 3800.00, 'Commercial delivery van pass');

-- 7. Seed Initial Active & Completed Transactions via Stored Procedures
-- Active Entry 1: ABC-1234 (Car, Active Subscriber Marco Santos -> A-C01)
CALL sp_RegisterVehicleEntry('ABC-1234', 'Car', 1, 1, 'Morning shift arrival');
-- Backdate entry_time slightly to show realistic duration on dashboard/exit
UPDATE parking_transaction SET entry_time = DATE_SUB(NOW(), INTERVAL 155 MINUTE) WHERE ticket_code LIKE 'TKT-%' AND vehicle_id = 1;

-- Active Entry 2: XYZ-9876 (SUV, Expired Subscriber Clarisse Mendoza -> B-S01)
CALL sp_RegisterVehicleEntry('XYZ-9876', 'SUV', 2, 2, 'Client meeting - expired pass test');
UPDATE parking_transaction SET entry_time = DATE_SUB(NOW(), INTERVAL 210 MINUTE) WHERE vehicle_id = 2 AND status = 'Active';

-- Active Entry 3: VAN-7740 (Van -> fills the only Van slot C-V01 to demonstrate Full Zone)
CALL sp_RegisterVehicleEntry('VAN-7740', 'Van', 4, 3, 'Cargo drop-off');
UPDATE parking_transaction SET entry_time = DATE_SUB(NOW(), INTERVAL 45 MINUTE) WHERE vehicle_id = 4 AND status = 'Active';

-- Completed Sample Transaction (Motorcycle MOT-4521 enters and exits)
CALL sp_RegisterVehicleEntry('MOT-4521', 'Motorcycle', 3, 1, 'Quick errand');
UPDATE parking_transaction SET entry_time = DATE_SUB(NOW(), INTERVAL 190 MINUTE) WHERE vehicle_id = 3 AND status = 'Active';
CALL sp_ProcessVehicleExit('MOT-4521', 'GCash', 100.00);

-- ============================================================================
-- VERIFICATION & EDGE-CASE TEST QUERIES (Run manually in Workbench/phpMyAdmin)
-- ============================================================================
-- Test 1: Check computed subscription statuses (Active vs Expired vs Invalid)
SELECT
  c.customer_id,
  c.full_name,
  fn_CheckSubscriptionStatus(c.customer_id, CURDATE()) AS computed_status
FROM customer c;

-- Test 2: Duplicate Entry (Expect SQLSTATE 45000: Duplicate entry blocked)
-- CALL sp_RegisterVehicleEntry('ABC-1234', 'Car', 1, 1, 'Duplicate test');

-- Test 3: Full Zone for Van (C-V01 is already Occupied by VAN-7740; Expect SQLSTATE 45000)
-- CALL sp_RegisterVehicleEntry('VAN-9999', 'Van', NULL, 3, 'Full zone test');

-- Test 4: Wrong Vehicle Type for Zone (Try putting a Truck in Zone B which only has Car/SUV; Expect SQLSTATE 45000)
-- CALL sp_RegisterVehicleEntry('TRK-8888', 'Truck', NULL, 2, 'Wrong vehicle type for zone');

-- Test 5: Overlapping Subscription (Customer 1 already has an active sub covering CURDATE; Expect SQLSTATE 45000)
-- CALL sp_RegisterSubscription(1, 'Duplicate Overlap', 'Car', CURDATE(), DATE_ADD(CURDATE(), INTERVAL 30 DAY), 2500.00, 'Should fail');
