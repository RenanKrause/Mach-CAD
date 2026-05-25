import React from 'react';

const PALETTES = {
  dark: {
    bg: '#0a0e13',
    surface: '#11161e',
    border: '#1c2330',
    borderStrong: '#2a3441',
    muted: '#6b7280',
    text: '#e5e7eb',
    textStrong: '#f9fafb',
    accent: '#37B5A0',
  },
  light: {
    bg: '#f4f0e8',
    surface: '#fbf8f1',
    border: '#d8d1c0',
    borderStrong: '#d8d1c0',
    muted: '#8a8270',
    text: '#2a2620',
    textStrong: '#100e0a',
    accent: '#1f6b5e',
  },
};

const fontSans = "'Inter', sans-serif";
const fontMono = "'IBM Plex Mono', monospace";

function getPalette(mode, palette) {
  return { ...PALETTES[mode || 'dark'], ...(palette || {}) };
}

const labelStyle = (colors) => ({
  color: colors.muted,
  fontFamily: fontMono,
  fontSize: 10,
  fontWeight: 600,
  letterSpacing: '0.18em',
  lineHeight: '12px',
  marginBottom: 4,
  textTransform: 'uppercase',
});

const monoValueStyle = (colors, accent) => ({
  color: accent ? colors.accent : colors.text,
  fontFamily: fontMono,
  fontSize: 14,
  fontWeight: 600,
  letterSpacing: '0.04em',
  lineHeight: '18px',
  whiteSpace: 'nowrap',
});

export function CornerMarks({
  color,
  size = 7,
  offset = 6,
  style,
}) {
  const markColor = color || 'var(--borderStrong, #2a3441)';
  const base = {
    borderColor: markColor,
    borderStyle: 'solid',
    height: size,
    pointerEvents: 'none',
    position: 'absolute',
    width: size,
    ...style,
  };

  return (
    <>
      <span style={{ ...base, borderWidth: '1px 0 0 1px', left: offset, top: offset }} />
      <span style={{ ...base, borderWidth: '1px 1px 0 0', right: offset, top: offset }} />
      <span style={{ ...base, borderWidth: '0 0 1px 1px', bottom: offset, left: offset }} />
      <span style={{ ...base, borderWidth: '0 1px 1px 0', bottom: offset, right: offset }} />
    </>
  );
}

export function BlueprintFrame({
  children,
  mode = 'dark',
  palette,
  withCornerMarks = true,
  style,
  contentStyle,
}) {
  const colors = getPalette(mode, palette);

  return (
    <section
      style={{
        backgroundColor: colors.bg,
        backgroundImage: [
          `linear-gradient(${colors.border} 1px, transparent 1px)`,
          `linear-gradient(90deg, ${colors.border} 1px, transparent 1px)`,
        ].join(', '),
        backgroundSize: '24px 24px',
        border: `1px solid ${colors.border}`,
        borderRadius: 3,
        color: colors.text,
        minHeight: 320,
        overflow: 'hidden',
        position: 'relative',
        ...style,
      }}
    >
      {withCornerMarks && <CornerMarks color={colors.borderStrong} />}
      <div style={{ height: '100%', position: 'relative', ...contentStyle }}>
        {children}
      </div>
    </section>
  );
}

export function IndustrialHeader({
  label,
  title,
  stats = [],
  cta,
  mode = 'dark',
  palette,
  style,
}) {
  const colors = getPalette(mode, palette);
  const segment = {
    alignItems: 'flex-start',
    borderLeft: `1px solid ${colors.border}`,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    justifyContent: 'center',
    minWidth: 118,
    padding: '0 16px',
  };

  return (
    <header
      style={{
        background: colors.surface,
        border: `1px solid ${colors.border}`,
        borderRadius: 3,
        color: colors.text,
        display: 'flex',
        fontFamily: fontSans,
        height: 56,
        minHeight: 56,
        overflow: 'hidden',
        width: '100%',
        ...style,
      }}
    >
      <div style={{ ...segment, borderLeft: 0, minWidth: 180 }}>
        <div style={labelStyle(colors)}>{label}</div>
        <div
          style={{
            color: colors.textStrong,
            fontFamily: fontSans,
            fontSize: 20,
            fontWeight: 700,
            letterSpacing: 0,
            lineHeight: '22px',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </div>
      </div>

      {stats.map((stat) => (
        <div key={`${stat.label}-${stat.value}`} style={segment}>
          <div style={labelStyle(colors)}>{stat.label}</div>
          <div style={monoValueStyle(colors, stat.accent)}>{stat.value}</div>
        </div>
      ))}

      {cta && (
        <div
          style={{
            ...segment,
            alignItems: 'stretch',
            marginLeft: 'auto',
            minWidth: 132,
            padding: 0,
          }}
        >
          <button
            onClick={cta.onClick}
            type="button"
            style={{
              background: 'transparent',
              border: 0,
              color: colors.accent,
              cursor: 'pointer',
              fontFamily: fontMono,
              fontSize: 11,
              fontWeight: 700,
              height: '100%',
              letterSpacing: '0.14em',
              padding: '0 18px',
              textAlign: 'left',
              textTransform: 'uppercase',
            }}
          >
            <span style={labelStyle(colors)}>{cta.label}</span>
            <span style={{ color: colors.accent, display: 'block' }}>
              {cta.value || 'EXECUTE'}
            </span>
          </button>
        </div>
      )}
    </header>
  );
}

export const industrialFontsHead = `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
`;
