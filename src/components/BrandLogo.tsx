import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { sanitizeHexColor, sanitizeImageUrl } from '../utils/format.ts';

interface BrandLogoProps {
  storeName: string;
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  darkColor?: string;
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  storeName,
  logoUrl,
  primaryColor = '#4A0E78',
  accentColor = '#E11D48',
  darkColor = '#2E0B46',
  compact = false,
}) => {
  const [imgError, setImgError] = useState(false);
  const safeLogo = logoUrl ? sanitizeImageUrl(logoUrl, '') : '';
  const safePrimary = sanitizeHexColor(primaryColor, '#4A0E78');
  const safeAccent = sanitizeHexColor(accentColor, '#E11D48');
  const safeDark = sanitizeHexColor(darkColor, '#2E0B46');

  useEffect(() => {
    setImgError(false);
  }, [logoUrl]);

  return (
    <div className="flex items-center gap-2.5 shrink-0">
      {safeLogo && !imgError ? (
        <img
          src={safeLogo}
          alt={storeName}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-9 h-9 rounded-xl object-cover border border-[#EFE6F2]"
        />
      ) : (
        <svg
          width="36"
          height="36"
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="shrink-0"
          aria-hidden="true"
        >
          <rect width="40" height="40" rx="12" fill={safePrimary} />
          <path
            d="M11 21C11 26.5228 15.0294 31 20 31C24.9706 31 29 26.5228 29 21H11Z"
            fill="#FFFFFF"
          />
          <path
            d="M13.5 19.5C13.5 15.5 16.4 12.5 20 12.5C23.6 12.5 26.5 15.5 26.5 19.5H13.5Z"
            fill={safeAccent}
          />
          <path
            d="M17.5 11.5C18.5 9.5 21.5 9.5 22.5 11.5"
            stroke="#34D399"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="17.5" cy="16.5" r="1" fill="#FFF1F2" />
          <circle cx="20.5" cy="15.2" r="1" fill="#FFF1F2" />
          <circle cx="22.8" cy="17.2" r="1" fill="#FFF1F2" />
        </svg>
      )}
      {!compact && (
        <span
          style={{ color: safeDark }}
          className="font-display text-lg font-extrabold tracking-tight whitespace-nowrap shrink-0"
        >
          {storeName || 'Açaí da Morango'}
        </span>
      )}
    </div>
  );
};

interface SafeImageProps {
  src: string;
  alt: string;
  fallbackSrc?: string;
  className?: string;
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt,
  fallbackSrc = '',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const resolved = failed ? fallbackSrc : sanitizeImageUrl(src, fallbackSrc);

  if (!resolved) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#F4EBF9] via-[#FAF6FC] to-[#FFF1F2] text-[#7A6589] p-3 text-center ${className}`}
      >
        <ImageIcon className="w-6 h-6 text-[#9E8CAB]" />
        <span className="text-[11px] font-medium line-clamp-1">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={resolved}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!failed) setFailed(true);
      }}
      className={className}
    />
  );
};
