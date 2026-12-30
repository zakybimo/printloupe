// Playwright serialises these functions into the audited page, so none may use anything outside its own body.

export type Rgba = [r: number, g: number, b: number, a: number];

/** Text that is in no text node of its element: a form value, generated content, or a label in an SVG. */
export interface DrawnText {
  /** What to add to the selector of the element: `::before`, the way to an SVG label, or nothing for a form value. */
  path: string;
  text: string;
  color: Rgba;
  /** The CSS property that sets this colour. */
  property: 'color' | 'fill';
  /** Takes its colour from the element. */
  follows: boolean;
  /** Has a background or a shape of its own behind it. */
  backed: boolean;
  /** That background as one colour, where it is known. */
  surface: Rgba;
  /** Where a label sits, in shares of the element's box. */
  area: { x: number; y: number; width: number; height: number } | null;
}

export interface ElementFacts {
  tag: string;
  /** Matches this element and its siblings in kind. Used for grouping and for the patch. */
  group: string;
  /** The group matches nothing else in the document. */
  alone: boolean;
  /** Tells this element from its siblings, for example `li:nth-of-type(2)`. */
  step: string;
  text: string;
  /** Index of the parent element, or -1. */
  parent: number;
  /** Index of the nearest ancestor (or self) with position: fixed, or -1. */
  fixedRoot: number;
  /** An ancestor hides or scrolls horizontal overflow. */
  clipped: boolean;
  /** Index of the closest table, or -1. */
  table: number;
  section: 'thead' | 'tbody' | 'tfoot' | null;
  display: string;
  position: string;
  visible: boolean;
  ownText: boolean;
  replaced: boolean;
  drawn: DrawnText[];
  /** CSS pixels, laid out at the printable width. */
  rect: { left: number; right: number; width: number; height: number };
  /** Pixels hidden inside a horizontal scroll container. */
  scrollCut: number;
  /** Pixels of content that stick out of the element while its overflow is visible. */
  spill: number;
  /** What its text is painted with. */
  color: Rgba;
  /** Its colour follows the parent, instead of a rule that happens to say the same. */
  inheritsColor: boolean;
  /** The background only shows through the letters. */
  gradientText: boolean;
  background: Rgba;
  /** What the background looks like as one colour: the mean of an opaque gradient, or else the background colour. */
  surface: Rgba;
  backgroundImage: boolean;
  /** The background holds a picture, so its colours are unknown. */
  photo: boolean;
  keepsBackground: boolean;
  breakInside: string;
  breakAfter: string;
  breakBefore: string;
  /** The named page it is printed on, or an empty string. Chromium breaks the page where this changes. */
  pageName: string;
  paddingBottom: number;
  nowrap: boolean;
  /** Taller than its content because of height or min-height. */
  stretched: boolean;
  role: 'row' | 'figure' | 'block' | 'card' | 'heading' | null;
  chrome: 'fixed' | 'sticky' | 'nav' | 'control' | null;
  /** A link, a form control or navigation. */
  interactive: boolean;
}

/** Adds a stylesheet after all others. */
export function applyCss(css: string): void {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  // Through the prototype, because a form called "adoptedStyleSheets" hides the document's own property.
  const sheets = Reflect.get(Document.prototype, 'adoptedStyleSheets', document) as CSSStyleSheet[];
  Reflect.set(Document.prototype, 'adoptedStyleSheets', [...sheets, sheet], document);
}

/** Keeps colours from fading, so that a new one can be read and printed at once. */
export const STILL_CSS = '*, ::before, ::after { transition: none !important }';

/** Takes animations to where they end. Those that never end are taken off, which leaves the element's own style. */
export function settleAnimations(): void {
  for (const animation of Document.prototype.getAnimations.call(document)) {
    if (!(animation.timeline instanceof DocumentTimeline)) continue;
    if (animation.effect?.getComputedTiming().endTime === Infinity) animation.cancel();
    else animation.finish();
  }
}

