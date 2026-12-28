import { Body, Controller, Get, Ip, Post, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthGuard } from './guards';
import { LoginDto } from './dto/login.dto';
import { CurrentUser } from './current-user.decorator';
import type { AuthUser } from './auth.types';
import type { Request } from 'express';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  async login(@Body() dto: LoginDto, @Ip() ip: string) {
    return this.auth.login(dto.email, dto.password, ip);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@CurrentUser() user: AuthUser, @Req() req: Request) {
    // Re-load from the database so a deactivated user loses access at once.
    return this.auth.getMe(user.id);
  }
}
