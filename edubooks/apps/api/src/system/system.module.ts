import { Module } from '@nestjs/common';
import { SystemController } from './system.controller';
import { BackupsController } from './backups.controller';

@Module({ controllers: [SystemController, BackupsController] })
export class SystemModule {}
