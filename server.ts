import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { adminRoutes } from './src/routes/adminRoutes.ts';
import { authRoutes } from './src/routes/authRoutes.ts';
import { dashboardRoutes } from './src/routes/dashboardRoutes.ts';
import { masterDataRoutes } from './src/routes/masterDataRoutes.ts';
import { mesAndReportsRoutes } from './src/routes/mesAndReportsRoutes.ts';
import { productionRoutes } from './src/routes/productionRoutes.ts';
import { shipmentRoutes } from './src/routes/shipmentRoutes.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env['PORT'] ?? 3000);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Health probe (lightweight, no DB eager probe on startup)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'Condor Production Manager' });
  });

  // REST API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/master-data', masterDataRoutes);
  app.use('/api/shipments', shipmentRoutes);
  app.use('/api/production', productionRoutes);
  app.use('/api', mesAndReportsRoutes);
  app.use('/api', adminRoutes);

  // API 404 guard
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Point d’accès API introuvable.' });
  });

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Condor Production Manager running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
