import React from 'react';
import { CardId, CardType, D20Tier, SkyPhase } from '../shared/contracts';

/** Obsidian-metallic icosahedron D20 die with glowing Hoyoverse tier accents */
export const D20DieSvg: React.FC<{
  roll: number;
  tier: D20Tier;
  size?: number;
  spinning?: boolean;
}> = ({ roll, tier, size = 64, spinning = false }) => {
  const fillByTier: Record<D20Tier, string> = {
    nat1: '#4a1220',
    oops: '#23293d',
    solid: '#1c2438',
    big: '#3d2c0e',
    nat20: '#5a1622',
  };
  const strokeByTier: Record<D20Tier, string> = {
    nat1: '#e63946',
    oops: '#6c7999',
    solid: '#94a7d6',
    big: '#ffb703',
    nat20: '#ff9f1c',
  };
  const textByTier: Record<D20Tier, string> = {
    nat1: '#ff6b7a',
    oops: '#c4cce0',
    solid: '#f5f2eb',
    big: '#ffd166',
    nat20: '#fff2c2',
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      className={spinning ? 'd20-spin' : 'd20-slam'}
      aria-label={`D20 roll ${roll} (${tier})`}
    >
      <polygon
        points="40,4 71,22 71,56 40,74 9,56 9,22"
        fill={fillByTier[tier]}
        stroke={strokeByTier[tier]}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <polygon
        points="40,16 60,50 20,50"
        fill="rgba(255,255,255,0.04)"
        stroke={strokeByTier[tier]}
        strokeOpacity="0.65"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <line x1="40" y1="4" x2="40" y2="16" stroke={strokeByTier[tier]} strokeOpacity="0.5" strokeWidth="1.4" />
      <line x1="71" y1="22" x2="60" y2="50" stroke={strokeByTier[tier]} strokeOpacity="0.5" strokeWidth="1.4" />
      <line x1="9" y1="22" x2="20" y2="50" stroke={strokeByTier[tier]} strokeOpacity="0.5" strokeWidth="1.4" />
      <line x1="71" y1="22" x2="40" y2="16" stroke={strokeByTier[tier]} strokeOpacity="0.4" strokeWidth="1.2" />
      <line x1="9" y1="22" x2="40" y2="16" stroke={strokeByTier[tier]} strokeOpacity="0.4" strokeWidth="1.2" />
      <line x1="40" y1="74" x2="20" y2="50" stroke={strokeByTier[tier]} strokeOpacity="0.5" strokeWidth="1.4" />
      <line x1="40" y1="74" x2="60" y2="50" stroke={strokeByTier[tier]} strokeOpacity="0.5" strokeWidth="1.4" />
      <line x1="9" y1="56" x2="20" y2="50" stroke={strokeByTier[tier]} strokeOpacity="0.4" strokeWidth="1.2" />
      <line x1="71" y1="56" x2="60" y2="50" stroke={strokeByTier[tier]} strokeOpacity="0.4" strokeWidth="1.2" />
      <text
        x="40"
        y="43"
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
      d="M10 1.8L3 4.8v5.2c0 4.3 2.9 7.5 7 8.8 4.1-1.3 7-4.5 7-8.8V4.8l-7-3z"
      fill="rgba(78, 168, 222, 0.25)"
      stroke="#4ea8de"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
);

/** Crimson shattered-shield emblem for GM's Wide Open (+50% DMG) warning */
export const ShatteredShieldIconSvg: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
    <path
      d="M10 2L3.5 4.8v5.2c0 4.1 2.6 7.2 6.5 8.6l-1.2-4.8 2.4-2.8-2.2-3.4L10 2z"
      fill="rgba(230, 57, 70, 0.35)"
      stroke="#ff5c6c"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M12.6 2.2l5.9 2.6v5.2c0 4.1-2.5 7.2-6.2 8.5l1.3-4.6-2.4-2.8 2.2-3.5-0.8-5.4z"
      fill="rgba(230, 57, 70, 0.28)"
      stroke="#ff5c6c"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);

