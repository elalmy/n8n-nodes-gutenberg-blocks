import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);

const { GutenbergBlocks } = require('../dist/nodes/GutenbergBlocks/GutenbergBlocks.node.js');
const { markdownToBlocks } = require('../dist/nodes/GutenbergBlocks/helpers/markdownToBlocks.js');
const { blocksToMarkdown } = require('../dist/nodes/GutenbergBlocks/helpers/blocksToMarkdown.js');
const { parseBlocks, summarizeBlocks } = require('../dist/nodes/GutenbergBlocks/helpers/blocksParser.js');
const {
	buildButtonsBlock,
	buildCalloutBlock,
	buildCustomBlock,
	buildDetailsBlock,
	buildEmbedBlock,
	buildFaqBlocks,
	buildImageBlock,
	buildSeparatorBlock,
	buildSpacerBlock,
	combineBlockMarkup,
} = require('../dist/nodes/GutenbergBlocks/helpers/buildBlock.js');
const {
	countWords,
	decodeHtmlEntities,
	parseFrontmatter,
	sanitizeUrl,
	serializeBlockAttrs,
	stripHtmlTags,
	truncateExcerpt,
} = require('../dist/nodes/GutenbergBlocks/helpers/utils.js');

describe('utils', () => {
	it('sanitizes dangerous URL schemes and preserves safe ones', () => {
		assert.equal(sanitizeUrl('https://ahmed-abdelhamed.com/book/'), 'https://ahmed-abdelhamed.com/book/');
		assert.equal(sanitizeUrl('http://example.com'), 'http://example.com');
		assert.equal(sanitizeUrl('/relative/path'), '/relative/path');
		assert.equal(sanitizeUrl('#section'), '#section');
		assert.equal(sanitizeUrl('mailto:test@example.com'), 'mailto:test@example.com');
		assert.equal(sanitizeUrl('javascript:alert(1)'), '');
		assert.equal(sanitizeUrl('  JaVaScRiPt:alert(1)'), '');
		assert.equal(sanitizeUrl('java\nscript:alert(1)'), '');
		assert.equal(sanitizeUrl('data:text/html,<script>alert(1)</script>'), '');
		assert.equal(sanitizeUrl('vbscript:msgbox(1)'), '');
	});

	it('escapes block attributes per WordPress serializeAttributes', () => {
		const out = serializeBlockAttrs({ note: 'a -- b <c> & "d"' });
		assert.ok(!out.includes('--'));
		assert.ok(!out.includes('<'));
		assert.ok(!out.includes('>'));
		assert.ok(!out.includes('&'));
		assert.ok(out.includes('\\u002d\\u002d'));
		assert.ok(out.includes('\\u003c'));
	});

	it('decodes named, decimal, and hex HTML entities', () => {
		assert.equal(decodeHtmlEntities('A &amp; B &#8217;s &#x201C;hi&#x201D; &nbsp;end'), 'A & B ’s “hi”  end');
	});

	it('counts Arabic and English words accurately', () => {
		assert.equal(countWords('Hello world from WordPress 6'), 5);
		assert.equal(countWords('مرحبا بكم في دليل ووردبريس العملي'), 6);
		assert.equal(countWords('   '), 0);
	});

	it('truncates excerpts on word boundaries', () => {
		assert.equal(truncateExcerpt('one two three four five', 3), 'one two three…');
		assert.equal(truncateExcerpt('one two', 5), 'one two');
	});

	it('parses YAML frontmatter including lists and booleans', () => {
		const md = `---
title: "My Post"
draft: false
order: 3
tags: [seo, wordpress]
categories:
  - Guides
  - News
---

# Heading`;
		const parsed = parseFrontmatter(md);
		assert.equal(parsed.hasFrontmatter, true);
		assert.equal(parsed.frontmatter.title, 'My Post');
		assert.equal(parsed.frontmatter.draft, false);
		assert.equal(parsed.frontmatter.order, 3);
		assert.deepEqual(parsed.frontmatter.tags, ['seo', 'wordpress']);
		assert.deepEqual(parsed.frontmatter.categories, ['Guides', 'News']);
		assert.equal(parsed.body, '# Heading');
	});
});

