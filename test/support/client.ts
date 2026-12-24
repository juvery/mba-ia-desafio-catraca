import type { FastifyInstance } from 'fastify';

export type Client = ReturnType<typeof createClient>;

/**
 * Navegador mínimo sobre `app.inject`: guarda os cookies e não segue redirecionamento. Não
 * manda `Origin`, a menos que o teste peça.
 */
export function createClient(app: FastifyInstance) {
  const cookies = new Map<string, string>();

  async function send(
    method: 'GET' | 'POST',
    url: string,
    form?: Record<string, string>,
    headers: Record<string, string> = {},
  ) {
    const response = await app.inject({
      method,
      url,
      headers: {
        ...(form && { 'content-type': 'application/x-www-form-urlencoded' }),
        ...headers,
      },
      cookies: Object.fromEntries(cookies),
      ...(form && { payload: new URLSearchParams(form).toString() }),
    });
    for (const { name, value } of response.cookies) {
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    return response;
  }

  return {
    cookies,
    get: (url: string, headers?: Record<string, string>) => send('GET', url, undefined, headers),
    post: (url: string, form: Record<string, string> = {}, headers?: Record<string, string>) =>
      send('POST', url, form, headers),
    login: (email: string, password: string) => send('POST', '/entrar', { email, password }),
  };
}
