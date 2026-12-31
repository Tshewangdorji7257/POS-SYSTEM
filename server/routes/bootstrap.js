// Everything the app needs to draw its screens, limited to what this employee may see.
const Catalog = require('../../shared/catalog');
module.exports = ({ route, db, C }) => {
  const { outAll } = C;
  const userOut = (u) => { const { passwordHash, failedLogins, lockedUntil, ...r } = C.out(u); return r; };
  const productsFor = (ctx) => {
    const costs = ctx.can('editProducts') || ['inventory', 'purchases', 'finance'].some(ctx.sees), rx = {}, groups = {}, units = {};
    outAll(db.all('SELECT u.* FROM product_units u JOIN products p ON p.id=u.product_id WHERE p.business_id=? ORDER BY u.factor', ctx.bid)).forEach(({ productId, ...u }) => (units[productId] = units[productId] || []).push(u));
    db.all('SELECT r.* FROM recipes r JOIN products p ON p.id=r.product_id WHERE p.business_id=?', ctx.bid).forEach(r => (rx[r.product_id] = rx[r.product_id] || []).push({ ingredientId: r.ingredient_id, qty: r.qty }));
    db.all('SELECT m.* FROM product_modifiers m JOIN products p ON p.id=m.product_id WHERE p.business_id=?', ctx.bid).forEach(m => (groups[m.product_id] = groups[m.product_id] || []).push(m.group_id));
    const rows = outAll(db.all("SELECT p.*, COALESCE(s.qty,0) stock, COALESCE(s.avg_cost_c,0) avg_cost_c, (SELECT MIN(expiry) FROM stock_batches b WHERE b.product_id=p.id AND b.branch_id=@br AND b.qty>0 AND b.expiry IS NOT NULL) expiry_date, (SELECT batch_no FROM stock_batches b WHERE b.product_id=p.id AND b.branch_id=@br AND b.qty>0 ORDER BY COALESCE(expiry,'9999') LIMIT 1) batch_no FROM products p LEFT JOIN stock s ON s.product_id=p.id AND s.branch_id=@br WHERE p.business_id=@bid ORDER BY p.name", { br: ctx.branchId, bid: ctx.bid }));
    const by = Object.fromEntries(rows.map(p => [p.id, p]));
    const avail = (p, d = 0) => { // how many can be sold now: null means stock isn't kept
      if (d > 5) return 0; if (rx[p.id]) return Math.min(...rx[p.id].map(r => { const a = avail(by[r.ingredientId], d + 1); return a === null ? Infinity : Math.floor(a / r.qty + 1e-9); }));
      if (p.packProductId) { const a = avail(by[p.packProductId], d + 1); return a === null ? null : Math.floor(a / p.packQty + 1e-9); } return p.kind === 'service' || p.tracking === 'none' ? null : p.stock;
    };
    for (const p of rows) { p.recipe = rx[p.id] || []; p.units = units[p.id] || []; p.modifierGroups = groups[p.id] || []; const a = p.hasVariants ? C.q3(rows.filter(x => x.parentId === p.id && x.active).reduce((s, x) => s + x.stock, 0)) : avail(p); p.available = a === Infinity ? null : a; if (!costs) { delete p.purchasePrice; delete p.avgCost; } }
    return rows;
  };
  route('get', '/bootstrap', null, (ctx) => {
    const { bid, branchId: br } = ctx, any = (...s) => s.some(ctx.sees), since = C.addDays(C.today(), -35);
    const me = userOut(ctx.user), biz = ctx.biz;
    const clinical = ctx.sees('patients');
    const sales = any('invoices', 'reports', 'finance', 'gst') ? outAll(db.all('SELECT * FROM sales WHERE branch_id=? AND date>=? ORDER BY created_at', br, since)) : outAll(db.all('SELECT * FROM sales WHERE branch_id=? AND user_id=? AND date=? ORDER BY created_at', br, ctx.user.id, C.today()));
    const items = {}; if (sales.length) outAll(db.all('SELECT i.* FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.branch_id=? AND s.date>=? ORDER BY i.rowid', br, since)).forEach(i => (items[i.saleId] = items[i.saleId] || []).push(i));
    const pays = {}, payRows = outAll(db.all('SELECT * FROM payments WHERE branch_id=? AND date>=? ORDER BY created_at', br, since)); payRows.forEach(p => { if (p.saleId && p.direction === 'in') (pays[p.saleId] = pays[p.saleId] || []).push(p); });
    sales.forEach(s => { s.items = (items[s.id] || []).map(({ stock, ...i }) => ({ ...i, cost: any('finance', 'reports') ? i.cost : undefined })); s.payments = pays[s.id] || []; if (!any('finance', 'reports')) delete s.cost; });
    const oi = {}; let orders = [];
    if (any('orders', 'tables', 'pos')) { orders = outAll(db.all("SELECT o.*, t.name table_name FROM orders o LEFT JOIN dining_tables t ON t.id=o.table_id WHERE o.branch_id=? AND (o.created_at>=? OR (o.billed=0 AND o.status<>'Cancelled')) ORDER BY o.created_at", br, new Date(Date.now() - 2 * 864e5).toISOString())); outAll(db.all("SELECT i.* FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.branch_id=? ORDER BY i.rowid", br)).forEach(i => (oi[i.orderId] = oi[i.orderId] || []).push(i)); orders.forEach(o => { o.items = oi[o.id] || []; }); }
    const hideMoney = !any('customers', 'pos', 'quotations', 'reservations', 'jobs', 'finance');
    return {
      now: C.local(), me, isAdmin: ctx.isAdmin, modules: ctx.modules, perms: ctx.perms, subscription: { ...ctx.sub, history: ctx.isAdmin ? outAll(db.all('SELECT * FROM subscription_events WHERE business_id=? ORDER BY at', bid)) : [], claims: ctx.isAdmin ? outAll(db.all('SELECT * FROM subscription_claims WHERE business_id=? ORDER BY created_at DESC LIMIT 10', bid)) : [] },
      plans: outAll(db.all('SELECT * FROM plans ORDER BY sort')), business: biz, branch: ctx.branch, branches: outAll(db.all('SELECT * FROM branches WHERE business_id=? ORDER BY is_head DESC, code', bid)).filter(b => !ctx.user.branchId || b.id === ctx.user.branchId || ctx.isAdmin),
      taxrates: outAll(db.all('SELECT * FROM tax_rates WHERE business_id=? ORDER BY rowid', bid)), promotions: outAll(db.all('SELECT * FROM promotions WHERE business_id=? ORDER BY starts DESC', bid)), products: productsFor(ctx), categories: outAll(db.all('SELECT * FROM product_categories WHERE business_id=? ORDER BY sort', bid)),
      modifierGroups: outAll(db.all('SELECT * FROM modifier_groups WHERE business_id=? ORDER BY name', bid)), suppliers: any('suppliers', 'products', 'purchases', 'inventory') ? outAll(db.all('SELECT * FROM suppliers WHERE business_id=? ORDER BY name', bid)) : [],
      customers: any('customers', 'pos', 'quotations', 'appointments', 'jobs', 'reservations', 'patients', 'invoices', 'prescriptions') ? outAll(db.all('SELECT * FROM customers WHERE business_id=? ORDER BY rowid', bid)).map(c => hideMoney ? { id: c.id, name: c.name, phone: c.phone, type: c.type, active: c.active } : c) : [],
      users: ctx.isAdmin ? db.all('SELECT * FROM users WHERE business_id=? ORDER BY rowid', bid).map(userOut) : [], staff: outAll(db.all('SELECT id,name,role,branch_id FROM users WHERE business_id=? AND active=1 AND (branch_id IS NULL OR branch_id=?) ORDER BY name', bid, br)),
      transactions: sales, payments: any('payments', 'finance', 'customers') ? payRows : [], inventory: ctx.sees('inventory') || ctx.sees('purchases') ? outAll(db.all('SELECT * FROM stock_moves WHERE branch_id=? ORDER BY at DESC, rowid DESC LIMIT 1000', br)) : [],
      expenses: any('expenses', 'finance') ? outAll(db.all('SELECT * FROM expenses WHERE branch_id=? ORDER BY date DESC LIMIT 1000', br)) : [], orders, tables: any('tables', 'orders', 'pos') ? outAll(db.all('SELECT * FROM dining_tables WHERE branch_id=? ORDER BY area, name', br)) : [],
      heldOrders: ctx.sees('pos') ? outAll(db.all('SELECT * FROM held_carts WHERE branch_id=? ORDER BY created_at', br)) : [], auditLogs: ctx.sees('audit') ? outAll(db.all('SELECT * FROM audit_logs WHERE business_id=? ORDER BY at DESC, rowid DESC LIMIT 200', bid)) : [],
      shift: C.out(db.get('SELECT * FROM shifts WHERE branch_id=? AND user_id=? AND closed_at IS NULL', br, ctx.user.id)) || null, clinical, catalogVersion: 1, roles: Object.keys(Catalog.ROLES)
    };
  }, { evenIfExpired: true });
};