describe('markdownToBlocks', () => {
	it('omits level attribute for H2 and includes it for other heading levels', () => {
		const res = markdownToBlocks('# One\n\n## Two\n\n### Three');
		assert.ok(res.content.includes('<!-- wp:heading {"level":1} -->'));
		assert.ok(res.content.includes('<!-- wp:heading -->\n<h2 class="wp-block-heading">Two</h2>'));
		assert.ok(res.content.includes('<!-- wp:heading {"level":3} -->'));
		assert.equal(res.blocksCount, 3);
	});

	it('strips first H1 and returns extractedTitle when stripFirstH1 is enabled', () => {
		const res = markdownToBlocks('# Main Title\n\nIntro paragraph.\n\n## Section', {
			stripFirstH1: true,
		});
		assert.equal(res.extractedTitle, 'Main Title');
		assert.ok(!res.content.includes('<h1'));
		assert.equal(res.blocksCount, 2);
	});

	it('shifts heading levels down and generates unique heading IDs', () => {
		const res = markdownToBlocks('# Top\n\n## Sub\n\n## Sub\n\n###### Deep', {
			shiftHeadings: true,
			generateHeadingIds: true,
		});
		assert.ok(res.content.includes('<h2 class="wp-block-heading" id="top">Top</h2>'));
		assert.ok(res.content.includes('<h3 class="wp-block-heading" id="sub">Sub</h3>'));
		assert.ok(res.content.includes('<h3 class="wp-block-heading" id="sub-2">Sub</h3>'));
		assert.ok(res.content.includes('<h6 class="wp-block-heading" id="deep">Deep</h6>'));
	});

	it('converts inline formatting and protects code spans and unsafe links', () => {
		const res = markdownToBlocks(
			'Use `**raw**` and **bold**, *italic*, ~~old~~, [site](https://example.com), [bad](javascript:alert(1)).',
			{ externalLinksNewTab: true },
		);
		assert.ok(res.content.includes('<code>**raw**</code>'));
		assert.ok(res.content.includes('<strong>bold</strong>'));
		assert.ok(res.content.includes('<em>italic</em>'));
		assert.ok(res.content.includes('<s>old</s>'));
		assert.ok(res.content.includes('href="https://example.com" target="_blank" rel="noreferrer noopener"'));
		assert.ok(!res.content.includes('javascript:'));
		assert.equal(res.linksCount, 1);
	});

	it('converts nested unordered and ordered lists into WP 6.6 wp:list-item blocks', () => {
		const md = `- Parent 1
  - Child A
  - Child B
- Parent 2

3. Third
4. Fourth`;
		const res = markdownToBlocks(md);
		assert.ok(res.content.includes('<ul class="wp-block-list">'));
		assert.ok(res.content.includes('<!-- wp:list-item -->\n<li>Parent 1<!-- wp:list -->'));
		assert.ok(res.content.includes('<!-- wp:list {"ordered":true,"start":3} -->'));
		assert.ok(res.content.includes('<ol start="3" class="wp-block-list">'));
	});

	it('converts fenced code blocks, blockquotes, images, separators, and aligned GFM tables', () => {
		const md = `> Quote line
>
> Second line

\`\`\`js
const x = 1 < 2;
\`\`\`

![Cover alt](https://example.com/cover.png "Book Cover")

---

| Name | Price | Note |
| :--- | :---: | ---: |
| Item | 100 | OK |`;
		const res = markdownToBlocks(md, { includeCodeLanguageClass: true });
		assert.ok(res.content.includes('<!-- wp:quote -->'));
		assert.ok(res.content.includes('<code class="language-js">const x = 1 &lt; 2;</code>'));
		assert.ok(res.content.includes('<figcaption class="wp-element-caption">Book Cover</figcaption>'));
		assert.ok(res.content.includes('<!-- wp:separator -->'));
		assert.ok(res.content.includes('class="has-text-align-center" data-align="center"'));
		assert.ok(res.content.includes('class="has-text-align-right" data-align="right"'));
		assert.equal(res.imagesCount, 1);
	});

	it('preserves Arabic RTL text cleanly', () => {
		const res = markdownToBlocks('# ما لا يسع المُعلن جهله\n\nفقرة **عربية** واضحة.');
		assert.ok(res.content.includes('ما لا يسع المُعلن جهله'));
		assert.ok(res.content.includes('<strong>عربية</strong>'));
	});
});

