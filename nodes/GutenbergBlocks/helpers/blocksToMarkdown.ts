import { parseBlocks, type ParsedBlock } from './blocksParser';
import {
	countWords,
	decodeHtmlEntities,
	estimateReadingTime,
	formatFrontmatter,
	getAttr,
	stripHtmlTags,
	stripInlineHtml,
} from './utils';

export interface BlocksToMarkdownOptions {
	preserveHtmlBlocks?: boolean;
	prependFrontmatter?: boolean;
	frontmatterTitle?: string;
	frontmatterSlug?: string;
	frontmatterExcerpt?: string;
	frontmatterDate?: string;
	includeStats?: boolean;
}

export interface BlocksToMarkdownResult {
	markdown: string;
	wordCount?: number;
	readingTimeMinutes?: number;
}

export function inlineHtmlToMarkdown(html: string): string {
	let text = html;

	// Strip comments
	text = text.replace(/<!--[\s\S]*?-->/g, '');

	// Protect inline <code>
	const codeStash: string[] = [];
	text = text.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
		const decoded = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ''));
		const fence = decoded.includes('`') ? '``' : '`';
		const pad = decoded.startsWith('`') || decoded.endsWith('`') ? ' ' : '';
		const idx = codeStash.length;
		codeStash.push(`${fence}${pad}${decoded}${pad}${fence}`);
		return `\uE000IC${idx}\uE000`;
	});

	// Line breaks
	text = text.replace(/<br\s*\/?>/gi, '  \n');

	// Images
	text = text.replace(/<img\b[^>]*>/gi, (tag) => {
		const src = getAttr(tag, 'src');
		const alt = getAttr(tag, 'alt');
		const title = getAttr(tag, 'title');
		if (!src) return alt;
		return title ? `![${alt}](${src} "${title.replace(/"/g, '\\"')}")` : `![${alt}](${src})`;
	});

	// Links
	text = text.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs: string, inner: string) => {
		const href = getAttr(`<a ${attrs}>`, 'href');
		const label = inlineHtmlToMarkdown(inner).trim();
		if (!href) return label;
		const title = getAttr(`<a ${attrs}>`, 'title');
		const titlePart = title ? ` "${title.replace(/"/g, '\\"')}"` : '';
		return `[${label || href}](${href}${titlePart})`;
	});

	// Bold
	text = text.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, inner: string) => {
		const clean = inner.trim();
		return clean ? `**${clean}**` : '';
	});

	// Italic
	text = text.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, inner: string) => {
		const clean = inner.trim();
		return clean ? `*${clean}*` : '';
	});

	// Strikethrough
	text = text.replace(/<(s|del|strike)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, inner: string) => {
		const clean = inner.trim();
		return clean ? `~~${clean}~~` : '';
	});

	// Remove remaining inline tags (span, mark, sup, sub, etc.)
	text = text.replace(/<[^>]+>/g, '');
	text = decodeHtmlEntities(text);

	// Restore inline code
	text = text.replace(/\uE000IC(\d+)\uE000/g, (_m, idx: string) => codeStash[Number(idx)] ?? '');

	return text.replace(/[ \t]{2,}(?!\n)/g, ' ').replace(/\n[ \t]+/g, '\n');
}

function renderListFromBlock(block: ParsedBlock, depth: number, opts: BlocksToMarkdownOptions): string {
	const ordered = block.attrs.ordered === true || /^\s*<ol\b/i.test(block.innerHTML);
	const start = typeof block.attrs.start === 'number' ? block.attrs.start : 1;
	const indent = '  '.repeat(depth);

	if (block.innerBlocks.length > 0) {
		return block.innerBlocks
			.map((child, idx) => {
				const marker = ordered ? `${start + idx}.` : '-';
				// Strip outer <li>...</li>
				const liInner = child.innerHTML
					.replace(/^\s*<li\b[^>]*>/i, '')
					.replace(/<\/li>\s*$/i, '');
				const lineText = inlineHtmlToMarkdown(liInner).trim();
				const nested = child.innerBlocks
					.map((grand) =>
						grand.blockName === 'core/list'
							? renderListFromBlock(grand, depth + 1, opts)
							: blockToMarkdown(grand, opts),
					)
					.filter(Boolean)
					.join('\n');
				return nested ? `${indent}${marker} ${lineText}\n${nested}` : `${indent}${marker} ${lineText}`;
			})
			.join('\n');
	}

	// Legacy WordPress list block (no wp:list-item inner blocks)
	const items: string[] = [];
	const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
	let match: RegExpExecArray | null;
	let idx = 0;
	while ((match = liRe.exec(block.innerHTML)) !== null) {
		const marker = ordered ? `${start + idx}.` : '-';
		items.push(`${indent}${marker} ${inlineHtmlToMarkdown(match[1]).trim()}`);
		idx += 1;
	}
	return items.join('\n');
}

