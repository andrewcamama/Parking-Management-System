import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from './db.js';
import dashboardRoutes from './routes/dashboard.js';
import entriesRoutes from './routes/entries.js';
import slotsRoutes from './routes/slots.js';
import exitsRoutes from './routes/exits.js';
import customersRoutes from './routes/customers.js';
import subscriptionsRoutes from './routes/subscriptions.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, '../public');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static assets under /public (css, js, pages)
app.use(express.static(publicDir));

// Health check endpoint
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1 AS ok');
    res.json({ success: true, status: 'connected' });
  } catch (err) {
    res.status(503).json({
      success: false,
      status: 'disconnected',
      message:
        'MySQL connection unavailable. Check .env (DB_HOST, DB_USER, DB_PASSWORD, DB_NAME) and ensure MySQL is running.'
    });
  }
});

// API Routes
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/entries', entriesRoutes);
app.use('/api/slots', slotsRoutes);
app.use('/api/exits', exitsRoutes);
app.use('/api/customers', customersRoutes);
app.use('/api/subscriptions', subscriptionsRoutes);

// Clean page routes mapping to /public/pages/*.html
const pageRoutes = {
  '/': 'index.html',
  '/dashboard': 'index.html',
  '/entry': 'entry.html',
  '/slots': 'slots.html',
  '/exit': 'exit.html',
  '/customers': 'customers.html',
  '/subscriptions': 'subscriptions.html'
};

Object.entries(pageRoutes).forEach(([routePath, fileName]) => {
  app.get(routePath, (_req, res) => {
    res.sendFile(path.join(publicDir, 'pages', fileName));
  });
});

// API 404 fallback
app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, message: 'API endpoint not found.' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`ParkFlow Server running at http://localhost:${PORT}`);
});

export default app;
