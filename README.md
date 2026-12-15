# ParkFlow — Parking Management System

A full-stack Parking Management System built with **Node.js + Express (`mysql2`)**, **MySQL** (Stored Procedures, Functions, Triggers), and **HTML / CSS / Vanilla JavaScript**, ready to run in **VS Code** with **XAMPP** or **MySQL Workbench**.

## Project Structure

```text
├── .env.example
├── package.json
├── README.md
├── database/
│   ├── schema.sql          # Tables, PKs, FKs, constraints, indexes
│   ├── functions.sql       # fn_CheckSubscriptionStatus, fn_CalculateParkingFee
│   ├── triggers.sql        # trg_slot_occupied_after_assignment, trg_slot_available_after_exit
│   ├── procedures.sql      # sp_AssignParkingSlot, sp_RegisterVehicleEntry, sp_ProcessVehicleExit, sp_RegisterSubscription
│   └── sample_data.sql     # Seed data + business-rule test queries
├── server/
│   ├── app.js              # Express server (serves /public and /api/*)
│   ├── db.js               # mysql2/promise connection pool via .env
│   ├── utils/
│   │   └── dbError.js      # Maps SQLSTATE '45000' & connection errors to HTTP JSON
│   └── routes/
│       ├── dashboard.js    # GET /api/dashboard
│       ├── entries.js      # GET /api/entries/meta, /check-customer/:id, POST /api/entries
│       ├── slots.js        # GET /api/slots, PATCH /api/slots/:id/status
│       ├── exits.js        # GET /api/exits/active, /preview, POST /api/exits/process
│       ├── customers.js    # CRUD /api/customers
│       └── subscriptions.js# GET /api/subscriptions, POST /api/subscriptions, PATCH /:id/cancel
└── public/
    ├── css/
    │   └── styles.css
    ├── js/
    │   ├── api.js
    │   ├── dashboard.js
    │   ├── entry.js
    │   ├── slots.js
    │   ├── exit.js
    │   ├── customers.js
    │   └── subscriptions.js
    └── pages/
        ├── index.html          # Dashboard (/)
        ├── entry.html          # Vehicle Entry (/entry)
        ├── slots.html          # Slot Monitor (/slots)
        ├── exit.html           # Vehicle Exit (/exit)
        ├── customers.html      # Customers (/customers)
        └── subscriptions.html  # Subscriptions (/subscriptions)
```

---

## Step 1: Set Up the MySQL Database

### Option A: Using XAMPP (phpMyAdmin)
1. Open **XAMPP Control Panel** and start **Apache** and **MySQL**.
2. Open `http://localhost/phpmyadmin`.
3. Import or paste and execute the SQL files in this **exact order**:
   1. `database/schema.sql`
   2. `database/functions.sql`
   3. `database/triggers.sql`
   4. `database/procedures.sql`
   5. `database/sample_data.sql`

### Option B: Using MySQL Workbench / MySQL CLI
1. Connect to your local MySQL server.
2. If binary logging is enabled on MySQL 8 and `CREATE FUNCTION` raises Error 1418, run once:
   ```sql
   SET GLOBAL log_bin_trust_function_creators = 1;
   ```
3. Run the scripts in exact order:
   ```bash
   mysql -u root -p < database/schema.sql
   mysql -u root -p < database/functions.sql
   mysql -u root -p < database/triggers.sql
   mysql -u root -p < database/procedures.sql
   mysql -u root -p < database/sample_data.sql
   ```

---

## Step 2: Configure `.env` in VS Code

1. Open the project folder in **VS Code**.
2. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
3. Edit `.env` to match your MySQL credentials (for default XAMPP, `DB_PASSWORD` is blank):
   ```env
   PORT=3000
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=
   DB_NAME=parking_management_db
   ```

---

## Step 3: Install Dependencies & Run Server

In the VS Code integrated terminal:

```bash
npm install
npm run dev
```

Open your browser to: **http://localhost:3000**

---

## Step 4: Built-in Test Cases (Business Rules)

After loading `sample_data.sql`, you can immediately test every business rule in the web UI:

