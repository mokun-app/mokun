/**
 * What the capture reads off a rendered page, as one script run inside it
 * (this file compiles without DOM libs: page code is a string). Everything is
 * measured from computed styles and element semantics — a tag, an ARIA role,
 * a link to the home page — never from class names or words on the page.
 * Colors leave the page already as `#rrggbb` / `rgba(...)` (a canvas converts
 * any CSS color syntax); the host aggregates (`design-website-tokens.ts`).
 */

export interface RawStyleSample {
  tag: string;
  color: string | null;
  backgroundColor: string | null;
  borderColor: string | null;
  borderRadius: string;
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  lineHeight: string;
  letterSpacing: string;
  paddingBlock: string;
  paddingInline: string;
  boxShadow: string;
  textTransform: string;
  textDecoration: string;
}

export interface RawLogoCandidate {
  kind: "img" | "svg";
  src?: string;
  markup?: string;
  alt?: string;
  width: number;
  height: number;
  linksHome: boolean;
}

export interface RawPageCapture {
  title: string;
  lang: string;
  description: string;
  themeColor: string | null;
  ogImage: string | null;
  ogSiteName: string | null;
  documentHeight: number;
  pageBackground: { value: string | null; source: "body" | "html" | "default" };
  /** Role (`h1`…`h6`, `paragraph`, `link`, `button`, `input`, `card`, `nav`, `header`, `footer`) → samples. */
  roles: Record<string, RawStyleSample[]>;
  /** Color → weight: rendered area for backgrounds, text length for text, count for borders. */
  backgrounds: Record<string, number>;
  texts: Record<string, number>;
  borders: Record<string, number>;
  /** Computed value → count. */
  radii: Record<string, number>;
  spacing: Record<string, number>;
  shadows: Record<string, number>;
  /** First family of font-family → text length. */
  families: Record<string, number>;
  /** `font-size|font-weight` → text length. */
  sizes: Record<string, number>;
  fontFaces: Array<{ family: string; weight: string; style: string }>;
  customProperties: { light: Record<string, string>; dark: Record<string, string> };
  stylesheets: string[];
  inlineStyleBytes: number;
  icons: Array<{ href: string; rel: string; sizes: string }>;
  logos: RawLogoCandidate[];
}

