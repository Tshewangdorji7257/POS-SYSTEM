-- Money columns end in _c and hold whole chhertum (1/100 Nu.). JSON columns end in _json.
CREATE TABLE businesses(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, owner_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL COLLATE NOCASE UNIQUE, address TEXT NOT NULL DEFAULT '', gst_no TEXT NOT NULL DEFAULT '', lat REAL, lng REAL,
  logo TEXT NOT NULL DEFAULT '', base_currency TEXT NOT NULL DEFAULT 'BTN', display_currency TEXT NOT NULL DEFAULT 'BTN',
  settings_json TEXT NOT NULL DEFAULT '{}', pricing_json TEXT NOT NULL DEFAULT '{}', is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE branches(
  id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), code TEXT NOT NULL, name TEXT NOT NULL, address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', manager TEXT NOT NULL DEFAULT '', is_head INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL,
  UNIQUE(business_id, code));
CREATE TABLE users(
  id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT REFERENCES branches(id), username TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, perms_json TEXT, active INTEGER NOT NULL DEFAULT 1, commission_pct REAL NOT NULL DEFAULT 0,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT, created_at TEXT NOT NULL, UNIQUE(business_id, username));
CREATE TABLE platform_admins(id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE, password_hash TEXT NOT NULL, failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT, created_at TEXT NOT NULL);
CREATE TABLE sessions(
  token_hash TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, platform_admin_id TEXT REFERENCES platform_admins(id) ON DELETE CASCADE,
  branch_id TEXT REFERENCES branches(id), created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE plans(name TEXT PRIMARY KEY, price_c INTEGER NOT NULL, modules_json TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE subscriptions(
  business_id TEXT PRIMARY KEY REFERENCES businesses(id), plan TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL, expires_at TEXT, modules_json TEXT);
CREATE TABLE subscription_events(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), event TEXT NOT NULL, amount_c INTEGER, at TEXT NOT NULL);
CREATE TABLE subscription_claims(
  id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), plan TEXT NOT NULL, amount_c INTEGER NOT NULL, bank TEXT NOT NULL, reference TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending', created_at TEXT NOT NULL, decided_at TEXT, UNIQUE(bank, reference));
CREATE TABLE counters(business_id TEXT NOT NULL REFERENCES businesses(id), name TEXT NOT NULL, value INTEGER NOT NULL, PRIMARY KEY(business_id, name));
CREATE TABLE audit_logs(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT, user_id TEXT, by_name TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
CREATE INDEX ix_audit ON audit_logs(business_id, at);

CREATE TABLE tax_rates(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), name TEXT NOT NULL, rate REAL NOT NULL CHECK(rate>=0 AND rate<=100),
  mode TEXT NOT NULL CHECK(mode IN('exclusive','inclusive')), active INTEGER NOT NULL DEFAULT 1, is_default INTEGER NOT NULL DEFAULT 0, effective_date TEXT NOT NULL);
CREATE TABLE suppliers(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', gst_no TEXT NOT NULL DEFAULT '', paid_c INTEGER NOT NULL DEFAULT 0, balance_c INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE products(
  id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), parent_id TEXT REFERENCES products(id), kind TEXT NOT NULL DEFAULT 'product' CHECK(kind IN('product','service')),
  name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', brand TEXT NOT NULL DEFAULT '', generic_name TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'pc',
  sku TEXT, barcode TEXT, purchase_price_c INTEGER NOT NULL DEFAULT 0, sell_price_c INTEGER NOT NULL DEFAULT 0 CHECK(sell_price_c>=0), tax_id TEXT REFERENCES tax_rates(id),
  min_stock REAL NOT NULL DEFAULT 0, supplier_id TEXT REFERENCES suppliers(id), image TEXT NOT NULL DEFAULT '', tracking TEXT NOT NULL DEFAULT 'qty' CHECK(tracking IN('none','qty','batch','serial')),
  has_variants INTEGER NOT NULL DEFAULT 0, attrs_json TEXT, warranty_months INTEGER NOT NULL DEFAULT 0, restricted INTEGER NOT NULL DEFAULT 0, duration_min INTEGER NOT NULL DEFAULT 0,
  commission_pct REAL NOT NULL DEFAULT 0, pack_product_id TEXT REFERENCES products(id), pack_qty REAL, sellable INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX ux_products_barcode ON products(business_id, barcode) WHERE barcode IS NOT NULL;
CREATE UNIQUE INDEX ux_products_sku ON products(business_id, sku) WHERE sku IS NOT NULL;
CREATE INDEX ix_products_parent ON products(parent_id);
CREATE TABLE stock(branch_id TEXT NOT NULL REFERENCES branches(id), product_id TEXT NOT NULL REFERENCES products(id), qty REAL NOT NULL DEFAULT 0 CHECK(qty>=0), avg_cost_c REAL NOT NULL DEFAULT 0, PRIMARY KEY(branch_id, product_id));
CREATE TABLE stock_batches(id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), product_id TEXT NOT NULL REFERENCES products(id), batch_no TEXT NOT NULL, expiry TEXT, qty REAL NOT NULL CHECK(qty>=0), cost_c INTEGER NOT NULL DEFAULT 0, UNIQUE(branch_id, product_id, batch_no));
CREATE TABLE serials(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), product_id TEXT NOT NULL REFERENCES products(id), serial TEXT NOT NULL COLLATE NOCASE,
  status TEXT NOT NULL DEFAULT 'In stock', cost_c INTEGER NOT NULL DEFAULT 0, supplier_id TEXT, received_at TEXT NOT NULL, sale_id TEXT, customer_id TEXT, sold_at TEXT, warranty_until TEXT, UNIQUE(business_id, serial));
