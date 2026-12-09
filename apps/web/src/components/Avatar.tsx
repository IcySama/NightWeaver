import { assetUrl } from '@nightweaver/shared';
import { cx } from './ui.tsx';

export function Avatar({ hash, name, className }: { hash: string | null; name: string; className?: string }) {
  return hash ? (
    <img src={assetUrl(hash, 'thumb')} alt="" className={cx('shrink-0 rounded-full object-cover object-top', className)} />
  ) : (
    <div className={cx('grid shrink-0 place-items-center rounded-full bg-ink-700 font-display text-mist-200', className)}>{name.slice(0, 1).toUpperCase()}</div>
  );
}
