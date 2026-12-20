import type { MarketingEditPlan, StyledCaption } from '../../shared/types';

function hexToAssColor(hex: string, alphaHex = '00'): string {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, 'F').slice(0, 6);
  const r = full.slice(0, 2).toUpperCase();
  const g = full.slice(2, 4).toUpperCase();
  const b = full.slice(4, 6).toUpperCase();
  // ASS uses &HAABBGGRR
  return `&H${alphaHex}${b}${g}${r}`;
}

function formatAssTime(sec: number): string {
  const safe = Math.max(0, sec);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = Math.floor(safe % 60);
  const centis = Math.floor((safe - Math.floor(safe)) * 100);
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = Math.floor(safe % 60);
  const millis = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

function normalizeWord(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ]/g, '');
}

function wrapTextForAss(text: string, maxCharsPerLine: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if ((current + ' ' + w).length <= maxCharsPerLine) {
      current += ' ' + w;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function styleCaptionLineWithHighlights(
  caption: StyledCaption,
  primaryAss: string,
  highlightAss: string,
  uppercase: boolean,
  maxCharsPerLine: number
): string {
  const highlightSet = new Set(
    (caption.highlightWords || []).map((w) => normalizeWord(w)).filter(Boolean)
  );
  const raw = uppercase ? caption.text.toUpperCase() : caption.text;
  const wrappedLines = wrapTextForAss(raw, maxCharsPerLine);

  return wrappedLines
    .map((line) =>
      line
        .split(/\s+/)
        .map((word) => {
          const escaped = escapeAssText(word);
          const norm = normalizeWord(word);
          if (norm && highlightSet.has(norm)) {
            return `{\\c${highlightAss}\\fscx108\\fscy108}${escaped}{\\c${primaryAss}\\fscx100\\fscy100}`;
          }
          return escaped;
        })
        .join(' ')
    )
    .join('\\N');
}

export function getResolutionForAspect(aspect: MarketingEditPlan['aspectRatio']): {
  width: number;
  height: number;
} {
  if (aspect === '16:9') return { width: 1920, height: 1080 };
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  return { width: 1080, height: 1920 };
}

/**
 * Generates an ASS subtitle + marketing overlay script containing:
 * - Animated Hook top banner (first N seconds)
 * - Stylized dynamic marketing subtitles with keyword color highlighting and pop-in motion
 * - Animated CTA closing banner (final N seconds)
 */
export function generateMarketingAssScript(
  plan: MarketingEditPlan,
  mappedCaptions: StyledCaption[],
  totalOutputDuration: number
): string {
  const { width, height } = getResolutionForAspect(plan.aspectRatio);
  const primaryAss = hexToAssColor(plan.subtitlePrimaryColor || '#FFFFFF');
  const highlightAss = hexToAssColor(plan.subtitleHighlightColor || '#FACC15');
  const accentAss = hexToAssColor(plan.progressBarColor || '#6366F1');

  const isBoxStyle = plan.subtitleStyle === 'bold-box';
  const isHormozi = plan.subtitleStyle === 'hormozi';
  const isUppercase = isHormozi || plan.subtitleStyle === 'neon-cyan' || isBoxStyle;

  const fontName = process.platform === 'win32' ? 'Arial' : 'DejaVu Sans';
  const fontSize = Math.max(30, Math.min(96, plan.subtitleFontSize || 62));
  const outlineWidth = isHormozi ? 7 : isBoxStyle ? 10 : 4;
  const shadowDepth = isHormozi ? 4 : 2;
  const borderStyle = isBoxStyle ? 3 : 1;
  const backColor = isBoxStyle ? '&H300A0C14' : '&H64000000';

  // Position Y in pixels from top
  const subPosY = Math.round((Math.max(15, Math.min(92, plan.subtitlePositionY || 74)) / 100) * height);
  const hookPosY = Math.round(height * (plan.aspectRatio === '9:16' ? 0.16 : 0.14));
  const ctaPosY = Math.round(height * (plan.aspectRatio === '9:16' ? 0.87 : 0.86));

  const maxCharsPerLine = plan.aspectRatio === '16:9' ? 34 : 20;
  const hookFontSize = Math.round(plan.aspectRatio === '16:9' ? 58 : 54);
  const ctaFontSize = Math.round(plan.aspectRatio === '16:9' ? 46 : 44);

  const header = `[Script Info]
Title: NovaAI Studio Marketing Overlay
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Subtitle,${fontName},${fontSize},${primaryAss},${highlightAss},&H00000000,${backColor},-1,0,0,0,100,100,0,0,${borderStyle},${outlineWidth},${shadowDepth},5,64,64,60,1
Style: HookBanner,${fontName},${hookFontSize},&H00FFFFFF,&H00FFFFFF,${accentAss},&H280B0D17,-1,0,0,0,100,100,1,0,3,14,3,5,72,72,40,1
Style: CtaCard,${fontName},${ctaFontSize},&H00111318,&H00111318,${highlightAss},${highlightAss},-1,0,0,0,100,100,1,0,3,16,3,5,72,72,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const events: string[] = [];

  // 1. Hook Top Banner (first N seconds)
  if (plan.hookText && plan.hookText.trim()) {
    const hookDur = Math.min(totalOutputDuration, Math.max(1.5, plan.hookDurationSec || 3.5));
    const hookWrapped = wrapTextForAss(plan.hookText.trim().toUpperCase(), plan.aspectRatio === '16:9' ? 36 : 22)
      .map(escapeAssText)
      .join('\\N');
    const anim = `{\\pos(${Math.round(width / 2)},${hookPosY})\\fad(180,260)\\fscx85\\fscy85\\t(0,220,\\fscx103\\fscy103)\\t(220,340,\\fscx100\\fscy100)}`;
    events.push(
      `Dialogue: 2,${formatAssTime(0.08)},${formatAssTime(hookDur)},HookBanner,,0,0,0,,${anim}${hookWrapped}`
    );
  }

  // 2. Dynamic Marketing Subtitles with pop-in and keyword color highlights
  for (const cap of mappedCaptions) {
    if (!cap.text || !cap.text.trim()) continue;
    if (cap.end <= cap.start) continue;
    const body = styleCaptionLineWithHighlights(
      cap,
      primaryAss,
      highlightAss,
      isUppercase,
      maxCharsPerLine
    );
    const popTag = isHormozi
      ? `{\\pos(${Math.round(width / 2)},${subPosY})\\fscx88\\fscy88\\t(0,110,\\fscx104\\fscy104)\\t(110,190,\\fscx100\\fscy100)}`
      : `{\\pos(${Math.round(width / 2)},${subPosY})\\fad(90,90)}`;
    events.push(
      `Dialogue: 1,${formatAssTime(cap.start)},${formatAssTime(cap.end)},Subtitle,,0,0,0,,${popTag}${body}`
    );
  }

  // 3. Call-To-Action (CTA) Final Card
  if (plan.ctaText && plan.ctaText.trim() && totalOutputDuration > 2.5) {
    const ctaDur = Math.min(totalOutputDuration * 0.45, Math.max(2.0, plan.ctaDurationSec || 4.0));
    const ctaStart = Math.max(0.5, totalOutputDuration - ctaDur);
    const ctaWrapped = wrapTextForAss(plan.ctaText.trim().toUpperCase(), plan.aspectRatio === '16:9' ? 38 : 24)
      .map(escapeAssText)
      .join('\\N');
    const ctaAnim = `{\\pos(${Math.round(width / 2)},${ctaPosY})\\fad(200,250)\\fscx90\\fscy90\\t(0,200,\\fscx102\\fscy102)\\t(200,320,\\fscx100\\fscy100)}`;
    events.push(
      `Dialogue: 3,${formatAssTime(ctaStart)},${formatAssTime(totalOutputDuration)},CtaCard,,0,0,0,,${ctaAnim}${ctaWrapped}`
    );
  }

  return `${header}\n${events.join('\n')}\n`;
}

export function generateSrtContent(captions: StyledCaption[]): string {
  return captions
    .filter((c) => c.text.trim().length > 0 && c.end > c.start)
    .map(
      (cap, idx) =>
        `${idx + 1}\n${formatSrtTime(cap.start)} --> ${formatSrtTime(cap.end)}\n${cap.text.trim()}\n`
    )
    .join('\n');
}