CREATE TABLE stock_moves(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), product_id TEXT NOT NULL REFERENCES products(id), batch_id TEXT, type TEXT NOT NULL,
  qty REAL NOT NULL, balance REAL NOT NULL, cost_c INTEGER, sell_c INTEGER, old_cost_c INTEGER, old_sell_c INTEGER, ref_type TEXT, ref_id TEXT, note TEXT NOT NULL DEFAULT '', user_id TEXT, at TEXT NOT NULL);
CREATE INDEX ix_moves ON stock_moves(branch_id, at); CREATE INDEX ix_moves_product ON stock_moves(product_id, at);

CREATE TABLE customers(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'Walk-in', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  gst_id TEXT NOT NULL DEFAULT '', credit_limit_c INTEGER NOT NULL DEFAULT 0, balance_c INTEGER NOT NULL DEFAULT 0, spent_c INTEGER NOT NULL DEFAULT 0, points INTEGER NOT NULL DEFAULT 0 CHECK(points>=0), notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE INDEX ix_customers ON customers(business_id);
CREATE TABLE shifts(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), user_id TEXT NOT NULL REFERENCES users(id), opening_c INTEGER NOT NULL, opened_at TEXT NOT NULL,
  closed_at TEXT, expected_c INTEGER, counted_c INTEGER, difference_c INTEGER, notes TEXT NOT NULL DEFAULT '', summary_json TEXT);
