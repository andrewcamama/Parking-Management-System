-- ============================================================================
-- ParkFlow Parking Management System - Database Schema
-- Compatible with MySQL 8.0+ (MySQL Workbench) & MariaDB 10.4+ (XAMPP)
-- ============================================================================

CREATE DATABASE IF NOT EXISTS parking_management_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE parking_management_db;

-- Drop tables in reverse dependency order for clean re-initialization
DROP TABLE IF EXISTS slot_assignment;
DROP TABLE IF EXISTS parking_transaction;
DROP TABLE IF EXISTS subscription;
DROP TABLE IF EXISTS parking_slot;
DROP TABLE IF EXISTS parking_zone;
DROP TABLE IF EXISTS rate;
DROP TABLE IF EXISTS vehicle;
DROP TABLE IF EXISTS customer;

-- ----------------------------------------------------------------------------
-- 1. Customer Table
-- ----------------------------------------------------------------------------
CREATE TABLE customer (
  customer_id INT AUTO_INCREMENT PRIMARY KEY,
  full_name   VARCHAR(120) NOT NULL,
  phone       VARCHAR(30)  NOT NULL,
  email       VARCHAR(120) NULL UNIQUE,
  address     VARCHAR(255) NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. Vehicle Table
-- ----------------------------------------------------------------------------
CREATE TABLE vehicle (
  vehicle_id   INT AUTO_INCREMENT PRIMARY KEY,
  customer_id  INT NULL,
  plate_number VARCHAR(20) NOT NULL UNIQUE,
  vehicle_type ENUM('Motorcycle', 'Car', 'SUV', 'Van', 'Truck') NOT NULL,
  brand_model  VARCHAR(100) NULL,
  color        VARCHAR(40)  NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_vehicle_customer
    FOREIGN KEY (customer_id) REFERENCES customer(customer_id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. Rate Table (Pricing rules per vehicle type)
-- ----------------------------------------------------------------------------
CREATE TABLE rate (
  rate_id       INT AUTO_INCREMENT PRIMARY KEY,
  vehicle_type  ENUM('Motorcycle', 'Car', 'SUV', 'Van', 'Truck') NOT NULL UNIQUE,
  base_hours    INT           NOT NULL DEFAULT 2,
  base_fee      DECIMAL(10,2) NOT NULL,
  hourly_rate   DECIMAL(10,2) NOT NULL,
  daily_max_fee DECIMAL(10,2) NOT NULL,
  grace_minutes INT           NOT NULL DEFAULT 15,
  updated_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT chk_rate_positive CHECK (
    base_hours > 0 AND base_fee >= 0 AND hourly_rate >= 0 AND daily_max_fee >= base_fee AND grace_minutes >= 0
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. Parking Zone / Area Table
-- ----------------------------------------------------------------------------
CREATE TABLE parking_zone (
  zone_id     INT AUTO_INCREMENT PRIMARY KEY,
  zone_code   VARCHAR(10)  NOT NULL UNIQUE,
  zone_name   VARCHAR(80)  NOT NULL,
  floor_level VARCHAR(30)  NOT NULL,
  description VARCHAR(255) NULL,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. Parking Slot Table
-- ----------------------------------------------------------------------------
CREATE TABLE parking_slot (
  slot_id            INT AUTO_INCREMENT PRIMARY KEY,
  zone_id            INT NOT NULL,
  slot_code          VARCHAR(20) NOT NULL UNIQUE,
  slot_type          ENUM('Motorcycle', 'Car', 'SUV', 'Van', 'Truck') NOT NULL,
  capacity_weight_kg INT NOT NULL DEFAULT 2500,
  status             ENUM('Available', 'Occupied', 'Maintenance') NOT NULL DEFAULT 'Available',
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_slot_zone
    FOREIGN KEY (zone_id) REFERENCES parking_zone(zone_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_slot_weight CHECK (capacity_weight_kg > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. Subscription Table (Status computed dynamically by date via function)
-- ----------------------------------------------------------------------------
CREATE TABLE subscription (
  subscription_id INT AUTO_INCREMENT PRIMARY KEY,
  customer_id     INT NOT NULL,
  plan_name       VARCHAR(80) NOT NULL,
  vehicle_type    ENUM('Motorcycle', 'Car', 'SUV', 'Van', 'Truck') NOT NULL,
  start_date      DATE NOT NULL,
  end_date        DATE NOT NULL,
  monthly_fee     DECIMAL(10,2) NOT NULL,
  is_cancelled    TINYINT(1) NOT NULL DEFAULT 0,
  notes           VARCHAR(255) NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_subscription_customer
    FOREIGN KEY (customer_id) REFERENCES customer(customer_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_subscription_dates CHECK (end_date >= start_date),
  CONSTRAINT chk_subscription_fee CHECK (monthly_fee >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. Parking Transaction Table
-- ----------------------------------------------------------------------------
CREATE TABLE parking_transaction (
  transaction_id   INT AUTO_INCREMENT PRIMARY KEY,
  ticket_code      VARCHAR(30) NOT NULL UNIQUE,
  vehicle_id       INT NOT NULL,
  customer_id      INT NULL,
  slot_id          INT NULL,
  subscription_id  INT NULL,
  entry_time       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  exit_time        DATETIME NULL,
  duration_minutes INT NULL,
  amount_due       DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  amount_paid      DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  payment_method   ENUM('Cash', 'Card', 'GCash', 'Subscription', 'Pending') NOT NULL DEFAULT 'Pending',
  status           ENUM('Active', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Active',
  notes            VARCHAR(255) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_tx_vehicle
    FOREIGN KEY (vehicle_id) REFERENCES vehicle(vehicle_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tx_customer
    FOREIGN KEY (customer_id) REFERENCES customer(customer_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_tx_slot
    FOREIGN KEY (slot_id) REFERENCES parking_slot(slot_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tx_subscription
    FOREIGN KEY (subscription_id) REFERENCES subscription(subscription_id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. Slot Assignment Audit Table (Triggers track Active -> Occupied)
-- ----------------------------------------------------------------------------
CREATE TABLE slot_assignment (
  assignment_id     INT AUTO_INCREMENT PRIMARY KEY,
  transaction_id    INT NOT NULL,
  slot_id           INT NOT NULL,
  assigned_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  released_at       DATETIME NULL,
  assignment_status ENUM('Active', 'Released') NOT NULL DEFAULT 'Active',
  CONSTRAINT fk_assignment_tx
    FOREIGN KEY (transaction_id) REFERENCES parking_transaction(transaction_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_assignment_slot
    FOREIGN KEY (slot_id) REFERENCES parking_slot(slot_id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Useful indexes for fast lookup on active entries and plate searches
CREATE INDEX idx_tx_status_vehicle ON parking_transaction (status, vehicle_id);
CREATE INDEX idx_tx_entry_time ON parking_transaction (entry_time);
CREATE INDEX idx_slot_type_status ON parking_slot (slot_type, status, zone_id);
CREATE INDEX idx_sub_customer_dates ON subscription (customer_id, is_cancelled, start_date, end_date);