function renderTableFromHtml(html: string): string {
	const rows: string[][] = [];
	const alignments: string[] = [];
	let hasThead = false;

	const parseTr = (trHtml: string, captureAlign: boolean): string[] => {
		const cells: string[] = [];
		const cellRe = /<(th|td)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
		let cm: RegExpExecArray | null;
		while ((cm = cellRe.exec(trHtml)) !== null) {
			const attrs = cm[2];
			if (captureAlign) {
				const align = getAttr(`<td ${attrs}>`, 'data-align').toLowerCase();
				if (align === 'center' || attrs.includes('has-text-align-center')) {
					alignments.push(':---:');
				} else if (align === 'right' || attrs.includes('has-text-align-right')) {
					alignments.push('---:');
				} else if (align === 'left' || attrs.includes('has-text-align-left')) {
					alignments.push(':---');
				} else {
					alignments.push('---');
				}
			}
			const md = inlineHtmlToMarkdown(cm[3]).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim();
			cells.push(md);
		}
		return cells;
	};

	const theadMatch = /<thead\b[^>]*>([\s\S]*?)<\/thead>/i.exec(html);
	if (theadMatch) {
		const trMatch = /<tr\b[^>]*>([\s\S]*?)<\/tr>/i.exec(theadMatch[1]);
		if (trMatch) {
			rows.push(parseTr(trMatch[1], true));
			hasThead = true;
		}
	}

	const tbodyMatch = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i.exec(html);
	const bodySource = tbodyMatch ? tbodyMatch[1] : html;
	const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
	let tm: RegExpExecArray | null;
	let first = !hasThead;
	while ((tm = trRe.exec(bodySource)) !== null) {
		if (hasThead && !tbodyMatch && /<th\b/i.test(tm[1])) {
			continue;
		}
		rows.push(parseTr(tm[1], first));
		first = false;
	}

	if (rows.length === 0) {
		return '';
	}
	const colCount = Math.max(...rows.map((r) => r.length));
	const padRow = (r: string[]) => Array.from({ length: colCount }, (_v, i) => r[i] ?? '');
	const header = `| ${padRow(rows[0]).join(' | ')} |`;
	const sep = `| ${Array.from({ length: colCount }, (_v, i) => alignments[i] ?? '---').join(' | ')} |`;
	const body = rows.slice(1).map((r) => `| ${padRow(r).join(' | ')} |`);
	return [header, sep, ...body].join('\n');
}

function renderImageFromBlock(block: ParsedBlock): string {
	const imgMatch = /<img\b[^>]*>/i.exec(block.innerHTML);
	if (!imgMatch) {
		return '';
	}
	const src = getAttr(imgMatch[0], 'src');
	if (!src) {
		return '';
	}
	const alt = getAttr(imgMatch[0], 'alt');
	const capMatch = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(block.innerHTML);
	const caption = capMatch ? stripInlineHtml(capMatch[1]) : getAttr(imgMatch[0], 'title');
	const titlePart = caption ? ` "${caption.replace(/"/g, '\\"')}"` : '';
	return `![${alt}](${src}${titlePart})`;
}

