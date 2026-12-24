import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '@/domain/model';
import { account, category, exportData, operation, tag } from '@/test/factories';
import { canonicalJson, sha256Hex, toHex } from './checksum';
import { escapeFormula, needsFormulaEscape } from './sanitize';
import {
  applyMapping,
  guessDateFormat,
  headerSignature,
  isOwnCsvFormat,
  operationsToCsv,
  parseBankAmount,
  parseCsvTable,
  parseDateWithFormat,
  parseOwnCsv,
  suggestMapping,
  tableToCsv,
} from './csv/csv';
import {
  DecryptionError,
  decryptText,
  encryptText,
  isEncryptedFile,
  passwordStrength,
} from './crypto/encryption';
import {
  checksumOf,
  envelopeToText,
  exportFileName,
  mergeExportData,
  parseExportJson,
  serializeExport,
} from './json/export-json';
import { ioApi } from './workers/io-api';

const meta = { fileName: 'f', fileHash: '0'.repeat(64), currency: 'EUR' };

describe('checksum and sanitisation', () => {
  it('canonical JSON sorts keys recursively and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[{"y":2,"z":1}]},"b":1}',
    );
  });

  it('hashes with SHA-256', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(toHex(new Uint8Array([0, 255]))).toBe('00ff');
  });

  it('escapes values a spreadsheet would read as a formula', () => {
    expect(['=1+1', '+33 6', '-12', '@SUM', '\tx', 'Café'].map(escapeFormula)).toEqual([
      "'=1+1",
      "'+33 6",
      "'-12",
      "'@SUM",
      "'\tx",
      'Café',
    ]);
    expect(needsFormulaEscape('ok')).toBe(false);
  });
});