1. **Duplicate Entry Block** (`/entry`):
   - Enter plate `ABC-1234`, type `Car`.
   - Expected error: *"Duplicate entry blocked: Vehicle already has an active parking transaction."*
2. **Full Zone Block** (`/entry`):
   - Enter plate `VAN-9999`, type `Van`, Preferred Zone `Z-C`. (Slot `C-V01` is already occupied by `VAN-7740`.)
   - Expected error: *"No available Van slots in Z-C (Zone C — Heavy & Utility) (zone is full)."*
3. **Wrong Vehicle Type for Zone** (`/entry`):
   - Enter plate `TRK-8888`, type `Truck`, Preferred Zone `Z-B`.
   - Expected error: *"No Truck-compatible slots exist in Z-B (Zone B — Covered Deck)."*
4. **Expired Subscription Recognition** (`/entry` & `/exit`):
   - Customer **Clarisse Mendoza** (`XYZ-9876`) has an expired subscription computed by `fn_CheckSubscriptionStatus`. Check `/exit?plate=XYZ-9876` to see standard SUV rates applied automatically.
5. **Active Subscription Recognition** (`/entry` & `/exit`):
   - Customer **Marco Santos** (`ABC-1234`) has an active subscription. Check `/exit?plate=ABC-1234` to see `₱0.00` fee waived.
6. **Overlapping Subscription Prevention** (`/subscriptions`):
   - Try registering a new subscription for **Marco Santos** covering today's dates.
   - Expected error: *"Overlapping subscription blocked: Customer already has a subscription within the selected date range."*

---

## HCI Justification

Every page in ParkFlow was designed around core Human-Computer Interaction (HCI) principles:

| HCI Principle | Exact Application in ParkFlow |
| :--- | :--- |
| **1. Consistency** | All 6 pages (`/`, `/entry`, `/slots`, `/exit`, `/customers`, `/subscriptions`) share the same stylesheet (`public/css/styles.css`), 3-zone sticky top bar, card elevation, `.btn-primary` / `.btn-secondary` / `.btn-danger` button hierarchy, and uniform label/feedback phrasing. |
| **2. Visibility of System Status** | The **Dashboard** (`/`) displays live MySQL slot counts, occupancy percentage, and a `Synced HH:MM:SS` timestamp; **Slot Monitor** (`/slots`) shows live bay states with icons and text; all buttons switch to loading labels (`Assigning Slot...`, `Processing Exit...`, `Refreshing...`) during async requests. |
| **3. Feedback** | Every user action triggers both a persistent top **Alert Banner** (`#alert-region`) and a floating **Toast Notification** (`showToast` in `public/js/api.js`) styled distinctly for **Success**, **Warning**, and **Error**—including direct MySQL `SQLSTATE '45000'` rule messages (e.g., *"No available Van slots..."*, *"Duplicate entry blocked..."*). |
| **4. Error Prevention** | Client-side validation checks plate number format (`isValidPlateNumber`), required fields, subscription date ranges (`end_date >= start_date`), and payment sufficiency (`amount_paid >= amount_due`, disabling submit when short). Destructive/financial actions (Exit checkout, Cancel subscription, Delete customer, Maintenance toggle) require an explicit **Confirmation Modal** (`confirmAction`) before execution. |
| **5. Recognition over Recall** | **Vehicle Entry** (`/entry`) provides dropdowns for Vehicle Type, Zone (with live available slot counts), and Customer (displaying phone, plates, and `[Active]`/`[Expired]` status), plus one-click **Use Plate** quick-fill buttons so operators never memorize IDs or codes. **Vehicle Exit** (`/exit`) lists all currently parked vehicles alongside plate search. |
| **6. Readability** | Uses crisp `Plus Jakarta Sans` headings, `DM Sans` body text (`15px`), and `JetBrains Mono` (`tabular-nums`) for plates, timestamps, and currency (`₱`). High-contrast slate text (`#0F172A`) sits on clean white/cool-gray surfaces, and status indicators always pair color with **SVG icons and explicit text labels** (`Available`, `Occupied`, `Maintenance`, `Active`, `Expired`). |
| **7. Simple Navigation** | Persistent single-row navigation bar across all 6 pages highlights the active page with a cobalt underline (`.nav-link.active`) and keeps a consistent `Register Entry` quick action on the right. |
| **8. Responsive Layout** | CSS Grid breakpoints (`1024px` and `720px`) smoothly stack 2-column workspaces and 4-column KPI cards so the entire interface fits cleanly on 13"–15" laptop screens during live demos as well as tablets/phones. |
| **9. Accessibility Basics** | All inputs are explicitly linked to `<label for="...">` elements, status regions use `aria-live="polite"` and `role="alert"`, modals manage focus and support `Escape` key dismissal, and interactive elements have clear `:focus-visible` outlines for `Tab`/`Enter` keyboard navigation. |

