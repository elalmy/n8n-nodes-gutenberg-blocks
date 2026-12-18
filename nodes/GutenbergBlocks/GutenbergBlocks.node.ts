import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { flattenBlocks, parseBlocks, summarizeBlocks } from './helpers/blocksParser';
import { blocksToMarkdown } from './helpers/blocksToMarkdown';
import {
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
	type ButtonInput,
	type FaqItemInput,
} from './helpers/buildBlock';
import { markdownToBlocks } from './helpers/markdownToBlocks';
import {
	countWords,
	estimateReadingTime,
	serializeBlock,
	stripHtmlTags,
	truncateExcerpt,
} from './helpers/utils';

interface CustomAttrEntry {
	key: string;
	valueType: 'string' | 'number' | 'boolean';
	stringValue?: string;
	numberValue?: number;
	booleanValue?: boolean;
}

export class GutenbergBlocks implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Gutenberg Blocks',
		name: 'gutenbergBlocks',
		icon: {
			light: 'file:gutenbergBlocks.svg',
			dark: 'file:gutenbergBlocks.dark.svg',
		},
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description:
			'Convert Markdown to WordPress Gutenberg blocks, convert blocks to Markdown, and parse, build, or strip block markup',
		defaults: {
			name: 'Gutenberg Blocks',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Blocks to Markdown',
						value: 'blocksToMarkdown',
						description: 'Convert WordPress Gutenberg blocks or HTML into clean Markdown',
						action: 'Convert blocks to markdown',
					},
					{
						name: 'Build Block',
						value: 'buildBlock',
						description:
							'Generate a single valid WordPress Gutenberg block (and optionally wrap content)',
						action: 'Build a gutenberg block',
					},
					{
						name: 'Markdown to Blocks',
						value: 'markdownToBlocks',
						description: 'Convert Markdown (including GFM) into native WordPress Gutenberg blocks',
						action: 'Convert markdown to blocks',
					},
					{
						name: 'Parse Blocks',
						value: 'parseBlocks',
						description:
							'Parse Gutenberg block markup into structured JSON with an optional SEO summary',
						action: 'Parse gutenberg blocks',
					},
					{
						name: 'Strip Blocks',
						value: 'stripBlocks',
						description:
							'Remove Gutenberg comments and HTML tags to get plain text, counts, and an excerpt',
						action: 'Strip gutenberg blocks to plain text',
					},
				],
				default: 'markdownToBlocks',
			},

			// ------------------------------------------------------------------
			// Markdown to Blocks
			// ------------------------------------------------------------------
			{
				displayName: 'Markdown',
				name: 'markdown',
				type: 'string',
				typeOptions: {
					rows: 8,
				},
				default: '',
				required: true,
				displayOptions: {
					show: {
						operation: ['markdownToBlocks'],
					},
				},
				description: 'Markdown text to convert into native WordPress Gutenberg blocks',
			},
			{
				displayName: 'Options',
				name: 'markdownOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['markdownToBlocks'],
					},
				},
				options: [
					{
						displayName: 'Generate Heading IDs',
						name: 'generateHeadingIds',
						type: 'boolean',
						default: false,
						description: 'Whether to add unique slugified ID attributes to heading elements',
					},
					{
						displayName: 'Include Code Language Class',
						name: 'includeCodeLanguageClass',
						type: 'boolean',
						default: false,
						description: 'Whether to add language-* classes to code tags for fenced code blocks',
					},
					{
						displayName: 'Include Input Fields',
						name: 'includeInputFields',
						type: 'boolean',
						default: false,
						description: 'Whether to merge the original item fields into the output JSON',
					},
					{
						displayName: 'Include Stats and Headings',
						name: 'includeStats',
						type: 'boolean',
						default: true,
						description:
							'Whether to output headings, wordCount, readingTimeMinutes, imagesCount, and linksCount',
					},
					{
						displayName: 'Open External Links in New Tab',
						name: 'externalLinksNewTab',
						type: 'boolean',
						default: false,
						description:
							'Whether to add target="_blank" and rel="noreferrer noopener" to http/https links',
					},
					{
						displayName: 'Parse YAML Frontmatter',
						name: 'parseFrontmatter',
						type: 'boolean',
						default: true,
						description:
							'Whether to strip leading YAML frontmatter and return it as a separate object',
					},
					{
						displayName: 'Shift Heading Levels Down',
						name: 'shiftHeadings',
						type: 'boolean',
						default: false,
						description:
							'Whether to demote headings by one level (H1 to H2, up to H6) for SEO hierarchy',
					},
					{
						displayName: 'Strip First H1',
						name: 'stripFirstH1',
						type: 'boolean',
						default: false,
						description:
							'Whether to remove the first H1 heading from the body and return it in extractedTitle',
					},
				],
			},

			// ------------------------------------------------------------------
			// Blocks to Markdown / Parse Blocks / Strip Blocks (shared input)
			// ------------------------------------------------------------------
			{
				displayName: 'Content',
				name: 'content',
				type: 'string',
				typeOptions: {
					rows: 8,
				},
				default: '',
				required: true,
				displayOptions: {
					show: {
						operation: ['blocksToMarkdown', 'parseBlocks', 'stripBlocks'],
					},
				},
				description:
					'WordPress Gutenberg block markup (content.raw) or rendered HTML (content.rendered)',
			},

			// Blocks to Markdown options
			{
				displayName: 'Options',
				name: 'blocksToMarkdownOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['blocksToMarkdown'],
					},
				},
				options: [
					{
						displayName: 'Frontmatter Date',
						name: 'frontmatterDate',
						type: 'string',
						default: '',
						description:
							'Optional date string written to YAML frontmatter when Prepend Frontmatter is enabled',
					},
					{
						displayName: 'Frontmatter Excerpt',
						name: 'frontmatterExcerpt',
						type: 'string',
						default: '',
						description:
							'Optional excerpt written to YAML frontmatter when Prepend Frontmatter is enabled',
					},
					{
						displayName: 'Frontmatter Slug',
						name: 'frontmatterSlug',
						type: 'string',
						default: '',
						description:
							'Optional slug written to YAML frontmatter when Prepend Frontmatter is enabled',
					},
					{
						displayName: 'Frontmatter Title',
						name: 'frontmatterTitle',
						type: 'string',
						default: '',
						description:
							'Optional title written to YAML frontmatter when Prepend Frontmatter is enabled',
					},
					{
						displayName: 'Include Input Fields',
						name: 'includeInputFields',
						type: 'boolean',
						default: false,
						description: 'Whether to merge the original item fields into the output JSON',
					},
					{
						displayName: 'Include Stats',
						name: 'includeStats',
						type: 'boolean',
						default: true,
						description: 'Whether to output wordCount and readingTimeMinutes',
					},
					{
						displayName: 'Prepend YAML Frontmatter',
						name: 'prependFrontmatter',
						type: 'boolean',
						default: false,
						description:
							'Whether to prepend a YAML frontmatter block using the supplied metadata fields',
					},
					{
						displayName: 'Preserve Raw HTML Blocks',
						name: 'preserveHtmlBlocks',
						type: 'boolean',
						default: false,
						description:
							'Whether to keep core/html and unrecognized custom block HTML verbatim in the Markdown output',
					},
				],
			},

			// Parse Blocks options
			{
				displayName: 'Options',
				name: 'parseOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['parseBlocks'],
					},
				},
				options: [
					{
						displayName: 'Filter by Block Names',
						name: 'filterBlockNames',
						type: 'string',
						default: '',
						placeholder: 'core/heading, core/image',
						description: 'Optional comma-separated block names to return from all nested blocks',
					},
					{
						displayName: 'Include Freeform HTML',
						name: 'includeFreeform',
						type: 'boolean',
						default: false,
						description:
							'Whether to include non-empty HTML outside Gutenberg block comments as core/freeform',
					},
					{
						displayName: 'Include Input Fields',
						name: 'includeInputFields',
						type: 'boolean',
						default: false,
						description: 'Whether to merge the original item fields into the output JSON',
					},
					{
						displayName: 'Include Summary',
						name: 'includeSummary',
						type: 'boolean',
						default: true,
						description:
							'Whether to include block counts, headings, images (with missingAlt), links, and word count',
					},
				],
			},

			// Strip Blocks options
			{
				displayName: 'Options',
				name: 'stripOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['stripBlocks'],
					},
				},
				options: [
					{
						displayName: 'Excerpt Max Words',
						name: 'excerptMaxWords',
						type: 'number',
						typeOptions: {
							minValue: 1,
							maxValue: 500,
						},
						default: 35,
						description: 'Maximum number of words for the generated excerpt',
					},
					{
						displayName: 'Include Input Fields',
						name: 'includeInputFields',
						type: 'boolean',
						default: false,
						description: 'Whether to merge the original item fields into the output JSON',
					},
					{
						displayName: 'Words Per Minute',
						name: 'wordsPerMinute',
						type: 'number',
						typeOptions: {
							minValue: 50,
							maxValue: 600,
						},
						default: 200,
						description: 'Reading speed used to estimate readingTimeMinutes',
					},
				],
			},

			// ------------------------------------------------------------------
			// Build Block
			// ------------------------------------------------------------------
			{
				displayName: 'Block Type',
				name: 'blockType',
				type: 'options',
				required: true,
				noDataExpression: true,
				displayOptions: {
					show: {
						operation: ['buildBlock'],
					},
				},
				options: [
					{ name: 'Buttons', value: 'buttons' },
					{ name: 'Callout Group (Markdown)', value: 'callout' },
					{ name: 'Custom Block', value: 'custom' },
					{ name: 'Custom HTML', value: 'html' },
					{ name: 'Details / Accordion', value: 'details' },
					{ name: 'Embed (YouTube, Vimeo, URL)', value: 'embed' },
					{ name: 'FAQ (Details Accordions)', value: 'faq' },
					{ name: 'Image', value: 'image' },
					{ name: 'Separator', value: 'separator' },
					{ name: 'Shortcode', value: 'shortcode' },
					{ name: 'Spacer', value: 'spacer' },
				],
				default: 'buttons',
			},

			// Buttons
			{
				displayName: 'Buttons',
				name: 'buttons',
				type: 'fixedCollection',
				typeOptions: {
					multipleValues: true,
				},
				default: {},
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['buttons'],
					},
				},
				options: [
					{
						name: 'button',
						displayName: 'Button',
						values: [
							{
								displayName: 'Background Color',
								name: 'backgroundColor',
								type: 'color',
								default: '',
								placeholder: '#0F172A',
							},
							{
								displayName: 'Label',
								name: 'text',
								type: 'string',
								default: '',
								required: true,
							},
							{
								displayName: 'Open in New Tab',
								name: 'openInNewTab',
								type: 'boolean',
								default: false,
							},
							{
								displayName: 'Outline Style',
								name: 'isOutline',
								type: 'boolean',
								default: false,
							},
							{
								displayName: 'Text Color',
								name: 'textColor',
								type: 'color',
								default: '',
								placeholder: '#FFFFFF',
							},
							{
								displayName: 'URL',
								name: 'url',
								type: 'string',
								default: '',
								placeholder: 'https://example.com',
							},
						],
					},
				],
			},
			{
				displayName: 'Additional Options',
				name: 'buttonsOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['buttons'],
					},
				},
				options: [
					{
						displayName: 'Justification',
						name: 'justification',
						type: 'options',
						options: [
							{ name: 'Center', value: 'center' },
							{ name: 'Left', value: 'left' },
							{ name: 'Right', value: 'right' },
							{ name: 'Space Between', value: 'space-between' },
						],
						default: 'left',
					},
				],
			},

			// Callout
			{
				displayName: 'Body (Markdown)',
				name: 'calloutMarkdown',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				required: true,
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['callout'],
					},
				},
			},
			{
				displayName: 'Additional Options',
				name: 'calloutOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['callout'],
					},
				},
				options: [
					{
						displayName: 'Background Color',
						name: 'backgroundColor',
						type: 'color',
						default: '#F8FAFC',
					},
					{
						displayName: 'Text Color',
						name: 'textColor',
						type: 'color',
						default: '',
					},
				],
			},

			// Details
			{
				displayName: 'Summary',
				name: 'detailsSummary',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['details'],
					},
				},
			},
			{
				displayName: 'Body (Markdown)',
				name: 'detailsBody',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				required: true,
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['details'],
					},
				},
			},
			{
				displayName: 'Additional Options',
				name: 'detailsOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['details'],
					},
				},
				options: [
					{
						displayName: 'Open by Default',
						name: 'showContent',
						type: 'boolean',
						default: false,
						description: 'Whether the accordion is expanded when the page loads',
					},
				],
			},

			// FAQ
			{
				displayName: 'FAQ Items',
				name: 'faqItems',
				type: 'fixedCollection',
				typeOptions: {
					multipleValues: true,
				},
				default: {},
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['faq'],
					},
				},
				options: [
					{
						name: 'item',
						displayName: 'Question & Answer',
						values: [
							{
								displayName: 'Answer (Markdown)',
								name: 'answer',
								type: 'string',
								typeOptions: { rows: 3 },
								default: '',
								required: true,
							},
							{
								displayName: 'Question',
								name: 'question',
								type: 'string',
								default: '',
								required: true,
							},
						],
					},
				],
			},
			{
				displayName: 'Additional Options',
				name: 'faqOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['faq'],
					},
				},
				options: [
					{
						displayName: 'FAQ Items JSON',
						name: 'faqItemsJson',
						type: 'string',
						default: '',
						placeholder: '[{"question":"...","answer":"..."}]',
						description:
							'JSON array of {question, answer} objects; overrides FAQ Items when provided',
					},
				],
			},

			// Image
			{
				displayName: 'Image URL',
				name: 'imageUrl',
				type: 'string',
				default: '',
				required: true,
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['image'],
					},
				},
			},
			{
				displayName: 'Additional Options',
				name: 'imageOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['image'],
					},
				},
				options: [
					{
						displayName: 'Alignment',
						name: 'align',
						type: 'options',
						options: [
							{ name: 'Center', value: 'center' },
							{ name: 'Full', value: 'full' },
							{ name: 'Left', value: 'left' },
							{ name: 'None', value: '' },
							{ name: 'Right', value: 'right' },
							{ name: 'Wide', value: 'wide' },
						],
						default: '',
					},
					{
						displayName: 'Alt Text',
						name: 'alt',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Attachment ID',
						name: 'attachmentId',
						type: 'number',
						default: 0,
						description: 'WordPress media attachment ID',
					},
					{
						displayName: 'Caption',
						name: 'caption',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Size Slug',
						name: 'sizeSlug',
						type: 'string',
						default: 'large',
					},
				],
			},

			// Embed
			{
				displayName: 'Embed URL',
				name: 'embedUrl',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'https://www.youtube.com/watch?v=...',
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['embed'],
					},
				},
			},

			// Spacer
			{
				displayName: 'Height (Pixels)',
				name: 'spacerHeight',
				type: 'number',
				required: true,
				typeOptions: { minValue: 1, maxValue: 2000 },
				default: 40,
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['spacer'],
					},
				},
			},

			// Separator
			{
				displayName: 'Style',
				name: 'separatorStyle',
				type: 'options',
				required: true,
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['separator'],
					},
				},
				options: [
					{ name: 'Default', value: 'default' },
					{ name: 'Dots', value: 'dots' },
					{ name: 'Wide Line', value: 'wide' },
				],
				default: 'default',
			},

			// Shortcode
			{
				displayName: 'Shortcode',
				name: 'shortcode',
				type: 'string',
				default: '',
				required: true,
				placeholder: '[my_shortcode ID="123"]',
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['shortcode'],
					},
				},
			},

			// Custom HTML
			{
				displayName: 'HTML',
				name: 'rawHtml',
				type: 'string',
				typeOptions: { rows: 6 },
				default: '',
				required: true,
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['html'],
					},
				},
			},

			// Custom Block
			{
				displayName: 'Block Name',
				name: 'customBlockName',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'myplugin/card',
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['custom'],
					},
				},
			},
			{
				displayName: 'Additional Options',
				name: 'customOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['buildBlock'],
						blockType: ['custom'],
					},
				},
				options: [
					{
						displayName: 'Attributes',
						name: 'attributes',
						type: 'fixedCollection',
						typeOptions: {
							multipleValues: true,
						},
						default: {},
						options: [
							{
								name: 'entry',
								displayName: 'Attribute',
								values: [
									{
										displayName: 'Boolean Value',
										name: 'booleanValue',
										type: 'boolean',
										default: false,
										displayOptions: {
											show: { valueType: ['boolean'] },
										},
									},
									{
										displayName: 'Key',
										name: 'key',
										type: 'string',
										default: '',
										required: true,
									},
									{
										displayName: 'Number Value',
										name: 'numberValue',
										type: 'number',
										default: 0,
										displayOptions: {
											show: { valueType: ['number'] },
										},
									},
									{
										displayName: 'String Value',
										name: 'stringValue',
										type: 'string',
										default: '',
										displayOptions: {
											show: { valueType: ['string'] },
										},
									},
									{
										displayName: 'Value Type',
										name: 'valueType',
										type: 'options',
										options: [
											{ name: 'Boolean', value: 'boolean' },
											{ name: 'Number', value: 'number' },
											{ name: 'String', value: 'string' },
										],
										default: 'string',
									},
								],
							},
						],
					},
					{
						displayName: 'Inner HTML',
						name: 'innerHtml',
						type: 'string',
						typeOptions: { rows: 4 },
						default: '',
					},
					{
						displayName: 'Self-Closing Block',
						name: 'selfClosing',
						type: 'boolean',
						default: false,
						description: 'Whether to output a dynamic void block ending in /-->',
					},
				],
			},

			// Shared Output Options for Build Block
			{
				displayName: 'Output Options',
				name: 'buildOutputOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						operation: ['buildBlock'],
					},
				},
				options: [
					{
						displayName: 'Combine Mode',
						name: 'combineMode',
						type: 'options',
						options: [
							{ name: 'Append to Existing Content', value: 'append' },
							{ name: 'Prepend to Existing Content', value: 'prepend' },
							{ name: 'Return Block Only', value: 'only' },
						],
						default: 'only',
					},
					{
						displayName: 'Existing Content',
						name: 'existingContent',
						type: 'string',
						typeOptions: { rows: 4 },
						default: '',
						description: 'Existing Gutenberg markup when Combine Mode is Append or Prepend',
					},
					{
						displayName: 'Include Input Fields',
						name: 'includeInputFields',
						type: 'boolean',
						default: false,
						description: 'Whether to merge the original item fields into the output JSON',
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i += 1) {
			try {
				const operation = this.getNodeParameter('operation', i) as string;
				let includeInputFields = false;
				let output: IDataObject = {};

				if (operation === 'markdownToBlocks') {
					const markdown = this.getNodeParameter('markdown', i, '') as string;
					const opts = this.getNodeParameter('markdownOptions', i, {}) as IDataObject;
					includeInputFields = Boolean(opts.includeInputFields);
					const result = markdownToBlocks(markdown, {
						parseFrontmatter: opts.parseFrontmatter as boolean | undefined,
						stripFirstH1: opts.stripFirstH1 as boolean | undefined,
						shiftHeadings: opts.shiftHeadings as boolean | undefined,
						generateHeadingIds: opts.generateHeadingIds as boolean | undefined,
						externalLinksNewTab: opts.externalLinksNewTab as boolean | undefined,
						includeCodeLanguageClass: opts.includeCodeLanguageClass as boolean | undefined,
						includeStats: opts.includeStats as boolean | undefined,
					});
					output = result as unknown as IDataObject;
				} else if (operation === 'blocksToMarkdown') {
					const content = this.getNodeParameter('content', i, '') as string;
					const opts = this.getNodeParameter('blocksToMarkdownOptions', i, {}) as IDataObject;
					includeInputFields = Boolean(opts.includeInputFields);
					const result = blocksToMarkdown(content, {
						preserveHtmlBlocks: opts.preserveHtmlBlocks as boolean | undefined,
						prependFrontmatter: opts.prependFrontmatter as boolean | undefined,
						frontmatterTitle: opts.frontmatterTitle as string | undefined,
						frontmatterSlug: opts.frontmatterSlug as string | undefined,
						frontmatterExcerpt: opts.frontmatterExcerpt as string | undefined,
						frontmatterDate: opts.frontmatterDate as string | undefined,
						includeStats: opts.includeStats as boolean | undefined,
					});
					output = result as unknown as IDataObject;
				} else if (operation === 'parseBlocks') {
					const content = this.getNodeParameter('content', i, '') as string;
					const opts = this.getNodeParameter('parseOptions', i, {}) as IDataObject;
					includeInputFields = Boolean(opts.includeInputFields);
					const includeFreeform = Boolean(opts.includeFreeform);
					const includeSummary = opts.includeSummary !== false;
					const filterRaw = ((opts.filterBlockNames as string) ?? '').trim();

					const parsed = parseBlocks(content, includeFreeform);
					let blocksOut = parsed;
					if (filterRaw) {
						const allowed = new Set(
							filterRaw
								.split(',')
								.map((s) => s.trim().toLowerCase())
								.filter(Boolean)
								.map((s) => (s.includes('/') ? s : `core/${s}`)),
						);
						blocksOut = flattenBlocks(parsed).filter((b) => allowed.has(b.blockName.toLowerCase()));
					}

					output = {
						blocks: blocksOut as unknown as IDataObject[],
						count: blocksOut.length,
					};
					if (includeSummary) {
						output.summary = summarizeBlocks(parsed, content) as unknown as IDataObject;
					}
				} else if (operation === 'stripBlocks') {
					const content = this.getNodeParameter('content', i, '') as string;
					const opts = this.getNodeParameter('stripOptions', i, {}) as IDataObject;
					includeInputFields = Boolean(opts.includeInputFields);
					const excerptMaxWords = Number(opts.excerptMaxWords ?? 35);
					const wordsPerMinute = Number(opts.wordsPerMinute ?? 200);
					const text = stripHtmlTags(content);
					const wordCount = countWords(text);
					output = {
						text,
						excerpt: truncateExcerpt(text, excerptMaxWords),
						wordCount,
						characterCount: text.length,
						readingTimeMinutes: estimateReadingTime(wordCount, wordsPerMinute),
					};
				} else if (operation === 'buildBlock') {
					const blockType = this.getNodeParameter('blockType', i) as string;
					const outOpts = this.getNodeParameter('buildOutputOptions', i, {}) as IDataObject;
					includeInputFields = Boolean(outOpts.includeInputFields);
					let block = '';

					if (blockType === 'buttons') {
						const rawButtons = this.getNodeParameter('buttons', i, {}) as {
							button?: ButtonInput[];
						};
						const opts = this.getNodeParameter('buttonsOptions', i, {}) as IDataObject;
						const list = rawButtons.button ?? [];
						if (list.length === 0) {
							throw new NodeOperationError(this.getNode(), 'Add at least one button', {
								itemIndex: i,
							});
						}
						block = buildButtonsBlock(list, (opts.justification as string) ?? 'left');
					} else if (blockType === 'callout') {
						const body = this.getNodeParameter('calloutMarkdown', i, '') as string;
						const opts = this.getNodeParameter('calloutOptions', i, {}) as IDataObject;
						block = buildCalloutBlock(
							body,
							(opts.backgroundColor as string) ?? '#F8FAFC',
							(opts.textColor as string) ?? '',
						);
					} else if (blockType === 'details') {
						const summary = this.getNodeParameter('detailsSummary', i, '') as string;
						const body = this.getNodeParameter('detailsBody', i, '') as string;
						const opts = this.getNodeParameter('detailsOptions', i, {}) as IDataObject;
						block = buildDetailsBlock(summary, body, Boolean(opts.showContent));
					} else if (blockType === 'faq') {
						const opts = this.getNodeParameter('faqOptions', i, {}) as IDataObject;
						const faqJson = ((opts.faqItemsJson as string) ?? '').trim();
						let faqList: FaqItemInput[] = [];
						if (faqJson) {
							let parsed: unknown;
							try {
								parsed = JSON.parse(faqJson);
							} catch {
								throw new NodeOperationError(this.getNode(), 'FAQ Items JSON is not valid JSON', {
									itemIndex: i,
								});
							}
							if (!Array.isArray(parsed)) {
								throw new NodeOperationError(this.getNode(), 'FAQ Items JSON must be an array', {
									itemIndex: i,
								});
							}
							faqList = parsed as FaqItemInput[];
						} else {
							const rawFaq = this.getNodeParameter('faqItems', i, {}) as { item?: FaqItemInput[] };
							faqList = rawFaq.item ?? [];
						}
						if (faqList.length === 0) {
							throw new NodeOperationError(this.getNode(), 'Provide at least one FAQ item', {
								itemIndex: i,
							});
						}
						block = buildFaqBlocks(faqList);
					} else if (blockType === 'image') {
						const opts = this.getNodeParameter('imageOptions', i, {}) as IDataObject;
						block = buildImageBlock({
							url: this.getNodeParameter('imageUrl', i, '') as string,
							alt: (opts.alt as string) ?? '',
							caption: (opts.caption as string) ?? '',
							attachmentId: Number(opts.attachmentId ?? 0),
							sizeSlug: (opts.sizeSlug as string) ?? 'large',
							align: (opts.align as string) ?? '',
						});
					} else if (blockType === 'embed') {
						block = buildEmbedBlock(this.getNodeParameter('embedUrl', i, '') as string);
					} else if (blockType === 'spacer') {
						block = buildSpacerBlock(this.getNodeParameter('spacerHeight', i, 40) as number);
					} else if (blockType === 'separator') {
						block = buildSeparatorBlock(
							this.getNodeParameter('separatorStyle', i, 'default') as string,
						);
					} else if (blockType === 'shortcode') {
						const code = (this.getNodeParameter('shortcode', i, '') as string).trim();
						block = serializeBlock('shortcode', code);
					} else if (blockType === 'html') {
						const rawHtml = this.getNodeParameter('rawHtml', i, '') as string;
						block = serializeBlock('html', rawHtml);
					} else if (blockType === 'custom') {
						const blockName = this.getNodeParameter('customBlockName', i, '') as string;
						const opts = this.getNodeParameter('customOptions', i, {}) as {
							attributes?: { entry?: CustomAttrEntry[] };
							innerHtml?: string;
							selfClosing?: boolean;
						};
						const attrs: Record<string, unknown> = {};
						for (const entry of opts.attributes?.entry ?? []) {
							const key = (entry.key ?? '').trim();
							if (!key) continue;
							if (entry.valueType === 'number') {
								attrs[key] = Number(entry.numberValue ?? 0);
							} else if (entry.valueType === 'boolean') {
								attrs[key] = Boolean(entry.booleanValue);
							} else {
								attrs[key] = entry.stringValue ?? '';
							}
						}
						block = buildCustomBlock({
							blockName,
							attributes: attrs,
							innerHtml: opts.innerHtml ?? '',
							selfClosing: Boolean(opts.selfClosing),
						});
					}

					const combineMode = (outOpts.combineMode as string) ?? 'only';
					const existingContent = (outOpts.existingContent as string) ?? '';
					const content = combineBlockMarkup(block, combineMode, existingContent);
					output = { block, content };
				} else {
					throw new NodeOperationError(this.getNode(), `Unsupported operation: ${operation}`, {
						itemIndex: i,
					});
				}

				const base: IDataObject = includeInputFields ? { ...items[i].json } : {};
				returnData.push({
					json: { ...base, ...output },
					pairedItem: { item: i },
				});
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: message },
						pairedItem: { item: i },
					});
					continue;
				}
				throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
