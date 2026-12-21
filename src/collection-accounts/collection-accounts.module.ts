import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { CollectionAccountsController, PublicCollectionAccountsController } from './collection-accounts.controller';
import { CollectionAccountsService } from './collection-accounts.service';

@Module({
  imports: [StorageModule],
  controllers: [CollectionAccountsController, PublicCollectionAccountsController],
  providers: [CollectionAccountsService],
})
export class CollectionAccountsModule {}
