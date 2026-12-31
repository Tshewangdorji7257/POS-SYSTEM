-- Hardware / building materials: selling units, wholesale prices, a category list, due dates and quotations.
ALTER TABLE products ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN wholesale_price_c INTEGER;
-- Other units a product is bought or sold in. factor = how many of the product's own unit are in one of these.
CREATE TABLE product_units(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), unit TEXT NOT NULL, factor REAL NOT NULL CHECK(factor>0), sell_price_c INTEGER, wholesale_price_c INTEGER, barcode TEXT, UNIQUE(product_id, unit));
CREATE INDEX ix_product_units_barcode ON product_units(barcode) WHERE barcode IS NOT NULL;
CREATE TABLE product_categories(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), group_name TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE, icon TEXT NOT NULL DEFAULT 'products', sort INTEGER NOT NULL DEFAULT 0, UNIQUE(business_id, name));
-- Quantities stay in the unit that was sold or ordered; qty * unit_factor is the quantity in the product's own unit.
ALTER TABLE sale_items ADD COLUMN unit TEXT NOT NULL DEFAULT '';
ALTER TABLE sale_items ADD COLUMN unit_factor REAL NOT NULL DEFAULT 1;
ALTER TABLE po_items ADD COLUMN unit TEXT NOT NULL DEFAULT '';
ALTER TABLE po_items ADD COLUMN unit_factor REAL NOT NULL DEFAULT 1;
ALTER TABLE sales ADD COLUMN due_date TEXT;
ALTER TABLE sales ADD COLUMN price_level TEXT NOT NULL DEFAULT 'retail';
CREATE TABLE quotations(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), branch_id TEXT NOT NULL REFERENCES branches(id), no TEXT NOT NULL, customer_id TEXT REFERENCES customers(id), customer_name TEXT NOT NULL, project TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN('Pending','Approved','Rejected','Expired')), date TEXT NOT NULL, valid_until TEXT NOT NULL, price_level TEXT NOT NULL DEFAULT 'retail', bill_discount_json TEXT, subtotal_c INTEGER NOT NULL, discount_c INTEGER NOT NULL, taxable_c INTEGER NOT NULL, tax_c INTEGER NOT NULL,
  charges_c INTEGER NOT NULL DEFAULT 0, total_c INTEGER NOT NULL, notes TEXT NOT NULL DEFAULT '', sale_id TEXT REFERENCES sales(id), created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(business_id, no));
CREATE INDEX ix_quotations ON quotations(branch_id, date);
-- discount_c is everything off the line, manual_c only what was typed on the line (so the quotation can be edited again).
CREATE TABLE quotation_items(id TEXT PRIMARY KEY, quotation_id TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE, product_id TEXT NOT NULL REFERENCES products(id), name TEXT NOT NULL, unit_id TEXT, unit TEXT NOT NULL DEFAULT '', unit_factor REAL NOT NULL DEFAULT 1, qty REAL NOT NULL CHECK(qty>0), price_c INTEGER NOT NULL,
  manual_c INTEGER NOT NULL DEFAULT 0, discount_c INTEGER NOT NULL DEFAULT 0, tax_rate REAL NOT NULL DEFAULT 0, inclusive INTEGER NOT NULL DEFAULT 0, taxable_c INTEGER NOT NULL, tax_c INTEGER NOT NULL, total_c INTEGER NOT NULL);
CREATE INDEX ix_quotation_items ON quotation_items(quotation_id);
-- Plans store their module lists, so existing plans need the new module too.
UPDATE plans SET modules_json=json_insert(modules_json,'$[#]','quotations') WHERE modules_json NOT LIKE '%"quotations"%';
