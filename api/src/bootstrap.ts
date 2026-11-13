import { INestApplication } from '@nestjs/common';
import { ProblemDetailsFilter } from './common/problem';

export function configureApp(app: INestApplication) {
  app.enableCors({ origin: true });
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
  return app;
}
