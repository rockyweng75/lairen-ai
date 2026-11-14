import {
  Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  createAssetEventSchema, createItemSchema, createLocationSchema, createTransactionSchema, documentMetaSchema, listItemsQuery,
  onboardingTasksPatchSchema, onboardingTemplatesSchema, putSchedulesSchema, updateAssetSchema, updateBatchSchema, updateItemSchema,
  updateLocationSchema,
} from '@home/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parse } from '../common/problem';
import { AuthUser, CurrentUser, JwtGuard } from '../auth/jwt.guard';
import { AssetsService, MAX_UPLOAD_BYTES } from './assets.service';
import { FilesService } from './files.service';
import { ItemsService } from './items.service';
import { LocationsService } from './locations.service';
import { OnboardingService } from './onboarding.service';

const baseUrl = (req: Request) => `${req.protocol}://${req.get('host')}`;

@Controller('locations')
@UseGuards(JwtGuard)
export class LocationsController {
  constructor(private readonly svc: LocationsService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.svc.list(u.userId); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.create(u.userId, parse(createLocationSchema, b)); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.update(u.userId, id, parse(updateLocationSchema, b)); }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('moveItemsTo') to?: string) { return this.svc.remove(u.userId, id, to || undefined); }
  @Post(':id/restore') @HttpCode(204) restore(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.restore(u.userId, id); }
}

@Controller('items')
@UseGuards(JwtGuard)
export class ItemsController {
  constructor(private readonly svc: ItemsService, private readonly assets: AssetsService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: unknown) { return this.svc.list(u.userId, parse(listItemsQuery, q)); }
  @Get(':id') detail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.detail(u.userId, id); }
  @Get(':id/asset') assetDetail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.assets.detail(u.userId, id, baseUrl(req)); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.create(u.userId, parse(createItemSchema, b)); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.update(u.userId, id, parse(updateItemSchema, b)); }
  @Delete(':id') @HttpCode(204) remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.remove(u.userId, id); }
  @Post(':id/restore') @HttpCode(204) restore(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.restore(u.userId, id); }
  @Get(':id/transactions') async txs(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return (await this.svc.detail(u.userId, id)).transactions; }
  @Post(':id/transactions') addTx(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.addTransaction(u.userId, id, parse(createTransactionSchema, b)); }
}

@Controller()
@UseGuards(JwtGuard)
export class StockController {
  constructor(private readonly items: ItemsService, private readonly assets: AssetsService) {}
  @Delete('transactions/:id') @HttpCode(204) undo(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.items.undoTransaction(u.userId, id); }
  @Patch('batches/:id') batch(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.items.updateBatch(u.userId, id, parse(updateBatchSchema, b)); }
  @Patch('assets/:id') asset(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.assets.update(u.userId, id, parse(updateAssetSchema, b)); }
  @Post('assets/:id/events') event(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.assets.addEvent(u.userId, id, parse(createAssetEventSchema, b)); }
  @Put('assets/:id/schedules') schedules(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.assets.putSchedules(u.userId, id, parse(putSchedulesSchema, b).schedules); }
  @Post('assets/:id/documents')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES + 1 } }))
  doc(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @UploadedFile() file: Express.Multer.File | undefined, @Req() req: Request) {
    return this.assets.addDocument(u.userId, id, parse(documentMetaSchema, b), file, baseUrl(req));
  }
  @Delete('documents/:id') @HttpCode(204) delDoc(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.assets.removeDocument(u.userId, id); }
  @Post('documents/:id/restore') @HttpCode(204) restoreDoc(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.assets.restoreDocument(u.userId, id); }
}

@Controller('onboarding')
@UseGuards(JwtGuard)
export class OnboardingController {
  constructor(private readonly svc: OnboardingService) {}
  @Post('templates') templates(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.applyTemplates(u.userId, parse(onboardingTemplatesSchema, b)); }
  @Post('quantities') quantities(@CurrentUser() u: AuthUser, @Body() b: unknown) {
    return this.svc.quantities(u.userId, parse(z.object({ items: z.array(z.object({ itemId: z.string().uuid(), quantity: z.number().min(0).max(100000) })).max(100) }), b).items);
  }
  @Get('tasks') tasks(@CurrentUser() u: AuthUser) { return this.svc.tasks(u.userId); }
  @Patch('tasks') patch(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.patch(u.userId, parse(onboardingTasksPatchSchema, b)); }
}

/** 私有檔案：只接受簽章 URL（不需登入標頭，方便 <Image> 直接載入） */
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}
  @Get(':key')
  async get(@Param('key') key: string, @Query('token') token: string, @Res() res: Response) {
    const data = await this.files.read(key, token ?? '');
    const ext = key.split('.').pop();
    res.type(ext === 'pdf' ? 'application/pdf' : `image/${ext === 'jpg' ? 'jpeg' : ext}`).set('Cache-Control', 'private, max-age=3600').send(data);
  }
}
