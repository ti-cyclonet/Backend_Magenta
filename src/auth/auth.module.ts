import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { JwtStrategy, jwtSecret } from './jwt.strategy';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { MagentaAccessGuard } from './guards/magenta-access.guard';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({ secret: jwtSecret() }),
  ],
  providers: [JwtStrategy, JwtAuthGuard, MagentaAccessGuard],
  exports: [JwtAuthGuard, MagentaAccessGuard, JwtModule],
})
export class AuthModule {}
