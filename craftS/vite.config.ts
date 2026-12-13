import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * ビルドした JavaScript を index.html の中に埋め込む。
 * ブラウザは file:// で開いたページから別の js ファイル（type="module"）を読むのを止めるので、
 * 1つのファイルにしておくと dist/index.html をダブルクリックしても遊べる。
 */
function inlineScript(): Plugin {
  return {
    name: 'inline-script',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const html of Object.values(bundle)) {
        if (html.type !== 'asset' || !html.fileName.endsWith('.html')) continue;
        let source = String(html.source);
        for (const [name, chunk] of Object.entries(bundle)) {
          if (chunk.type !== 'chunk' || !chunk.isEntry) continue;
          const tag = new RegExp(`<script type="module"[^>]*src="[^"]*${escapeRegExp(chunk.fileName)}"[^>]*></script>`);
          if (!tag.test(source)) continue;
          // 文字列の中の </script を分けて、埋め込んだ先でタグが閉じないようにする
          const code = chunk.code.replace(/<\/(script)/gi, '<\\/$1');
          source = source.replace(tag, () => `<script type="module">\n${code}</script>`);
          delete bundle[name];
        }
        html.source = source;
      }
    },
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export default defineConfig({
  // 相対パスにしておくと、Netlify などのどの場所に置いても動く
  base: './',
  plugins: [inlineScript()],
  build: {
    // 埋め込んだ物の地図ファイルは要らない
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