---

## Presentation Demo Script (Live Walkthrough)

Use this step-by-step sequence during your live presentation with MySQL running:

1. **Dashboard Baseline (`/`)**
   - Point out the live **Total**, **Available**, and **Occupied** slot counts, Zone Capacity table, and Active Vehicles table loaded directly from MySQL.
2. **Step 1 — Register a New Customer (`/customers`)**
   - Fill in Name: `Elena Bautista`, Phone: `0917-555-0300`, Initial Plate: `NEW-8080`, Vehicle Type: `Car`.
   - Click **Save Customer** -> observe the green success toast/alert and new row showing `Invalid` (no subscription yet).
3. **Step 2 — Register a Subscription (`/subscriptions`)**
   - Select `Elena Bautista`, Plan: `Monthly Commuter Pass`, Vehicle Type: `Car`, click **+30 Days**, Fee: `2500.00`, then click **Register Subscription**.
   - Confirm status immediately computes as **Active** via `fn_CheckSubscriptionStatus`.
   - *(Bonus check)* Click **Register Subscription** a second time for `Elena Bautista` on the same dates -> show how `sp_RegisterSubscription` blocks overlapping plans with a visible error alert.
4. **Step 3 — Vehicle Entry & Slot Trigger (`/entry` -> `/slots`)**
   - On `/entry`, select `Elena Bautista` -> show **Recognition over Recall** auto-displaying `Active subscription` and auto-filling `NEW-8080` (`Car`).
   - Select Preferred Zone `Z-A` and click **Register Entry & Assign Slot** -> show the generated Parking Ticket and assigned slot (e.g. `A-C02`).
   - Open **Slot Monitor** (`/slots`) -> show `A-C02` turned **Red / Occupied** automatically via `trg_slot_occupied_after_assignment` with `NEW-8080` displayed inside the tile.
5. **Step 4 — Full-Zone & Error-Prevention Cases (`/entry`)**
   - **Full Zone**: Enter Plate `VAN-9999`, Type `Van`, Zone `Z-C` -> MySQL blocks entry (*"No available Van slots in Z-C (Zone C — Heavy & Utility) (zone is full)."*).
   - **Wrong Vehicle Type**: Enter Plate `TRK-8888`, Type `Truck`, Zone `Z-B` -> MySQL blocks entry (*"No Truck-compatible slots exist in Z-B..."*).
   - **Duplicate Entry**: Enter Plate `NEW-8080`, Type `Car` -> MySQL blocks entry (*"Duplicate entry blocked: Vehicle already has an active parking transaction."*).
6. **Step 5 — Vehicle Exit with Fee Calculation & Release Trigger (`/exit`)**
   - First, select `XYZ-9876` (**Clarisse Mendoza**, whose subscription is **Expired**) -> show entry time, duration, `Expired Subscription (Standard Rate)` badge, and `fn_CalculateParkingFee` amount due.
   - Try typing an amount smaller than Amount Due -> show **Error Prevention** disabling the button and warning *"Insufficient payment"*.
   - Enter the full amount (e.g., `150.00`), click **Confirm Exit & Release Slot** -> show the **Confirmation Modal** summarizing plate, duration, fee, and slot release, then confirm.
   - Show the **Exit Receipt** with calculated Change, and return to **Slot Monitor** (`/slots`) to verify `B-S01` is back to **Green / Available** via `trg_slot_available_after_exit`.

