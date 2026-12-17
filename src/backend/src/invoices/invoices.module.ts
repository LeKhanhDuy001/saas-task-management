import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { InvoicesController } from './invoices.controller.js';
import { InvoicesService } from './invoices.service.js';
import { INVOICE_REPOSITORY } from './repositories/invoice-repository.interface.js';
import { InvoiceRepository } from './repositories/invoice.repository.js';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [InvoicesController],
  providers: [
    InvoicesService,
    { provide: INVOICE_REPOSITORY, useClass: InvoiceRepository },
  ],
  exports: [InvoicesService],
})
export class InvoicesModule {}
