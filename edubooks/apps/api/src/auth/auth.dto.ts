import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
export class LoginDto {
  @ApiPropertyOptional({ description: 'School code. Empty for publisher staff.' })
  @IsOptional() @IsString() @MaxLength(40) schoolCode?: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(80) username: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(200) password: string;
  /** Remember me: stay signed in on this device (90 days), also after closing the browser. */
  @ApiPropertyOptional() @IsOptional() @IsBoolean() remember?: boolean;
}
export class ChangePasswordDto {
  @ApiProperty() @IsString() @MaxLength(200) currentPassword: string;
  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(8) @MaxLength(200) newPassword: string;
}

const B64U = /^[A-Za-z0-9_-]+$/;
export class PasskeyRegisterDto {
  @IsString() @MaxLength(600) token: string;
  @IsString() @MaxLength(4000) @Matches(B64U) clientDataJSON: string;
  @IsString() @MaxLength(8000) @Matches(B64U) attestationObject: string;
  @IsOptional() @IsString() @MaxLength(120) name?: string;
}
export class PasskeyLoginDto {
  @IsString() @MaxLength(600) token: string;
  @IsString() @MaxLength(1400) @Matches(B64U) credentialId: string;
  @IsString() @MaxLength(4000) @Matches(B64U) clientDataJSON: string;
  @IsString() @MaxLength(4000) @Matches(B64U) authenticatorData: string;
  @IsString() @MaxLength(2000) @Matches(B64U) signature: string;
  @IsOptional() @IsBoolean() remember?: boolean;
}
