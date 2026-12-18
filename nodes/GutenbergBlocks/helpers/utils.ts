export function normalizeNewlines(input: string): string {
	return input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function escapeHtml(input: string): string {
	return input
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;');
}

export function escapeAttr(input: string): string {
	return escapeHtml(input).replace(/"/g, '&quot;');
}

const NAMED_ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	mdash: '—',
	ndash: '–',
	hellip: '…',
	lsquo: '‘',
	rsquo: '’',
	ldquo: '“',
	rdquo: '”',
	laquo: '«',
	raquo: '»',
	copy: '©',
	reg: '®',
	trade: '™',
};

export function decodeHtmlEntities(input: string): string {
	return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity: string) => {
		if (entity.startsWith('#x') || entity.startsWith('#X')) {
			const code = Number.parseInt(entity.slice(2), 16);
			if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
				return String.fromCodePoint(code);
			}
			return match;
		}
		if (entity.startsWith('#')) {
			const code = Number.parseInt(entity.slice(1), 10);
			if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
				return String.fromCodePoint(code);
			}
			return match;
		}
		const lower = entity.toLowerCase();
		return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)
			? NAMED_ENTITIES[lower]
			: match;
	});
}

export function sanitizeUrl(rawUrl: string): string {
	const trimmed = rawUrl.trim();
	if (!trimmed) {
		return '';
	}
	// Strip ASCII control characters and whitespace before scheme inspection
	let compact = '';
	for (let i = 0; i < trimmed.length; i += 1) {
		const code = trimmed.charCodeAt(i);
		if (code > 32 && code !== 127) {
			compact += trimmed.charAt(i).toLowerCase();
		}
	}
	if (
		compact.startsWith('http://') ||
		compact.startsWith('https://') ||
		compact.startsWith('mailto:') ||
		compact.startsWith('tel:') ||
		compact.startsWith('/') ||
		compact.startsWith('#') ||
		compact.startsWith('./') ||
		compact.startsWith('../')
	) {
		return trimmed;
	}
	// Disallow dangerous/unknown schemes such as javascript:, data:, vbscript:
	const colonIdx = compact.indexOf(':');
	const slashIdx = compact.indexOf('/');
	const queryIdx = compact.indexOf('?');
	const hashIdx = compact.indexOf('#');
	const firstDelimiter = Math.min(
		slashIdx === -1 ? compact.length : slashIdx,
		queryIdx === -1 ? compact.length : queryIdx,
		hashIdx === -1 ? compact.length : hashIdx,
	);
	if (colonIdx !== -1 && colonIdx < firstDelimiter) {
		return '';
	}
	return trimmed;
}

export function isExternalUrl(url: string): boolean {
	const lower = url.trim().toLowerCase();
	return lower.startsWith('http://') || lower.startsWith('https://');
}

/**
 * Matches WordPress core @wordpress/blocks serializeAttributes escaping so
 * serialized comments never prematurely terminate or fail block validation.
 */
export function serializeBlockAttrs(attrs?: Record<string, unknown>): string {
	if (!attrs) {
		return '';
	}
	const keys = Object.keys(attrs).filter((k) => attrs[k] !== undefined);
	if (keys.length === 0) {
		return '';
	}
	const cleaned: Record<string, unknown> = {};
	for (const key of keys) {
		cleaned[key] = attrs[key];
	}
	const json = JSON.stringify(cleaned)
		.replace(/--/g, '\\u002d\\u002d')
		.replace(/</g, '\\u003c')
		.replace(/>/g, '\\u003e')
		.replace(/&/g, '\\u0026')
		.replace(/\\"/g, '\\u0022');
	return ` ${json}`;
}

export function serializeBlock(
	blockName: string,
	innerContent: string,
	attrs?: Record<string, unknown>,
	selfClosing = false,
): string {
	const shortName = blockName.startsWith('core/') ? blockName.slice(5) : blockName;
	const serializedAttrs = serializeBlockAttrs(attrs);
	if (selfClosing) {
		return `<!-- wp:${shortName}${serializedAttrs} /-->`;
	}
	return `<!-- wp:${shortName}${serializedAttrs} -->\n${innerContent}\n<!-- /wp:${shortName} -->`;
}

export function stripHtmlTags(input: string): string {
	const withoutComments = input.replace(/<!--[\s\S]*?-->/g, ' ');
	const withoutScripts = withoutComments
		.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
		.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
	const withBlockBreaks = withoutScripts
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/(p|div|h[1-6]|li|blockquote|pre|tr|figure|figcaption|section|article|summary)>/gi, '\n\n')
		.replace(/<(td|th)\b[^>]*>/gi, ' ');
	const withoutTags = withBlockBreaks.replace(/<[^>]+>/g, '');
	const decoded = decodeHtmlEntities(withoutTags);
	return decoded
		.replace(/[ \t]+\n/g, '\n')
		.replace(/\n[ \t]+/g, '\n')
		.replace(/[ \t]{2,}/g, ' ')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

export function stripInlineHtml(input: string): string {
	return decodeHtmlEntities(input.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ''))
		.replace(/\s+/g, ' ')
		.trim();
}

