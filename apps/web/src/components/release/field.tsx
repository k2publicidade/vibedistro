import type { ComponentProps, ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export function TextField({ label, hint, name, className, ...props }: { label: string; hint?: ReactNode; name: string } & ComponentProps<typeof Input>) {
  return (
    <div className={className}>
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} className="mt-2" aria-describedby={hint ? `${name}-hint` : undefined} {...props} />
      {hint && <p id={`${name}-hint`} className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Select that takes part in the form under `name`, like a native one. */
export function SelectField({ label, name, options, placeholder = 'Escolha', className, ...props }: {
  label: string;
  name: string;
  options: Record<string, string>;
  placeholder?: string;
  className?: string;
} & ComponentProps<typeof Select>) {
  return (
    <div className={className}>
      <Label htmlFor={name}>{label}</Label>
      <Select name={name} {...props}>
        <SelectTrigger id={name} className="mt-2"><SelectValue placeholder={placeholder} /></SelectTrigger>
        <SelectContent>
          {Object.entries(options).map(([value, text]) => <SelectItem key={value} value={value}>{text}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}
