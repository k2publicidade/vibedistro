import { Module } from '@nestjs/common';
import { AssetsModule } from '../assets/assets.module';
import { IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';
import { ProviderRegistryService } from './provider-registry.service';

@Module({
  imports: [AssetsModule],
  controllers: [IntegrationsController],
  providers: [IntegrationsService, ProviderRegistryService],
  exports: [IntegrationsService, ProviderRegistryService],
})
export class IntegrationsModule {}
