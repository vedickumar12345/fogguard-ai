import 'dotenv/config';
import express, {
  type Request as ExpressRequest,
  type Response as ExpressResponse,
  type NextFunction,
} from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer, type ViteDevServer } from 'vite';
import { createApiRouter } from './server/routes/api.ts';
import { getBedrockModelId, isBedrockConfigured, isGeminiConfigured } from './server/services/aiService.ts';
import { storageService } from './server/services/storageService.ts';

function resolveGatewayPort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const parsed = Number(process.argv[portFlagIdx + 1]);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  const envPort = Number(process.env.APP_PORT || process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort !== 8080) {
    return envPort;
  }
  return 3000;
}

const PORT = resolveGatewayPort();
const isProd = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  let viteServer: ViteDevServer | null = null;
  let viteInitError: string | null = null;
  let viteReadyPromise: Promise<void> = Promise.resolve();

  // Lightweight gateway & cloud integration readiness endpoint
  app.get('/gateway/health', (_req, res) => {
    const storageStatus = storageService.getStorageStatus();
    res.json({
      gateway: 'ok',
      port: PORT,
      viteReady: isProd ? true : viteServer !== null,
      viteError: viteInitError,
      backend: {
        runtime: 'node-express',
        status: 'ready',
        reachable: true,
        geminiConfigured: isGeminiConfigured(),
        awsBedrockConfigured: isBedrockConfigured(),
        awsBedrockModelId: getBedrockModelId(),
        storageMode: storageStatus.mode,
      },
    });
  });

  // Mount native TypeScript API routes (Open-Meteo, Deterministic Risk Engine, Gemini, AWS Bedrock & DynamoDB)
  app.use('/api', createApiRouter());
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'API endpoint not found.' });
  });

  if (!isProd) {
    app.use(async (req: ExpressRequest, res: ExpressResponse, next: NextFunction) => {
      if (!viteServer && !viteInitError) {
        await viteReadyPromise;
      }
      if (viteServer) {
        if (req.path === '/@vite/client') {
          try {
            const transformed = await viteServer.transformRequest('/@vite/client');
            if (transformed?.code) {
              const patchedCode = transformed.code
                .replace('await wsTransport.connect(handlers);', 'return;')
                .replace('await wsTransport.disconnect();', 'return;')
                .replace('wsTransport.send(data);', 'return;');
              res.type('application/javascript');
              res.setHeader('Cache-Control', 'no-store');
              res.send(patchedCode);
              return;
            }
          } catch {
            // Fall through to standard Vite middleware if transform fails.
          }
        }
        viteServer.middlewares(req, res, next);
        return;
      }
      res.status(503).send(viteInitError || 'Frontend compiler is still initializing.');
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`FogGuard AI server listening on http://0.0.0.0:${PORT}`);
  });

  httpServer.on('error', (err) => {
    console.error(`HTTP server error on port ${PORT}:`, err);
    process.exit(1);
  });

  if (!isProd) {
    viteReadyPromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    })
      .then((server) => {
        viteServer = server;
        console.log('Vite frontend middleware initialized.');
      })
      .catch((err) => {
        viteInitError = err instanceof Error ? err.message : 'Vite initialization failed';
        console.error('Vite middleware initialization failed:', viteInitError);
      });
  }
}

startServer().catch((err) => {
  console.error('Fatal server startup failure:', err);
  process.exit(1);
});