CREATE UNIQUE INDEX ux_open_shift ON shifts(branch_id, user_id) WHERE closed_at IS NULL;
CREATE TABLE cash_moves(id TEXT PRIMARY KEY, shift_id TEXT NOT NULL REFERENCES shifts(id), amount_c INTEGER NOT NULL, reason TEXT NOT NULL, user_id TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE prescriptions(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL, no TEXT NOT NULL, customer_id TEXT REFERENCES customers(id), patient_name TEXT NOT NULL, doctor_name TEXT NOT NULL, doctor_reg TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL, items_json TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '', consultation_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE sales(
  id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), invoice_no TEXT NOT NULL, idempotency_key TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, created_at TEXT NOT NULL,
  user_id TEXT REFERENCES users(id), cashier TEXT NOT NULL, customer_id TEXT REFERENCES customers(id), order_type TEXT NOT NULL DEFAULT '', table_no TEXT NOT NULL DEFAULT '', subtotal_c INTEGER NOT NULL, discount_c INTEGER NOT NULL, taxable_c INTEGER NOT NULL,
  tax_c INTEGER NOT NULL, charges_c INTEGER NOT NULL DEFAULT 0, total_c INTEGER NOT NULL, paid_c INTEGER NOT NULL, credit_c INTEGER NOT NULL DEFAULT 0, refunded_c INTEGER NOT NULL DEFAULT 0, cost_c INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL,
  bill_adjust_json TEXT, source_type TEXT, source_id TEXT, prescription_id TEXT REFERENCES prescriptions(id), shift_id TEXT REFERENCES shifts(id), points_earned INTEGER NOT NULL DEFAULT 0, points_used INTEGER NOT NULL DEFAULT 0, void_reason TEXT,
  UNIQUE(business_id, invoice_no), UNIQUE(business_id, idempotency_key));
CREATE INDEX ix_sales ON sales(branch_id, date); CREATE INDEX ix_sales_customer ON sales(customer_id);
CREATE TABLE sale_items(id TEXT PRIMARY KEY, sale_id TEXT NOT NULL REFERENCES sales(id), product_id TEXT REFERENCES products(id), name TEXT NOT NULL, price_c INTEGER NOT NULL, qty REAL NOT NULL CHECK(qty>0), discount_c INTEGER NOT NULL DEFAULT 0, tax_rate REAL NOT NULL DEFAULT 0,
  inclusive INTEGER NOT NULL DEFAULT 0, taxable_c INTEGER NOT NULL, tax_c INTEGER NOT NULL, total_c INTEGER NOT NULL, cost_c INTEGER NOT NULL DEFAULT 0, modifiers_json TEXT, serials_json TEXT, stock_json TEXT NOT NULL DEFAULT '[]', staff_id TEXT REFERENCES users(id), order_item_id TEXT, commission_c INTEGER NOT NULL DEFAULT 0, returned_qty REAL NOT NULL DEFAULT 0);
CREATE INDEX ix_items_sale ON sale_items(sale_id); CREATE INDEX ix_items_product ON sale_items(product_id);
CREATE TABLE payments(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), direction TEXT NOT NULL CHECK(direction IN('in','out')), kind TEXT NOT NULL, ref_no TEXT NOT NULL DEFAULT '', sale_id TEXT REFERENCES sales(id),
  customer_id TEXT, supplier_id TEXT, source_id TEXT, method TEXT NOT NULL, amount_c INTEGER NOT NULL CHECK(amount_c>=0), fee_c INTEGER NOT NULL DEFAULT 0, bank_name TEXT NOT NULL DEFAULT '', journal_no TEXT NOT NULL DEFAULT '', remarks TEXT NOT NULL DEFAULT '',
  verification TEXT NOT NULL DEFAULT 'Not needed', date TEXT NOT NULL, time TEXT NOT NULL, created_at TEXT NOT NULL, shift_id TEXT REFERENCES shifts(id), user_id TEXT, created_by TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Completed');
CREATE INDEX ix_payments ON payments(branch_id, date); CREATE INDEX ix_payments_sale ON payments(sale_id);
CREATE TABLE credit_notes(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), code TEXT NOT NULL, amount_c INTEGER NOT NULL, remaining_c INTEGER NOT NULL CHECK(remaining_c>=0), sale_id TEXT, customer_id TEXT, created_at TEXT NOT NULL, UNIQUE(business_id, code));
CREATE TABLE returns(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), no TEXT NOT NULL, sale_id TEXT NOT NULL REFERENCES sales(id), idempotency_key TEXT NOT NULL, amount_c INTEGER NOT NULL, tax_c INTEGER NOT NULL, cost_c INTEGER NOT NULL DEFAULT 0,
  method TEXT NOT NULL, credit_reduced_c INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL, items_json TEXT NOT NULL, credit_note TEXT, date TEXT NOT NULL, created_at TEXT NOT NULL, user_id TEXT, by_name TEXT NOT NULL, UNIQUE(business_id, no), UNIQUE(business_id, idempotency_key));
