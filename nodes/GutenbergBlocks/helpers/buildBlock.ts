import { markdownToBlocks } from './markdownToBlocks';
import { escapeAttr, escapeHtml, isValidHexColor, sanitizeUrl, serializeBlock } from './utils';

export interface ButtonInput {
	text: string;
	url: string;
	openInNewTab?: boolean;
	isOutline?: boolean;
	backgroundColor?: string;
	textColor?: string;
}

export interface FaqItemInput {
	question: string;
	answer: string;
}

export function buildButtonsBlock(buttons: ButtonInput[], justification = 'left'): string {
	const inner = buttons
		.filter((b) => b.text && b.text.trim())
		.map((b) => {
			const safeUrl = sanitizeUrl(b.url || '');
			const attrs: Record<string, unknown> = {};
			const wrapperClasses = ['wp-block-button'];
			const linkClasses = ['wp-block-button__link', 'wp-element-button'];
			const styles: string[] = [];

			if (b.isOutline) {
				wrapperClasses.push('is-style-outline');
				attrs.className = 'is-style-outline';
			}

			const colorStyle: Record<string, string> = {};
			if (b.backgroundColor && isValidHexColor(b.backgroundColor)) {
				const bg = b.backgroundColor.trim();
				colorStyle.background = bg;
				linkClasses.push('has-background');
				styles.push(`background-color:${bg}`);
			}
			if (b.textColor && isValidHexColor(b.textColor)) {
				const fg = b.textColor.trim();
				colorStyle.text = fg;
				linkClasses.push('has-text-color');
				styles.push(`color:${fg}`);
			}
			if (Object.keys(colorStyle).length > 0) {
				attrs.style = { color: colorStyle };
			}

			const hrefAttr = safeUrl ? ` href="${escapeAttr(safeUrl)}"` : '';
			const styleAttr = styles.length > 0 ? ` style="${escapeAttr(styles.join(';'))}"` : '';
			const targetAttr =
				safeUrl && b.openInNewTab ? ' target="_blank" rel="noreferrer noopener"' : '';

			const html = `<div class="${wrapperClasses.join(' ')}"><a class="${linkClasses.join(' ')}"${hrefAttr}${styleAttr}${targetAttr}>${escapeHtml(b.text.trim())}</a></div>`;
			return serializeBlock('button', html, attrs);
		})
		.join('\n\n');

	const groupAttrs: Record<string, unknown> = {};
	if (justification === 'center' || justification === 'right' || justification === 'space-between') {
		groupAttrs.layout = { type: 'flex', justifyContent: justification };
	}

	return serializeBlock('buttons', `<div class="wp-block-buttons">${inner}</div>`, groupAttrs);
}

export function buildImageBlock(params: {
	url: string;
	alt?: string;
	caption?: string;
	attachmentId?: number;
	sizeSlug?: string;
	align?: string;
}): string {
	const safeUrl = sanitizeUrl(params.url);
	if (!safeUrl) {
		throw new Error('Image URL is empty or uses an unsupported URL scheme');
	}
	const attrs: Record<string, unknown> = {};
	const figureClasses = ['wp-block-image'];
	const imgClasses: string[] = [];

	if (params.attachmentId && params.attachmentId > 0) {
		attrs.id = Math.trunc(params.attachmentId);
		imgClasses.push(`wp-image-${Math.trunc(params.attachmentId)}`);
	}
	if (params.sizeSlug && params.sizeSlug.trim()) {
		const slug = params.sizeSlug.trim();
		attrs.sizeSlug = slug;
		figureClasses.push(`size-${slug}`);
	}
	if (params.align && ['left', 'center', 'right', 'wide', 'full'].includes(params.align)) {
		attrs.align = params.align;
		figureClasses.push(`align${params.align}`);
	}

	const imgClassAttr = imgClasses.length > 0 ? ` class="${escapeAttr(imgClasses.join(' '))}"` : '';
	const altAttr = escapeAttr((params.alt ?? '').trim());
	const captionHtml =
		params.caption && params.caption.trim()
			? `<figcaption class="wp-element-caption">${escapeHtml(params.caption.trim())}</figcaption>`
			: '';

	const html = `<figure class="${escapeAttr(figureClasses.join(' '))}"><img src="${escapeAttr(safeUrl)}" alt="${altAttr}"${imgClassAttr}/>${captionHtml}</figure>`;
	return serializeBlock('image', html, attrs);
}

export function buildDetailsBlock(summary: string, bodyMarkdown: string, showContent = false): string {
	const attrs: Record<string, unknown> = showContent ? { showContent: true } : {};
	const openAttr = showContent ? ' open' : '';
	const converted = markdownToBlocks(bodyMarkdown, {
		parseFrontmatter: false,
		includeStats: false,
	}).content;
	const inner =
		converted || serializeBlock('paragraph', '<p></p>');
	const html = `<details class="wp-block-details"${openAttr}><summary>${escapeHtml(summary.trim())}</summary>${inner}</details>`;
	return serializeBlock('details', html, attrs);
}

