import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';
import { MediaService } from './media.service.js';
import { CategoryCoverController } from './category-cover.controller.js';
import { CategoryCoverService } from './category-cover.service.js';
@Module({
  imports: [AuthModule],
  controllers: [CatalogController, CategoryCoverController],
  providers: [CatalogService, MediaService, CategoryCoverService]
})
export class CatalogModule {}
