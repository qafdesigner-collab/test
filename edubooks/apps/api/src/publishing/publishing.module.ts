import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { PublishingController } from './publishing.controller';
import { PublishingService } from './publishing.service';
import { BulkBooksController, BulkBooksService } from './bulk-books';
@Module({ imports: [AiModule], controllers: [PublishingController, BulkBooksController], providers: [PublishingService, BulkBooksService], exports: [PublishingService] })
export class PublishingModule {}
