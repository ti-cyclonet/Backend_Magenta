import { randomUUID } from 'crypto';
import { ConflictException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { CollectionAccount, Prisma, Technician } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertSameOwner } from '../common/offline';
import { REPORT_LINK_DAYS, newReportToken } from '../work-orders/client-report.service';
import { MAX_SIGNATURE_BYTES, UploadedImage, assertImage } from '../work-orders/evidence.service';
import { StorageService } from '../storage/storage.service';
import { amountInWords } from './amount-in-words';
import { IssueCollectionAccountDto, IssuerDto, ListCollectionAccountsQuery } from './collection-account.dto';

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;
const NOT_FOUND = 'Cuenta de cobro no encontrada';
const PUBLIC_NOT_FOUND = 'Esta cuenta de cobro no existe. Pídale al técnico el enlace de nuevo.';
const linkExpiry = () => new Date(Date.now() + REPORT_LINK_DAYS * 24 * 60 * 60 * 1000);

/**
 * Cuentas de cobro del técnico a sus clientes por una OT terminada. No es
 * factura electrónica. El valor es siempre el cobrado en la OT; el número es
 * un consecutivo por técnico que no se reutiliza (una anulada conserva el suyo).
 */
@Injectable()
export class CollectionAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  private issuerOf(t: Technician) {
    return {
      legalName: t.legalName,
      documentType: t.documentType,
      documentNumber: t.documentNumber,
      billingAddress: t.billingAddress,
      paymentInfo: t.paymentInfo,
      notVatResponsible: t.notVatResponsible,
      signatureUrl: t.signatureUrl,
      nextNumber: t.collectionSeq + 1,
      complete: !!(t.legalName && t.documentType && t.documentNumber),
    };
  }

  async issuer(technicianId: string) {
    return this.issuerOf(await this.prisma.technician.findUniqueOrThrow({ where: { id: technicianId } }));
  }

  async saveIssuer(technicianId: string, dto: IssuerDto) {
    const { nextNumber, ...data } = dto;
    const update: Prisma.TechnicianUpdateInput = {
      ...data,
      billingAddress: data.billingAddress || null,
      paymentInfo: data.paymentInfo || null,
    };
    if (nextNumber !== undefined) {
      const last = await this.prisma.collectionAccount.aggregate({ where: { technicianId }, _max: { number: true } });
      const max = last._max.number ?? 0;
      if (nextNumber <= max) throw new ConflictException(`Ya emitió la cuenta de cobro N.º ${max}: el próximo número debe ser mayor`);
      update.collectionSeq = nextNumber - 1;
    }
    return this.issuerOf(await this.prisma.technician.update({ where: { id: technicianId }, data: update }));
  }

  /**
   * Firma del técnico. Cada una se sube con un id nuevo, sin reemplazar el
   * archivo anterior: las cuentas ya emitidas conservan la que tenían.
   */
  async setSignature(technicianId: string, file: UploadedImage | undefined) {
    assertImage(file, MAX_SIGNATURE_BYTES, 'La firma');
    const stored = await this.storage.uploadImage(file!.buffer, `magenta/firmas/${technicianId}/cobro-${randomUUID()}`);
    return this.replaceSignature(technicianId, stored.url, stored.publicId);
  }

  /** Las cuentas nuevas salen sin firma; las ya emitidas no cambian. */
  removeSignature(technicianId: string) {
    return this.replaceSignature(technicianId, null, null);
  }

  private async replaceSignature(technicianId: string, url: string | null, publicId: string | null) {
    const before = await this.prisma.technician.findUniqueOrThrow({ where: { id: technicianId } });
    const after = await this.prisma.technician.update({
      where: { id: technicianId },
      data: { signatureUrl: url, signaturePublicId: publicId },
    });
    // La anterior se borra del almacenamiento solo si ninguna cuenta la usa.
    if (before.signatureUrl && !(await this.prisma.collectionAccount.count({ where: { technicianId, issuerSignatureUrl: before.signatureUrl } }))) {
      await this.storage.remove(before.signaturePublicId);
    }
    return this.issuerOf(after);
  }

  async list(technicianId: string, query: ListCollectionAccountsQuery) {
    const [items, pending] = await Promise.all([
      this.prisma.collectionAccount.findMany({
        where: { technicianId, status: query.status },
        orderBy: { number: 'desc' },
        take: query.take ?? 50,
        skip: query.skip ?? 0,
        include: { workOrder: { select: { id: true, code: true, title: true } } },
      }),
      this.prisma.collectionAccount.aggregate({ where: { technicianId, status: 'ISSUED' }, _sum: { amount: true }, _count: true }),
    ]);
    return { items, pendingTotal: pending._sum.amount ?? 0, pendingCount: pending._count };
  }

  async issue(technicianId: string, workOrderId: string, dto: IssueCollectionAccountDto) {
    const existing = assertSameOwner(await this.prisma.collectionAccount.findUnique({ where: { id: dto.id } }), technicianId);
    if (existing) return existing;

    const wo = await this.prisma.workOrder.findFirst({
      where: { id: workOrderId, technicianId },
      include: { client: true, technician: true },
    });
    if (!wo) throw new NotFoundException('Orden de trabajo no encontrada');
    if (wo.status !== 'COMPLETED') throw new ConflictException('La cuenta de cobro se hace cuando la orden está terminada');
    if (!wo.chargedAmount || wo.chargedAmount <= 0) throw new ConflictException('Esta orden no tiene valor cobrado');
    const t = wo.technician;
    if (!t.legalName || !t.documentType || !t.documentNumber) {
      throw new ConflictException('Complete primero sus datos para cobrar');
    }
    const amount = wo.chargedAmount;
    const issuer = { name: t.legalName, type: t.documentType, document: t.documentNumber };

    try {
      return await this.prisma.$transaction(async (tx) => {
        // El incremento es atómico: dos emisiones a la vez no repiten número.
        const { collectionSeq } = await tx.technician.update({
          where: { id: technicianId },
          data: { collectionSeq: { increment: 1 } },
          select: { collectionSeq: true },
        });
        if (dto.clientDocument && !wo.client.documentId) {
          await tx.client.update({ where: { id: wo.clientId }, data: { documentId: dto.clientDocument } });
        }
        return tx.collectionAccount.create({
          data: {
            id: dto.id,
            technicianId,
            workOrderId,
            activeWorkOrderId: workOrderId,
            number: collectionSeq,
            dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
            issuerName: issuer.name,
            issuerDocumentType: issuer.type,
            issuerDocument: issuer.document,
            issuerPhone: t.phone,
            issuerEmail: t.email,
            issuerAddress: t.billingAddress,
            issuerCity: t.city,
            issuerSignatureUrl: t.signatureUrl,
            paymentInfo: t.paymentInfo,
            notVatResponsible: t.notVatResponsible,
            clientName: dto.clientName,
            clientDocument: dto.clientDocument || null,
            clientAddress: wo.client.address,
            concept: dto.concept,
            amount,
            currency: wo.currency,
            token: newReportToken(),
            tokenExpiresAt: linkExpiry(),
          },
        });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        // La transacción se deshizo: el consecutivo no se gastó.
        const same = await this.prisma.collectionAccount.findUnique({ where: { id: dto.id } });
        if (same && same.technicianId === technicianId) return same;
        throw new ConflictException('Esta orden ya tiene una cuenta de cobro vigente');
      }
      throw err;
    }
  }

  private async own(technicianId: string, id: string): Promise<CollectionAccount> {
    const account = await this.prisma.collectionAccount.findFirst({ where: { id, technicianId } });
    if (!account) throw new NotFoundException(NOT_FOUND);
    return account;
  }

  /** Enlace vigente para el cliente; si venció, uno nuevo. */
  async link(technicianId: string, id: string) {
    const account = await this.own(technicianId, id);
    if (account.status === 'VOIDED') throw new ConflictException('Esta cuenta de cobro está anulada');
    if (account.tokenExpiresAt.getTime() > Date.now()) return account;
    return this.prisma.collectionAccount.update({ where: { id }, data: { token: newReportToken(), tokenExpiresAt: linkExpiry() } });
  }

  async markPaid(technicianId: string, id: string, paid: boolean) {
    await this.own(technicianId, id);
    // Condicional: una anulada no se marca como pagada aunque lleguen a la vez.
    const res = await this.prisma.collectionAccount.updateMany({
      where: { id, technicianId, status: paid ? 'ISSUED' : 'PAID' },
      data: paid ? { status: 'PAID', paidAt: new Date() } : { status: 'ISSUED', paidAt: null },
    });
    const account = await this.own(technicianId, id);
    if (!res.count && account.status === 'VOIDED') throw new ConflictException('Esta cuenta de cobro está anulada');
    return account;
  }

  /** Anular: el número queda usado y la OT puede tener una cuenta nueva. */
  async void(technicianId: string, id: string, reason: string) {
    await this.own(technicianId, id);
    const res = await this.prisma.collectionAccount.updateMany({
      where: { id, technicianId, status: 'ISSUED' },
      data: { status: 'VOIDED', voidedAt: new Date(), voidReason: reason, activeWorkOrderId: null },
    });
    const account = await this.own(technicianId, id);
    if (!res.count && account.status === 'PAID') {
      throw new ConflictException('Esta cuenta de cobro ya está pagada: quítele la marca de pagada antes de anularla');
    }
    return account;
  }

  /** Lo que ve el cliente con el enlace: sin ids, costos ni comisión. */
  async view(token: string) {
    if (!TOKEN_FORMAT.test(token || '')) throw new NotFoundException(PUBLIC_NOT_FOUND);
    const a = await this.prisma.collectionAccount.findUnique({
      where: { token },
      include: { workOrder: { select: { code: true, title: true, completedAt: true } } },
    });
    if (!a) throw new NotFoundException(PUBLIC_NOT_FOUND);
    if (a.status === 'VOIDED') throw new GoneException('El técnico anuló esta cuenta de cobro. No la pague.');
    if (a.tokenExpiresAt.getTime() <= Date.now()) {
      throw new GoneException('El enlace de esta cuenta de cobro venció. Pídale al técnico uno nuevo.');
    }
    return {
      number: a.number,
      issuedAt: a.issuedAt,
      dueAt: a.dueAt,
      status: a.status,
      paidAt: a.paidAt,
      issuer: {
        name: a.issuerName, documentType: a.issuerDocumentType, document: a.issuerDocument,
        phone: a.issuerPhone, email: a.issuerEmail, address: a.issuerAddress, city: a.issuerCity,
        signatureUrl: a.issuerSignatureUrl,
      },
      client: { name: a.clientName, document: a.clientDocument, address: a.clientAddress },
      workOrder: a.workOrder,
      concept: a.concept,
      amount: a.amount,
      amountInWords: amountInWords(a.amount),
      currency: a.currency,
      paymentInfo: a.paymentInfo,
      notVatResponsible: a.notVatResponsible,
      expiresAt: a.tokenExpiresAt,
    };
  }
}