CREATE TABLE held_carts(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), label TEXT NOT NULL, data_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE expenses(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), name TEXT NOT NULL, category TEXT NOT NULL, amount_c INTEGER NOT NULL CHECK(amount_c>0), date TEXT NOT NULL, method TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', employee TEXT NOT NULL, shift_id TEXT, created_at TEXT NOT NULL);
CREATE INDEX ix_expenses ON expenses(branch_id, date);
CREATE TABLE promotions(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), name TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope IN('all','category','product')), target TEXT NOT NULL DEFAULT '', percent REAL NOT NULL CHECK(percent>0 AND percent<=100), starts TEXT NOT NULL, ends TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE purchase_orders(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), no TEXT NOT NULL, supplier_id TEXT NOT NULL REFERENCES suppliers(id), status TEXT NOT NULL, expected TEXT, notes TEXT NOT NULL DEFAULT '', total_c INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(business_id, no));
CREATE TABLE po_items(id TEXT PRIMARY KEY, po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE, product_id TEXT NOT NULL REFERENCES products(id), qty REAL NOT NULL CHECK(qty>0), received REAL NOT NULL DEFAULT 0, cost_c INTEGER NOT NULL);
CREATE TABLE goods_receipts(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), no TEXT NOT NULL, po_id TEXT REFERENCES purchase_orders(id), supplier_id TEXT NOT NULL REFERENCES suppliers(id), invoice_no TEXT NOT NULL DEFAULT '', idempotency_key TEXT NOT NULL,
  total_c INTEGER NOT NULL, tax_c INTEGER NOT NULL DEFAULT 0, paid_c INTEGER NOT NULL DEFAULT 0, returned_c INTEGER NOT NULL DEFAULT 0, items_json TEXT NOT NULL, date TEXT NOT NULL, created_at TEXT NOT NULL, by_name TEXT NOT NULL, UNIQUE(business_id, no), UNIQUE(business_id, idempotency_key));
CREATE TABLE supplier_returns(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL, no TEXT NOT NULL, supplier_id TEXT NOT NULL REFERENCES suppliers(id), amount_c INTEGER NOT NULL, reason TEXT NOT NULL, items_json TEXT NOT NULL, date TEXT NOT NULL, created_at TEXT NOT NULL, by_name TEXT NOT NULL);
CREATE TABLE transfers(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), no TEXT NOT NULL, from_branch TEXT NOT NULL REFERENCES branches(id), to_branch TEXT NOT NULL REFERENCES branches(id), product_id TEXT NOT NULL REFERENCES products(id), qty REAL NOT NULL, note TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL, at TEXT NOT NULL);

CREATE TABLE dining_tables(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), name TEXT NOT NULL COLLATE NOCASE, area TEXT NOT NULL DEFAULT '', seats INTEGER NOT NULL DEFAULT 4, active INTEGER NOT NULL DEFAULT 1, UNIQUE(branch_id, name));
CREATE TABLE orders(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), order_no TEXT NOT NULL, order_type TEXT NOT NULL, table_id TEXT REFERENCES dining_tables(id), note TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, billed INTEGER NOT NULL DEFAULT 0, customer_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(business_id, order_no));
CREATE INDEX ix_orders ON orders(branch_id, created_at);
CREATE TABLE order_items(id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), product_id TEXT NOT NULL REFERENCES products(id), name TEXT NOT NULL, qty REAL NOT NULL CHECK(qty>0), billed_qty REAL NOT NULL DEFAULT 0, modifiers_json TEXT, note TEXT NOT NULL DEFAULT '');
CREATE TABLE modifier_groups(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), name TEXT NOT NULL, min_pick INTEGER NOT NULL DEFAULT 0, max_pick INTEGER NOT NULL DEFAULT 1, options_json TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE product_modifiers(product_id TEXT NOT NULL REFERENCES products(id), group_id TEXT NOT NULL REFERENCES modifier_groups(id), PRIMARY KEY(product_id, group_id));
CREATE TABLE recipes(product_id TEXT NOT NULL REFERENCES products(id), ingredient_id TEXT NOT NULL REFERENCES products(id), qty REAL NOT NULL CHECK(qty>0), PRIMARY KEY(product_id, ingredient_id));

