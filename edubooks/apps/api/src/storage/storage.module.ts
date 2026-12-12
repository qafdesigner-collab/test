import { Global, Module } from '@nestjs/common';
import { AssetsService } from './assets.service';
import { FilesController } from './files.controller';
import { ChunkedController, ChunkedUploads } from './chunked.controller';
import { MediaController } from './media.controller';
import { OptimiseController } from './optimise.controller';
@Global()
@Module({ controllers: [FilesController, ChunkedController, MediaController, OptimiseController], providers: [AssetsService, ChunkedUploads], exports: [AssetsService, ChunkedUploads] })
export class StorageModule {}
