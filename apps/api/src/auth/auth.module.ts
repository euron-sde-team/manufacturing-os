import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthGuard, PermissionGuard, RolesGuard } from './guards';

// The SEED_ON_START hook lives in main.ts (post-boot dynamic import) so the
// Prisma seed stays outside the NestJS build graph: importing it here would
// pull prisma/seed.ts into the compilation and break the dist/main.js layout.

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET') ?? 'dev-only-secret',
        signOptions: { expiresIn: '12h' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, RolesGuard, PermissionGuard],
  exports: [AuthService, AuthGuard, RolesGuard, PermissionGuard, JwtModule],
})
export class AuthModule {}
