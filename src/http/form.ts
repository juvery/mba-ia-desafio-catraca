import { html, type SafeHtml } from './html.ts';

/** Campo de formulário como texto. Ausente ou repetido vira vazio, para a validação recusar. */
export function field(source: unknown, name: string): string {
  const value = (source as Record<string, unknown> | undefined)?.[name];
  // O Postgres não aceita o caractere nulo em texto.
  return typeof value === 'string' ? value.replaceAll('\0', '') : '';
}

export function errorList(errors: readonly string[]): SafeHtml {
  return html`${errors.map((error) => html`<p class="erro" role="alert">${error}</p>`)}`;
}