/** Role-colored faceted diamond energy gem */
export const EnergyPipSvg: React.FC<{
  filled: boolean;
  overcharged?: boolean;
  accentColor?: string;
  size?: number;
}> = ({ filled, overcharged = false, accentColor = 'var(--accent-sun)', size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <polygon
      points="10,1.5 18.5,10 10,18.5 1.5,10"
      fill={
        !filled
          ? 'rgba(18, 21, 33, 0.9)'
          : overcharged
            ? '#ff6b6b'
            : accentColor
      }
      stroke={filled ? '#f5f2eb' : '#4a5578'}
      strokeOpacity={filled ? '0.85' : '0.75'}
      strokeWidth="1.5"
    />
    {filled && (
      <polygon
        points="10,4.8 14.8,10 10,15.2 5.2,10"
        fill="rgba(255,255,255,0.28)"
      />
    )}
  </svg>
);

/** Foreman D&D Action crimson diamond emblem */
export const ActionDiamondIconSvg: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <polygon
      points="10,1.5 18.5,10 10,18.5 1.5,10"
      fill="#e63946"
      stroke="#ffd0d4"
      strokeWidth="1.5"
    />
    <polygon points="10,5.5 14.5,10 10,14.5 5.5,10" fill="#ff9aa2" />
  </svg>
);

/** Foreman D&D Bonus Action amber spark emblem */
export const BonusActionIconSvg: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <polygon
      points="10,2 17,6 17,14 10,18 3,14 3,6"
      fill="rgba(255, 183, 3, 0.25)"
      stroke="#ffb703"
      strokeWidth="1.6"
    />
    <path d="M10 5.5v9M5.5 10h9" stroke="#ffd166" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

/** Foreman D&D Reaction hexagonal icon */
export const ReactionHexIconSvg: React.FC<{ armed: boolean; size?: number }> = ({
  armed,
  size = 16,
}) => (
  <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
    <polygon
      points="11,1.5 19.5,6.2 19.5,15.8 11,20.5 2.5,15.8 2.5,6.2"
      fill={armed ? 'rgba(249, 87, 56, 0.3)' : 'rgba(58, 67, 94, 0.25)'}
      stroke={armed ? '#f95738' : '#5a678c'}
      strokeWidth="1.8"
    />
    <path
      d="M12.2 5.5L7.5 11.5h3.5l-1.2 5 4.7-6h-3.5l1.2-5z"
      fill={armed ? '#ffb703' : '#6f7c9e'}
    />
  </svg>
);

/** Molten-gold lock/zenith seal for CRUEL SUN Peak-only Retain card */
export const PeakSealIconSvg: React.FC<{ unlocked: boolean; size?: number }> = ({
  unlocked,
  size = 15,
}) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    {unlocked ? (
      <g>
        <circle cx="10" cy="10" r="4.6" fill="#ffb703" stroke="#fff3c4" strokeWidth="1.3" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
          const rad = (deg * Math.PI) / 180;
          return (
            <line
              key={deg}
              x1={10 + Math.cos(rad) * 6.4}
              y1={10 + Math.sin(rad) * 6.4}
              x2={10 + Math.cos(rad) * 8.8}
              y2={10 + Math.sin(rad) * 8.8}
              stroke="#ffd166"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          );
        })}
      </g>
    ) : (
      <g>
        <rect
          x="4.2"
          y="8.8"
          width="11.6"
          height="8.4"
          rx="2"
          fill="rgba(255, 183, 3, 0.2)"
          stroke="#ffb703"
          strokeWidth="1.5"
        />
        <path
          d="M6.8 8.8V6.6a3.2 3.2 0 0 1 6.4 0v2.2"
          fill="none"
          stroke="#ffb703"
          strokeWidth="1.5"
        />
        <circle cx="10" cy="12.8" r="1.2" fill="#ffd166" />
      </g>
    )}
  </svg>
);

