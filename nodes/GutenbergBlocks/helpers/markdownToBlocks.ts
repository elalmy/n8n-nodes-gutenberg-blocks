import {
	countWords,
	escapeAttr,
	escapeHtml,
	estimateReadingTime,
	isExternalUrl,
	normalizeNewlines,
	parseFrontmatter,
	sanitizeUrl,
	serializeBlock,
	slugifyHeading,
	stripHtmlTags,
	stripInlineHtml,
} from './utils';

export interface MarkdownToBlocksOptions {
	parseFrontmatter?: boolean;
	stripFirstH1?: boolean;
	shiftHeadings?: boolean;
	generateHeadingIds?: boolean;
	externalLinksNewTab?: boolean;
	includeCodeLanguageClass?: boolean;
	includeStats?: boolean;
}

export interface HeadingInfo {
	level: number;
	text: string;
	id?: string;
}

export interface MarkdownToBlocksResult {
	content: string;
	blocksCount: number;
	extractedTitle?: string;
	frontmatter?: Record<string, string | string[] | boolean | number>;
	headings?: HeadingInfo[];
	wordCount?: number;
	readingTimeMinutes?: number;
	imagesCount?: number;
	linksCount?: number;
}

interface RenderContext {
	options: Required<MarkdownToBlocksOptions>;
	usedIds: Set<string>;
	headings: HeadingInfo[];
	extractedTitle?: string;
	h1Seen: boolean;
	imagesCount: number;
	linksCount: number;
}

