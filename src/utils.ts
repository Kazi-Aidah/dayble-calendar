import { App, TFile, getIconIds, normalizePath, sanitizeHTMLToDom, moment } from 'obsidian';

declare const globalThis: { activeWindow?: Window; activeDocument?: Document };

export function activeDocument(): Document {
    return globalThis.activeDocument ?? document;
}

export function activeWindow(): Window & typeof globalThis {
    return globalThis.activeWindow ?? window;
}

export function activeSetTimeout(callback: () => void, delay: number): number {
    const targetWindow = globalThis.activeWindow ?? window;
    return targetWindow.setTimeout(callback, delay);
}

export function activeClearTimeout(id: number | undefined): void {
    if (id === undefined) return;
    const targetWindow = globalThis.activeWindow ?? window;
    targetWindow.clearTimeout(id);
}

// NOTE: This is used for UI updates only (e.g., current time line). No network activity.
export function activeSetInterval(callback: () => void, delay: number): number | undefined {
    const targetWindow = globalThis.activeWindow ?? window;
    return targetWindow.setInterval(callback, delay);
}

export function activeClearInterval(id: number | undefined): void {
    if (id === undefined) return;
    const targetWindow = globalThis.activeWindow ?? window;
    targetWindow.clearInterval(id);
}

export function getIconIdsSafe(): string[] {
    try {
        const ids = getIconIds();
        if (ids && ids.length > 0) return ids;
    } catch { /* intentional */ }
    return ['calendar','clock','star','bookmark','flag','bell','check','pencil','book','zap'];
}

export function hexToRgb(hex: string): {r:number,g:number,b:number}|null {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return m ? { r: parseInt(m[1],16), g: parseInt(m[2],16), b: parseInt(m[3],16) } : null;
}

export function chooseTextColor(hex: string): string {
    const rgb = hexToRgb(hex);
    if (!rgb) return 'var(--text-normal)';
    const yiq = ((rgb.r*299)+(rgb.g*587)+(rgb.b*114))/1000;
    return yiq >= 128 ? '#000000' : '#ffffff';
}

