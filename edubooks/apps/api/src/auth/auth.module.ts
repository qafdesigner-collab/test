import { LoginAsController } from './login-as.controller';
import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasskeysController } from './passkeys.controller';
@Module({ controllers: [AuthController, LoginAsController, PasskeysController], providers: [AuthService] })
export class AuthModule {}
