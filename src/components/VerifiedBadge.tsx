import React from 'react';
import { BadgeCheck } from 'lucide-react';

interface VerifiedBadgeProps {
  verified?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  verified,
  size = 'sm',
  className = '',
}) => {
  if (!verified) return null;
  const dims =
    size === 'xs'
      ? 'w-3.5 h-3.5'
      : size === 'md'
        ? 'w-4.5 h-4.5'
        : 'w-4 h-4';

  return (
    <span
      title="Verified Account"
      aria-label="Verified Account"
      className={`inline-flex items-center justify-center shrink-0 ${className}`}
    >
      <BadgeCheck className={`${dims} text-[#0284C7] dark:text-[#38BDF8] fill-[#EAF7FC] dark:fill-[#0C5E7B]/40`} />
    </span>
  );
};