export function hexToRgba(hex: string, alpha: number): string {
    const rgb = hexToRgb(hex);
    if (!rgb) return hex;
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function escapeHtml(value: string): string {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Converts lightweight markdown to HTML. Raw HTML is intentionally kept (documented
 * feature: <u>, <span>, etc. in event text); the output must always be passed through
 * Obsidian's sanitizeHTMLToDom before being inserted into the DOM.
 */
export function markdownToHtml(text: string, resolveImage?: (target: string) => string): string {
    const codeBlocks: string[] = [];
    const inlineCodes: string[] = [];
    const stash = (store: string[], html: string, kind: 'B' | 'I') => {
        store.push(html);
        return `\uE000${kind}${store.length - 1}\uE001`;
    };
    let html = String(text ?? '').replace(/\r\n?/g, '\n');
    // Code first, so markdown syntax inside code stays literal.
    html = html.replace(/```([\s\S]*?)```/g, (_m, code: string) =>
        stash(codeBlocks, `<pre class="dayble-code-block"><code>${escapeHtml(code)}</code></pre>`, 'B'));
    html = html.replace(/`([^`\n]+)`/g, (_m, code: string) =>
        stash(inlineCodes, `<code class="dayble-inline-code">${escapeHtml(code)}</code>`, 'I'));

    const resolve = (target: string) => (resolveImage ? resolveImage(target) : target);
    html = html
        // Obsidian wiki-style images ![[image.png]]
        .replace(/!\[\[([^\]]+)\]\]/g, (_m, inner: string) => {
            const target = inner.split('|')[0].split('#')[0].trim();
            return `<img src="${escapeHtml(resolve(target))}" alt="${escapeHtml(inner)}" class="dayble-embed-image">`;
        })
        // Markdown images ![alt](url)
        .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string, src: string) => {
            const cleanSrc = src.trim();
            return `<img src="${escapeHtml(resolve(cleanSrc))}" alt="${escapeHtml(alt)}" class="dayble-embed-image">`;
        })
        // Headings #..######
        .replace(/^######[ \t]+(.+)$/gm, '<h6>$1</h6>')
        .replace(/^#####[ \t]+(.+)$/gm, '<h5>$1</h5>')
        .replace(/^####[ \t]+(.+)$/gm, '<h4>$1</h4>')
        .replace(/^###[ \t]+(.+)$/gm, '<h3>$1</h3>')
        .replace(/^##[ \t]+(.+)$/gm, '<h2>$1</h2>')
        .replace(/^#[ \t]+(.+)$/gm, '<h1>$1</h1>')
        // Bold **text** and __text__
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/__(.+?)__/g, '<strong>$1</strong>')
        // Italic *text* and _text_
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/_(.+?)_/g, '<em>$1</em>')
        // Strikethrough ~~text~~
        .replace(/~~(.+?)~~/g, '<del>$1</del>')
        // Highlight ==text==
        .replace(/==(.+?)==/g, '<mark>$1</mark>')
        // Blockquote lines starting with >
        .replace(/^[ \t]*>[ \t]?(.*)$/gm, '<blockquote>$1</blockquote>')
        // Links [[target|alias]] and [text](url)
        .replace(/\[\[([^[\]]+)\]\]/g, (_m, inner: string) => {
            const parts = String(inner).split('|');
            const target = parts[0].trim();
            const alias = (parts[1] ?? parts[0]).trim();
            return `<a class="internal-link dayble-internal-link" data-href="${escapeHtml(target)}">${escapeHtml(alias)}</a>`;
        })
        .replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_m, label: string, href: string) => {
            const safeHref = /^(https?:|mailto:|obsidian:)/i.test(href) || href.startsWith('#') || href.startsWith('/')
                ? href
                : '#';
            return `<a href="${escapeHtml(safeHref)}" class="dayble-external-link">${label}</a>`;
        })
        // Line breaks
        .replace(/\n/g, '<br>');

    html = html.replace(/\uE000I(\d+)\uE001/g, (_m, i: string) => inlineCodes[Number(i)] ?? '');
    html = html.replace(/\uE000B(\d+)\uE001/g, (_m, i: string) => codeBlocks[Number(i)] ?? '');
    return html;
}

export function renderMarkdown(text: string, element: HTMLElement, app?: App): void {
    const html = markdownToHtml(text, app ? (target) => resolveImagePath(target, app) : undefined);
    element.replaceChildren(sanitizeHTMLToDom(html));
}

export function resolveImagePath(imagePath: string, app: App): string {
    const raw = String(imagePath || '');
    const target = raw.split('|')[0].split('#')[0].trim();
    if (!target) return '';
    if (/^(https?:|data:|app:|file:)/i.test(target)) return target;
    const dest = app.metadataCache?.getFirstLinkpathDest(target, '');
    if (dest) return app.vault.getResourcePath(dest);
    const byPath = app.vault.getFileByPath(normalizePath(target));
    if (byPath && byPath instanceof TFile) return app.vault.getResourcePath(byPath);
    return target;
}

export function resolveNoteFile(app: App, linktext: string): TFile | null {
    const raw = String(linktext || '');
    const target = raw.split('|')[0].split('#')[0].trim();
    if (!target) return null;
    const dest = app.metadataCache?.getFirstLinkpathDest(target, '');
    if (dest) return dest;
    const normalized = normalizePath(target);
    const byPath = app.vault.getFileByPath(normalized);
    if (byPath && byPath instanceof TFile) return byPath;
    const withMd = normalized.endsWith('.md') ? normalized : `${normalized}.md`;
    const byMdPath = app.vault.getFileByPath(withMd);
    return byMdPath instanceof TFile ? byMdPath : null;
}

/** Parses a `YYYY-MM-DD` date as local midnight (avoids the UTC off-by-one of `new Date(str)`). */
export function parseDateString(dateStr: string): Date | null {
    const value = String(dateStr ?? '').trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) {
        if (!value) return null;
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
        return null;
    }
    return date;
}

export function formatDateString(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function addDaysToDateString(dateStr: string, delta: number): string | null {
    const date = parseDateString(dateStr);
    if (!date) return null;
    date.setDate(date.getDate() + delta);
    return formatDateString(date);
}

/** Whole-day difference (a - b), rounded so DST transitions do not shift the result. */
export function diffDaysBetween(a: string, b: string): number {
    const dateA = parseDateString(a);
    const dateB = parseDateString(b);
    if (!dateA || !dateB) return 0;
    return Math.round((dateA.getTime() - dateB.getTime()) / 86400000);
}

/**
 * Format an event's stored time range ("HH:mm-HH:mm") using a Moment.js format.
 * The default "h:mma" omits ":00" for whole hours, e.g. "3pm - 6:30pm".
 */
export function formatEventTimeRange(time: string | undefined, format?: string): string {
    if (!time) return '';
    const fmt = (format || '').trim() || 'h:mma';
    const formatOne = (raw: string): string => {
        const trimmed = raw.trim();
        if (!trimmed) return '';
        const [h, m] = trimmed.split(':').map(Number);
        if (Number.isNaN(h)) return '';
        const minutes = Number.isNaN(m) ? 0 : m;
        const timeMoment = moment().hour(h).minute(minutes).second(0);
        let out = timeMoment.format(fmt);
        if (fmt === 'h:mma' && minutes === 0) {
            out = out.replace(/:00(?=[^0-9]|$)/, '');
        }
        return out;
    };
    const parts = time.split('-');
    const start = formatOne(parts[0] || '');
    const end = parts[1] ? formatOne(parts[1]) : '';
    if (start && end) return `${start} - ${end}`;
    return start;
}

export function randomId(): string {
    const cryptoObj: Crypto & { randomUUID?: () => string } = activeWindow().crypto;
    if (typeof cryptoObj?.randomUUID === 'function') return cryptoObj.randomUUID();
    return 'ev-' + Math.random().toString(36).slice(2) + '-' + Date.now();
}

/**
 * Strips the occurrence date suffix (`-YYYY-MM-DD`) that recurring event
 * occurrences get appended to their base id, returning the base event id.
 * Ids without such a suffix are returned unchanged.
 */
export function baseIdOf(id: string): string {
    return id.replace(/-\d{4}-\d{2}-\d{2}$/, '');
}

/**
 * Adds touch event support to an element that already has mousedown-based drag logic.
 * Translates touchstart/touchmove/touchend into synthetic MouseEvent-like objects
 * so the same handler can be reused for both mouse and touch.
 *
 * @param el        The element to attach touch listeners to
 * @param onStart   Called on touchstart with a touch-derived clientX/Y
 * @param onMove    Called on touchmove with a touch-derived clientX/Y
 * @param onEnd     Called on touchend
 */
export function addTouchDragListeners(
    el: HTMLElement,
    onStart: (clientX: number, clientY: number, e: TouchEvent) => void,
    onMove: (clientX: number, clientY: number, e: TouchEvent) => void,
    onEnd: (e: TouchEvent) => void
): void {
    el.addEventListener('touchstart', (e: TouchEvent) => {
        const t = e.touches[0];
        if (!t) return;
        onStart(t.clientX, t.clientY, e);
    }, { passive: false });

    el.addEventListener('touchmove', (e: TouchEvent) => {
        const t = e.touches[0];
        if (!t) return;
        onMove(t.clientX, t.clientY, e);
    }, { passive: false });

    el.addEventListener('touchend', (e: TouchEvent) => {
        onEnd(e);
    }, { passive: false });

    el.addEventListener('touchcancel', (e: TouchEvent) => {
        onEnd(e);
    }, { passive: false });
}
