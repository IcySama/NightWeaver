import { LoaderCircle } from 'lucide-react';
import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'quiet' | 'danger';
  loading?: boolean;
};

/** Button look, also usable on links. */
export function buttonClass(variant: NonNullable<ButtonProps['variant']> = 'primary', className?: string) {
  return cx(
    'relative inline-flex h-12 items-center justify-center gap-2 rounded-2xl px-5 text-[15px] font-medium transition duration-200 ease-out-soft',
    'disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]',
    variant === 'primary' && 'bg-thread text-ink-950 shadow-[0_8px_30px_-8px] shadow-ember/50 hover:brightness-110',
    variant === 'ghost' && 'border border-ink-600 bg-ink-850/60 text-mist-50 hover:border-mist-500 hover:bg-ink-800',
    variant === 'quiet' && 'text-mist-400 hover:bg-ink-800 hover:text-mist-50',
    variant === 'danger' && 'text-danger hover:bg-danger/10',
    className,
  );
}

export function Button({ variant = 'primary', loading, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button {...rest} disabled={disabled || loading} className={buttonClass(variant, className)}>
      {loading && <LoaderCircle className="absolute size-5 animate-spin" aria-hidden />}
      <span className={cx('inline-flex items-center gap-2', loading && 'invisible')}>{children}</span>
    </button>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: ReactNode;
  errors?: string[] | undefined;
};

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field({ label, hint, errors, className, ...rest }, ref) {
  const id = useId();
  const error = errors?.[0];
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-medium tracking-wide text-mist-400">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? `${id}-msg` : undefined}
        className={cx(
          'h-12 rounded-xl border bg-ink-900/80 px-4 text-[16px] text-mist-50 placeholder:text-mist-500 transition',
          'focus:border-moon/70 focus:outline-none focus:ring-4 focus:ring-moon/10',
          error ? 'border-danger/70' : 'border-ink-700',
        )}
        {...rest}
      />
      {(error || hint) && (
        <p id={`${id}-msg`} className={cx('text-[13px]', error ? 'text-danger' : 'text-mist-500')}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
});

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
      {children}
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <img src="/icon.svg" alt="" className="size-8" />
      <span className="font-display text-[22px] font-medium italic tracking-tight">
        Night<span className="text-thread">Weaver</span>
      </span>
    </span>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-6 py-[clamp(2rem,8dvh,4rem)] text-center landscape-phone:py-4">
      <div className="mb-6 grid size-16 place-items-center rounded-3xl border border-ink-700 bg-ink-850 text-moon">{icon}</div>
      <h2 className="font-display text-2xl font-medium">{title}</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-mist-400">{children}</p>
      {action && <div className="mt-8">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-4 px-5 pb-4 pt-6 lg:px-10 lg:pt-10 landscape-phone:pt-4 landscape-phone:pb-2">
      <div>
        <h1 className="font-display text-[clamp(1.75rem,1.3rem+2vw,2.5rem)] font-medium leading-tight tracking-tight landscape-phone:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-mist-400">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}
