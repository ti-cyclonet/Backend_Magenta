import { Module } from '@nestjs/common';
import { CollectionAccountsController, PublicCollectionAccountsController } from './collection-accounts.controller';
import { CollectionAccountsService } from './collection-accounts.service';

@Module({
  controllers: [CollectionAccountsController, PublicCollectionAccountsController],
  providers: [CollectionAccountsService],
})
export class CollectionAccountsModule {}