function fallbackHtmlToMarkdown(html: string, opts: BlocksToMarkdownOptions): string {
	const trimmed = html.trim();
	if (!trimmed) {
		return '';
	}
	// Convert common rendered HTML elements when no Gutenberg comments are present
	let out = trimmed
		.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
		.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

	out = out.replace(/<pre\b[^>]*>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/gi, (_m, attrs: string, code: string) => {
		const langMatch = /language-([a-zA-Z0-9_+-]+)/.exec(attrs);
		const lang = langMatch ? langMatch[1] : '';
		return `\n\n\`\`\`${lang}\n${decodeHtmlEntities(code.replace(/<[^>]+>/g, ''))}\n\`\`\`\n\n`;
	});

	out = out.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tbl) => `\n\n${renderTableFromHtml(tbl)}\n\n`);

	out = out.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl: string, inner: string) => {
		return `\n\n${'#'.repeat(Number(lvl))} ${inlineHtmlToMarkdown(inner).trim()}\n\n`;
	});

	out = out.replace(/<hr\b[^>]*\/?>/gi, '\n\n---\n\n');

	out = out.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
		const body = fallbackHtmlToMarkdown(inner, opts);
		return `\n\n${body
			.split('\n')
			.map((l) => (l.trim() ? `> ${l}` : '>'))
			.join('\n')}\n\n`;
	});

	out = out.replace(/<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, tag: string, inner: string) => {
		const ordered = tag.toLowerCase() === 'ol';
		const lines: string[] = [];
		const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
		let lm: RegExpExecArray | null;
		let idx = 1;
		while ((lm = liRe.exec(inner)) !== null) {
			const marker = ordered ? `${idx}.` : '-';
			lines.push(`${marker} ${inlineHtmlToMarkdown(lm[1]).trim()}`);
			idx += 1;
		}
		return `\n\n${lines.join('\n')}\n\n`;
	});

	out = out.replace(/<figure\b[^>]*>([\s\S]*?)<\/figure>/gi, (fig) => {
		const imgMd = renderImageFromBlock({
			blockName: 'core/image',
			attrs: {},
			innerHTML: fig,
			innerBlocks: [],
			text: '',
		});
		return imgMd ? `\n\n${imgMd}\n\n` : `\n\n${inlineHtmlToMarkdown(fig).trim()}\n\n`;
	});

	out = out.replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_m, inner: string) => {
		const content = inlineHtmlToMarkdown(inner).trim();
		return content ? `\n\n${content}\n\n` : '';
	});

	// Convert any remaining inline markup
	const segments = out.split(/(```[\s\S]*?```)/g);
	out = segments
		.map((seg, i) => (i % 2 === 1 ? seg : inlineHtmlToMarkdown(seg)))
		.join('');

	return out
		.replace(/[ \t]+\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

function blockToMarkdown(block: ParsedBlock, opts: BlocksToMarkdownOptions): string {
	switch (block.blockName) {
		case 'core/heading': {
			const levelFromAttr = typeof block.attrs.level === 'number' ? block.attrs.level : undefined;
			const tagMatch = /<h([1-6])\b/i.exec(block.innerHTML);
			const level = levelFromAttr ?? (tagMatch ? Number(tagMatch[1]) : 2);
			const inner = block.innerHTML
				.replace(/^\s*<h[1-6]\b[^>]*>/i, '')
				.replace(/<\/h[1-6]>\s*$/i, '');
			return `${'#'.repeat(Math.min(6, Math.max(1, level)))} ${inlineHtmlToMarkdown(inner).trim()}`;
		}
		case 'core/paragraph': {
			const inner = block.innerHTML
				.replace(/^\s*<p\b[^>]*>/i, '')
				.replace(/<\/p>\s*$/i, '');
			return inlineHtmlToMarkdown(inner).trim();
		}
		case 'core/list':
			return renderListFromBlock(block, 0, opts);
		case 'core/quote':
		case 'core/pullquote': {
			const body =
				block.innerBlocks.length > 0
					? block.innerBlocks
							.map((b) => blockToMarkdown(b, opts))
							.filter(Boolean)
							.join('\n\n')
					: fallbackHtmlToMarkdown(block.innerHTML, opts);
			return body
				.split('\n')
				.map((line) => (line.trim() ? `> ${line}` : '>'))
				.join('\n');
		}
		case 'core/code':
		case 'core/preformatted': {
			const codeMatch = /<code\b([^>]*)>([\s\S]*?)<\/code>/i.exec(block.innerHTML);
			const attrs = codeMatch ? codeMatch[1] : '';
			const langMatch = /language-([a-zA-Z0-9_+-]+)/.exec(attrs);
			const lang = langMatch ? langMatch[1] : '';
			const rawCode = codeMatch
				? codeMatch[2]
				: block.innerHTML.replace(/^\s*<pre\b[^>]*>/i, '').replace(/<\/pre>\s*$/i, '');
			const decoded = decodeHtmlEntities(rawCode.replace(/<[^>]+>/g, ''));
			const fence = decoded.includes('```') ? '~~~~' : '```';
			return `${fence}${lang}\n${decoded}\n${fence}`;
		}
		case 'core/image':
			return renderImageFromBlock(block);
		case 'core/table':
			return renderTableFromHtml(block.innerHTML);
		case 'core/separator':
			return '---';
		case 'core/spacer':
			return '';
		case 'core/button': {
			const aMatch = /<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(block.innerHTML);
			if (!aMatch) return stripInlineHtml(block.innerHTML);
			const href = getAttr(`<a ${aMatch[1]}>`, 'href');
			const label = stripInlineHtml(aMatch[2]);
			return href ? `[${label || href}](${href})` : label;
		}
		case 'core/buttons':
			return block.innerBlocks
				.map((b) => blockToMarkdown(b, opts))
				.filter(Boolean)
				.join(' · ');
		case 'core/details': {
			const summaryMatch = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(block.innerHTML);
			const summary = summaryMatch ? stripInlineHtml(summaryMatch[1]) : '';
			const rest = block.innerHTML
				.replace(/<summary\b[^>]*>[\s\S]*?<\/summary>/i, '')
				.replace(/^\s*<details\b[^>]*>/i, '')
				.replace(/<\/details>\s*$/i, '');
			const body =
				block.innerBlocks.length > 0
					? block.innerBlocks
							.map((b) => blockToMarkdown(b, opts))
							.filter(Boolean)
							.join('\n\n')
					: fallbackHtmlToMarkdown(rest, opts);
			return [summary ? `**${summary}**` : '', body].filter(Boolean).join('\n\n');
		}
		case 'core/embed': {
			const url = typeof block.attrs.url === 'string' ? block.attrs.url : stripInlineHtml(block.innerHTML);
			return url ? `[${url}](${url})` : '';
		}
		case 'core/html':
			return opts.preserveHtmlBlocks ? block.innerHTML.trim() : '';
		case 'core/shortcode':
			return block.innerHTML.trim();
		case 'core/group':
		case 'core/columns':
		case 'core/column':
		case 'core/cover':
		case 'core/media-text':
			if (block.innerBlocks.length > 0) {
				return block.innerBlocks
					.map((b) => blockToMarkdown(b, opts))
					.filter(Boolean)
					.join('\n\n');
			}
			return fallbackHtmlToMarkdown(block.innerHTML, opts);
		default:
			if (block.innerBlocks.length > 0) {
				return block.innerBlocks
					.map((b) => blockToMarkdown(b, opts))
					.filter(Boolean)
					.join('\n\n');
			}
			if (opts.preserveHtmlBlocks && block.blockName !== 'core/freeform') {
				return block.innerHTML.trim();
			}
			return fallbackHtmlToMarkdown(block.innerHTML, opts);
	}
}

export function blocksToMarkdown(
	input: string,
	options: BlocksToMarkdownOptions = {},
): BlocksToMarkdownResult {
	const source = input ?? '';
	const hasGutenbergComments = /<!--\s+wp:/.test(source);

	let body: string;
	if (hasGutenbergComments) {
		const blocks = parseBlocks(source, true);
		body = blocks
			.map((b) => blockToMarkdown(b, options))
			.filter((part) => part.trim() !== '')
			.join('\n\n');
	} else {
		body = fallbackHtmlToMarkdown(source, options);
	}

	let frontmatter = '';
	if (options.prependFrontmatter) {
		frontmatter = formatFrontmatter({
			title: options.frontmatterTitle,
			slug: options.frontmatterSlug,
			excerpt: options.frontmatterExcerpt,
			date: options.frontmatterDate,
		});
	}

	const markdown = `${frontmatter}${body.trim()}`.trim();
	const result: BlocksToMarkdownResult = { markdown };

	if (options.includeStats ?? true) {
		const words = countWords(stripHtmlTags(body));
		result.wordCount = words;
		result.readingTimeMinutes = estimateReadingTime(words);
	}

	return result;
}
