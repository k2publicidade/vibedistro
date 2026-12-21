import { ConflictException, Catch, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@vibedistro/database';

const FIELD_NAMES: Record<string, string> = { upc: 'UPC/EAN', isrc: 'ISRC', email: 'e-mail', audioAssetId: 'master', coverAssetId: 'arquivo de capa' };

/**
 * A repeated UPC, ISRC or e-mail is the user's to fix: answer 409 with the field instead of a 500.
 * Same for an update that found its row gone or in another status, because someone else was faster.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class UniqueViolationFilter extends BaseExceptionFilter {
  override catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    if (error.code === 'P2025') {
      return super.catch(new ConflictException('Isto mudou enquanto você mexia. Recarregue a página e tente de novo.'), host);
    }
    if (error.code !== 'P2002') return super.catch(error, host);
    const target = error.meta?.['target'];
    const field = (Array.isArray(target) ? target : [target]).map((t) => FIELD_NAMES[String(t)]).find(Boolean);
    super.catch(new ConflictException(field ? `Este ${field} já está em uso.` : 'Já existe um registro com esses dados.'), host);
  }
}
