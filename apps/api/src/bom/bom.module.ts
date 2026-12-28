import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BomController } from './bom.controller';
import { BomService } from './bom.service';

@Module({
  imports: [AuthModule],
  controllers: [BomController],
  providers: [BomService],
})
export class BomModule {}
