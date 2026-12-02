import { Module } from '@nestjs/common';
import { AuthorizaClient } from './authoriza.client';
import { CommissionSchemeSource } from './commission-scheme.source';

/** Comisión de Magenta por OT terminada; el esquema se lee de Authoriza. */
@Module({
  providers: [AuthorizaClient, CommissionSchemeSource],
  exports: [CommissionSchemeSource, AuthorizaClient],
})
export class CommissionsModule {}
