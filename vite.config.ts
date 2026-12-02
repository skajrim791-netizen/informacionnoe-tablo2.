import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import {transform as lightningTransform} from 'lightningcss';
import path from 'path';
import postcss from 'postcss';
import {fileURLToPath} from 'url';
import {defineConfig, type IndexHtmlTransformContext, type Plugin} from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === quote && input[i - 1] !== '\\') {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);

    if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

function findMatchingParen(input: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIndex; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === quote && input[i - 1] !== '\\') {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function expandModernPseudoSelector(selector: string): string[] {
  const match = /:(?:where|is)\(/.exec(selector);
  if (!match) return [selector];

  const openParen = match.index + match[0].length - 1;
  const closeParen = findMatchingParen(selector, openParen);
  if (closeParen === -1) return [selector];

  const prefix = selector.slice(0, match.index);
  const inner = selector.slice(openParen + 1, closeParen);
  const suffix = selector.slice(closeParen + 1);
  const branches = splitTopLevelCommas(inner);

  const expanded: string[] = [];
  for (const branch of branches) {
    for (const sub of expandModernPseudoSelector(`${prefix}${branch}${suffix}`)) {
      expanded.push(sub);
    }
  }
  return expanded;
}

function simplifySelectorList(selectorText: string): string {
  const topSelectors = splitTopLevelCommas(selectorText);
  const result: string[] = [];
  for (const sel of topSelectors) {
    result.push(...expandModernPseudoSelector(sel));
  }
  return result.join(', ');
}

function transformCssForSmartTv(rawCss: string, filename: string): string {
  const root = postcss.parse(rawCss);

  // 1. Unwrap @layer blocks in cascade order (properties -> theme -> base -> components -> utilities)
  root.walkAtRules('layer', (atRule) => {
    if (atRule.nodes && atRule.nodes.length > 0) {
      atRule.replaceWith(atRule.nodes);
    } else {
      atRule.remove();
    }
  });

  // 2. Unwrap @supports blocks that only initialize --tw-* custom properties (e.g. -webkit-hyphens fallback)
  // so Smart TV browsers without @property or -webkit-hyphens still receive --tw-border-style: solid, etc.
  root.walkAtRules('supports', (atRule) => {
    if (atRule.params.includes('-webkit-hyphens') && atRule.nodes && atRule.nodes.length > 0) {
      atRule.replaceWith(atRule.nodes);
    }
  });

  // 3. Simplify :where(...) / :is(...) and isolate ::backdrop from universal *,::before,::after rules
  root.walkRules((rule) => {
    if (rule.selector.includes(':where(') || rule.selector.includes(':is(')) {
      rule.selector = simplifySelectorList(rule.selector);
    }

    if (rule.selector.includes('::backdrop')) {
      const parts = splitTopLevelCommas(rule.selector).filter((s) => s !== '::backdrop');
      if (parts.length > 0) {
        rule.selector = parts.join(', ');
      }
    }
  });

  const preprocessed = root.toString();

  // 4. Lower modern color functions (oklch/oklab/#rrggbbaa) and logical properties via LightningCSS
  const transformed = lightningTransform({
    filename,
    code: Buffer.from(preprocessed),
    minify: true,
    targets: {
      chrome: 60 << 16,
      safari: 11 << 16,
    },
  });

  return transformed.code.toString();
}

function smartTvCssAndInlinePlugin(): Plugin {
  const transformedAssets = new Set<string>();

  const ensureCssTransformed = (fileName: string, asset: {type: string; source: string | Uint8Array}): string => {
    const rawCss =
      typeof asset.source === 'string'
        ? asset.source
        : Buffer.from(asset.source).toString('utf8');
    if (transformedAssets.has(fileName)) {
      return rawCss;
    }
    const compatCss = transformCssForSmartTv(rawCss, fileName);
    asset.source = compatCss;
    transformedAssets.add(fileName);
    return compatCss;
  };

  return {
    name: 'smart-tv-css-and-inline',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type === 'asset' && fileName.endsWith('.css')) {
          ensureCssTransformed(fileName, output);
        }
      }
    },
    transformIndexHtml: {
      order: 'post',
      handler(html: string, ctx: IndexHtmlTransformContext): string {
        const bundle = ctx.bundle;
        if (!bundle) {
          return html.replace(
            /<link([^>]*\brel=["']stylesheet["'][^>]*)\scrossorigin(?:=["'][^"']*["'])?([^>]*)>/gi,
            '<link$1$2>'
          );
        }

        return html.replace(
          /<link\b([^>]*\brel=["']stylesheet["'][^>]*)>/gi,
          (fullMatch, attrs: string) => {
            const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(attrs);
            if (!hrefMatch) return fullMatch;

            const normalizedHref = hrefMatch[1].replace(/^\/+/, '');
            const matchedEntry = Object.entries(bundle).find(
              ([fileName, item]) =>
                item.type === 'asset' &&
                fileName.endsWith('.css') &&
                (fileName === normalizedHref || normalizedHref.endsWith(`/${fileName}`))
            );

            if (!matchedEntry) {
              return fullMatch.replace(/\scrossorigin(?:=["'][^"']*["'])?/gi, '');
            }

            const [fileName, asset] = matchedEntry;
            if (asset.type !== 'asset') return fullMatch;

            const cssText = ensureCssTransformed(fileName, asset);
            const safeCss = cssText.replace(/<\/style/gi, '<\\/style');
            return `<style data-inlined-asset="${fileName}">${safeCss}</style>`;
          }
        );
      },
    },
  };
}

export default defineConfig(() => {
  return {
    base: '/',
    build: {
      target: ['chrome79', 'safari13', 'es2019'],
    },
    plugins: [
      react(),
      tailwindcss(),
      smartTvCssAndInlinePlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