describe('parseBlocks & summarizeBlocks', () => {
	it('parses nested and self-closing blocks and reports missing alt images', () => {
		const raw = `<!-- wp:heading -->
<h2 class="wp-block-heading">Intro</h2>
<!-- /wp:heading -->

<!-- wp:list -->
<ul class="wp-block-list"><!-- wp:list-item -->
<li>One</li>
<!-- /wp:list-item --></ul>
<!-- /wp:list -->

<!-- wp:image -->
<figure class="wp-block-image"><img src="https://example.com/a.png" alt=""/></figure>
<!-- /wp:image -->

<!-- wp:myplugin/dynamic {"id":42} /-->`;
		const blocks = parseBlocks(raw);
		assert.equal(blocks.length, 4);
		assert.equal(blocks[0].blockName, 'core/heading');
		assert.equal(blocks[1].innerBlocks.length, 1);
		assert.equal(blocks[1].innerBlocks[0].blockName, 'core/list-item');
		assert.equal(blocks[3].blockName, 'myplugin/dynamic');
		assert.equal(blocks[3].attrs.id, 42);

		const summary = summarizeBlocks(blocks, raw);
		assert.equal(summary.topLevelBlocks, 4);
		assert.equal(summary.totalBlocks, 5);
		assert.equal(summary.images.length, 1);
		assert.equal(summary.images[0].missingAlt, true);
	});
});

