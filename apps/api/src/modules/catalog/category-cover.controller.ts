import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { requireManager } from '../auth/authorization.js';
import { CategoryCoverService } from './category-cover.service.js';
import {
  CategoryCoverDto,
  CategoryCoverOptionsDto,
  MediaQueryDto,
  ProductImageDto
} from './catalog.dto.js';
import { PUBLIC_REVALIDATE } from './public-cache.js';

@Controller()
export class CategoryCoverController {
  constructor(private readonly covers: CategoryCoverService) {}

  @Get('categories/:id/cover')
  async image(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: MediaQueryDto,
    @Res() response: FastifyReply,
    @Headers('if-none-match') condition?: string
  ) {
    const { bytes, etag } = await this.covers.image(id, query.width, condition);
    response
      .header('Content-Type', 'image/webp')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .header('Cache-Control', PUBLIC_REVALIDATE)
      .header('ETag', etag)
      .header('X-Content-Type-Options', 'nosniff');
    return bytes ? response.send(bytes) : response.code(304).send();
  }

  @Get('admin/categories/:id/cover')
  @UseGuards(AuthGuard)
  async adminImage(@Param('id', ParseUUIDPipe) id: string, @Res() response: FastifyReply) {
    const { bytes } = await this.covers.image(id, 320, undefined, true);
    return response
      .header('Content-Type', 'image/webp')
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(bytes);
  }

  @Get('admin/categories/:id/cover-options')
  @UseGuards(AuthGuard)
  options(@Param('id', ParseUUIDPipe) id: string, @Query() query: CategoryCoverOptionsDto) {
    return this.covers.options(id, query.offset);
  }

  @Put('admin/categories/:id/cover')
  @UseGuards(AuthGuard)
  select(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CategoryCoverDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.covers.select(id, body.mediaId, request.admin.id);
  }

  @Post('admin/categories/:id/cover')
  @UseGuards(AuthGuard)
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ProductImageDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.covers.upload(id, body, request.admin.id);
  }

  @Delete('admin/categories/:id/cover')
  @UseGuards(AuthGuard)
  reset(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    requireManager(request.admin);
    return this.covers.reset(id, request.admin.id);
  }
}
