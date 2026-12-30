// Minimal Express back-end for the Yuevaan POS demo.
//   GET  /api/health     -> { status: "ok" }
//   GET  /api/customers  -> data/customers.json
//   GET  /api/orders     -> data/orders.json
//   POST /api/orders     -> echoes the posted order and appends it to data/orders.json
const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data');
const app = express();

app.use(express.json({ limit: '1mb' }));
// The UI is served from another port (python -m http.server 8000), so allow cross-origin calls.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const readJson = async (name) => JSON.parse(await fs.readFile(path.join(DATA, name), 'utf8'));
let writeQueue = Promise.resolve(); // serialise writes so two posts never overwrite each other
const writeJson = (name, value) => (writeQueue = writeQueue.then(() => fs.writeFile(path.join(DATA, name), JSON.stringify(value, null, 2))));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.get('/api/customers', async (req, res) => {
  try { res.json(await readJson('customers.json')); } catch (e) { res.status(500).json({ error: 'Could not read customers' }); }
});

app.get('/api/orders', async (req, res) => {
  try { res.json(await readJson('orders.json')); } catch (e) { res.status(500).json({ error: 'Could not read orders' }); }
});

app.post('/api/orders', async (req, res) => {
  const order = req.body;
  if (!order || typeof order !== 'object' || Array.isArray(order)) return res.status(400).json({ error: 'Send a JSON order object' });
  try {
    const orders = await readJson('orders.json');
    if (!order.id) order.id = 'api_ord_' + Date.now();
    if (orders.some(o => o.id === order.id)) return res.status(200).json(order); // already stored
    orders.push(order);
    await writeJson('orders.json', orders);
    res.status(201).json(order);
  } catch (e) { res.status(500).json({ error: 'Could not save order' }); }
});

app.listen(PORT, () => console.log(`Yuevaan POS API listening on http://localhost:${PORT}`));
