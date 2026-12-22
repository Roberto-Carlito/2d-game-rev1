import React from 'react';
import { CardId, CardType, D20Tier } from '../shared/contracts';

/** Flat-ink vector icosahedron D20 die (zero gradients, crisp #140e0b comic ink lines) */
export const D20DieSvg: React.FC<{
  roll: number;
  tier: D20Tier;
  size?: number;
  spinning?: boolean;
}> = ({ roll, tier, size = 68, spinning = false }) => {
  const fillByTier: Record<D20Tier, string> = {
    nat1: 'var(--accent-flaw)',
    oops: 'var(--surface-card-dim)',
    solid: 'var(--surface-card)',
    big: 'var(--accent-sun)',
    nat20: 'var(--accent-stamp)',
  };
  const textByTier: Record<D20Tier, string> = {
    nat1: 'var(--text-on-dark)',
    oops: 'var(--text-on-card)',
    solid: 'var(--text-on-card)',
    big: 'var(--ink)',
    nat20: 'var(--text-on-dark)',
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      className={spinning ? 'd20-spin' : 'd20-slam'}
      aria-label={`D20 roll ${roll} (${tier})`}
    >
      {/* Hard comic shadow polygon */}
      <polygon
        points="44,8 75,26 75,60 44,78 13,60 13,26"
        fill="var(--ink)"
      />
      {/* Main icosahedron body */}
      <polygon
        points="40,4 71,22 71,56 40,74 9,56 9,22"
        fill={fillByTier[tier]}
        stroke="var(--ink)"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      {/* Internal facet ink lines */}
      <polygon
        points="40,16 60,50 20,50"
        fill="none"
        stroke="var(--ink)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <line x1="40" y1="4" x2="40" y2="16" stroke="var(--ink)" strokeWidth="2" />
      <line x1="71" y1="22" x2="60" y2="50" stroke="var(--ink)" strokeWidth="2" />
      <line x1="9" y1="22" x2="20" y2="50" stroke="var(--ink)" strokeWidth="2" />
      <line x1="71" y1="22" x2="40" y2="16" stroke="var(--ink)" strokeWidth="2" />
      <line x1="9" y1="22" x2="40" y2="16" stroke="var(--ink)" strokeWidth="2" />
      <line x1="40" y1="74" x2="20" y2="50" stroke="var(--ink)" strokeWidth="2" />
      <line x1="40" y1="74" x2="60" y2="50" stroke="var(--ink)" strokeWidth="2" />
      <line x1="9" y1="56" x2="20" y2="50" stroke="var(--ink)" strokeWidth="2" />
      <line x1="71" y1="56" x2="60" y2="50" stroke="var(--ink)" strokeWidth="2" />
      {/* Rolled integer */}
      <text
        x="40"
        y="44"
        textAnchor="middle"
        dominantBaseline="central"
        fill={textByTier[tier]}
        fontFamily="var(--font-display)"
        fontWeight="700"
        fontSize={roll >= 10 ? '21' : '23'}
      >
        {roll}
      </text>
    </svg>
  );
};

export const ShieldIconSvg: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <path
      d="M10 2L3 5v5c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V5l-7-3z"
      fill="var(--accent-block)"
      stroke="var(--ink)"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />
  </svg>
);

export const EnergyPipSvg: React.FC<{ filled: boolean; overcharged?: boolean; size?: number }> = ({
  filled,
  overcharged = false,
  size = 15,
}) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <polygon
      points="10,1 19,10 10,19 1,10"
      fill={
        !filled
          ? 'var(--bg-desk)'
          : overcharged
            ? 'var(--accent-stamp)'
            : 'var(--accent-sun)'
      }
      stroke="var(--ink)"
      strokeWidth="2.2"
    />
  </svg>
);