export const PAGE_SCRIPT = `(() => {
  const MAX_ELEMENTS = 1500;
  const SAMPLES_PER_ROLE = 10;
  const canvas = document.createElement('canvas').getContext('2d');
  const norm = (value) => {
    if (!value || value === 'transparent') return null;
    canvas.fillStyle = '#010203';
    canvas.fillStyle = value;
    let out = canvas.fillStyle;
    if (out === '#010203' && value.replace(/\\s/g, '').toLowerCase() !== 'rgb(1,2,3)') {
      canvas.fillStyle = '#040506';
      canvas.fillStyle = value;
      out = canvas.fillStyle;
      if (out === '#040506') return null;
    }
    return /^rgba\\(.*,\\s*0\\)$/.test(out) ? null : out;
  };
  const add = (map, key, weight) => { if (key) map[key] = (map[key] || 0) + weight; };
  const meta = (selector) => {
    const el = document.querySelector(selector);
    return el ? (el.getAttribute('content') || '').trim() : '';
  };
  const root = document.documentElement;
  const body = document.body;
  const view = { w: window.innerWidth, h: window.innerHeight };
  const pageArea = Math.max(view.w * Math.max(body.scrollHeight, view.h), 1);

  const bodyBg = norm(getComputedStyle(body).backgroundColor);
  const htmlBg = norm(getComputedStyle(root).backgroundColor);
  const pageBackground = bodyBg ? { value: bodyBg, source: 'body' }
    : htmlBg ? { value: htmlBg, source: 'html' } : { value: null, source: 'default' };

  const sample = (el, cs) => ({
    tag: el.tagName.toLowerCase(),
    color: norm(cs.color),
    backgroundColor: norm(cs.backgroundColor),
    borderColor: parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' ? norm(cs.borderTopColor) : null,
    borderRadius: cs.borderTopLeftRadius,
    fontFamily: cs.fontFamily,
    fontSize: cs.fontSize,
    fontWeight: cs.fontWeight,
    lineHeight: cs.lineHeight,
    letterSpacing: cs.letterSpacing,
    paddingBlock: cs.paddingTop,
    paddingInline: cs.paddingLeft,
    boxShadow: cs.boxShadow,
    textTransform: cs.textTransform,
    textDecoration: cs.textDecorationLine
  });
  const roleOf = (el, cs, bg) => {
    const tag = el.tagName;
    const aria = el.getAttribute('role');
    if (/^H[1-6]$/.test(tag)) return tag.toLowerCase();
    if (tag === 'BUTTON' || aria === 'button') return 'button';
    if (tag === 'INPUT') {
      return /^(submit|button|reset)$/.test(el.type) ? 'button'
        : /^(checkbox|radio|hidden|range|color|file|image)$/.test(el.type) ? null : 'input';
    }
    if (tag === 'TEXTAREA' || tag === 'SELECT') return 'input';
    const rect = el.getBoundingClientRect();
    if (tag === 'A') {
      if (!el.textContent.trim() || el.querySelector('img, svg')) return null;
      return !bg ? 'link' : rect.height <= 80 ? 'button' : null;
    }
    if (tag === 'P' || tag === 'LI') return 'paragraph';
    if (tag === 'NAV' || aria === 'navigation') return 'nav';
    if (tag === 'HEADER' || aria === 'banner') return 'header';
    if (tag === 'FOOTER' || aria === 'contentinfo') return 'footer';
    const lifted = cs.boxShadow !== 'none' || parseFloat(cs.borderTopLeftRadius) > 0;
    return bg && bg !== (pageBackground.value || '#ffffff') && lifted && rect.width > 120 && rect.height > 80 ? 'card' : null;
  };

  const roles = {}, backgrounds = {}, texts = {}, borders = {}, radii = {}, spacing = {}, shadows = {}, families = {}, sizes = {};
  add(backgrounds, pageBackground.value || '#ffffff', pageArea);
  const all = body.querySelectorAll('*');
  for (let i = 0; i < all.length && i < MAX_ELEMENTS; i++) {
    const el = all[i];
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility !== 'visible' || el.closest('svg') && el.tagName !== 'svg') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    const bg = norm(cs.backgroundColor);
    add(backgrounds, bg, Math.min(rect.width * rect.height, pageArea));
    if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') add(borders, norm(cs.borderTopColor), 1);
    const radius = cs.borderTopLeftRadius;
    if (radius !== '0px' && (bg || cs.borderTopStyle !== 'none')) add(radii, radius, 1);
    if (cs.boxShadow !== 'none') add(shadows, cs.boxShadow, 1);
    for (const side of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap']) {
      const px = parseFloat(cs[side]);
      if (px > 0 && px < 200) add(spacing, String(Math.round(px * 2) / 2), 1);
    }
    let own = 0;
    for (const node of el.childNodes) if (node.nodeType === 3) own += node.textContent.trim().length;
    if (own > 0) {
      add(texts, norm(cs.color), own);
      add(families, cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, ''), own);
      add(sizes, cs.fontSize + '|' + cs.fontWeight, own);
    }
    const role = roleOf(el, cs, bg);
    if (role) {
      const list = roles[role] || (roles[role] = []);
      if (list.length < SAMPLES_PER_ROLE) list.push(sample(el, cs));
    }
  }
  roles.page = [sample(body, getComputedStyle(body))];

  const rootStyle = getComputedStyle(root);
  const light = {}, dark = {};
  const colorLike = (value) => (CSS.supports('color', value) ? (norm(value) || value) : value);
  const collect = (rules, inDark) => {
    for (const rule of rules) {
      if (rule.type === 1 && /(^|,)\\s*(:root|html)\\s*(,|$)/.test(rule.selectorText)) {
        for (const name of rule.style) {
          if (!name.startsWith('--')) continue;
          if (inDark) dark[name] = colorLike(rule.style.getPropertyValue(name).trim());
          else light[name] = colorLike(rootStyle.getPropertyValue(name).trim());
        }
      } else if (rule.type === 4 || rule.type === 12) {
        const cond = rule.conditionText || (rule.media && rule.media.mediaText) || '';
        if (/prefers-color-scheme:\\s*dark/.test(cond)) collect(rule.cssRules, true);
        else if (!inDark && rule.type === 12) collect(rule.cssRules, false);
      }
    }
  };
  const sheets = [];
  let inlineStyleBytes = 0;
  for (const sheet of document.styleSheets) {
    if (sheet.href) sheets.push(sheet.href);
    else if (sheet.ownerNode) inlineStyleBytes += (sheet.ownerNode.textContent || '').length;
    try { collect(sheet.cssRules, false); } catch (e) { /* cross-origin sheet: read by the host */ }
  }
  const cap = (map) => Object.fromEntries(Object.entries(map).slice(0, 300));

  const home = (el) => {
    const a = el.closest('a[href]');
    return !!a && a.origin === location.origin && a.pathname === '/';
  };
  const logos = [];
  const bars = document.querySelectorAll('header, [role=banner], nav');
  for (const bar of bars) {
    for (const el of bar.querySelectorAll('img, svg')) {
      if (logos.length >= 8) break;
      const rect = el.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 12 || rect.width > 480 || el.closest('button')) continue;
      if (el.tagName === 'IMG') {
        logos.push({ kind: 'img', src: el.currentSrc || el.src, alt: el.alt || '', width: rect.width, height: rect.height, linksHome: home(el) });
      } else if (el.tagName.toLowerCase() === 'svg' && !el.parentElement.closest('svg')) {
        const markup = el.outerHTML;
        if (markup.length <= 30000) logos.push({ kind: 'svg', markup, width: rect.width, height: rect.height, linksHome: home(el) });
      }
    }
  }

  return {
    title: document.title,
    lang: root.lang || '',
    description: meta('meta[name=description]'),
    themeColor: norm(meta('meta[name=theme-color]')),
    ogImage: meta('meta[property="og:image"]') || null,
    ogSiteName: meta('meta[property="og:site_name"]') || null,
    documentHeight: Math.max(body.scrollHeight, root.scrollHeight),
    pageBackground, roles, backgrounds, texts, borders, radii, spacing, shadows, families, sizes,
    fontFaces: [...document.fonts].filter((face) => face.status === 'loaded')
      .map((face) => ({ family: face.family.replace(/^["']|["']$/g, ''), weight: face.weight, style: face.style })),
    customProperties: { light: cap(light), dark: cap(dark) },
    stylesheets: sheets,
    inlineStyleBytes,
    icons: [...document.querySelectorAll('link[rel~=icon], link[rel~=apple-touch-icon], link[rel~=mask-icon]')]
      .map((el) => ({ href: el.href, rel: el.getAttribute('rel') || '', sizes: el.getAttribute('sizes') || '' })),
    logos
  };
})()`;
