// Business types, modules, roles and permissions. Used by the server (to enforce) and the app (to show or hide).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Catalog = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const TYPES = {
    Grocery: { label: 'Grocery / Supermarket', modules: [] },
    Restaurant: { label: 'Restaurant / Café', modules: ['orders', 'tables', 'recipes'] },
    Clothing: { label: 'Clothing / Footwear', modules: [] },
    Electronics: { label: 'Electronics / Mobile shop', modules: ['serials', 'jobs'] },
    Pharmacy: { label: 'Pharmacy', modules: ['prescriptions'] },
    Salon: { label: 'Salon / Beauty centre', modules: ['appointments', 'commissions'] },
    Clinic: { label: 'Clinic', modules: ['appointments', 'patients', 'prescriptions'] },
    Repair: { label: 'Repair / Service centre', modules: ['jobs', 'serials'] },
    Hotel: { label: 'Hotel / Accommodation', modules: ['rooms', 'reservations'] },
    Hardware: { label: 'Hardware / Building Materials Store', modules: ['quotations'] }
  };
  // key: [label shown in employee permissions, always on?]
  const MODULES = {
    pos: ['Point of sale', 1], quotations: ['Quotations'], orders: ['Kitchen orders'], tables: ['Tables'], recipes: ['Add-ons & recipes'], appointments: ['Appointments'], patients: ['Patient records'],
    prescriptions: ['Prescriptions'], jobs: ['Repair jobs'], reservations: ['Reservations'], rooms: ['Rooms'], cash: ['Cash closing', 1], invoices: ['Sales history', 1], payments: ['Payment reports', 1],
    customers: ['Customers', 1], products: ['Products / menu', 1], promotions: ['Promotions', 1], purchases: ['Purchasing', 1], inventory: ['Inventory', 1], serials: ['Serial numbers & warranty'],
    suppliers: ['Suppliers', 1], expenses: ['Expenses', 1], finance: ['Profit & cash flow', 1], gst: ['GST / Tax reports', 1], reports: ['Sales reports', 1], commissions: ['Staff commissions'],
    branches: ['Branches', 1], audit: ['Audit log', 1], settings: ['Tax, currency & payment settings', 1]
  };
  const OPTIONAL = Object.keys(MODULES).filter(k => !MODULES[k][1]);
  const ACTIONS = { discount: 'Give discounts at the till', void: 'Void completed sales', refund: 'Refund and exchange', editProducts: 'Add and edit products and prices', adjustStock: 'Adjust and transfer stock',
    verifyPayments: 'Mark bank and wallet payments as checked', export: 'Export and import data', closeOthers: "See and close other people's tills" };
  const A = Object.keys(ACTIONS);
  const ROLES = {
    Owner: null, Admin: null,
    Manager: { screens: Object.keys(MODULES).filter(m => !['audit', 'settings', 'branches', 'patients'].includes(m)), actions: A },
    Cashier: { screens: ['pos', 'quotations', 'orders', 'tables', 'cash', 'invoices', 'customers', 'appointments', 'reservations'], actions: ['discount'] },
    'Inventory Manager': { screens: ['products', 'purchases', 'inventory', 'suppliers', 'serials', 'recipes', 'promotions'], actions: ['editProducts', 'adjustStock', 'export'] },
    Accountant: { screens: ['expenses', 'gst', 'reports', 'finance', 'payments', 'invoices', 'suppliers', 'commissions'], actions: ['verifyPayments', 'export'] },
    Receptionist: { screens: ['pos', 'cash', 'invoices', 'customers', 'appointments', 'reservations', 'rooms', 'jobs'], actions: [] },
    Pharmacist: { screens: ['pos', 'cash', 'invoices', 'customers', 'prescriptions', 'products', 'inventory', 'purchases', 'suppliers'], actions: ['editProducts', 'adjustStock', 'refund'] },
    Doctor: { screens: ['appointments', 'patients', 'prescriptions'], actions: [] },
    Stylist: { screens: ['appointments', 'customers'], actions: [] },
    Technician: { screens: ['jobs', 'serials', 'inventory'], actions: [] },
    Waiter: { screens: ['orders', 'tables'], actions: [] },
    'Kitchen Staff': { screens: ['orders'], actions: [] },
    Storekeeper: { screens: ['products', 'purchases', 'inventory'], actions: ['adjustStock'] },
    'Inventory Officer': { screens: ['products', 'purchases', 'inventory'], actions: ['editProducts', 'adjustStock', 'export'] }
  };
  // Units of measure. code: [name, short form, can be sold in fractions?]
  const UNITS = {
    pc: ['Pieces (pcs)', 'pc'], kg: ['Kilograms (kg)', 'kg', 1], g: ['Grams (g)', 'g', 1], bag: ['Bags', 'bag'], box: ['Boxes', 'box'], m: ['Metres (m)', 'm', 1], ft: ['Feet (ft)', 'ft', 1], l: ['Litres (L)', 'L', 1], ml: ['Millilitres (ml)', 'ml', 1],
    roll: ['Rolls', 'roll'], bundle: ['Bundles', 'bundle'], sheet: ['Sheets', 'sheet'], m3: ['Cubic metres (m³)', 'm³', 1], plate: ['Plates', 'plate'], pack: ['Packs', 'pack'], dozen: ['Dozens', 'dozen'], pair: ['Pairs', 'pair'], strip: ['Strips', 'strip'], bottle: ['Bottles', 'bottle'], hour: ['Hours', 'hour', 1], session: ['Sessions', 'session']
  };
  const HARDWARE_UNITS = ['pc', 'kg', 'g', 'bag', 'box', 'm', 'ft', 'l', 'ml', 'roll', 'bundle', 'sheet', 'm3'];
  const UNIT_WORDS = { pcs: 'pc', piece: 'pc', pieces: 'pc', kgs: 'kg', kilogram: 'kg', kilograms: 'kg', gram: 'g', grams: 'g', bags: 'bag', boxes: 'box', metre: 'm', metres: 'm', meter: 'm', meters: 'm', foot: 'ft', feet: 'ft', litre: 'l', litres: 'l', liter: 'l', liters: 'l', millilitre: 'ml', millilitres: 'ml', rolls: 'roll', bundles: 'bundle', sheets: 'sheet', 'm³': 'm3', cum: 'm3', 'cubic metre': 'm3', 'cubic metres': 'm3' };
  const unitCode = (x) => { const s = String(x || '').trim().toLowerCase(); return UNIT_WORDS[s] || s; };
  const unitName = (u) => (UNITS[u] ? UNITS[u][1] : u || ''), isDecimalUnit = (u) => !!(UNITS[u] && UNITS[u][2]);
  // Copied into the database when a hardware store is registered; from then on the owner manages them there.
  const HARDWARE_CATEGORIES = [
    { group: 'Building Materials', icon: 'building', items: ['Cement', 'Sand', 'Bricks', 'Blocks', 'Steel rods', 'Steel bars', 'Roofing sheets', 'Timber', 'Plywood', 'Tiles'] },
    { group: 'Electrical Materials', icon: 'electrical', items: ['Electrical wires', 'Switches', 'Sockets', 'Circuit breakers', 'Lighting', 'Cables', 'Electrical accessories'] },
    { group: 'Plumbing Materials', icon: 'plumbing', items: ['PVC pipes', 'GI pipes', 'Water taps', 'Pipe fittings', 'Water tanks', 'Valves', 'Plumbing accessories'] },
    { group: 'Paint and Finishing', icon: 'paint', items: ['Wall paint', 'Primer', 'Paint brushes', 'Rollers', 'Putty', 'Waterproofing materials', 'Paint thinner'] },
    { group: 'Tools and Equipment', icon: 'tools', items: ['Hammers', 'Screwdrivers', 'Drills', 'Measuring tapes', 'Spanners', 'Cutting tools', 'Safety equipment'] }
  ];
  const full = (role) => role === 'Owner' || role === 'Admin';
  // Modules switched on for a business: its type's, plus or minus the owner's choices, limited by the plan.
  function modulesFor(type, settings, planModules) {
    const s = (settings && settings.modules) || {}, base = (TYPES[type] || TYPES.Grocery).modules;
    return Object.keys(MODULES).filter(m => (MODULES[m][1] || (s[m] === undefined ? base.includes(m) : s[m])) && (!planModules || planModules.includes(m)));
  }
  function permsOf(user) {
    if (full(user.role)) return { screens: Object.keys(MODULES), actions: A };
    return user.perms || ROLES[user.role] || { screens: [], actions: [] };
  }
  const PAYMENTS = { wallets: ['mBoB', 'mPay', 'DK Bank', 'TPay', 'Other wallet'], banks: ['Bank of Bhutan', 'Bhutan National Bank', 'Bhutan Development Bank', 'Druk PNB Bank', 'T Bank', 'DK Bank'] };
  PAYMENTS.methods = ['Cash', 'Card', ...PAYMENTS.wallets, 'Bank', 'Credit', 'Credit note', 'Points', 'Deposit'];
  const JOB_STATUSES = ['Received', 'Diagnosing', 'Waiting for approval', 'Waiting for parts', 'Repairing', 'Ready', 'Delivered', 'Cancelled'];
  const ORDER_STATUSES = ['New', 'Accepted', 'Preparing', 'Ready', 'Served', 'Cancelled'];
  return { UNITS, HARDWARE_UNITS, HARDWARE_CATEGORIES, unitCode, unitName, isDecimalUnit, TYPES, MODULES, OPTIONAL, ACTIONS, ROLES, full, modulesFor, permsOf, PAYMENTS, JOB_STATUSES, ORDER_STATUSES };
});