describe('blocksToMarkdown', () => {
	it('round-trips Gutenberg blocks back to clean Markdown', () => {
		const original = `## Overview

Hello **world** with [link](https://example.com) and \`code\`.

- First
  - Nested
- Second

| Col A | Col B |
| --- | :---: |
| 1 | 2 |`;
		const { content } = markdownToBlocks(original);
		const { markdown } = blocksToMarkdown(content, {
			prependFrontmatter: true,
			frontmatterTitle: 'Demo',
		});
		assert.ok(markdown.startsWith('---\ntitle: "Demo"\n---\n\n'));
		assert.ok(markdown.includes('## Overview'));
		assert.ok(markdown.includes('**world**'));
		assert.ok(markdown.includes('[link](https://example.com)'));
		assert.ok(markdown.includes('- First\n  - Nested\n- Second'));
		assert.ok(markdown.includes('| Col A | Col B |'));
		assert.ok(markdown.includes('| --- | :---: |'));
	});

	it('converts rendered WordPress HTML without Gutenberg comments', () => {
		const html = '<h2>Title</h2><p>Hello <em>team</em> &amp; friends.</p><ul><li>One</li><li>Two</li></ul>';
		const { markdown } = blocksToMarkdown(html);
		assert.ok(markdown.includes('## Title'));
		assert.ok(markdown.includes('Hello *team* & friends.'));
		assert.ok(markdown.includes('- One\n- Two'));
	});

	it('converts buttons, details, embeds, and strips/preserves core/html', () => {
		const raw = [
			buildButtonsBlock([{ text: 'Read', url: 'https://example.com' }]),
			buildDetailsBlock('Question?', 'Answer **here**.'),
			buildEmbedBlock('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
			'<!-- wp:html -->\n<div class="ad">Banner</div>\n<!-- /wp:html -->',
		].join('\n\n');
		const stripped = blocksToMarkdown(raw, { preserveHtmlBlocks: false }).markdown;
		assert.ok(stripped.includes('[Read](https://example.com)'));
		assert.ok(stripped.includes('**Question?**'));
		assert.ok(stripped.includes('Answer **here**.'));
		assert.ok(stripped.includes('youtube.com/watch?v=dQw4w9WgXcQ'));
		assert.ok(!stripped.includes('Banner'));

		const preserved = blocksToMarkdown(raw, { preserveHtmlBlocks: true }).markdown;
		assert.ok(preserved.includes('<div class="ad">Banner</div>'));
	});
});

describe('buildBlock', () => {
	it('builds valid blocks and combines with existing content', () => {
		const btn = buildButtonsBlock(
			[{ text: 'Buy Now', url: 'https://example.com', backgroundColor: '#0F172A', textColor: '#FFFFFF', openInNewTab: true }],
			'center',
		);
		assert.ok(btn.includes('<!-- wp:buttons {"layout":{"type":"flex","justifyContent":"center"}} -->'));
		assert.ok(btn.includes('background-color:#0F172A'));
		assert.ok(btn.includes('target="_blank" rel="noreferrer noopener"'));

		const img = buildImageBlock({ url: 'https://example.com/x.webp', alt: 'Alt', attachmentId: 99, align: 'wide' });
		assert.ok(img.includes('"id":99'));
		assert.ok(img.includes('alignwide'));
		assert.ok(img.includes('wp-image-99'));

		const faq = buildFaqBlocks([
			{ question: 'Q1', answer: 'A1' },
			{ question: 'Q2', answer: 'A2' },
		]);
		assert.equal(parseBlocks(faq).length, 2);

		const callout = buildCalloutBlock('**Tip:** Check your sitemap.', '#FEF9C3');
		assert.ok(callout.includes('<!-- wp:group'));
		assert.ok(callout.includes('<strong>Tip:</strong>'));

		assert.ok(buildSpacerBlock(64).includes('"height":"64px"'));
		assert.ok(buildSeparatorBlock('dots').includes('is-style-dots'));
		assert.equal(
			buildCustomBlock({ blockName: 'myplugin/box', attributes: { id: 1 }, selfClosing: true }),
			'<!-- wp:myplugin/box {"id":1} /-->',
		);

		assert.throws(() => buildCustomBlock({ blockName: 'Bad Name!' }));
		assert.throws(() => buildImageBlock({ url: 'javascript:alert(1)' }));
		assert.throws(() => buildEmbedBlock('ftp://example.com'));

		assert.equal(combineBlockMarkup('NEW', 'prepend', 'OLD'), 'NEW\n\nOLD');
		assert.equal(combineBlockMarkup('NEW', 'append', 'OLD'), 'OLD\n\nNEW');
		assert.equal(combineBlockMarkup('NEW', 'only', 'OLD'), 'NEW');
	});
});

describe('GutenbergBlocks n8n node execution', () => {
	function createMockContext(items, params, continueOnFail = false) {
		return {
			getInputData: () => items,
			getNodeParameter: (name, _index, fallback) =>
				Object.prototype.hasOwnProperty.call(params, name) ? params[name] : fallback,
			continueOnFail: () => continueOnFail,
			getNode: () => ({ name: 'Gutenberg Blocks', type: 'n8n-nodes-gutenberg-blocks.gutenbergBlocks', typeVersion: 1, position: [0, 0], parameters: {} }),
		};
	}

	it('executes stripBlocks with includeInputFields', async () => {
		const node = new GutenbergBlocks();
		const ctx = createMockContext(
			[{ json: { postId: 7 } }],
			{
				operation: 'stripBlocks',
				content: '<!-- wp:paragraph --><p>One two three four five</p><!-- /wp:paragraph -->',
				stripOptions: { excerptMaxWords: 3, wordsPerMinute: 200, includeInputFields: true },
			},
		);
		const [out] = await node.execute.call(ctx);
		assert.equal(out[0].json.postId, 7);
		assert.equal(out[0].json.text, 'One two three four five');
		assert.equal(out[0].json.excerpt, 'One two three…');
		assert.equal(out[0].json.wordCount, 5);
		assert.equal(out[0].json.readingTimeMinutes, 1);
	});

	it('executes buildBlock custom with typed attributes and append mode', async () => {
		const node = new GutenbergBlocks();
		const ctx = createMockContext(
			[{ json: {} }],
			{
				operation: 'buildBlock',
				blockType: 'custom',
				customBlockName: 'myplugin/card',
				customOptions: {
					selfClosing: true,
					attributes: {
						entry: [
							{ key: 'title', valueType: 'string', stringValue: 'Hello' },
							{ key: 'count', valueType: 'number', numberValue: 3 },
							{ key: 'featured', valueType: 'boolean', booleanValue: true },
						],
					},
				},
				buildOutputOptions: {
					combineMode: 'append',
					existingContent: '<!-- wp:paragraph -->\n<p>Existing</p>\n<!-- /wp:paragraph -->',
				},
			},
		);
		const [out] = await node.execute.call(ctx);
		assert.equal(
			out[0].json.block,
			'<!-- wp:myplugin/card {"title":"Hello","count":3,"featured":true} /-->',
		);
		assert.ok(out[0].json.content.startsWith('<!-- wp:paragraph -->'));
		assert.ok(out[0].json.content.endsWith('/-->'));
	});

	it('handles errors cleanly when continueOnFail is true', async () => {
		const node = new GutenbergBlocks();
		const ctx = createMockContext(
			[{ json: {} }],
			{
				operation: 'buildBlock',
				blockType: 'custom',
				customBlockName: 'INVALID!',
			},
			true,
		);
		const [out] = await node.execute.call(ctx);
		assert.ok(typeof out[0].json.error === 'string' && out[0].json.error.length > 0);
	});

	it('executes parseBlocks with filterBlockNames', async () => {
		const node = new GutenbergBlocks();
		const ctx = createMockContext(
			[{ json: {} }],
			{
				operation: 'parseBlocks',
				content: markdownToBlocks('## A\n\nText\n\n### B').content,
				parseOptions: { filterBlockNames: 'heading', includeSummary: true },
			},
		);
		const [out] = await node.execute.call(ctx);
		assert.equal(out[0].json.count, 2);
		assert.equal(out[0].json.blocks[0].text, 'A');
		assert.equal(out[0].json.blocks[1].text, 'B');
	});
});
