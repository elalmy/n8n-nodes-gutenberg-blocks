# n8n-nodes-gutenberg-blocks

[![npm version](https://img.shields.io/npm/v/n8n-nodes-gutenberg-blocks?logo=npm)](https://www.npmjs.com/package/n8n-nodes-gutenberg-blocks)
[![CI](https://github.com/elalmy/n8n-nodes-gutenberg-blocks/actions/workflows/ci.yml/badge.svg)](https://github.com/elalmy/n8n-nodes-gutenberg-blocks/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

An [n8n](https://n8n.io/) community node for working with **WordPress Gutenberg blocks** — built with **zero runtime dependencies**.

Stop stuffing fragile regex scripts into n8n Code nodes just to turn AI-generated Markdown into native WordPress blocks (or turn WordPress posts back into Markdown for RAG, `llms.txt`, and repurposing).

## Features

- **Markdown to Blocks:** Converts CommonMark & GFM Markdown (headings, paragraphs, bold/italic/strikethrough, inline code, links, images with captions, nested ordered/unordered lists using `wp:list-item`, blockquotes, fenced code blocks, aligned tables, separators) into valid WordPress 6.6+ Gutenberg block markup.
  - Optional YAML frontmatter parsing (keeps metadata out of the post body).
  - Optional **Strip First H1** (returns `extractedTitle` for WordPress's `title` field).
  - Optional **Shift Heading Levels Down** (`H1 -> H2 .. H6`) and unique heading anchor `id` generation.
  - Safe URL sanitization (blocks `javascript:`, `data:`, and `vbscript:` links).
  - Full Unicode / Arabic / RTL text support.
  - Returns `blocksCount`, `headings`, `wordCount`, `readingTimeMinutes`, `imagesCount`, and `linksCount`.
- **Blocks to Markdown:** Converts Gutenberg block markup (`content.raw`) **or** rendered WordPress HTML (`content.rendered`) back to clean Markdown — with optional YAML frontmatter prepending.
- **Parse Blocks:** Parses Gutenberg block markup into a structured JSON tree (`blockName`, `attrs`, `innerHTML`, `innerBlocks`, `text`), with optional filtering by block name and an SEO summary (block counts, headings, images with `missingAlt`, links, word count).
- **Build Block:** Generates valid markup for `Buttons`, `Callout Group (Markdown)`, `Details / Accordion`, `FAQ (Details Accordions)`, `Image`, `Embed`, `Spacer`, `Separator`, `Shortcode`, `Custom HTML`, and any `Custom Block` (`namespace/name`), with optional **Prepend** / **Append** to existing content.
- **Strip Blocks:** Removes Gutenberg comments and HTML tags to return clean plain text, `wordCount`, `characterCount`, `readingTimeMinutes`, and a word-boundary `excerpt`.

## Zero Runtime Dependencies & Security

- `dependencies` is empty — pure TypeScript compiled to JavaScript.
- Makes **no** outbound network requests, reads **no** local files, and accesses **no** environment variables.
- Safe for both self-hosted n8n instances and automated workflows.
- Marked `usableAsTool: true` so n8n AI Agents can call it directly.

## Installation

### Inside n8n (Recommended)

1. Open your n8n instance and go to **Settings → Community Nodes**.
2. Select **Install**.
3. Enter `n8n-nodes-gutenberg-blocks`.
4. Confirm and install.

### Manual (Self-Hosted)

```bash
npm install n8n-nodes-gutenberg-blocks
```

## Example: AI Article (Markdown) → WordPress

1. Generate an article in Markdown with OpenAI, Claude, or Gemini (or read from Notion / Google Docs).
2. Pass the Markdown into **Gutenberg Blocks** with operation **Markdown to Blocks**:
   - Enable **Parse YAML Frontmatter** and **Strip First H1**.
3. Pass `{{$json.extractedTitle}}` into the built-in **WordPress** node's `Title` field and `{{$json.content}}` into `Content`.

WordPress opens the post as native, editable Gutenberg blocks — no Classic Block wrapper.

## Compatibility

- Tested against n8n `n8nNodesApiVersion: 1` (`n8n-workflow` peer dependency `*`).
- Requires Node.js `>= 20`.
- Outputs WordPress Block Editor markup compatible with WordPress 6.6+ (including `wp-block-heading`, `wp-block-list`, and inner `wp:list-item` blocks).

## Development

```bash
npm install
npm run build
npm run lint
npm test
```

To test interactively in a local n8n instance:

```bash
npm run dev
```

## Resources

- [n8n Community Nodes Documentation](https://docs.n8n.io/integrations/community-nodes/)
- [Author Website](https://ahmed-abdelhamed.com/en/)
- [Issue Tracker](https://github.com/elalmy/n8n-nodes-gutenberg-blocks/issues)

## License

[MIT](LICENSE) © 2026 [Ahmed Abdelhamed](https://ahmed-abdelhamed.com/)