/** Half-Crescent Sky Forecast SVG: semicircular live gradient arc + sun/moon orb */
export const HalfCrescentSkyArc: React.FC<{ phase: SkyPhase }> = ({ phase }) => {
  // Orb angle along semicircle (left 160deg = Dawn, top 90deg = Peak, right 25deg = Dusk, far-right/night 12deg)
  const orbCoords: Record<SkyPhase, { cx: number; cy: number; isMoon: boolean; color: string; glow: string }> = {
    dawn: { cx: 30, cy: 31, isMoon: false, color: '#ff9b71', glow: 'rgba(244, 140, 114, 0.85)' },
    peak: { cx: 90, cy: 13, isMoon: false, color: '#ffd166', glow: 'rgba(255, 183, 3, 0.95)' },
    dusk: { cx: 148, cy: 29, isMoon: false, color: '#e06d88', glow: 'rgba(200, 90, 110, 0.85)' },
    night: { cx: 162, cy: 43, isMoon: true, color: '#a8c2ff', glow: 'rgba(86, 130, 235, 0.9)' },
  };
  const orb = orbCoords[phase];

  return (
    <svg
      width="180"
      height="54"
      viewBox="0 0 180 54"
      className={`sky-arc-svg phase-${phase}`}
      aria-label={`Sky phase: ${phase}`}
    >
      <defs>
        <linearGradient id="skyArcGrad" x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#f48c72" />
          <stop offset="46%" stopColor="#ffb703" />
          <stop offset="76%" stopColor="#c85a6e" />
          <stop offset="100%" stopColor="#3c52a8" />
        </linearGradient>
        <linearGradient id="skyDomeFill" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop
            offset="0%"
            stopColor={
              phase === 'peak'
                ? 'rgba(255, 183, 3, 0.28)'
                : phase === 'dawn'
                  ? 'rgba(244, 140, 114, 0.24)'
                  : phase === 'dusk'
                    ? 'rgba(200, 90, 110, 0.25)'
                    : 'rgba(74, 99, 184, 0.3)'
            }
          />
          <stop offset="100%" stopColor="rgba(18, 21, 33, 0.05)" />
        </linearGradient>
      </defs>

      {/* Subtle dome glass fill */}
      <path d="M 14 50 A 76 40 0 0 1 166 50 Z" fill="url(#skyDomeFill)" />
      {/* Horizon line */}
      <line x1="10" y1="50" x2="170" y2="50" stroke="#3a435e" strokeWidth="1" />
      {/* Semicircular live gradient arc */}
      <path
        d="M 14 50 A 76 40 0 0 1 166 50"
        fill="none"
        stroke="url(#skyArcGrad)"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      {/* Phase tick marks */}
      <circle cx="30" cy="31" r="2" fill="#f48c72" opacity="0.65" />
      <circle cx="90" cy="13" r="2.4" fill="#ffb703" opacity="0.85" />
      <circle cx="148" cy="29" r="2" fill="#c85a6e" opacity="0.65" />
      <circle cx="162" cy="43" r="2" fill="#6b85e0" opacity="0.65" />

      {/* Active Sun / Moon Orb */}
      <circle cx={orb.cx} cy={orb.cy} r="10.5" fill={orb.glow} opacity="0.28" />
      {orb.isMoon ? (
        <g>
          <circle cx={orb.cx} cy={orb.cy} r="6.2" fill={orb.color} stroke="#f5f2eb" strokeWidth="1.1" />
          <circle cx={orb.cx + 2.6} cy={orb.cy - 1.5} r="5" fill="#121521" />
        </g>
      ) : (
        <circle
          cx={orb.cx}
          cy={orb.cy}
          r={phase === 'peak' ? '7.2' : '6'}
          fill={orb.color}
          stroke="#fff6d6"
          strokeWidth="1.5"
        />
      )}
    </svg>
  );
};

