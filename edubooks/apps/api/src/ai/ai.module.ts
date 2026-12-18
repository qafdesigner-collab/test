import { IntegrityService } from './integrity.service';
import { AiSettingsController, OcrController, SchoolAiAdminController, SchoolAiController } from './ai-settings.controller';
import { Module } from '@nestjs/common';
import { LmsModule } from '../lms/lms.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { IndexerService } from './indexer.service';
import { ContentsService } from './contents.service';
import { AiProviderService } from './provider.service';
import { RetrievalService } from './retrieval.service';
import { TutorController, TutorService } from './tutor';
import { OllamaController } from './ollama.controller';
import { BookGuideController, BookGuideService } from './book-guide';
@Module({ imports: [LmsModule], controllers: [AiSettingsController, OcrController, OllamaController, SchoolAiAdminController, SchoolAiController, AiController, TutorController, BookGuideController], providers: [IntegrityService, AiService, BookGuideService, IndexerService, ContentsService, AiProviderService, RetrievalService, TutorService], exports: [IndexerService, ContentsService, IntegrityService, AiProviderService] })
export class AiModule {}
