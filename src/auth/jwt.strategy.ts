import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

export interface JwtPayload {
  sub: string; // id del usuario en Authoriza
  email?: string;
  username?: string;
  rol?: string;
  tenantId?: string;
  image?: string;
  iat?: number;
  exp?: number;
}

export interface AuthUser {
  userId: string;
  email?: string;
  rol?: string;
  tenantId?: string;
  image?: string;
}

/**
 * Los JWT los emite Authoriza: Magenta solo los valida con la misma clave.
 * Sin clave no se arranca (no hay valor por defecto que deje pasar tokens falsos).
 */
export function jwtSecret(): string {
  const secret = process.env.AUTHORIZA_JWT_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('Falta AUTHORIZA_JWT_SECRET (o JWT_SECRET) en el entorno');
  return secret;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: jwtSecret(),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    return {
      userId: payload.sub,
      email: payload.email || payload.username,
      rol: payload.rol,
      tenantId: payload.tenantId,
      image: payload.image,
    };
  }
}