/** Sleek dark-glass vector emblem medallion for Hoyoverse card frames */
export const CardArtMedallion: React.FC<{
  cardId: CardId;
  type: CardType;
  accentColor?: string;
}> = ({ cardId, type, accentColor = '#ffb703' }) => {
  const bgByType: Record<CardType, string> = {
    attack: 'rgba(249, 87, 56, 0.14)',
    skill: 'rgba(46, 204, 113, 0.12)',
    reaction: 'rgba(78, 168, 222, 0.16)',
    ultimate: 'rgba(255, 183, 3, 0.18)',
    flaw: 'rgba(193, 18, 31, 0.22)',
  };

  const renderGlyph = () => {
    if (cardId.includes('cruel_sun') || cardId.includes('solar') || cardId.includes('photo')) {
      return (
        <g>
          <circle cx="48" cy="22" r="9.5" fill="#ffb703" stroke="#fff3c4" strokeWidth="1.6" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            return (
              <line
                key={deg}
                x1={48 + Math.cos(rad) * 12.5}
                y1={22 + Math.sin(rad) * 12.5}
                x2={48 + Math.cos(rad) * 18}
                y2={22 + Math.sin(rad) * 18}
                stroke="#ffb703"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            );
          })}
        </g>
      );
    }

    if (cardId.includes('intercept') || cardId.includes('rind_guard') || cardId.includes('stride')) {
      return (
        <g>
          <path
            d="M25 11 C25 31, 42 39, 71 31 L65 11 Z"
            fill="rgba(46, 204, 113, 0.35)"
            stroke="#2ecc71"
            strokeWidth="2"
          />
          <path
            d="M31 13 C32 27, 45 33, 66 27 L61 13 Z"
            fill="rgba(230, 57, 70, 0.65)"
            stroke="#ff8a95"
            strokeWidth="1.2"
          />
          <circle cx="44" cy="20" r="1.5" fill="#121521" />
          <circle cx="51" cy="22" r="1.5" fill="#121521" />
          <circle cx="57" cy="18" r="1.5" fill="#121521" />
        </g>
      );
    }

    if (cardId.includes('shades')) {
      return (
        <g>
          <polygon points="18,14 44,14 40,29 22,27" fill="#121521" stroke="#e9c46a" strokeWidth="1.6" />
          <polygon points="52,14 78,14 74,27 56,29" fill="#121521" stroke="#e9c46a" strokeWidth="1.6" />
          <line x1="44" y1="17" x2="52" y2="17" stroke="#e9c46a" strokeWidth="2.2" />
          <line x1="24" y1="18" x2="31" y2="25" stroke="#9b2358" strokeWidth="2" />
          <line x1="58" y1="18" x2="65" y2="25" stroke="#9b2358" strokeWidth="2" />
        </g>
      );
    }

    if (
      cardId.includes('shakedown') ||
      cardId.includes('management') ||
      cardId.includes('mark') ||
      cardId.includes('jump')
    ) {
      return (
        <g>
          <circle cx="58" cy="22" r="11" fill="none" stroke="#e9c46a" strokeWidth="1.8" />
          <line x1="58" y1="8" x2="58" y2="36" stroke="#9b2358" strokeWidth="1.6" />
          <line x1="44" y1="22" x2="72" y2="22" stroke="#9b2358" strokeWidth="1.6" />
          <path d="M21 35 L61 11 L67 16" fill="none" stroke="#f5f2eb" strokeWidth="3" strokeLinecap="round" />
          <circle cx="62" cy="12" r="3.4" fill="#e9c46a" />
        </g>
      );
    }

    if (
      cardId.includes('strum') ||
      cardId.includes('lullaby') ||
      cardId.includes('crash') ||
      cardId.includes('manic') ||
      cardId.includes('overdrive')
    ) {
      return (
        <g>
          <polygon
            points="18,34 63,9 68,16 22,38"
            fill="rgba(142, 124, 195, 0.35)"
            stroke="#56cfe1"
            strokeWidth="1.8"
          />
          <path d="M71 9 Q79 21 71 33" fill="none" stroke="#56cfe1" strokeWidth="2.2" />
          <path d="M76 5 Q86 21 76 37" fill="none" stroke="#8e7cc3" strokeWidth="1.8" />
        </g>
      );
    }

    if (cardId.includes('velvet_bouncer')) {
      return (
        <g>
          <path
            d="M48 8 L64 14 V24 C64 31 56 36 48 39 C40 36 32 31 32 24 V14 Z"
            fill="rgba(155, 35, 88, 0.42)"
            stroke="#e9c46a"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M40 22 H56 M48 16 V30" stroke="#ffd166" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );
    }

    if (cardId.includes('call_girl')) {
      return (
        <g>
          <path
            d="M28 32 L54 11 L58 15 L34 35 Z"
            fill="rgba(86, 207, 225, 0.35)"
            stroke="#56cfe1"
            strokeWidth="1.8"
          />
          <path
            d="M68 32 L42 11 L38 15 L62 35 Z"
            fill="rgba(155, 35, 88, 0.4)"
            stroke="#e9c46a"
            strokeWidth="1.8"
          />
          <circle cx="48" cy="23" r="3" fill="#ffd166" />
        </g>
      );
    }

    if (type === 'flaw') {
      return (
        <g>
          <polygon points="48,5 70,37 26,37" fill="rgba(193, 18, 31, 0.55)" stroke="#ff6b7a" strokeWidth="1.8" />
          <line x1="48" y1="14" x2="48" y2="26" stroke="#f5f2eb" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="48" cy="31" r="1.8" fill="#f5f2eb" />
        </g>
      );
    }

    if (type === 'skill') {
      return (
        <polygon
          points="48,6 54,17 67,17 56.5,24.5 60,36 48,29 36,36 39.5,24.5 29,17 42,17"
          fill={accentColor}
          fillOpacity="0.28"
          stroke={accentColor}
          strokeWidth="1.8"
        />
      );
    }

    return (
      <g>
        <polygon
          points="23,34 63,8 71,10 66,17 27,38"
          fill={accentColor}
          fillOpacity="0.35"
          stroke={accentColor}
          strokeWidth="1.8"
        />
        <line x1="25" y1="28" x2="34" y2="38" stroke="#f5f2eb" strokeWidth="2.4" strokeLinecap="round" />
      </g>
    );
  };

  return (
    <svg
      width="100%"
      height="34"
      viewBox="0 0 96 42"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className="card-art-svg"
    >
      <rect
        x="1"
        y="1"
        width="94"
        height="40"
        rx="5"
        fill={bgByType[type]}
        stroke="rgba(245, 242, 235, 0.14)"
        strokeWidth="1"
      />
      <line x1="10" y1="41" x2="26" y2="1" stroke="rgba(255,255,255,0.06)" strokeWidth="2" />
      <line x1="18" y1="41" x2="34" y2="1" stroke="rgba(255,255,255,0.04)" strokeWidth="1.5" />
      {renderGlyph()}
    </svg>
  );
};

/** Compact vector emblem for companion summons beside/in front of their summoner */
export const SummonIconSvg: React.FC<{
  summonDefId?: string;
  size?: number;
}> = ({ summonDefId, size = 18 }) => {
  if (summonDefId === 'summon.call_girl') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 2.5 L19 7 L17 17 L12 21.5 L7 17 L5 7 Z"
          fill="rgba(86, 207, 225, 0.22)"
          stroke="#56cfe1"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path d="M7.5 16.5 L16 7.5" stroke="#e9c46a" strokeWidth="1.9" strokeLinecap="round" />
        <path d="M16.5 16.5 L8 7.5" stroke="#56cfe1" strokeWidth="1.9" strokeLinecap="round" />
        <circle cx="12" cy="12" r="2" fill="#ffd166" />
      </svg>
    );
  }

  // Default: Velvet Bouncer heavy shield/counter emblem
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2.2 L20 5.5 V12 C20 16.7 16.4 20.1 12 21.8 C7.6 20.1 4 16.7 4 12 V5.5 Z"
        fill="rgba(155, 35, 88, 0.42)"
        stroke="#e9c46a"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 11.5 H15.5 M12 8 V15.5"
        stroke="#ffd166"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
};
