import { Module } from '@nestjs/common';
import { createStorage } from '@vibedistro/integrations';
import { AssetsController } from './assets.controller';
import { AssetsService, STORAGE } from './assets.service';

@Module({
  controllers: [AssetsController],
  providers: [AssetsService, { provide: STORAGE, useFactory: () => createStorage(process.env) }],
  exports: [AssetsService, STORAGE],
})
export class AssetsModule {}
