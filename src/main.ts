import { join } from 'path';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
// hbs's public API lives on its prototype, not as own properties — `import *`
// (via TS's __importStar, which only copies own keys) silently drops it all.
// A CommonJS-style import preserves the prototype chain.
import hbs = require('hbs');
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { registerViewHelpers } from './web/view-helpers';

const SWAGGER_PATH = 'api/docs';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  // Behind a load balancer / reverse proxy in prod: needed for correct client
  // IPs (rate limiting, logging) rather than the proxy's own address.
  app.set('trust proxy', 1);

  // Dashboard views (Handlebars, server-rendered) — src/views and src/public
  // are copied alongside compiled JS into dist/ via nest-cli.json "assets".
  app.useStaticAssets(join(__dirname, 'public'));
  app.setBaseViewsDir(join(__dirname, 'views'));
  // Partials are named by path relative to this directory (so
  // views/partials/header.hbs -> "partials/header", matching {{> partials/header}}
  // in the page templates). registerPartials is async with no promise API, so
  // wait for it via its callback before accepting traffic.
  await new Promise<void>((resolve) => {
    hbs.registerPartials(join(__dirname, 'views'), () => resolve());
  });
  registerViewHelpers(hbs);
  app.setViewEngine('hbs');

  app.use(
    helmet({
      // Views load same-origin CSS/images only, plus per-record photos served
      // from our own API — default CSP already covers that; just keep it explicit.
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          // helmet merges these directives on top of its own defaults (useDefaults
          // defaults to true) rather than replacing them, and one of those defaults
          // is upgrade-insecure-requests — which makes the browser silently rewrite
          // same-origin http:// asset requests (our CSS) to https:// before sending.
          // This deployment has no TLS listener, so that rewritten request just
          // fails to connect and the stylesheet never loads. Explicitly unset it
          // here; re-enable (drop this line) once the backend is served over TLS.
          upgradeInsecureRequests: null,
        },
      },
      // Meaningless (and misleading to future readers) without TLS in front of
      // this app — browsers only honor HSTS on a response received over HTTPS
      // anyway, but don't advertise a policy this deployment can't back up.
      hsts: false,
    }),
  );
  // swagger-ui-express's HTML page relies on inline scripts/styles to boot
  // itself. `contentSecurityPolicy: false` only *skips setting* the header —
  // it doesn't clear the strict one the global helmet() above already sent —
  // so this must overwrite it with an explicit, permissive-but-scoped policy
  // rather than try to omit it.
  app.use(
    `/${SWAGGER_PATH}`,
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          upgradeInsecureRequests: null, // see comment above — no TLS listener here
        },
      },
      hsts: false,
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('VizForce Meter OCR — Backend API')
    .setDescription(
      'Sync ingestion, dashboard queries, and CSV export for the VizForce ' +
        'offline-first meter-OCR pipeline. Auth is disabled for the POC — see ' +
        'the README for what re-enabling it later involves.',
    )
    .setVersion('1.0')
    .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'admin-api-key')
    .addBearerAuth({ type: 'http', scheme: 'bearer' }, 'device-token')
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(SWAGGER_PATH, app, swaggerDocument);

  app.useGlobalPipes(
    new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: false }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();

  const port = config.get<number>('port', 3000);
  await app.listen(port);
  Logger.log(`VizForce backend listening on :${port}`, 'Bootstrap');
}
bootstrap();
