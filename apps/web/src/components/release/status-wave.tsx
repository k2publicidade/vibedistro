import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { STAGES, statusInfo } from '@/lib/release-status';

/** The logo's sound wave, lit from the left up to the stage the release has reached. */
export function Wave({ stage, className }: { stage: number; className?: string }) {
  const lit = ((stage + 1) / STAGES.length) * 100;
  return (
    <span aria-hidden className={cn('relative block aspect-[1526/590]', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/onda.svg" alt="" className="absolute inset-0 h-full w-full opacity-25 grayscale" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/onda.svg"
        alt=""
        className="absolute inset-0 h-full w-full transition-[clip-path] duration-700 ease-out"
        style={{ clipPath: `inset(0 ${100 - lit}% 0 0)` }}
      />
    </span>
  );
}

export function StatusWave({ status, className }: { status: string; className?: string }) {
  const { label, stage, alert } = statusInfo(status);
  return (
    <span className={cn('inline-flex items-center gap-2.5 whitespace-nowrap text-sm', className)}>
      <Wave stage={stage} className="h-6 flex-shrink-0" />
      <span className={cn(alert && 'inline-flex items-center gap-1.5 text-destructive')}>
        {alert && <AlertTriangle className="h-3.5 w-3.5" aria-hidden />}
        {label}
      </span>
    </span>
  );
}
