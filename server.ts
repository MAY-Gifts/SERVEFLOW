import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { registerApiRoutes } from './server/routes';

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });
  app.use(express.json({ limit: '8mb' }));

  registerApiRoutes(app);

  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/')) {
      if (err?.type === 'entity.too.large') {
        return res.status(413).json({ error: 'Request payload exceeds the 8MB limit.' });
      }
      console.error('Express API error:', err);
      return res.status(500).json({ error: 'Internal server error.' });
    }
    return next(err);
  });

  // Vite middleware setup in dev
  const vite = await createViteServer({
    server: { middlewareMode: true },
  });
  app.use(vite.middlewares);

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`ServeFlow server running at http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
