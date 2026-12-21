'use client';

import { toast } from 'sonner';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { downloadFile } from '@/lib/hooks/use-assets';
import type { Delivery } from '@/lib/hooks/use-releases';
import { Button } from '@/components/ui/button';

/** Where one store's delivery stands, with the DDEX message to download once it exists. */
export function DeliveryLine({ delivery, filename, className }: { delivery: Delivery; filename: string; className?: string }) {
  const failed = delivery.syncStatus === 'FAILED';
  return (
    <div className={cn('text-sm', className)}>
      <p className={failed ? 'text-destructive' : 'text-muted-foreground'}>
        {failed
          ? `Falhou: ${delivery.lastErrorMessage}`
          : `Pacote${delivery.environment === 'SANDBOX' ? ' de teste' : ''} pronto em ${formatDateTime(delivery.lastSyncedAt)}`}
      </p>
      {delivery.externalReference && !failed && (
        <Button
          variant="link"
          className="h-auto p-0"
          onClick={() => downloadFile(`/integrations/deliveries/${delivery.id}/ern`, filename).catch((err) => toast.error(err.message))}
        >
          Baixar mensagem DDEX
        </Button>
      )}
    </div>
  );
}
