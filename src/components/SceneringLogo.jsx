import React from 'react';

/**
 * Brand mark for Scenering Book Publisher:
 * A crisp open book with a sculpted classical serif "S" centered across its pages.
 */
export default function SceneringLogo({ size = 36, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Scenering Book Publisher open book logo with S"
      className={className}
    >
      <defs>
        <linearGradient id="sbp-badge-bg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FCE38A" />
          <stop offset="55%" stopColor="#E5B84B" />
          <stop offset="100%" stopColor="#B8860B" />
        </linearGradient>
        <linearGradient id="sbp-page-left" x1="10" y1="18" x2="32" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFDF5" />
          <stop offset="100%" stopColor="#EFE3C3" />
        </linearGradient>
        <linearGradient id="sbp-page-right" x1="54" y1="18" x2="32" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF9E6" />
          <stop offset="100%" stopColor="#E6D4A7" />
        </linearGradient>
      </defs>

      {/* Outer gold emblem badge */}
      <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#sbp-badge-bg)" stroke="#FFF5C8" strokeWidth="1.5" />

      {/* Book cover base shadow */}
      <path
        d="M8.5 21.5C14.5 18.8 24.5 19.3 32 23.8C39.5 19.3 49.5 18.8 55.5 21.5V48.5C48.8 45.8 39.2 46.2 32 50.5C24.8 46.2 15.2 45.8 8.5 48.5V21.5Z"
        fill="#0D234C"
        stroke="#061128"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Left open page */}
      <path
        d="M11.5 19.5C17.4 16.8 25.8 17.5 32 22V46.5C25.8 42.3 17.4 41.6 11.5 44.3V19.5Z"
        fill="url(#sbp-page-left)"
        stroke="#0D234C"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />

      {/* Right open page */}
      <path
        d="M52.5 19.5C46.6 16.8 38.2 17.5 32 22V46.5C38.2 42.3 46.6 41.6 52.5 44.3V19.5Z"
        fill="url(#sbp-page-right)"
        stroke="#0D234C"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />

      {/* Subtle spine crease */}
      <path d="M32 22V46.5" stroke="#9B751C" strokeWidth="1" strokeOpacity="0.65" />

      {/* Subtle page edge lines */}
      <path d="M15.5 25.5C19.5 24.3 23.2 24.4 26.5 25.4" stroke="#C5A967" strokeWidth="0.9" strokeLinecap="round" strokeOpacity="0.55" />
      <path d="M15.5 39C19.5 37.8 23.2 37.9 26.5 38.9" stroke="#C5A967" strokeWidth="0.9" strokeLinecap="round" strokeOpacity="0.55" />
      <path d="M48.5 25.5C44.5 24.3 40.8 24.4 37.5 25.4" stroke="#C5A967" strokeWidth="0.9" strokeLinecap="round" strokeOpacity="0.55" />
      <path d="M48.5 39C44.5 37.8 40.8 37.9 37.5 38.9" stroke="#C5A967" strokeWidth="0.9" strokeLinecap="round" strokeOpacity="0.55" />

      {/* Crisp sculpted serif "S" centered in the open book */}
      <text
        x="32"
        y="40.5"
        textAnchor="middle"
        fontFamily='Georgia, "Playfair Display", "Times New Roman", serif'
        fontSize="24"
        fontWeight="700"
        fill="#0A1E42"
        stroke="#FFFDF5"
        strokeWidth="2.4"
        paintOrder="stroke fill"
      >
        S
      </text>
    </svg>
  );
}