CREATE TABLE staff_hours(user_id TEXT NOT NULL REFERENCES users(id), weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6), start TEXT NOT NULL, end TEXT NOT NULL, PRIMARY KEY(user_id, weekday));
CREATE TABLE appointments(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), customer_id TEXT NOT NULL REFERENCES customers(id), staff_id TEXT NOT NULL REFERENCES users(id), service_id TEXT NOT NULL REFERENCES products(id), date TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, status TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', sale_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX ix_appt ON appointments(branch_id, date); CREATE INDEX ix_appt_staff ON appointments(staff_id, date);
CREATE TABLE patients(customer_id TEXT PRIMARY KEY REFERENCES customers(id), business_id TEXT NOT NULL REFERENCES businesses(id), patient_no TEXT NOT NULL, dob TEXT, gender TEXT NOT NULL DEFAULT '', blood_group TEXT NOT NULL DEFAULT '', allergies TEXT NOT NULL DEFAULT '', conditions TEXT NOT NULL DEFAULT '', emergency_contact TEXT NOT NULL DEFAULT '', UNIQUE(business_id, patient_no));
CREATE TABLE consultations(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL, customer_id TEXT NOT NULL REFERENCES customers(id), doctor_id TEXT NOT NULL REFERENCES users(id), appointment_id TEXT, date TEXT NOT NULL, complaint TEXT NOT NULL, vitals TEXT NOT NULL DEFAULT '', diagnosis TEXT NOT NULL DEFAULT '', treatment TEXT NOT NULL DEFAULT '', follow_up TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX ix_consult ON consultations(customer_id, date);

CREATE TABLE jobs(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), no TEXT NOT NULL, customer_id TEXT NOT NULL REFERENCES customers(id), item TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '', serial TEXT NOT NULL DEFAULT '', fault TEXT NOT NULL, accessories TEXT NOT NULL DEFAULT '', diagnosis TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL, technician_id TEXT REFERENCES users(id), estimate_c INTEGER NOT NULL DEFAULT 0, labour_c INTEGER NOT NULL DEFAULT 0, due TEXT, warranty_days INTEGER NOT NULL DEFAULT 0, warranty_until TEXT, under_warranty INTEGER NOT NULL DEFAULT 0, sale_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(business_id, no));
CREATE TABLE job_parts(id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), product_id TEXT NOT NULL REFERENCES products(id), name TEXT NOT NULL, qty REAL NOT NULL CHECK(qty>0), price_c INTEGER NOT NULL, cost_c INTEGER NOT NULL DEFAULT 0, stock_json TEXT NOT NULL DEFAULT '[]');
CREATE TABLE job_events(id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), text TEXT NOT NULL, by_name TEXT NOT NULL, at TEXT NOT NULL);

CREATE TABLE rooms(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), number TEXT NOT NULL COLLATE NOCASE, type TEXT NOT NULL, rate_c INTEGER NOT NULL, capacity INTEGER NOT NULL DEFAULT 2, state TEXT NOT NULL DEFAULT 'Ready' CHECK(state IN('Ready','Cleaning','Maintenance')), tax_id TEXT REFERENCES tax_rates(id), active INTEGER NOT NULL DEFAULT 1, UNIQUE(branch_id, number));
CREATE TABLE reservations(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), no TEXT NOT NULL, room_id TEXT NOT NULL REFERENCES rooms(id), customer_id TEXT NOT NULL REFERENCES customers(id), check_in TEXT NOT NULL, check_out TEXT NOT NULL, guests INTEGER NOT NULL DEFAULT 1, rate_c INTEGER NOT NULL, status TEXT NOT NULL,
  id_type TEXT NOT NULL DEFAULT '', id_no TEXT NOT NULL DEFAULT '', nationality TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', arrived_at TEXT, left_at TEXT, sale_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(business_id, no), CHECK(check_out>check_in));
CREATE INDEX ix_res ON reservations(room_id, check_in);
CREATE TABLE folio_charges(id TEXT PRIMARY KEY, reservation_id TEXT NOT NULL REFERENCES reservations(id), product_id TEXT REFERENCES products(id), name TEXT NOT NULL, qty REAL NOT NULL CHECK(qty>0), price_c INTEGER NOT NULL, tax_rate REAL NOT NULL DEFAULT 0, inclusive INTEGER NOT NULL DEFAULT 0, cost_c INTEGER NOT NULL DEFAULT 0, stock_json TEXT NOT NULL DEFAULT '[]', by_name TEXT NOT NULL, at TEXT NOT NULL);
