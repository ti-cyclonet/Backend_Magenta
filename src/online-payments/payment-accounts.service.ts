import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PaymentAccount } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CommissionSchemeSource } from '../commissions/commission-scheme.source';
import { periodKey } from '../commissions/commission-calc';
import { MercadoPagoClient, MercadoPagoError, MpTokens } from './mercadopago.client';
import {
  MercadoPagoConfig, decryptToken, encryptToken, isAvailable, readMercadoPagoConfig, signState, verifyState,
} from './mercadopago.config';

const RECONNECT = 'Mercado Pago ya no reconoce la conexión. Conecte de nuevo su cuenta en Pagos en línea.';
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60 * 1000;

/** Cuenta de Mercado Pago de cada técnico: conectar, desconectar y mantener vivo el acceso (180 días). */
@Injectable()
export class PaymentAccountsService {
  private readonly logger = new Logger(PaymentAccountsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mp: MercadoPagoClient,
    private readonly schemes: CommissionSchemeSource,
  ) {}

  /** Se lee en cada uso: encenderlo solo exige las variables y reiniciar. */
  config(): MercadoPagoConfig {
    return readMercadoPagoConfig();
  }

  assertAvailable(): MercadoPagoConfig {
    const c = this.config();
    if (!isAvailable(c)) throw new ServiceUnavailableException('El cobro en línea todavía no está disponible.');
    return c;
  }

  async status(technicianId: string) {
    const available = isAvailable(this.config());
    if (!available) return { available, connected: false, needsReconnect: false, connectedAt: null, ratePercent: null, monthlyCap: null };
    const period = periodKey(new Date());
    const [account, sample, monthlyCap] = await Promise.all([
      this.prisma.paymentAccount.findUnique({ where: { technicianId } }),
      this.schemes.commissionFor(100_000, period),
      this.schemes.monthlyCap(period),
    ]);
    const connected = account?.status === 'CONNECTED';
    return {
      available,
      connected,
      needsReconnect: account?.status === 'ERROR',
      connectedAt: connected ? account.connectedAt : null,
      ratePercent: sample?.ratePercent ?? null,
      monthlyCap,
    };
  }

  /** Página de Mercado Pago donde el técnico autoriza. Guarda que aceptó las tarifas. */
  async connect(technicianId: string): Promise<{ url: string }> {
    const c = this.assertAvailable();
    const acceptedAt = new Date();
    await this.prisma.paymentAccount.upsert({ where: { technicianId }, create: { technicianId, acceptedAt }, update: { acceptedAt } });
    const q = new URLSearchParams({
      client_id: c.clientId, response_type: 'code', platform_id: 'mp', state: signState(technicianId, c.tokensKey), redirect_uri: c.redirectUri,
    });
    return { url: `${c.authUrl}?${q}` };
  }

  /** Vuelta de Mercado Pago: guarda los tokens y devuelve a qué pantalla de la app ir. */
  async callback(query: { code?: string; state?: string }): Promise<string> {
    const c = this.config();
    const back = (r: string) => `${c.appUrl}/cuenta/pagos-en-linea?mp=${r}`;
    if (!isAvailable(c)) return back('error');
    const technicianId = verifyState(String(query.state || ''), c.tokensKey);
    if (!technicianId) return back('vencido');
    if (!query.code) return back('cancelado');
    try {
      const t = await this.mp.oauthToken(c, { code: String(query.code) });
      await this.prisma.paymentAccount.update({
        where: { technicianId },
        data: { ...this.sealed(t, c), status: 'CONNECTED', providerUserId: t.user_id != null ? String(t.user_id) : null, connectedAt: new Date(), lastError: null },
      });
      return back('conectado');
    } catch (err: any) {
      this.logger.warn(`Técnico ${technicianId}: no se pudo conectar Mercado Pago: ${err.message}`);
      return back('error');
    }
  }

  async disconnect(technicianId: string) {
    const open = await this.prisma.onlineCharge.count({ where: { technicianId, status: 'CREATED' } });
    if (open) {
      throw new ConflictException(`Tiene ${open === 1 ? 'un cobro en línea abierto' : `${open} cobros en línea abiertos`}. Anúlelos o espere a que se paguen antes de desconectar.`);
    }
    await this.prisma.paymentAccount.updateMany({
      where: { technicianId },
      data: { status: 'DISCONNECTED', accessTokenEnc: null, refreshTokenEnc: null, tokenExpiresAt: null },
    });
    return this.status(technicianId);
  }

  /** Ejecuta una llamada con el acceso del técnico; si Mercado Pago lo rechaza, pide conectar de nuevo. */
  async withToken<T>(technicianId: string, use: (token: string, c: MercadoPagoConfig) => Promise<T>): Promise<T> {
    const c = this.assertAvailable();
    const account = await this.prisma.paymentAccount.findUnique({ where: { technicianId } });
    if (!account?.accessTokenEnc) throw new ConflictException('Conecte primero su cuenta de Mercado Pago.');
    if (account.status === 'ERROR') throw new ConflictException(RECONNECT);
    try {
      return await use(decryptToken(account.accessTokenEnc, c.tokensKey), c);
    } catch (err) {
      if (err instanceof MercadoPagoError && err.status === 401) {
        await this.fail(account, err.message);
        throw new ConflictException(RECONNECT);
      }
      throw err;
    }
  }

  /** 3:00 a. m. de Colombia: renueva los accesos que vencen en 30 días o menos. */
  @Cron('0 8 * * *')
  async renewTokens() {
    const c = this.config();
    if (!isAvailable(c)) return;
    const due = await this.prisma.paymentAccount.findMany({
      where: { status: 'CONNECTED', refreshTokenEnc: { not: null }, tokenExpiresAt: { lt: new Date(Date.now() + RENEW_BEFORE_MS) } },
    });
    for (const account of due) {
      try {
        const t = await this.mp.oauthToken(c, { refreshToken: decryptToken(account.refreshTokenEnc!, c.tokensKey) });
        // Condicional: si en el medio reconectó o desconectó, vale lo nuevo.
        await this.prisma.paymentAccount.updateMany({
          where: { technicianId: account.technicianId, refreshTokenEnc: account.refreshTokenEnc },
          data: this.sealed(t, c),
        });
      } catch (err: any) {
        this.logger.warn(`Técnico ${account.technicianId}: no se renovó su acceso a Mercado Pago: ${err.message}`);
        // Una falla pasajera se reintenta mañana; un rechazo exige conectar de nuevo.
        if (err instanceof MercadoPagoError && err.status >= 400 && err.status < 500 && err.status !== 429) await this.fail(account, err.message);
      }
    }
  }

  private sealed(t: MpTokens, c: MercadoPagoConfig) {
    return {
      accessTokenEnc: encryptToken(t.access_token, c.tokensKey),
      ...(t.refresh_token ? { refreshTokenEnc: encryptToken(t.refresh_token, c.tokensKey) } : {}),
      tokenExpiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000) : null,
    };
  }

  private fail(account: PaymentAccount, message: string) {
    return this.prisma.paymentAccount.updateMany({
      where: { technicianId: account.technicianId, accessTokenEnc: account.accessTokenEnc },
      data: { status: 'ERROR', lastError: message.slice(0, 255) },
    });
  }
}