describe('CSV', () => {
  const acc = account({ name: 'Compte courant' });
  const parent = category({ name: 'Alimentation' });
  const cat = category({ name: 'Café', parentId: parent.id });
  const t = tag({ name: 'voyage' });
  const ops = [
    operation({
      accountId: acc.id,
      categoryId: cat.id,
      amountMinor: -1250,
      label: '=cmd|calc',
      tagIds: [t.id],
      note: 'a;b "c"',
      amountExpression: '-(10+2,5)',
    }),
    operation({
      accountId: acc.id,
      kind: 'transfer',
      amountMinor: -5000,
      label: 'Izly',
      transferGroupId: 'g1',
      date: null,
    }),
  ];
  const ctx = { categories: [parent, cat], accounts: [acc], tags: [t], currency: 'EUR' };

  it('exports RFC 4180 with BOM, semicolons and French decimals', () => {
    const csv = operationsToCsv(ops, ctx);
    expect(csv.startsWith('﻿Date;Période;Montant')).toBe(true);
    expect(csv).toContain(
      ';-12,50;EUR;Dépense;Café;Alimentation;\'=cmd|calc;Compte courant;voyage;"a;b ""c""";Validée;\'-(10+2,5)',
    );
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(tableToCsv(['A', '=B'], [['=x', 1.5]])).toBe("﻿A;'=B\r\n'=x;1,5\r\n");
  });

  it('re-imports its own format (round trip) with transfers re-linked', () => {
    const table = parseCsvTable(operationsToCsv(ops, ctx));
    expect(isOwnCsvFormat(table.headers)).toBe(true);
    const parsed = parseOwnCsv(table, meta);
    expect(parsed.rejected).toEqual([]);
    expect(parsed.rows[0]).toMatchObject({
      amountMinor: -1250,
      label: '=cmd|calc',
      categoryName: 'Café',
      parentCategoryName: 'Alimentation',
      tagNames: ['voyage'],
      note: 'a;b "c"',
      amountExpression: '-(10+2,5)',
      kind: 'expense',
    });
    expect(parsed.rows[1]).toMatchObject({
      kind: 'transfer',
      date: null,
      period: '2026-10',
      externalId: 'g1',
    });
  });

  it('rejects broken rows of its own format', () => {
    const table = parseCsvTable(
      'Date;Période;Montant;Devise;Type;Catégorie;Libellé;Identifiant\n2026-10-01;2026-10;0;EUR;Dépense;X;Y;1\nxx;2026-10;1;EUR;Dépense;X;Y;2\n2026-10-01;2026-10;1;EUR;Autre;X;Y;3\n;;;;;;;\n',
    );
    const parsed = parseOwnCsv(table, meta);
    expect(parsed.rejected.map((r) => r.reason)).toEqual([
      'zeroAmount',
      'invalidDate',
      'unparsableRow',
    ]);
  });

  it('parses bank amounts and dates in many formats', () => {
    expect(parseBankAmount('1 234,56', ',')).toBe(123456);
    expect(parseBankAmount('-1.234,56 €', ',')).toBe(-123456);
    expect(parseBankAmount('(12.50)', '.')).toBe(-1250);
    expect(parseBankAmount('12,50-', ',')).toBe(-1250);
    expect(parseBankAmount('1,234.56', '.')).toBe(123456);
    expect(parseBankAmount('abc', ',')).toBeNull();
    expect(parseBankAmount('', ',')).toBeNull();
    expect(parseDateWithFormat('23/10/2026', 'dd/MM/yyyy')).toBe('2026-10-23');
    expect(parseDateWithFormat('10/23/26', 'MM/dd/yyyy')).toBe('2026-10-23');
    expect(parseDateWithFormat('20261023', 'yyyyMMdd')).toBe('2026-10-23');
    expect(parseDateWithFormat('2026-10-23', 'yyyy-MM-dd')).toBe('2026-10-23');
    expect(parseDateWithFormat('31/02/2026', 'dd/MM/yyyy')).toBeNull();
    expect(parseDateWithFormat(' ', 'dd/MM/yyyy')).toBeNull();
    expect(guessDateFormat(['2026-10-01'])).toBe('yyyy-MM-dd');
    expect(guessDateFormat(['20261001'])).toBe('yyyyMMdd');
    expect(guessDateFormat(['01.10.2026'])).toBe('dd.MM.yyyy');
    expect(guessDateFormat(['01-10-2026'])).toBe('dd-MM-yyyy');
    expect(guessDateFormat(['10/23/2026'])).toBe('MM/dd/yyyy');
    expect(guessDateFormat(['23/10/2026'])).toBe('dd/MM/yyyy');
  });

  it('maps bank statement columns (single and debit/credit)', () => {
    const table = parseCsvTable(
      'Date opération;Libellé;Débit;Crédit\n01/10/2026;CB CAFE;2,50;\n02/10/2026;VIR SALAIRE;;1240,00\n03/10/2026;;;\n04/10/2026;FRAIS;0,00;\nxx;A;1;\n',
    );
    const mapping = suggestMapping(table);
    expect(mapping).toMatchObject({
      dateColumn: 0,
      amountMode: 'debitCredit',
      debitColumn: 2,
      creditColumn: 3,
      decimal: ',',
      labelColumns: [1],
    });
    const parsed = applyMapping(table, mapping, meta);
    expect(parsed.rows.map((r) => [r.date, r.amountMinor, r.kind, r.label])).toEqual([
      ['2026-10-01', -250, 'expense', 'CB CAFE'],
      ['2026-10-02', 124000, 'income', 'VIR SALAIRE'],
    ]);
    expect(parsed.rejected.map((r) => r.reason)).toEqual([
      'invalidAmount',
      'zeroAmount',
      'invalidDate',
    ]);
    const single = parseCsvTable(
      'date,amount,description,category\n2026-10-01,-12.5,Coffee,Food\n',
    );
    const m2 = suggestMapping(single);
    const p2 = applyMapping(single, { ...m2, invertSign: true }, meta);
    expect(p2.rows[0]).toMatchObject({ amountMinor: 1250, categoryName: 'Food', label: 'Coffee' });
    expect(headerSignature(['Date', 'Libellé'])).toBe('date|libelle');
    expect(parseCsvTable('a;b\n1;2', false).headers).toEqual(['Colonne 1', 'Colonne 2']);
  });
});

describe('encrypted backup', () => {
  it('encrypts with AES-GCM and refuses a wrong password', async () => {
    const text = await encryptText('{"secret":1}', 'correct horse', 100_000);
    expect(isEncryptedFile(text)).toBe(true);
    expect(text).not.toContain('secret');
    expect(JSON.parse(text)).toMatchObject({
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 100_000 },
      cipher: { name: 'AES-GCM' },
    });
    expect(await decryptText(text, 'correct horse')).toBe('{"secret":1}');
    await expect(decryptText(text, 'wrong')).rejects.toEqual(new DecryptionError('wrongPassword'));
    await expect(decryptText('nope', 'x')).rejects.toEqual(new DecryptionError('notEncrypted'));
    await expect(decryptText('{"format":"other"}', 'x')).rejects.toEqual(
      new DecryptionError('notEncrypted'),
    );
    const weak = JSON.stringify({
      ...JSON.parse(text),
      kdf: { ...JSON.parse(text).kdf, iterations: 10 },
    });
    await expect(decryptText(weak, 'x')).rejects.toEqual(new DecryptionError('unsupported'));
  });

  it('uses 600 000 PBKDF2 iterations by default', async () => {
    const text = await encryptText('x', 'p');
    expect(JSON.parse(text).kdf.iterations).toBe(600_000);
  });

  it('rates passwords', () => {
    expect(passwordStrength('a')).toBe(0);
    expect(passwordStrength('Abcdefgh12!x')).toBe(4);
  });
});

