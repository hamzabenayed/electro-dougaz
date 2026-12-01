import {
  Body,
  Controller,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { requireManager } from '../auth/authorization.js';
import { BoxlyOperations } from './boxly.operations.js';
import { BoxlyCancelDto, BoxlyLabelDto, BoxlyListDto } from './boxly.operations.dto.js';

@Controller('admin')
@UseGuards(AuthGuard)
export class BoxlyController {
  constructor(private readonly operations: BoxlyOperations) {}
  @Post('boxly/parcels')
  @Header('Cache-Control', 'private, no-store')
  list(@Body() body: BoxlyListDto) {
    return this.operations.list(body);
  }
  @Post('orders/:id/boxly/tracking')
  @Header('Cache-Control', 'private, no-store')
  tracking(@Param('id', ParseUUIDPipe) id: string) {
    return this.operations.sync(id);
  }
  @Post('orders/:id/boxly/bordereau')
  @Header('Cache-Control', 'private, no-store')
  label(@Param('id', ParseUUIDPipe) id: string, @Body() body: BoxlyLabelDto) {
    return this.operations.label(id, body.format);
  }
  @Post('orders/:id/boxly/cancel')
  @Header('Cache-Control', 'private, no-store')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: BoxlyCancelDto,
    @Req() request: AuthenticatedRequest
  ) {
    requireManager(request.admin);
    return this.operations.cancel(id, request.admin.id, body.raison);
  }
}
