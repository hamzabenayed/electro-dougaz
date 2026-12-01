import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ReportingService } from './reporting.service.js';
import { BoxlyService } from './boxly.service.js';
import { BoxlyClient } from './boxly.client.js';
import { BoxlyOperations } from './boxly.operations.js';
import { BoxlyController } from './boxly.controller.js';
import { BoxlyTrackingService } from './boxly.tracking.js';
@Module({
  imports: [AuthModule, SettingsModule],
  controllers: [OrdersController, BoxlyController],
  providers: [
    OrdersService,
    ReportingService,
    BoxlyService,
    BoxlyClient,
    BoxlyOperations,
    BoxlyTrackingService
  ]
})
export class OrdersModule {}