describe('JSON export', () => {
  it('serialises deterministically and re-imports identical data', async () => {
    const data = exportData();
    const first = await serializeExport(data, '1.0.0', '2026-10-23T10:00:00.000Z');
    expect(
      first.text.startsWith('{"format":"finances-app","schemaVersion":2,"appVersion":"1.0.0"'),
    ).toBe(true);
    const parsed = await parseExportJson(first.text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.checksumValid).toBe(true);
    expect(parsed.migrated).toBe(false);
    const second = await serializeExport(parsed.data, '1.0.0', '2026-10-24T10:00:00.000Z');
    const body = (t: string): string => t.slice(t.indexOf('"data"'));
    expect(body(second.text)).toBe(body(first.text));
    expect(second.envelope.checksum).toBe(first.envelope.checksum);
    expect(envelopeToText(first.envelope)).toBe(first.text);
    // Checksum built from the shared per-entity strings = checksum of the canonical JSON.
    expect(first.envelope.checksum).toBe(await checksumOf(first.envelope.data));
  });

  it('detects tampering, refuses newer versions and invalid content', async () => {
    const { text } = await serializeExport(exportData(), '1.0.0', '2026-10-23T10:00:00.000Z');
    const tampered = text.replace('"label":"Café"', '"label":"Thé"');
    const result = await parseExportJson(tampered);
    expect(result.ok && result.checksumValid).toBe(false);
    expect(await parseExportJson('{')).toEqual({ ok: false, issue: { code: 'notJson' } });
    expect(await parseExportJson('{"a":1}')).toEqual({ ok: false, issue: { code: 'notExport' } });
    const newer = JSON.stringify({ ...JSON.parse(text), schemaVersion: 99 });
    expect(await parseExportJson(newer)).toEqual({
      ok: false,
      issue: { code: 'tooNew', fileVersion: 99, appVersion: SCHEMA_VERSION },
    });
    const invalid = JSON.stringify({
      ...JSON.parse(text),
      data: { ...JSON.parse(text).data, operations: [{ id: 'x' }] },
    });
    const r = await parseExportJson(invalid);
    expect(!r.ok && r.issue.code).toBe('invalidData');
  });

  it('merges by id, most recent update wins', () => {
    const local = exportData();
    const op = local.operations[0];
    if (!op) throw new Error('fixture');
    const incoming = {
      ...local,
      operations: [
        { ...op, label: 'Nouveau', updatedAt: '2030-01-01T00:00:00.000Z' },
        operation({ accountId: op.accountId }),
      ],
      settings: { ...local.settings, updatedAt: '2000-01-01T00:00:00.000Z', currency: 'USD' },
    };
    const { data, conflicts } = mergeExportData(local, incoming);
    expect(conflicts).toBe(1);
    expect(data.operations).toHaveLength(2);
    expect(data.operations.find((o) => o.id === op.id)?.label).toBe('Nouveau');
    expect(data.settings.currency).toBe('EUR');
  });

  it('names files finances_AAAA-MM-JJ_HHmm.json', () => {
    expect(exportFileName(new Date(2026, 9, 3, 9, 5))).toBe('finances_2026-10-03_0905.json');
  });
});

describe('worker API', () => {
  const acc = account();
  const food = category({ name: 'Alimentation' });
  const sub = category({ name: 'Café', parentId: food.id });
  const income = category({ name: 'Revenu', kind: 'income' });
  const ops = [
    operation({
      accountId: acc.id,
      categoryId: sub.id,
      amountMinor: -250,
      period: '2026-09',
      date: '2026-09-01',
    }),
    operation({
      accountId: acc.id,
      categoryId: income.id,
      kind: 'income',
      amountMinor: 10000,
      period: '2026-11',
      date: '2026-11-01',
    }),
  ];
  const ctx = { categories: [food, sub, income], accounts: [acc], tags: [], currency: 'EUR' };

  it('exposes every function through the worker API', async () => {
    expect(await ioApi.hash(new Uint8Array([1]))).toHaveLength(64);
    expect(await ioApi.buildCsv(ops, ctx)).toContain('Café');
    const table = await ioApi.parseCsvTable('Date;Montant;Libellé\n01/10/2026;-1,00;A\n', true);
    const m = suggestMapping(table);
    expect((await ioApi.applyCsvMapping(table, m, meta)).rows).toHaveLength(1);
    expect((await ioApi.parseOwnCsv(table, meta)).rows).toHaveLength(0);
    const { text, checksum } = await ioApi.serializeExport(
      exportData(),
      '1.0.0',
      '2026-10-23T10:00:00.000Z',
    );
    expect(checksum).toMatch(/^sha256-/);
    expect((await ioApi.parseJson(text)).ok).toBe(true);
    const enc = await ioApi.encrypt('x', 'password');
    expect(await ioApi.decrypt(enc, 'password')).toBe('x');
  });
});
