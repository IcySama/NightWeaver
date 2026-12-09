import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Backdrop } from './Backdrop.tsx';
import { Logo } from './ui.tsx';

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col pt-safe pb-safe">
      <Backdrop />
      <div className="relative flex flex-1 flex-col items-center justify-center px-safe py-[clamp(1.5rem,6dvh,3rem)]">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="grid w-full max-w-[400px] landscape-phone:max-w-3xl landscape-phone:grid-cols-[1fr_1.1fr] landscape-phone:items-center landscape-phone:gap-10"
        >
          <div>
            <Logo className="mb-[clamp(1.5rem,5dvh,2.5rem)]" />
            <h1 className="font-display text-[clamp(1.875rem,1.5rem+1.6vw,2.375rem)] font-medium leading-[1.1] tracking-tight">{title}</h1>
            <p className="mb-[clamp(1.25rem,4dvh,2rem)] mt-3 text-[15px] leading-relaxed text-mist-400">{subtitle}</p>
          </div>
          <div>
            {children}
            {footer && <div className="mt-[clamp(1.25rem,4dvh,2rem)] text-center text-sm text-mist-500">{footer}</div>}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
