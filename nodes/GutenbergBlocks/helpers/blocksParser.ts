import { countWords, estimateReadingTime, getAttr, stripHtmlTags, stripInlineHtml } from './utils';

export interface ParsedBlock {
	blockName: string;
	attrs: Record<string, unknown>;
	innerHTML: string;
	innerBlocks: ParsedBlock[];
	text: string;
}

interface StackFrame {
	block: ParsedBlock;
	shortName: string;
	tokenStart: number;
	contentStart: number;
	htmlChunks: string[];
	lastCursor: number;
}

const BLOCK_COMMENT_RE =
	/<!--\s+(\/)?wp:([a-z][a-z0-9_-]*\/)?([a-z][a-z0-9_-]*)\s+(?:(\{[\s\S]*?\})\s+)?(\/)?-->/g;

function safeParseJson(raw?: string): Record<string, unknown> {
	if (!raw) {
		return {};
	}
	try {
		const parsed: unknown = JSON.parse(raw);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
		return {};
	} catch {
		return {};
	}
}

export function parseBlocks(input: string, includeFreeform = false): ParsedBlock[] {
	const source = input ?? '';
	const root: ParsedBlock[] = [];
	const stack: StackFrame[] = [];
	BLOCK_COMMENT_RE.lastIndex = 0;

	let topCursor = 0;
	let match: RegExpExecArray | null;

	const pushFreeform = (fragment: string) => {
		if (!includeFreeform) {
			return;
		}
		const trimmed = fragment.trim();
		if (!trimmed) {
			return;
		}
		root.push({
			blockName: 'core/freeform',
			attrs: {},
			innerHTML: trimmed,
			innerBlocks: [],
			text: stripHtmlTags(trimmed),
		});
	};

	while ((match = BLOCK_COMMENT_RE.exec(source)) !== null) {
		const isClosing = Boolean(match[1]);
		const namespace = match[2] ?? '';
		const name = match[3];
		const rawAttrs = match[4];
		const isSelfClosing = Boolean(match[5]);
		const shortName = `${namespace}${name}`;
		const fullName = namespace ? shortName : `core/${name}`;
		const tokenStart = match.index;
		const tokenEnd = BLOCK_COMMENT_RE.lastIndex;

		if (isSelfClosing) {
			const voidBlock: ParsedBlock = {
				blockName: fullName,
				attrs: safeParseJson(rawAttrs),
				innerHTML: '',
				innerBlocks: [],
				text: '',
			};
			if (stack.length > 0) {
				const parent = stack[stack.length - 1];
				parent.htmlChunks.push(source.slice(parent.lastCursor, tokenStart));
				parent.lastCursor = tokenEnd;
				parent.block.innerBlocks.push(voidBlock);
			} else {
				pushFreeform(source.slice(topCursor, tokenStart));
				topCursor = tokenEnd;
				root.push(voidBlock);
			}
			continue;
		}

		if (!isClosing) {
			if (stack.length === 0) {
				pushFreeform(source.slice(topCursor, tokenStart));
			}
			const block: ParsedBlock = {
				blockName: fullName,
				attrs: safeParseJson(rawAttrs),
				innerHTML: '',
				innerBlocks: [],
				text: '',
			};
			stack.push({
				block,
				shortName,
				tokenStart,
				contentStart: tokenEnd,
				htmlChunks: [],
				lastCursor: tokenEnd,
			});
			continue;
		}

		// Closing comment: find nearest matching open block
		let matchIdx = -1;
		for (let i = stack.length - 1; i >= 0; i -= 1) {
			if (stack[i].shortName === shortName) {
				matchIdx = i;
				break;
			}
		}
		if (matchIdx === -1) {
			continue;
		}

		// Unwind any unclosed inner blocks cleanly
		while (stack.length - 1 > matchIdx) {
			const orphan = stack.pop()!;
			orphan.htmlChunks.push(source.slice(orphan.lastCursor, tokenStart));
			orphan.block.innerHTML = orphan.htmlChunks.join('').trim();
			orphan.block.text = stripHtmlTags(source.slice(orphan.contentStart, tokenStart));
			stack[stack.length - 1].block.innerBlocks.push(orphan.block);
		}

		const frame = stack.pop()!;
		frame.htmlChunks.push(source.slice(frame.lastCursor, tokenStart));
		frame.block.innerHTML = frame.htmlChunks.join('').trim();
		frame.block.text = stripHtmlTags(source.slice(frame.contentStart, tokenStart));

		if (stack.length > 0) {
			const parent = stack[stack.length - 1];
			parent.htmlChunks.push(source.slice(parent.lastCursor, frame.tokenStart));
			parent.lastCursor = tokenEnd;
			parent.block.innerBlocks.push(frame.block);
		} else {
			root.push(frame.block);
			topCursor = tokenEnd;
		}
	}

	// Flush any remaining unclosed stack frames
	while (stack.length > 0) {
		const frame = stack.pop()!;
		frame.block.innerHTML = source.slice(frame.contentStart).trim();
		frame.block.text = stripHtmlTags(frame.block.innerHTML);
		if (stack.length > 0) {
			stack[stack.length - 1].block.innerBlocks.push(frame.block);
		} else {
			root.push(frame.block);
		}
		topCursor = source.length;
	}

	pushFreeform(source.slice(topCursor));
	return root;
}