/** Bespoke flat-ink block-print card art medallion for each card/type (zero gradients, zero emojis) */
export const CardArtMedallion: React.FC<{ cardId: CardId; type: CardType }> = ({ cardId, type }) => {
  const bgByType: Record<CardType, string> = {
    attack: '#e3cfa6',
    skill: '#d9d3be',
    reaction: '#c6d6df',
    ultimate: '#f3cf85',
    flaw: '#d8b4b8',
  };

  const renderGlyph = () => {
    if (cardId.includes('cruel_sun') || cardId.includes('solar') || cardId.includes('photo')) {
      // Blazing block-print comic sun + blade
      return (
        <g>
          <circle cx="48" cy="24" r="11" fill="var(--accent-sun)" stroke="var(--ink)" strokeWidth="2.5" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            const x1 = 48 + Math.cos(rad) * 14;
            const y1 = 24 + Math.sin(rad) * 14;
            const x2 = 48 + Math.cos(rad) * 20;
            const y2 = 24 + Math.sin(rad) * 20;
            return (
              <line
                key={deg}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="var(--ink)"
                strokeWidth="2.6"
                strokeLinecap="square"
              />
            );
          })}
        </g>
      );
    }

    if (cardId.includes('intercept') || cardId.includes('rind_guard') || cardId.includes('stride')) {
      // Watermelon slice tower shield
      return (
        <g>
          <path
            d="M24 12 C24 34, 42 42, 72 34 L66 12 Z"
            fill="var(--accent-heal)"
            stroke="var(--ink)"
            strokeWidth="2.6"
          />
          <path
            d="M29 14 C30 30, 44 36, 67 30 L62 14 Z"
            fill="var(--accent-stamp)"
            stroke="var(--ink)"
            strokeWidth="2"
          />
          <circle cx="43" cy="21" r="1.8" fill="var(--ink)" />
          <circle cx="51" cy="23" r="1.8" fill="var(--ink)" />
          <circle cx="57" cy="19" r="1.8" fill="var(--ink)" />
        </g>
      );
    }

    if (cardId.includes('shades')) {
      // Designer angular sunglasses
      return (
        <g>
          <polygon points="18,16 44,16 40,32 22,30" fill="var(--ink)" />
          <polygon points="52,16 78,16 74,30 56,32" fill="var(--ink)" />
          <line x1="44" y1="19" x2="52" y2="19" stroke="var(--ink)" strokeWidth="3" />
          <line x1="23" y1="20" x2="31" y2="27" stroke="var(--surface-card)" strokeWidth="2" />
          <line x1="57" y1="20" x2="65" y2="27" stroke="var(--surface-card)" strokeWidth="2" />
        </g>
      );
    }

    if (cardId.includes('shakedown') || cardId.includes('management') || cardId.includes('mark') || cardId.includes('jump')) {
      // Gilded syndicate contract cane + target reticle
      return (
        <g>
          <circle cx="58" cy="24" r="12" fill="none" stroke="var(--accent-stamp)" strokeWidth="2.5" />
          <line x1="58" y1="9" x2="58" y2="39" stroke="var(--accent-stamp)" strokeWidth="2" />
          <line x1="43" y1="24" x2="73" y2="24" stroke="var(--accent-stamp)" strokeWidth="2" />
          <path
            d="M20 38 L62 12 L68 18"
            fill="none"
            stroke="var(--ink)"
            strokeWidth="4"
            strokeLinecap="square"
          />
          <circle cx="63" cy="13" r="4" fill="var(--accent-sun)" stroke="var(--ink)" strokeWidth="2" />
        </g>
      );
    }

    if (cardId.includes('strum') || cardId.includes('lullaby') || cardId.includes('crash') || cardId.includes('manic') || cardId.includes('overdrive')) {
      // Taped aluminum bat + sonic shockwave arcs
      return (
        <g>
          <polygon
            points="18,36 64,10 69,17 22,40"
            fill="var(--surface-card)"
            stroke="var(--ink)"
            strokeWidth="2.6"
          />
          <line x1="45" y1="20" x2="52" y2="26" stroke="var(--ink)" strokeWidth="2" />
          <line x1="51" y1="17" x2="58" y2="23" stroke="var(--ink)" strokeWidth="2" />
          <path d="M72 10 Q80 22 72 34" fill="none" stroke="var(--accent-stamp)" strokeWidth="2.6" />
          <path d="M77 6 Q87 22 77 38" fill="none" stroke="var(--ink)" strokeWidth="2.2" />
        </g>
      );
    }

    if (type === 'flaw') {
      // Cracked hazard chains / fracture stamp
      return (
        <g>
          <polygon
            points="48,6 72,40 24,40"
            fill="var(--accent-flaw)"
            stroke="var(--ink)"
            strokeWidth="2.6"
          />
          <line x1="48" y1="16" x2="48" y2="29" stroke="var(--surface-card)" strokeWidth="3.2" />
          <rect x="46.4" y="32" width="3.2" height="3.2" fill="var(--surface-card)" />
        </g>
      );
    }

    if (type === 'skill') {
      // Comic impact bell / spark
      return (
        <g>
          <polygon
            points="48,7 55,19 70,19 58,27 62,40 48,32 34,40 38,27 26,19 41,19"
            fill="var(--accent-heal)"
            stroke="var(--ink)"
            strokeWidth="2.4"
          />
        </g>
      );
    }

    // Default bold sword cleave
    return (
      <g>
        <polygon
          points="22,37 64,9 72,11 67,18 26,41"
          fill="var(--accent-sun)"
          stroke="var(--ink)"
          strokeWidth="2.5"
        />
        <line x1="25" y1="30" x2="34" y2="41" stroke="var(--ink)" strokeWidth="3.2" />
      </g>
    );
  };

  return (
    <svg width="100%" height="34" viewBox="0 0 96 46" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect
        x="1.5"
        y="1.5"
        width="93"
        height="43"
        rx="2"
        fill={bgByType[type]}
        stroke="var(--ink)"
        strokeWidth="2"
      />
      {/* Subtle diagonal comic hatch lines */}
      <line x1="8" y1="44" x2="24" y2="2" stroke="var(--ink)" strokeOpacity="0.12" strokeWidth="2" />
      <line x1="16" y1="44" x2="32" y2="2" stroke="var(--ink)" strokeOpacity="0.12" strokeWidth="2" />
      {renderGlyph()}
    </svg>
  );
};
