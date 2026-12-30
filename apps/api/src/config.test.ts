import { describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';

const env = {
  DATABASE_URL: 'postgres://atlas:atlas@localhost:5432/atlas',
  BETTER_AUTH_URL: 'http://localhost:8080',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  AUTH_ALLOWED_EMAILS: 'ana@example.com',
  FILES_DIR: '/tmp/atlas',
};

describe('loadConfig', () => {
  it('usa a porta 8080 por padrão', () => {
    expect(loadConfig(env)).toMatchObject({
      port: 8080,
      databaseUrl: env.DATABASE_URL,
    });
  });

  it('usa a porta definida pelo Cloud Run', () => {
    expect(loadConfig({ ...env, PORT: '3000' }).port).toBe(3000);
  });

  it.each(['abc', '0', '70000', ''])('recusa PORT=%j', (PORT) => {
    expect(() => loadConfig({ ...env, PORT })).toThrow('PORT');
  });

  it.each(Object.keys(env))('exige %s', (name) => {
    expect(() => loadConfig({ ...env, [name]: '' })).toThrow(name);
  });

  it('prefere o bucket à pasta', () => {
    expect(loadConfig({ ...env, FILES_BUCKET: 'atlas' }).files).toEqual({
      bucket: 'atlas',
    });
  });

  it('o administrador é opcional', () => {
    expect(loadConfig(env).adminEmails).toEqual(new Set());
    const ADMIN_EMAILS = ' Ana@Example.com ';
    expect(loadConfig({ ...env, ADMIN_EMAILS }).adminEmails).toEqual(
      new Set(['ana@example.com']),
    );
  });

  it('normaliza a lista de e-mails', () => {
    const AUTH_ALLOWED_EMAILS = ' Ana@Example.com, bia@example.com ,';
    expect(
      loadConfig({ ...env, AUTH_ALLOWED_EMAILS }).auth.allowedEmails,
    ).toEqual(new Set(['ana@example.com', 'bia@example.com']));
  });

  it('recusa uma lista só com vírgulas', () => {
    expect(() => loadConfig({ ...env, AUTH_ALLOWED_EMAILS: ', ,' })).toThrow(
      'AUTH_ALLOWED_EMAILS',
    );
  });

  it('recusa segredo curto sem mostrar o valor', () => {
    const load = () => loadConfig({ ...env, BETTER_AUTH_SECRET: 'curto' });
    expect(load).toThrow('32 caracteres');
    expect(load).not.toThrow('curto');
  });

  it('sem modelo, o Atlas sobe com o Book Map desligado', () => {
    expect(loadConfig(env).ai).toBeUndefined();
  });

  it('com modelo, exige a chave dele e um teto de gasto', () => {
    const ai = { ...env, AI_MODEL: 'claude-haiku-5-5' };
    expect(() => loadConfig(ai)).toThrow('ANTHROPIC_API_KEY');
    const ready = { ...ai, ANTHROPIC_API_KEY: 'k' };
    expect(loadConfig(ready).ai?.monthlyLimitUsd).toBe(3);
    for (const AI_MONTHLY_LIMIT_USD of ['', '0', 'x', '1000']) {
      expect(() => loadConfig({ ...ready, AI_MONTHLY_LIMIT_USD })).toThrow(
        'AI_MONTHLY_LIMIT_USD',
      );
    }
    expect(() => loadConfig({ ...ready, AI_MODEL: 'toString' })).toThrow(
      'AI_MODEL',
    );
  });

  it('não deixa os livros irem para um modelo que aprende com eles', () => {
    const AI_MODEL = 'gemini-3.5-flash-lite-free';
    expect(() =>
      loadConfig({ ...env, AI_MODEL, GOOGLE_GENERATIVE_AI_API_KEY: 'k' }),
    ).toThrow('textos públicos');
  });
});