export function countWords(text: string): number {
	const trimmed = text.trim();
	if (!trimmed) {
		return 0;
	}
	const matches = trimmed.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
	return matches ? matches.length : 0;
}

export function estimateReadingTime(wordCount: number, wordsPerMinute = 200): number {
	if (wordCount <= 0) {
		return 0;
	}
	return Math.max(1, Math.ceil(wordCount / wordsPerMinute));
}

export function truncateExcerpt(plainText: string, maxWords: number): string {
	const clean = plainText.replace(/\s+/g, ' ').trim();
	if (!clean || maxWords <= 0) {
		return clean;
	}
	const words = clean.split(' ');
	if (words.length <= maxWords) {
		return clean;
	}
	return `${words.slice(0, maxWords).join(' ')}…`;
}

export function slugifyHeading(text: string, usedIds: Set<string>): string {
	const base = text
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^\p{L}\p{N}\s-]/gu, '')
		.trim()
		.replace(/[\s_-]+/g, '-')
		.replace(/^-+|-+$/g, '');
	const candidate = base || 'section';
	if (!usedIds.has(candidate)) {
		usedIds.add(candidate);
		return candidate;
	}
	let counter = 2;
	while (usedIds.has(`${candidate}-${counter}`)) {
		counter += 1;
	}
	const unique = `${candidate}-${counter}`;
	usedIds.add(unique);
	return unique;
}

export function isValidHexColor(value: string): boolean {
	return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value.trim());
}

export function getAttr(tag: string, attrName: string): string {
	const regex = new RegExp(
		`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`,
		'i',
	);
	const match = regex.exec(tag);
	if (!match) {
		return '';
	}
	return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

export interface ParsedFrontmatter {
	frontmatter: Record<string, string | string[] | boolean | number>;
	body: string;
	hasFrontmatter: boolean;
}

function unquoteYaml(raw: string): string {
	const trimmed = raw.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
	) {
		return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
	}
	return trimmed;
}

function parseYamlScalar(raw: string): string | boolean | number | string[] {
	const trimmed = raw.trim();
	if (trimmed === 'true') return true;
	if (trimmed === 'false') return false;
	if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
		return Number(trimmed);
	}
	if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
		const inner = trimmed.slice(1, -1).trim();
		if (!inner) return [];
		return inner.split(',').map((item) => unquoteYaml(item));
	}
	return unquoteYaml(trimmed);
}

export function parseFrontmatter(markdown: string): ParsedFrontmatter {
	const normalized = normalizeNewlines(markdown);
	if (!normalized.startsWith('---\n')) {
		return { frontmatter: {}, body: normalized, hasFrontmatter: false };
	}
	const endIdx = normalized.indexOf('\n---', 3);
	if (endIdx === -1) {
		return { frontmatter: {}, body: normalized, hasFrontmatter: false };
	}
	const afterEnd = normalized.slice(endIdx + 4);
	if (afterEnd !== '' && !afterEnd.startsWith('\n')) {
		return { frontmatter: {}, body: normalized, hasFrontmatter: false };
	}
	const rawYaml = normalized.slice(4, endIdx);
	const body = afterEnd.replace(/^\n+/, '');
	const frontmatter: Record<string, string | string[] | boolean | number> = {};
	const lines = rawYaml.split('\n');
	let currentListKey: string | null = null;

	for (const line of lines) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) {
			continue;
		}
		if (currentListKey && /^\s*-\s+(.+)$/.test(line)) {
			const itemMatch = /^\s*-\s+(.+)$/.exec(line);
			if (itemMatch) {
				const existing = frontmatter[currentListKey];
				if (Array.isArray(existing)) {
					existing.push(unquoteYaml(itemMatch[1]));
				}
			}
			continue;
		}
		const kvMatch = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
		if (!kvMatch) {
			currentListKey = null;
			continue;
		}
		const key = kvMatch[1];
		const value = kvMatch[2].trim();
		if (value === '') {
			frontmatter[key] = [];
			currentListKey = key;
		} else {
			frontmatter[key] = parseYamlScalar(value);
			currentListKey = null;
		}
	}

	return { frontmatter, body, hasFrontmatter: true };
}

export function formatFrontmatter(fields: Record<string, string | undefined>): string {
	const lines: string[] = [];
	for (const [key, value] of Object.entries(fields)) {
		if (!value || !value.trim()) {
			continue;
		}
		const safeVal = value.trim().replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
		lines.push(`${key}: "${safeVal}"`);
	}
	if (lines.length === 0) {
		return '';
	}
	return `---\n${lines.join('\n')}\n---\n\n`;
}