function renderInline(raw: string, ctx: RenderContext): string {
	if (!raw) {
		return '';
	}
	const placeholders: string[] = [];
	const stash = (html: string): string => {
		const idx = placeholders.length;
		placeholders.push(html);
		return `\uE000PH${idx}\uE000`;
	};

	let text = raw;

	// 1. Inline code spans (protect contents from further formatting)
	text = text.replace(/`([^`\n]+)`/g, (_m, code: string) => stash(`<code>${escapeHtml(code)}</code>`));

	// 2. Backslash escapes
	text = text.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, (_m, ch: string) => stash(escapeHtml(ch)));

	// 3. Inline images ![alt](url "title")
	text = text.replace(
		/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)/g,
		(_m, alt: string, url: string, t1?: string, t2?: string) => {
			const safe = sanitizeUrl(url);
			if (!safe) {
				return escapeHtml(alt);
			}
			ctx.imagesCount += 1;
			const title = t1 ?? t2;
			const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
			return stash(`<img src="${escapeAttr(safe)}" alt="${escapeAttr(alt)}"${titleAttr}/>`);
		},
	);

	// 4. Links [label](url "title")
	text = text.replace(
		/\[((?:[^[\]]|\[[^\]]*\])+)\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)/g,
		(_m, label: string, url: string, t1?: string, t2?: string) => {
			const inner = renderInlineFormattingOnly(label, placeholders);
			const safe = sanitizeUrl(url);
			if (!safe) {
				return inner;
			}
			ctx.linksCount += 1;
			const title = t1 ?? t2;
			const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
			const extAttr =
				ctx.options.externalLinksNewTab && isExternalUrl(safe)
					? ' target="_blank" rel="noreferrer noopener"'
					: '';
			return stash(`<a href="${escapeAttr(safe)}"${titleAttr}${extAttr}>${inner}</a>`);
		},
	);

	// 5. Autolinks <https://...>
	text = text.replace(/<(https?:\/\/[^\s<>]+)>/gi, (_m, url: string) => {
		const safe = sanitizeUrl(url);
		if (!safe) {
			return escapeHtml(url);
		}
		ctx.linksCount += 1;
		const extAttr = ctx.options.externalLinksNewTab
			? ' target="_blank" rel="noreferrer noopener"'
			: '';
		return stash(`<a href="${escapeAttr(safe)}"${extAttr}>${escapeHtml(safe)}</a>`);
	});

	// 6. Hard line breaks (two trailing spaces or backslash before newline)
	text = text.replace(/(?: {2,}|\\)\n/g, () => stash('<br>'));

	text = renderInlineFormattingOnly(text, placeholders);
	return text;
}

function renderInlineFormattingOnly(raw: string, placeholders: string[]): string {
	let text = escapeHtml(raw);

	// Bold + italic
	text = text.replace(/\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/g, '<strong><em>$1</em></strong>');
	text = text.replace(/___(?=\S)([\s\S]*?\S)___/g, '<strong><em>$1</em></strong>');

	// Bold
	text = text.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>');
	text = text.replace(/(^|[^\p{L}\p{N}_])__(?=\S)([\s\S]*?\S)__(?=$|[^\p{L}\p{N}_])/gu, '$1<strong>$2</strong>');

	// Italic
	text = text.replace(/\*(?=\S)([^*\n]*?\S|\S)\*/g, '<em>$1</em>');
	text = text.replace(/(^|[^\p{L}\p{N}_])_(?=\S)([^_\n]*?\S|\S)_(?=$|[^\p{L}\p{N}_])/gu, '$1<em>$2</em>');

	// Strikethrough (GFM)
	text = text.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<s>$1</s>');

	// Restore stashed HTML placeholders
	return text.replace(/\uE000PH(\d+)\uE000/g, (_m, idx: string) => placeholders[Number(idx)] ?? '');
}

const STANDALONE_IMAGE_RE =
	/^!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)$/;
const HEADING_RE = /^(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
const HR_RE = /^(?:[-*_]\s*){3,}$/;
const FENCE_RE = /^(`{3,}|~{3,})([^\s`]*).*$/;
const LIST_ITEM_RE = /^(\s*)([-*+]|(\d+)[.)])\s+(.*)$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;

function isTableStart(lines: string[], index: number): boolean {
	if (index + 1 >= lines.length) {
		return false;
	}
	const header = lines[index];
	const separator = lines[index + 1];
	if (!header.includes('|')) {
		return false;
	}
	return TABLE_SEP_RE.test(separator);
}

function splitTableRow(line: string): string[] {
	let trimmed = line.trim();
	if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
	if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
	const cells: string[] = [];
	let current = '';
	for (let i = 0; i < trimmed.length; i += 1) {
		if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
			current += '|';
			i += 1;
		} else if (trimmed[i] === '|') {
			cells.push(current.trim());
			current = '';
		} else {
			current += trimmed[i];
		}
	}
	cells.push(current.trim());
	return cells;
}

type TableAlign = 'left' | 'center' | 'right' | null;

function parseTableAlignments(line: string): TableAlign[] {
	return splitTableRow(line).map((cell) => {
		const c = cell.trim();
		const left = c.startsWith(':');
		const right = c.endsWith(':');
		if (left && right) return 'center';
		if (right) return 'right';
		if (left) return 'left';
		return null;
	});
}

function renderTableCell(tag: 'th' | 'td', content: string, align: TableAlign, ctx: RenderContext): string {
	const inner = renderInline(content, ctx);
	if (align) {
		return `<${tag} class="has-text-align-${align}" data-align="${align}">${inner}</${tag}>`;
	}
	return `<${tag}>${inner}</${tag}>`;
}

interface ParsedListItem {
	text: string;
	children: ParsedList[];
}

interface ParsedList {
	ordered: boolean;
	start: number;
	indent: number;
	items: ParsedListItem[];
}

function getIndentWidth(spaces: string): number {
	return spaces.replace(/\t/g, '  ').length;
}

function parseListBlock(lines: string[], startIndex: number): { list: ParsedList; nextIndex: number } {
	const firstMatch = LIST_ITEM_RE.exec(lines[startIndex]);
	if (!firstMatch) {
		throw new Error('Invalid list block start');
	}
	const rootIndent = getIndentWidth(firstMatch[1]);
	const rootOrdered = Boolean(firstMatch[3]);
	const rootStart = rootOrdered ? Number.parseInt(firstMatch[3], 10) : 1;

	const root: ParsedList = {
		ordered: rootOrdered,
		start: rootStart,
		indent: rootIndent,
		items: [],
	};
	const stack: ParsedList[] = [root];

	let i = startIndex;
	while (i < lines.length) {
		const line = lines[i];
		if (line.trim() === '') {
			// Stop list on blank line unless next non-blank is a nested list item
			break;
		}
		const match = LIST_ITEM_RE.exec(line);
		if (!match) {
			break;
		}
		const indent = getIndentWidth(match[1]);
		const ordered = Boolean(match[3]);
		const start = ordered ? Number.parseInt(match[3], 10) : 1;
		const itemText = match[4].trim();

		// Pop deeper lists
		while (stack.length > 1 && indent < stack[stack.length - 1].indent) {
			stack.pop();
		}

		const top = stack[stack.length - 1];
		if (indent > top.indent && top.items.length > 0) {
			const nested: ParsedList = { ordered, start, indent, items: [{ text: itemText, children: [] }] };
			top.items[top.items.length - 1].children.push(nested);
			stack.push(nested);
		} else if (indent === top.indent && ordered === top.ordered) {
			top.items.push({ text: itemText, children: [] });
		} else if (indent === rootIndent && ordered !== rootOrdered && stack.length === 1) {
			// Switched between ul and ol at root level: end this list
			break;
		} else {
			top.items.push({ text: itemText, children: [] });
		}
		i += 1;
	}

	return { list: root, nextIndex: i };
}

function serializeList(list: ParsedList, ctx: RenderContext): string {
	const tag = list.ordered ? 'ol' : 'ul';
	const attrs: Record<string, unknown> = {};
	if (list.ordered) {
		attrs.ordered = true;
		if (list.start !== 1) {
			attrs.start = list.start;
		}
	}
	const startAttr = list.ordered && list.start !== 1 ? ` start="${list.start}"` : '';
	const itemsHtml = list.items
		.map((item) => {
			const textHtml = renderInline(item.text, ctx);
			const childrenHtml = item.children.map((child) => serializeList(child, ctx)).join('');
			return `<!-- wp:list-item -->\n<li>${textHtml}${childrenHtml}</li>\n<!-- /wp:list-item -->`;
		})
		.join('\n');

	return serializeBlock('list', `<${tag}${startAttr} class="wp-block-list">${itemsHtml}</${tag}>`, attrs);
}

function isBlockBoundary(lines: string[], index: number): boolean {
	const line = lines[index];
	const trimmed = line.trim();
	if (!trimmed) return true;
	if (HEADING_RE.test(trimmed)) return true;
	if (FENCE_RE.test(trimmed)) return true;
	if (HR_RE.test(trimmed)) return true;
	if (trimmed.startsWith('>')) return true;
	if (LIST_ITEM_RE.test(line)) return true;
	if (STANDALONE_IMAGE_RE.test(trimmed)) return true;
	if (isTableStart(lines, index)) return true;
	return false;
}

function parseLinesToBlocks(lines: string[], ctx: RenderContext): string[] {
	const blocks: string[] = [];
	let i = 0;

	while (i < lines.length) {
		const rawLine = lines[i];
		const trimmed = rawLine.trim();

		if (!trimmed) {
			i += 1;
			continue;
		}

		// Fenced code block
		const fenceMatch = FENCE_RE.exec(trimmed);
		if (fenceMatch) {
			const marker = fenceMatch[1];
			const markerChar = marker[0];
			const markerLen = marker.length;
			const lang = fenceMatch[2].trim();
			const codeLines: string[] = [];
			i += 1;
			while (i < lines.length) {
				const closeTrimmed = lines[i].trim();
				if (
					closeTrimmed.startsWith(markerChar.repeat(markerLen)) &&
					closeTrimmed.replace(new RegExp(`^${markerChar}+`), '').trim() === ''
				) {
					i += 1;
					break;
				}
				codeLines.push(lines[i]);
				i += 1;
			}
			const escapedCode = escapeHtml(codeLines.join('\n'));
			const langClass =
				ctx.options.includeCodeLanguageClass && lang && /^[a-zA-Z0-9_+-]+$/.test(lang)
					? ` class="language-${lang}"`
					: '';
			blocks.push(
				serializeBlock('code', `<pre class="wp-block-code"><code${langClass}>${escapedCode}</code></pre>`),
			);
			continue;
		}

		// Heading
		const headingMatch = HEADING_RE.exec(trimmed);
		if (headingMatch) {
			const rawLevel = headingMatch[1].length;
			const rawText = (headingMatch[2] ?? '').trim();
			const inlineHtml = renderInline(rawText, ctx);
			const plainText = stripInlineHtml(inlineHtml);

			if (rawLevel === 1 && !ctx.h1Seen) {
				ctx.h1Seen = true;
				if (!ctx.extractedTitle && plainText) {
					ctx.extractedTitle = plainText;
				}
				if (ctx.options.stripFirstH1) {
					i += 1;
					continue;
				}
			}

			const level = ctx.options.shiftHeadings ? Math.min(6, rawLevel + 1) : rawLevel;
			const attrs: Record<string, unknown> = {};
			if (level !== 2) {
				attrs.level = level;
			}
			let idAttr = '';
			let headingId: string | undefined;
			if (ctx.options.generateHeadingIds) {
				headingId = slugifyHeading(plainText, ctx.usedIds);
				idAttr = ` id="${escapeAttr(headingId)}"`;
			}
			ctx.headings.push(headingId ? { level, text: plainText, id: headingId } : { level, text: plainText });
			blocks.push(
				serializeBlock('heading', `<h${level} class="wp-block-heading"${idAttr}>${inlineHtml}</h${level}>`, attrs),
			);
			i += 1;
			continue;
		}

		// Horizontal rule / separator
		if (HR_RE.test(trimmed)) {
			blocks.push(
				serializeBlock('separator', '<hr class="wp-block-separator has-alpha-channel-opacity"/>'),
			);
			i += 1;
			continue;
		}

		// Blockquote
		if (trimmed.startsWith('>')) {
			const quoteLines: string[] = [];
			while (i < lines.length && lines[i].trim().startsWith('>')) {
				quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
				i += 1;
			}
			const innerBlocks = parseLinesToBlocks(quoteLines, ctx).join('\n\n');
			blocks.push(
				serializeBlock('quote', `<blockquote class="wp-block-quote">${innerBlocks}</blockquote>`),
			);
			continue;
		}

		// Table (GFM)
		if (isTableStart(lines, i)) {
			const headerCells = splitTableRow(lines[i]);
			const alignments = parseTableAlignments(lines[i + 1]);
			i += 2;
			const bodyRows: string[][] = [];
			while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
				bodyRows.push(splitTableRow(lines[i]));
				i += 1;
			}
			const colCount = Math.max(headerCells.length, alignments.length);
			const headHtml = Array.from({ length: colCount }, (_v, c) =>
				renderTableCell('th', headerCells[c] ?? '', alignments[c] ?? null, ctx),
			).join('');
			const bodyHtml = bodyRows
				.map((row) => {
					const tds = Array.from({ length: colCount }, (_v, c) =>
						renderTableCell('td', row[c] ?? '', alignments[c] ?? null, ctx),
					).join('');
					return `<tr>${tds}</tr>`;
				})
				.join('');
			const tbodyPart = bodyHtml ? `<tbody>${bodyHtml}</tbody>` : '<tbody></tbody>';
			blocks.push(
				serializeBlock(
					'table',
					`<figure class="wp-block-table"><table class="has-fixed-layout"><thead><tr>${headHtml}</tr></thead>${tbodyPart}</table></figure>`,
				),
			);
			continue;
		}

		// List
		if (LIST_ITEM_RE.test(rawLine)) {
			const { list, nextIndex } = parseListBlock(lines, i);
			blocks.push(serializeList(list, ctx));
			i = nextIndex;
			continue;
		}

		// Standalone image
		const imgMatch = STANDALONE_IMAGE_RE.exec(trimmed);
		if (imgMatch) {
			const alt = imgMatch[1];
			const safe = sanitizeUrl(imgMatch[2]);
			const caption = imgMatch[3] ?? imgMatch[4] ?? '';
			if (safe) {
				ctx.imagesCount += 1;
				const captionHtml = caption
					? `<figcaption class="wp-element-caption">${renderInline(caption, ctx)}</figcaption>`
					: '';
				blocks.push(
					serializeBlock(
						'image',
						`<figure class="wp-block-image"><img src="${escapeAttr(safe)}" alt="${escapeAttr(alt)}"/>${captionHtml}</figure>`,
					),
				);
			}
			i += 1;
			continue;
		}

		// Paragraph
		const paraLines: string[] = [rawLine];
		i += 1;
		while (i < lines.length && !isBlockBoundary(lines, i)) {
			paraLines.push(lines[i]);
			i += 1;
		}
		const joined = paraLines.join('\n').trim();
		const paraHtml = renderInline(joined, ctx);
		blocks.push(serializeBlock('paragraph', `<p>${paraHtml}</p>`));
	}

	return blocks;
}

export function markdownToBlocks(
	markdown: string,
	rawOptions: MarkdownToBlocksOptions = {},
): MarkdownToBlocksResult {
	const options: Required<MarkdownToBlocksOptions> = {
		parseFrontmatter: rawOptions.parseFrontmatter ?? true,
		stripFirstH1: rawOptions.stripFirstH1 ?? false,
		shiftHeadings: rawOptions.shiftHeadings ?? false,
		generateHeadingIds: rawOptions.generateHeadingIds ?? false,
		externalLinksNewTab: rawOptions.externalLinksNewTab ?? false,
		includeCodeLanguageClass: rawOptions.includeCodeLanguageClass ?? false,
		includeStats: rawOptions.includeStats ?? true,
	};

	const normalized = normalizeNewlines(markdown ?? '');
	let body = normalized;
	let frontmatter: Record<string, string | string[] | boolean | number> | undefined;

	if (options.parseFrontmatter) {
		const fm = parseFrontmatter(normalized);
		if (fm.hasFrontmatter) {
			frontmatter = fm.frontmatter;
			body = fm.body;
		}
	}

	const ctx: RenderContext = {
		options,
		usedIds: new Set<string>(),
		headings: [],
		extractedTitle:
			frontmatter && typeof frontmatter.title === 'string' && frontmatter.title.trim()
				? frontmatter.title.trim()
				: undefined,
		h1Seen: false,
		imagesCount: 0,
		linksCount: 0,
	};

	const blocks = parseLinesToBlocks(body.split('\n'), ctx);
	const content = blocks.join('\n\n');

	const result: MarkdownToBlocksResult = {
		content,
		blocksCount: blocks.length,
	};

	if (ctx.extractedTitle !== undefined) {
		result.extractedTitle = ctx.extractedTitle;
	}
	if (frontmatter !== undefined) {
		result.frontmatter = frontmatter;
	}
	if (options.includeStats) {
		const plain = stripHtmlTags(content);
		const words = countWords(plain);
		result.headings = ctx.headings;
		result.wordCount = words;
		result.readingTimeMinutes = estimateReadingTime(words);
		result.imagesCount = ctx.imagesCount;
		result.linksCount = ctx.linksCount;
	}

	return result;
}
