import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Patch,
  Query,
  Req,
  UseGuards,
  Delete,
  Res,
  Headers
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { requireManager } from '../auth/authorization.js';
import {
  CatalogQueryDto,
  AdminCatalogQueryDto,
  CategoryVisibilityDto,
  CreateCategoryDto,
  CreateProductDto,
  UpdateProductDto,
  ProductImageDto,
  PromotionScheduleDto,
  AccessoriesDto
} from './catalog.dto.js';
import { MediaQueryDto } from './catalog.dto.js';
import { publicJson, PUBLIC_REVALIDATE } from './public-cache.js';
import { CatalogService } from './catalog.service.js';
import { MediaService } from './media.service.js';
import type { FastifyReply } from 'fastify';

@Controller()
export class CatalogController {
  @Get('admin/products/:id/accessories')
  @UseGuards(AuthGuard)
  accessories(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.accessories(id);
  }
  @Put('admin/products/:id/accessories')
  @UseGuards(AuthGuard)
  saveAccessories(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AccessoriesDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.catalog.saveAccessories(id, body.ids, request.admin.id);
  }
  @Get('products/:slug/accessories')
  async publicAccessories(
    @Param('slug') slug: string,
    @Res() response: FastifyReply,
    @Headers('if-none-match') condition?: string
  ) {
    return publicJson(response, await this.catalog.publicAccessories(slug), condition);
  }
  @Put('admin/products/:id/promotion-schedule')
  @UseGuards(AuthGuard)
  schedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PromotionScheduleDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.catalog.schedule(id, body.startsAt, body.endsAt, request.admin.id);
  }
  constructor(
    private readonly catalog: CatalogService,
    private readonly media: MediaService
  ) {}
  @Post('admin/products/:id/images')
  @UseGuards(AuthGuard)
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ProductImageDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.media.upload(id, body, request.admin.id);
  }
  @Delete('admin/products/:id/images/:imageId')
  @UseGuards(AuthGuard)
  removeImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.media.remove(id, imageId, request.admin.id);
  }
  @Get('media/:id') async image(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: FastifyReply,
    @Query() query: MediaQueryDto = {},
    @Headers('if-none-match') condition?: string
  ) {
    const { bytes, etag } = await this.media.publicImage(id, query.width, condition);
    response
      .header('Content-Type', 'image/webp')
      // The public shop and API can live on different origins (Netlify / Render).
      // Set this only after read() has checked product/category visibility.
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .header('Cache-Control', PUBLIC_REVALIDATE)
      .header('ETag', etag)
      .header('X-Content-Type-Options', 'nosniff');
    return bytes ? response.send(bytes) : response.code(304).send();
  }
  @Get('admin/media/:id') @UseGuards(AuthGuard) async adminImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: FastifyReply
  ) {
    const bytes = await this.media.read(id, true);
    response.header('Content-Type', 'image/webp').header('Cache-Control', 'private, no-store');
    return response.send(bytes);
  }
  @Get('categories') async categories(
    @Res() response: FastifyReply,
    @Headers('if-none-match') condition?: string
  ) {
    return publicJson(response, await this.catalog.categories(), condition);
  }
  @Get('products') async products(
    @Query() query: CatalogQueryDto,
    @Res() response: FastifyReply,
    @Headers('if-none-match') condition?: string
  ) {
    return publicJson(response, await this.catalog.publicProducts(query), condition);
  }
  @Get('products/:slug') async product(
    @Param('slug') slug: string,
    @Res() response: FastifyReply,
    @Headers('if-none-match') condition?: string
  ) {
    return publicJson(response, await this.catalog.publicProduct(slug), condition);
  }
  @Get('admin/categories') @UseGuards(AuthGuard) adminCategories() {
    return this.catalog.categories(true);
  }
  @Post('admin/categories') @UseGuards(AuthGuard) createCategory(
    @Body() body: CreateCategoryDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.catalog.createCategory(body);
  }
  @Patch('admin/categories/:id') @UseGuards(AuthGuard) categoryVisibility(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CategoryVisibilityDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.catalog.categoryVisibility(id, body.isVisible, request.admin.id);
  }
  @Delete('admin/categories/:id') @UseGuards(AuthGuard) deleteCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.catalog.deleteCategory(id, request.admin.id);
  }
  @Get('admin/products') @UseGuards(AuthGuard) adminProducts(@Query() query: AdminCatalogQueryDto) {
    return this.catalog.adminProducts(query);
  }
  @Get('admin/products/:id') @UseGuards(AuthGuard) adminProduct(
    @Param('id', ParseUUIDPipe) id: string
  ) {
    return this.catalog.adminProduct(id);
  }
  @Delete('admin/products/:id') @UseGuards(AuthGuard) deleteProduct(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.catalog.deleteProduct(id, request.admin.id);
  }
  @Post('admin/products') @UseGuards(AuthGuard) createProduct(
    @Body() body: CreateProductDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.catalog.createProduct(body, request.admin.id);
  }
  @Put('admin/products/:id') @UseGuards(AuthGuard) updateProduct(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateProductDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.catalog.updateProduct(id, body, request.admin.id);
  }
}