export function addSentinels({ box, ruler }: { box: string; ruler: string }): void {
  // Through the prototype, because a form called "body" hides the document's own property.
  const own = (key: 'body' | 'documentElement') => Reflect.get(Document.prototype, key, document) as HTMLElement;
  for (const [color, size] of [
    [box, 'inset:0'],
    [ruler, 'left:0;top:0;width:100px;height:4px'],
  ]) {
    const sentinel = Document.prototype.createElement.call(document, 'div') as HTMLDivElement;
    sentinel.dataset.printloupeSentinel = '';
    sentinel.style.cssText = `all:initial;position:fixed;${size};z-index:2147483647;background:${color};print-color-adjust:exact`;
    // Before the body: after it, a trailing forced break would push the sentinel onto a page of its own.
    own('documentElement').insertBefore(sentinel, own('body'));
  }
}

export function removeSentinels(): void {
  for (const sentinel of Document.prototype.querySelectorAll.call(document, '[data-printloupe-sentinel]')) sentinel.remove();
}

export interface PageFacts {
  elements: ElementFacts[];
  /** For each group with several matches, the indexes of all of them. -1 stands for an element that was not audited. */
  shared: [group: string, matches: number[]][];
  overflow: number;
  total: number;
}

export function collectFacts(limit: number): PageFacts {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TITLE', 'TEMPLATE', 'NOSCRIPT', 'BR', 'WBR', 'OPTION', 'OPTGROUP', 'SOURCE', 'TRACK', 'COL', 'COLGROUP', 'HEAD', 'BASE']);
  const REPLACED = new Set(['IMG', 'SVG', 'CANVAS', 'VIDEO', 'IFRAME', 'OBJECT', 'EMBED', 'INPUT', 'SELECT', 'TEXTAREA', 'HR']);
  const NAMED_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'TR', 'TH', 'TD', 'THEAD', 'TBODY', 'TFOOT', 'TABLE', 'FIGURE', 'NAV', 'BUTTON', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'PRE', 'MARK', 'CODE', 'LI', 'UL', 'OL']);
  // Tailwind and Bootstrap style tokens say how an element looks, not what it is.
  const UTILITY = new RegExp(
    [
      '[:[\\]/!]|^-',
      '^(?:flex|grid|block|inline|hidden|table|contents|static|fixed|absolute|relative|sticky|container|clearfix|row|col|border|rounded|shadow|ring|transition|transform|truncate|italic|underline|uppercase|lowercase|capitalize|antialiased)$',
      '^(?:inline|table|sr|whitespace|break|cursor|overflow|object|select|pointer|flex|grid)-(?:block|flex|grid|only|nowrap|normal|pre|words|all|pointer|hidden|auto|scroll|visible|cover|contain|none|row|col|wrap|cell|events-none|grow|shrink)',
      '^(?:[whmp]|[mp][xytblrse]|min-[wh]|max-[wh]|size|gap(?:-[xy])?|space-[xy]|basis|cols?|row|items|justify|content|self|place|order|top|left|right|bottom|inset(?:-[xy])?|z|text|font|leading|tracking|bg|from|via|to|border(?:-[trblxy])?|divide(?:-[xy])?|rounded(?:-[trbl]{1,2})?|shadow|ring|outline|opacity|duration|delay|ease|animate|scale|rotate|translate-[xy]|aspect|float|list|align|grid-cols|grid-rows|col-span|row-span|[dg])-(?:\\d|px$|xs$|sm$|md$|lg$|xl$|full$|auto$|none$|fit$|min$|max$|screen|center$|start$|end$|between$|around$|evenly$|stretch$|baseline$|left$|right$|top$|bottom$|middle$|white$|black$|transparent$|current$|thin$|light$|normal$|medium$|semibold$|bold$|sans$|serif$|mono$|tight|wide|relaxed$|loose$|snug$|disc$|decimal$|inside$|square$|video$|in$|out$|in-out$|linear$|spin$|pulse$|[a-z]+-\\d{2,3}$)',
    ].join('|'),
  );
  const BLOCK_NAME = /(?:^|[-_\s])(?:signatures?|sign-?off|totals?|summary|payment)(?:[-_\s]|$)/i;
  const CARD_NAME = /(?:^|[-_\s])(?:card|panel|tile|callout|kpi|stat|metric|alert|notice)(?:[-_\s]|$)/i;

  const pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
  const colors = new Map<string, Rgba>();
  const parseColor = (value: string): Rgba => {
    let rgba = colors.get(value);
    if (!rgba) {
      pixel.clearRect(0, 0, 1, 1);
      pixel.fillStyle = 'transparent';
      pixel.fillStyle = value;
      pixel.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
      rgba = [r!, g!, b!, a! / 255];
      colors.set(value, rgba);
    }
    return rgba;
  };

  const surfaceOf = ({ backgroundColor, backgroundImage }: CSSStyleDeclaration): Rgba => {
    const gradients = backgroundImage.replace(/url\((?:"[^"]*"|[^)]*)\)/g, '');
    const stops = (gradients.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g) ?? []).map(parseColor);
    const mean = [0, 1, 2, 3].map((channel) => stops.reduce((sum, stop) => sum + stop[channel]!, 0) / stops.length) as Rgba;
    return mean[3] > 0.5 ? mean : parseColor(backgroundColor);
  };

  // A field called "id" hides that property of its form, and a form called "body" does so on the document.
  // Both are read through their prototype.
  const safe = <T extends Element | Document>(node: T): T =>
    node instanceof HTMLFormElement || node instanceof Document
      ? new Proxy(node, {
          get: (_, key) => {
            const value: unknown = Reflect.get(node instanceof Document ? Document.prototype : HTMLFormElement.prototype, key, node);
            return typeof value === 'function' ? value.bind(node) : value;
          },
        })
      : node;

  const { documentElement, body } = safe(document);
  const found: Element[] = [documentElement, body];
  const answers = new Map<string, Element[]>();
  const matching = (selector: string): Element[] => {
    let answer = answers.get(selector);
    if (!answer) answers.set(selector, (answer = [...safe(document).querySelectorAll(selector)]));
    return answer;
  };
  /** Selectors that spell out the way to one element, so they need no lookup. */
  const paths = new Set<string>();
  const isAlone = (group: string) => group.includes('>>>') || paths.has(group) || matching(group).length === 1;

  /** CSS.escape, plus the characters that reorder or control the text around them. */
  const escape = (name: string) => CSS.escape(name).replace(/[\u0080-\u009f\u202a-\u202e\u2066-\u2069]/g, (char) => `\\${char.charCodeAt(0).toString(16)} `);

  const groups = new Map<Element, string>();
  const groupOf = (element: Element): string => {
    const known = groups.get(element);
    if (known) return known;
    const group = buildGroup(element);
    groups.set(element, group);
    return group;
  };
  const buildGroup = (element: Element): string => {
    const node = safe(element);
    const { localName } = node;
    const root = node.getRootNode() as Document | ShadowRoot;
    const tag = escape(localName);
    if (root instanceof ShadowRoot) return `${groupOf(root.host)} >>> ${tag}`;
    if (element === body || element === documentElement) return tag;
    const id = `#${escape(node.id)}`;
    if (id !== '#' && matching(id).length === 1) return id;
    // Classes on table cells are usually about alignment, and shared by headers and body cells.
    const cell = localName === 'th' || localName === 'td';
    const name = cell ? undefined : [...node.classList].find((token) => !UTILITY.test(token));
    if (name) return `.${escape(name)}`;
    if (NAMED_TAGS.has(node.tagName)) {
      for (let scope = node.parentElement; scope && scope !== body; scope = safe(scope).parentElement) {
        if (safe(scope).id || [...safe(scope).classList].some((token) => !UTILITY.test(token))) {
          const inside = localName === 'tr' && node.parentElement!.localName === 'tbody' ? 'tbody tr' : tag;
          return `${groupOf(scope)} ${inside}`.replace(/ tbody tbody /, ' tbody ');
        }
      }
      return tag;
    }
    return pathTo(element);
  };
  const pathTo = (element: Element): string => {
    const parent = safe(element).parentElement!;
    const group = groupOf(parent);
    const path = `${isAlone(group) ? group : pathTo(parent)} > ${stepOf(element)}`;
    paths.add(path);
    return path;
  };
  const steps = new Map<Element, string>();
  const stepOf = (element: Element): string => {
    const parent = safe(element).parentElement;
    if (!steps.has(element) && parent) {
      const twins = new Map<string, Element[]>();
      for (const child of safe(parent).children) {
        const { localName } = safe(child);
        const kin = twins.get(localName);
        if (kin) kin.push(child);
        else twins.set(localName, [child]);
      }
      for (const [name, kin] of twins) kin.forEach((child, i) => steps.set(child, escape(name) + (kin.length > 1 ? `:nth-of-type(${i + 1})` : '')));
    }
    return steps.get(element) ?? escape(safe(element).localName);
  };

  const NOTHING: Rgba = [0, 0, 0, 0];
  const drawnIn = (element: Element, style: CSSStyleDeclaration): DrawnText[] => {
    if (style.visibility !== 'visible' || !safe(element).checkVisibility()) return [];
    const color = parseColor(style.webkitTextFillColor);
    const value = valueOf(element);
    if (value !== null) return value ? [{ path: '', text: value, color, property: 'color', follows: true, backed: false, surface: NOTHING, area: null }] : [];
    if (element instanceof SVGSVGElement) return labelsIn(element);
    if (REPLACED.has(safe(element).tagName.toUpperCase())) return [];
    return ['::before', '::after'].flatMap((path): DrawnText[] => {
      const own = getComputedStyle(element, path);
      const text = wordsIn(own.content);
      if (!text || own.display === 'none' || own.visibility !== 'visible' || Number(own.opacity) < 0.05) return [];
      const surface = surfaceOf(own);
      const backed = surface[3] > 0.5 || /url\(/.test(own.backgroundImage);
      return [{ path, text, color: parseColor(own.webkitTextFillColor), property: 'color', follows: own.webkitTextFillColor === style.webkitTextFillColor, backed, surface, area: null }];
    });
  };
  /** What a form field shows, or null for anything else. A password stays a secret. */
  const valueOf = (element: Element): string | null => {
    if (element instanceof HTMLTextAreaElement) return element.value.trim();
    if (element instanceof HTMLSelectElement) return element.selectedOptions[0]?.text ?? '';
    if (!(element instanceof HTMLInputElement)) return null;
    if (/^(?:hidden|checkbox|radio|range|color|file|image)$/.test(element.type)) return '';
    return element.type === 'password' ? '\u2022'.repeat(element.value.length) : element.value.trim();
  };
  /** The words in a computed `content`, without images and without the text that stands in for them. */
  const wordsIn = (content: string): string => {
    if (content === 'none' || content === 'normal') return '';
    const words = content
      .replace(/\/\s*"(?:[^"\\]|\\.)*"\s*$/, '')
      .replace(/(?:url|image-set|[\w-]*gradient)\((?:"[^"]*"|[^()"]|\([^()]*\))*\)/g, '')
      .replace(/"((?:[^"\\]|\\.)*)"\s*/g, '$1');
    return words.replace(/[\u200b\ufeff]/g, '').trim();
  };
  const labelsIn = (svg: SVGSVGElement): DrawnText[] => {
    const frame = svg.getBoundingClientRect();
    if (frame.width === 0 || frame.height === 0) return [];
    const shapes: DOMRect[] = [];
    return [...svg.querySelectorAll('text, tspan, textPath, rect, circle, ellipse, polygon, polyline, path, image, use, foreignObject *')].flatMap((node): DrawnText[] => {
      const own = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || own.visibility !== 'visible' || !node.checkVisibility()) return [];
      const property = node instanceof SVGElement ? 'fill' : 'color';
      const fill = property === 'fill' ? own.fill : own.webkitTextFillColor;
      const [r, g, b, a] = parseColor(fill);
      const color: Rgba = [r, g, b, property === 'fill' ? a * Number(own.fillOpacity) : a];
      if (property === 'color') {
        if (surfaceOf(own)[3] > 0.5) shapes.push(box);
      } else if (!/^(?:text|tspan|textPath)$/.test(node.localName)) {
        if (color[3] > 0.5 || /^url/.test(fill) || /^(?:image|use)$/.test(node.localName)) shapes.push(box);
        return [];
      }
      const text = ownWords(node);
      if (!text) return [];
      let path = '';
      for (let step: Element = node; step !== svg; step = step.parentElement!) path = ` > ${stepOf(step)}${path}`;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      const backed = shapes.some((shape) => x > shape.left && x < shape.right && y > shape.top && y < shape.bottom);
      const area = { x: (box.x - frame.x) / frame.width, y: (box.y - frame.y) / frame.height, width: box.width / frame.width, height: box.height / frame.height };
      return [{ path, text, color, property, follows: fill === getComputedStyle(svg).color, backed, surface: NOTHING, area }];
    });
  };
  const ownWords = (node: Element): string =>
    [...node.childNodes].map((child) => (child.nodeType === Node.TEXT_NODE ? child.nodeValue! : '')).join('').replace(/\s+/g, ' ').trim();

  let total = 0;
  const walk = (parent: ParentNode) => {
    for (const child of parent.children) {
      const { tagName, shadowRoot } = safe(child);
      if (SKIP.has(tagName) || safe(child).hasAttribute('data-printloupe-sentinel')) continue;
      total++;
      if (found.length < limit) found.push(child);
      if (tagName === 'svg') continue;
      if (shadowRoot) walk(shadowRoot);
      walk(safe(child));
    }
  };
  walk(body);
  (window as unknown as { __printloupe: Element[] }).__printloupe = found;

  const indexOf = new Map(found.map((element, index) => [element, index]));
  const elements: ElementFacts[] = [];
  const opacity: number[] = [];
  const transparentWithin: boolean[] = [];

  for (const element of found) {
    const node = safe(element);
    const style = getComputedStyle(element);
    const rect = node.getBoundingClientRect();
    const parentElement = node.parentElement ?? (node.getRootNode() as ShadowRoot).host ?? null;
    const parent = parentElement ? (indexOf.get(parentElement) ?? -1) : -1;
    const up = elements[parent];
    const parentStyle = parentElement ? getComputedStyle(parentElement) : null;
    const index = elements.length;
    opacity.push((opacity[parent] ?? 1) * Number(style.opacity));
    transparentWithin.push(opacity[index]! < 0.05);

    const tag = node.localName;
    const names = `${node.id} ${node.getAttribute('class') ?? ''}`;
    const inTable = /^(?:table|thead|tbody|tfoot|tr|th|td|caption)$/.test(tag);
    const boxed =
      style.boxShadow !== 'none' ||
      [style.borderTopStyle, style.borderRightStyle, style.borderBottomStyle, style.borderLeftStyle].every((side) => side !== 'none' && side !== 'hidden');
    const text = node.textContent ?? '';
    const hasText = Boolean(text.trim());
    const block = !style.display.startsWith('inline') && style.display !== 'contents';
    const section = node.closest('thead,tbody,tfoot')?.localName as ElementFacts['section'] | undefined;

    let role: ElementFacts['role'] = null;
    if (/^h[1-4]$/.test(tag)) role = 'heading';
    else if ((tag === 'tr' || node.getAttribute('role') === 'row') && section !== 'thead') role = 'row';
    else if (tag === 'figure') role = 'figure';
    else if (block && !inTable && hasText && BLOCK_NAME.test(names)) role = 'block';
    else if (block && !inTable && hasText && (CARD_NAME.test(names) || boxed || tag === 'blockquote')) role = 'card';

    let chrome: ElementFacts['chrome'] = null;
    const type = node.getAttribute('type');
    if (style.position === 'fixed') chrome = 'fixed';
    else if (tag === 'nav' || node.getAttribute('role') === 'navigation') chrome = 'nav';
    else if (style.position === 'sticky' && !inTable) chrome = 'sticky';
    else if (tag === 'button' || node.getAttribute('role') === 'button' || (tag === 'input' && /^(?:button|submit|reset|search)$/.test(type ?? ''))) chrome = 'control';

    let stretched = false;
    if (element instanceof HTMLElement && block && !inTable && rect.height >= innerHeight * 0.9) {
      const saved = node.getAttribute('style');
      const inline = safe(element).style;
      inline.setProperty('height', 'auto', 'important');
      inline.setProperty('min-height', '0', 'important');
      stretched = node.getBoundingClientRect().height < rect.height - 2;
      if (saved === null) node.removeAttribute('style');
      else node.setAttribute('style', saved);
    }

    const gradientText = style.webkitBackgroundClip === 'text' && parseColor(style.webkitTextFillColor)[3] < 0.5;
    const scrolls = style.overflowX === 'auto' || style.overflowX === 'scroll';
    elements.push({
      tag,
      group: groupOf(element),
      alone: isAlone(groupOf(element)),
      step: stepOf(element),
      text: text.replace(/\s+/g, ' ').trim().slice(0, 60),
      parent,
      fixedRoot: style.position === 'fixed' ? index : (up?.fixedRoot ?? -1),
      clipped: Boolean(up?.clipped) || (parentElement !== body && parentElement !== documentElement && (parentStyle?.overflowX ?? 'visible') !== 'visible'),
      table: tag === 'table' ? index : (up?.table ?? -1),
      section: section ?? null,
      display: style.display,
      position: style.position,
      visible: style.visibility === 'visible' && !transparentWithin[index] && rect.width > 0 && rect.height > 0 && node.checkVisibility(),
      ownText: [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.nodeValue!.trim() !== ''),
      replaced: REPLACED.has(node.tagName.toUpperCase()),
      drawn: transparentWithin[index] ? [] : drawnIn(element, style),
      rect: { left: rect.left, right: rect.right, width: rect.width, height: rect.height },
      scrollCut: scrolls ? Math.max(0, node.scrollWidth - node.clientWidth) : 0,
      spill: style.overflowX === 'visible' && !style.display.startsWith('inline') ? Math.max(0, node.scrollWidth - node.clientWidth) : 0,
      color: gradientText ? surfaceOf(style) : parseColor(style.webkitTextFillColor),
      inheritsColor: !gradientText && style.webkitTextFillColor === parentStyle?.webkitTextFillColor,
      gradientText,
      background: parseColor(style.backgroundColor),
      surface: surfaceOf(style),
      backgroundImage: style.backgroundImage !== 'none',
      photo: /url\(|image-set\(/.test(style.backgroundImage),
      keepsBackground: style.printColorAdjust === 'exact',
      breakInside: style.breakInside,
      breakAfter: style.breakAfter,
      breakBefore: style.breakBefore,
      pageName: style.getPropertyValue('page') === 'auto' ? (up?.pageName ?? '') : style.getPropertyValue('page'),
      paddingBottom: Number.parseFloat(style.paddingBottom) || 0,
      nowrap: style.textWrapMode === 'nowrap',
      stretched,
      role,
      chrome,
      interactive: node.matches('a, button, input, select, textarea, summary, nav, [role="button"], [role="link"], [role="navigation"]'),
    });
  }
  settleInheritance();
  const shared = [...new Set(elements.filter(({ alone }) => !alone).map(({ group }) => group))].map(
    (group): PageFacts['shared'][number] => [group, matching(group).map((element) => indexOf.get(element) ?? -1)],
  );
  return { elements, shared, total, overflow: Math.max(0, documentElement.scrollWidth - innerWidth) };

  /** A colour equal to the parent's may be inherited or declared. Recolouring the parent for a moment tells them apart. */
  function settleInheritance(): void {
    const depths: number[] = [];
    for (const { parent } of elements) depths.push(parent < 0 ? 0 : depths[parent]! + 1);
    // Dark text needs no new colour on white paper, so nobody asks where it comes from.
    const unsure = elements.map((_, i) => i).filter((i) => elements[i]!.inheritsColor && elements[i]!.parent >= 0 && Math.max(...elements[i]!.color.slice(0, 3)) > 100);
    // Parents and children take turns, so that a recoloured element never has to answer as well.
    for (const turn of [0, 1]) {
      const asked = unsure.filter((i) => depths[i]! % 2 === turn);
      const parents = [...new Set(asked.map((i) => found[elements[i]!.parent]!))].filter((parent) => parent instanceof HTMLElement);
      const saved = parents.map((parent) => safe(parent).getAttribute('style'));
      for (const parent of parents) safe(parent).style.setProperty('color', 'rgb(1, 2, 3)', 'important');
      for (const i of asked) elements[i]!.inheritsColor = getComputedStyle(found[i]!).color === 'rgb(1, 2, 3)';
      parents.forEach((parent, k) => (saved[k] === null ? safe(parent).removeAttribute('style') : safe(parent).setAttribute('style', saved[k]!)));
    }
    for (const [i, { drawn }] of elements.entries()) {
      const node = safe(found[i]!) as HTMLElement | SVGSVGElement;
      const unsureText = drawn.filter(({ path, follows }) => path && follows);
      if (unsureText.length === 0) continue;
      const saved = node.getAttribute('style');
      node.style.setProperty('color', 'rgb(1, 2, 3)', 'important');
      for (const text of unsureText) {
        const own = text.path.startsWith('::') ? getComputedStyle(found[i]!, text.path) : getComputedStyle(node.querySelector(`:scope${text.path}`)!);
        text.follows = own[text.property] === 'rgb(1, 2, 3)';
      }
      if (saved === null) node.removeAttribute('style');
      else node.setAttribute('style', saved);
    }
  }
}

/** Takes every other colour off the page, so that only the probe is painted. */
export const PROBE_CSS = `
html, body, *, ::before, ::after { background: none !important; color: transparent !important; border-color: transparent !important; box-shadow: none !important; outline-color: transparent !important; opacity: 1 !important; print-color-adjust: exact !important }
svg * { fill: transparent !important; stroke: transparent !important }`;

// Gives element n the background colour n + 1. Backgrounds never move a page break.
// The root and body come first and are left out, because their background fills the whole sheet.
export function paintProbe(): void {
  (window as unknown as { __printloupe: Element[] }).__printloupe.forEach((element, index) => {
    // Elements from an unknown XML namespace have no style.
    const inline = Reflect.get(Object.getPrototypeOf(element), 'style', element) as CSSStyleDeclaration | undefined;
    if (index < 2 || !inline) return;
    const id = index + 1;
    inline.setProperty('background', `rgb(${id >> 16} ${(id >> 8) & 255} ${id & 255})`, 'important');
    inline.setProperty('print-color-adjust', 'exact', 'important');
    // An image or canvas covers its background, so its content moves out of its box.
    inline.setProperty('object-position', '-99999px 0', 'important');
  });
}
