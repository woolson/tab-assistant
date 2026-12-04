import React from 'react';
import { useI18n } from '@/common/i18n';

export function DynamicTitlesArtwork({ label }: { label: string }) {
  const { t } = useI18n();
  return (
    <svg viewBox="0 0 600 250" role="img" aria-label={label} fontFamily="-apple-system, system-ui, sans-serif">
      <rect width="600" height="250" fill="var(--update-well)" />
      <rect x="38" y="59" width="217" height="132" rx="16" fill="var(--update-caption)" stroke="var(--update-artwork-border)" />
      <rect x="345" y="40" width="217" height="170" rx="16" fill="var(--update-caption)" stroke="var(--update-artwork-border)" />
      <path d="M64 125h165m142 0h165" stroke="var(--update-artwork-border)" />
      <g fill="var(--update-selected)">
        <rect x="60" y="81" width="23" height="23" rx="6" />
        <rect x="60" y="146" width="23" height="23" rx="6" />
        <rect x="367" y="81" width="23" height="23" rx="6" />
        <rect x="367" y="146" width="23" height="23" rx="6" />
        <circle cx="300" cy="125" r="24" />
      </g>
      <path d="M289 125h21m-8-8 8 8-8 8" stroke="var(--update-accent)" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <g fill="var(--update-muted)" fontSize="17">
        <text x="96" y="99">{t('updatePreviewWorkspace')}</text>
        <text x="96" y="164">{t('updatePreviewWorkspace')}</text>
      </g>
      <text x="367" y="65" fill="var(--update-muted)" fontSize="12">{t('pageTitleTab')}</text>
      <g fill="var(--update-text)" fontSize="17" fontWeight="650">
        <text x="403" y="99">{t('updatePreviewProject')}</text>
        <text x="403" y="164">{t('updatePreviewMembers')}</text>
      </g>
    </svg>
  );
}

export function LiquidGlassArtwork({ label }: { label: string }) {
  const { t } = useI18n();
  return (
    <svg viewBox="0 0 600 250" role="img" aria-label={label} fontFamily="-apple-system, system-ui, sans-serif">
      <rect width="600" height="250" fill="var(--update-well)" />
      <path d="M1 218C90 152 97 10 219 32s105 159 240 149c64-5 97-55 141-79v148H0Z" fill="var(--update-accent)" opacity=".20" />
      <path d="M0 105c106-50 158-36 230 12 83 55 152 52 204-26C472 31 527 15 600 44v146H0Z" fill="#8d8de2" opacity=".20" />
      <rect x="118" y="29" width="364" height="192" rx="27" fill="var(--update-caption)" fillOpacity=".72" stroke="var(--update-artwork-border)" />
      <path d="M144 36H456" stroke="var(--update-text)" strokeOpacity=".16" strokeLinecap="round" />
      <circle cx="148" cy="61" r="6" fill="none" stroke="var(--update-accent)" strokeWidth="2" />
      <path d="m153 66 5 5" stroke="var(--update-accent)" strokeWidth="2" strokeLinecap="round" />
      <text x="169" y="66" fill="var(--update-text)" fontSize="17">{t('quickSearchTitle')}</text>
      <path d="M119 85h362" stroke="var(--update-artwork-border)" />
      <rect x="138" y="97" width="139" height="26" rx="13" fill="var(--update-selected)" />
      <rect x="140" y="99" width="47" height="22" rx="11" fill="var(--update-caption)" />
      <path d="M151 110h24m25 0h22m15 0h26" stroke="var(--update-muted)" strokeWidth="3" strokeLinecap="round" />
      <rect x="138" y="137" width="324" height="63" rx="14" fill="var(--update-caption)" fillOpacity=".65" stroke="var(--update-artwork-border)" />
      <rect x="151" y="151" width="33" height="33" rx="9" fill="var(--update-selected)" />
      <path d="M160 160h15v13h-15zm0 4h15" fill="none" stroke="var(--update-accent)" strokeWidth="1.5" strokeLinejoin="round" />
      <text x="198" y="163" fill="var(--update-text)" fontSize="15" fontWeight="700" textDecoration="underline">{t('updatePreviewProject')}</text>
      <path d="M199 179h134" stroke="var(--update-muted)" strokeWidth="3" strokeOpacity=".4" strokeLinecap="round" />
    </svg>
  );
}
