import { Module } from '@nestjs/common';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { ReleasesController } from './releases.controller';
import { ReleasesService, SYNC_RELEASE_QUEUE } from './releases.service';

@Module({
  controllers: [ReleasesController],
  providers: [
    ReleasesService,
    {
      // Same queue name the worker consumes (apps/worker/src/main.ts)
      provide: SYNC_RELEASE_QUEUE,
      // Default retry limit on purpose: with Redis down, submitting fails and rolls back instead of hanging
      useFactory: () =>
        new Queue('sync-release', { connection: new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6379') }),
    },
  ],
  exports: [ReleasesService],
})
export class ReleasesModule {}
