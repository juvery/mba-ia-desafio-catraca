import { html, raw, type SafeHtml } from './html.ts';

const CSS = raw(`
  body { font-family: system-ui, sans-serif; max-width: 60rem; margin: 0 auto; padding: 1rem; line-height: 1.5; }
  header { display: flex; gap: 1rem; align-items: center; flex-wrap: wrap; border-bottom: 1px solid #ccc; padding-bottom: .5rem; }
  header form { margin: 0; }
  label { display: block; margin: .5rem 0; }
  input { padding: .35rem; font: inherit; }
  button { padding: .4rem .8rem; font: inherit; cursor: pointer; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; border-bottom: 1px solid #ddd; padding: .4rem; }
  section { margin: 1.5rem 0; }
  .aviso { border: 1px solid #888; background: #f4f4f4; padding: .5rem .8rem; }
  .erro { border: 1px solid #b00; background: #fee; padding: .5rem .8rem; }
`);

export type PageOptions = {
  title: string;
  /** Itens do menu à direita do nome do produto. */
  nav?: SafeHtml;
  /** Mensagem de uso único vinda da ação anterior. */
  notice?: string | undefined;
  /** A que o aviso se refere. Fica fora dele, para o texto do aviso continuar literal. */
  noticeDetail?: string | undefined;
  body: SafeHtml;
};

export function renderPage({ title, nav, notice, noticeDetail, body }: PageOptions): string {
  return html`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Catraca</title>
<link rel="icon" href="data:,">
<style>${CSS}</style>
</head>
<body>
<header><a href="/"><strong>Catraca</strong></a>${nav}</header>
<main>
${notice ? html`<p class="aviso" role="status">${notice}</p>` : null}
${noticeDetail ? html`<p>${noticeDetail}</p>` : null}
<h1>${title}</h1>
${body}
</main>
</body>
</html>`.value;
}