export function buildFaqBlocks(items: FaqItemInput[]): string {
	return items
		.filter((item) => item.question && item.question.trim())
		.map((item) => buildDetailsBlock(item.question, item.answer ?? '', false))
		.join('\n\n');
}

function detectEmbedProvider(url: string): { slug: string; type: string } | null {
	const lower = url.toLowerCase();
	if (lower.includes('youtube.com/') || lower.includes('youtu.be/')) {
		return { slug: 'youtube', type: 'video' };
	}
	if (lower.includes('vimeo.com/')) {
		return { slug: 'vimeo', type: 'video' };
	}
	if (lower.includes('twitter.com/') || lower.includes('x.com/')) {
		return { slug: 'twitter', type: 'rich' };
	}
	if (lower.includes('spotify.com/')) {
		return { slug: 'spotify', type: 'rich' };
	}
	if (lower.includes('tiktok.com/')) {
		return { slug: 'tiktok', type: 'video' };
	}
	return null;
}

export function buildEmbedBlock(url: string): string {
	const safeUrl = sanitizeUrl(url);
	if (!safeUrl || !/^https?:\/\//i.test(safeUrl)) {
		throw new Error('Embed URL must start with http:// or https://');
	}
	const provider = detectEmbedProvider(safeUrl);
	const attrs: Record<string, unknown> = {
		url: safeUrl,
		type: provider ? provider.type : 'wp-embed',
		providerNameSlug: provider ? provider.slug : undefined,
		responsive: true,
	};
	const classes = ['wp-block-embed'];
	if (provider) {
		classes.push(`is-type-${provider.type}`, `is-provider-${provider.slug}`, `wp-block-embed-${provider.slug}`);
	} else {
		classes.push('is-type-wp-embed');
	}
	const html = `<figure class="${classes.join(' ')}"><div class="wp-block-embed__wrapper">\n${escapeHtml(safeUrl)}\n</div></figure>`;
	return serializeBlock('embed', html, attrs);
}

export function buildCalloutBlock(bodyMarkdown: string, backgroundColor?: string, textColor?: string): string {
	const inner = markdownToBlocks(bodyMarkdown, {
		parseFrontmatter: false,
		includeStats: false,
	}).content;
	const attrs: Record<string, unknown> = {
		layout: { type: 'constrained' },
	};
	const classes = ['wp-block-group'];
	const styles: string[] = [];
	const colorStyle: Record<string, string> = {};

	if (backgroundColor && isValidHexColor(backgroundColor)) {
		colorStyle.background = backgroundColor.trim();
		classes.push('has-background');
		styles.push(`background-color:${backgroundColor.trim()}`);
	}
	if (textColor && isValidHexColor(textColor)) {
		colorStyle.text = textColor.trim();
		classes.push('has-text-color');
		styles.push(`color:${textColor.trim()}`);
	}
	if (Object.keys(colorStyle).length > 0) {
		attrs.style = { color: colorStyle };
	}
	const styleAttr = styles.length > 0 ? ` style="${escapeAttr(styles.join(';'))}"` : '';
	const html = `<div class="${classes.join(' ')}"${styleAttr}>${inner}</div>`;
	return serializeBlock('group', html, attrs);
}

export function buildSpacerBlock(heightPx: number): string {
	const px = Math.max(1, Math.min(2000, Math.round(heightPx)));
	const height = `${px}px`;
	return serializeBlock(
		'spacer',
		`<div style="height:${height}" aria-hidden="true" class="wp-block-spacer"></div>`,
		{ height },
	);
}

export function buildSeparatorBlock(styleVariant: string): string {
	const classes = ['wp-block-separator', 'has-alpha-channel-opacity'];
	const attrs: Record<string, unknown> = {};
	if (styleVariant === 'wide') {
		classes.push('is-style-wide');
		attrs.className = 'is-style-wide';
	} else if (styleVariant === 'dots') {
		classes.push('is-style-dots');
		attrs.className = 'is-style-dots';
	}
	return serializeBlock('separator', `<hr class="${classes.join(' ')}"/>`, attrs);
}

export function buildCustomBlock(params: {
	blockName: string;
	attributes?: Record<string, unknown>;
	innerHtml?: string;
	selfClosing?: boolean;
}): string {
	const cleanName = params.blockName.trim().toLowerCase();
	if (!/^([a-z][a-z0-9_-]*\/)?[a-z][a-z0-9_-]*$/.test(cleanName)) {
		throw new Error(
			'Invalid block name. Use lowercase letters, numbers, hyphens, and an optional namespace (e.g., core/group or myplugin/card).',
		);
	}
	return serializeBlock(cleanName, params.innerHtml ?? '', params.attributes, Boolean(params.selfClosing));
}

export function combineBlockMarkup(
	block: string,
	mode: string,
	existingContent: string,
): string {
	const existing = (existingContent ?? '').trim();
	if (!existing || mode === 'only') {
		return block;
	}
	if (mode === 'prepend') {
		return `${block}\n\n${existing}`;
	}
	if (mode === 'append') {
		return `${existing}\n\n${block}`;
	}
	return block;
}
