import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatDateTime,
  parseLocalDateTime,
  toInputDateTime,
  toIsoLocal,
} from '../src/shared/dates.ts';
import { formatReais, parseReais } from '../src/shared/money.ts';

test('preço: ponto e vírgula viram centavos sem perder nada', () => {
  const accepted: [string, number][] = [
    ['100', 10_000],
    [' 100,00 ', 10_000],
    ['100.00', 10_000],
    ['100.5', 10_050],
    ['1.234,56', 123_456],
    ['1234,56', 123_456],
    ['1.234', 123_400],
    ['0,01', 1],
    ['0,29', 29],
    ['1.000.000,00', 100_000_000],
  ];
  for (const [text, cents] of accepted) assert.equal(parseReais(text), cents, text);
});

test('preço: recusa zero, sinal, formato torto e valor acima do teto', () => {
  const refused = [
    '',
    'abc',
    '0',
    '0,00',
    '-5',
    '+5',
    '1,234',
    '1.23,45',
    '12.3456',
    '1,2,3',
    '1e3',
    'R$ 10',
    '1.000.000,01',
    '9'.repeat(30),
  ];
  for (const text of refused) assert.equal(parseReais(text), null, text);
});

test('preço: a tela usa espaço comum e separador de milhar', () => {
  assert.equal(formatReais(10_000), 'R$ 100,00');
  assert.equal(formatReais(123_456), 'R$ 1.234,56');
  assert.equal(formatReais(100_000_000), 'R$ 1.000.000,00');
  assert.equal(formatReais(5), 'R$ 0,05');
  assert.equal(formatReais(0), 'R$ 0,00');
  assert.equal(formatReais(10_000).charCodeAt(2), 0x20);
});

test('data: o horário digitado é de São Paulo', () => {
  const date = parseLocalDateTime('2026-12-05T21:00');
  assert.equal(date?.toISOString(), '2026-12-06T00:00:00.000Z');
  assert.ok(date);
  assert.equal(toIsoLocal(date), '2026-12-05T21:00:00-03:00');
  assert.equal(formatDateTime(date), '05/12/2026 21:00');
  assert.equal(toInputDateTime(date), '2026-12-05T21:00');
  assert.equal(parseLocalDateTime('2028-02-29T00:00:59')?.getUTCSeconds(), 59);
});

test('data: recusa o que não existe no calendário e outros formatos', () => {
  const refused = [
    '',
    '2027-02-30T10:00',
    '2027-02-29T10:00',
    '2027-13-01T10:00',
    '2027-01-01T24:00',
    '2027-01-01T10:60',
    '2027-01-01',
    '01/01/2027 10:00',
    '2027-01-01T10:00Z',
  ];
  for (const text of refused) assert.equal(parseLocalDateTime(text), null, text);
});