export function flattenBlocks(blocks: ParsedBlock[]): ParsedBlock[] {
	const result: ParsedBlock[] = [];
	const visit = (list: ParsedBlock[]) => {
		for (const block of list) {
			result.push(block);
			if (block.innerBlocks.length > 0) {
				visit(block.innerBlocks);
			}
		}
	};
	visit(blocks);
	return result;
}

export interface BlocksSummary {
	topLevelBlocks: number;
	totalBlocks: number;
	blockTypes: Record<string, number>;
	wordCount: number;
	readingTimeMinutes: number;
	headings: Array<{ level: number; text: string }>;
	images: Array<{ src: string; alt: string; missingAlt: boolean }>;
	links: Array<{ href: string; text: string }>;
}

export function summarizeBlocks(blocks: ParsedBlock[], rawSource: string): BlocksSummary {
	const all = flattenBlocks(blocks);
	const blockTypes: Record<string, number> = {};
	const headings: Array<{ level: number; text: string }> = [];

	for (const block of all) {
		blockTypes[block.blockName] = (blockTypes[block.blockName] ?? 0) + 1;
		if (block.blockName === 'core/heading') {
			const level = typeof block.attrs.level === 'number' ? block.attrs.level : 2;
			headings.push({ level, text: block.text });
		}
	}

	const images: Array<{ src: string; alt: string; missingAlt: boolean }> = [];
	const imgRe = /<img\b[^>]*>/gi;
	let imgMatch: RegExpExecArray | null;
	while ((imgMatch = imgRe.exec(rawSource)) !== null) {
		const src = getAttr(imgMatch[0], 'src');
		const alt = getAttr(imgMatch[0], 'alt');
		images.push({ src, alt, missingAlt: alt.trim() === '' });
	}

	const links: Array<{ href: string; text: string }> = [];
	const linkRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
	let linkMatch: RegExpExecArray | null;
	while ((linkMatch = linkRe.exec(rawSource)) !== null) {
		const href = getAttr(`<a ${linkMatch[1]}>`, 'href');
		const text = stripInlineHtml(linkMatch[2]);
		links.push({ href, text });
	}

	const wordCount = countWords(stripHtmlTags(rawSource));
	return {
		topLevelBlocks: blocks.length,
		totalBlocks: all.length,
		blockTypes,
		wordCount,
		readingTimeMinutes: estimateReadingTime(wordCount),
		headings,
		images,
		links,
	};
}
