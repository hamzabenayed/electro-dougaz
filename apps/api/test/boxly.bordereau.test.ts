import { BadGatewayException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { bordereauResponse, parcelResponse } from '../src/modules/orders/boxly.responses.js';

const valid = { reference: 'BX1000250', format: 'pdf', cod: '45.50' };
function failure(value: unknown) {
  try {
    bordereauResponse(value, valid.reference, 'pdf');
  } catch (error) {
    if (!(error instanceof BadGatewayException)) throw error;
    expect(error.getStatus()).toBe(502);
    return error.getResponse();
  }
  throw new Error('Expected invalid bordereau');
}

describe('privacy-safe bordereau diagnostics', () => {
  it.each(['1.2', '1.200', '1', '0.001', '12.500'])(
    'normalizes positive decimal weight %s without modifying the carrier payload',
    (poids) => {
      const payload = { ...valid, poids };
      expect(bordereauResponse(payload, valid.reference, 'pdf')).toEqual({
        ...valid,
        poids: Number(poids)
      });
      expect(payload.poids).toBe(poids);
    }
  );
  it.each([
    '',
    ' ',
    '0',
    '0.000',
    '-1',
    'NaN',
    'Infinity',
    '1kg',
    '1,2',
    '1e3',
    '0x10',
    ' 1.2 ',
    '9'.repeat(65),
    true,
    {},
    [],
    -1,
    Infinity,
    NaN
  ])('rejects unsafe weight %#', (poids) => {
    expect(failure({ ...valid, poids })).toMatchObject({
      code: 'BOXLY_BORDEREAU_INVALID',
      diagnostic: { field: 'poids', expected: 'positive_number' }
    });
  });
  it.each([
    { value: null, field: 'response', expected: 'object', received: 'null' },
    { value: [], field: 'response', expected: 'object', received: 'array' },
    { value: 'private body', field: 'response', expected: 'object', received: 'string' },
    { value: {}, field: 'reference', expected: 'BX_reference', received: 'missing' },
    {
      value: { ...valid, reference: 100 },
      field: 'reference',
      expected: 'BX_reference',
      received: 'number'
    },
    {
      value: { ...valid, reference: 'BXOTHER' },
      field: 'reference',
      expected: 'matching_order_reference',
      received: 'string'
    },
    {
      value: { ...valid, format: undefined },
      field: 'format',
      expected: 'matching_requested_format',
      received: 'missing'
    },
    {
      value: { ...valid, format: 'image' },
      field: 'format',
      expected: 'matching_requested_format',
      received: 'string'
    },
    {
      value: { ...valid, format: null },
      field: 'format',
      expected: 'pdf_or_image',
      received: 'null'
    },
    {
      value: { ...valid, format: 'html' },
      field: 'format',
      expected: 'pdf_or_image',
      received: 'string'
    },
    {
      value: { ...valid, poids: 'invalid-weight' },
      field: 'poids',
      expected: 'positive_number',
      received: 'string'
    },
    {
      value: { ...valid, poids: 0 },
      field: 'poids',
      expected: 'positive_number',
      received: 'number'
    },
    {
      value: { ...valid, nb_pieces: '1' },
      field: 'nb_pieces',
      expected: 'positive_safe_integer',
      received: 'string'
    },
    {
      value: { ...valid, nb_pieces: 1.2 },
      field: 'nb_pieces',
      expected: 'positive_safe_integer',
      received: 'number'
    },
    { value: { ...valid, fragile: 0 }, field: 'fragile', expected: 'boolean', received: 'number' },
    {
      value: { ...valid, ouvrable: 'false' },
      field: 'ouvrable',
      expected: 'boolean',
      received: 'string'
    },
    {
      value: { ...valid, statut: {} },
      field: 'statut',
      expected: 'status_code',
      received: 'object'
    },
    {
      value: { ...valid, type: 'unknown' },
      field: 'type',
      expected: 'livraison_or_echange_or_retour',
      received: 'string'
    },
    {
      value: { ...valid, cod: '45,50' },
      field: 'cod',
      expected: 'nonnegative_decimal_max_3_places',
      received: 'string'
    },
    {
      value: { ...valid, cod: -1 },
      field: 'cod',
      expected: 'nonnegative_decimal_max_3_places',
      received: 'number'
    },
    {
      value: { ...valid, destinataire_telephone: 22334455 },
      field: 'destinataire_telephone',
      expected: 'string_max_4000',
      received: 'number'
    },
    {
      value: { ...valid, notes: 'x'.repeat(4001) },
      field: 'notes',
      expected: 'string_max_4000',
      received: 'string'
    }
  ])(
    'identifies $field as $received without relaxing validation',
    ({ value, field, expected, received }) => {
      expect(failure(value)).toEqual({
        statusCode: 502,
        error: 'Bad Gateway',
        code: 'BOXLY_BORDEREAU_INVALID',
        message: `Réponse Boxly incomplète ou incohérente (bordereau : ${field}; attendu : ${expected}; reçu : ${received}).`,
        diagnostic: { endpoint: 'bordereau', field, expected, received }
      });
    }
  );

  it('never serializes customer data, unexpected keys, nested secrets or parcel references', () => {
    const secret = 'PRIVATE_SENTINEL_DO_NOT_EXPOSE';
    const payload = {
      ...valid,
      destinataire_nom: 'CUSTOMER_SENTINEL',
      destinataire_telephone: '22334455',
      destinataire_adresse: 'ADDRESS_SENTINEL',
      notes: { [secret]: { api_key: secret } },
      [secret]: secret
    };
    const serialized = JSON.stringify(failure(payload));
    for (const forbidden of [
      secret,
      'CUSTOMER_SENTINEL',
      '22334455',
      'ADDRESS_SENTINEL',
      valid.reference,
      'api_key'
    ])
      expect(serialized).not.toContain(forbidden);
    expect(failure(payload)).toMatchObject({ diagnostic: { field: 'notes', received: 'object' } });
  });

  it('still strips extra fields and accepts documented values, false and nullable optional fields', () => {
    expect(
      bordereauResponse(
        { ...valid, fragile: false, ouvrable: true, poids: null, notes: null, api_key: 'hidden' },
        valid.reference,
        'pdf'
      )
    ).toEqual({ ...valid, fragile: false, ouvrable: true });
    expect(bordereauResponse({ ...valid, format: 'image' }, valid.reference, 'image').format).toBe(
      'image'
    );
  });

  it('keeps non-bordereau validation errors generic', () => {
    try {
      parcelResponse({ ...valid, poids: '1.2' });
    } catch (error) {
      if (!(error instanceof BadGatewayException)) throw error;
      expect(error.getResponse()).toEqual({
        statusCode: 502,
        error: 'Bad Gateway',
        message: 'Réponse Boxly incomplète ou incohérente'
      });
      return;
    }
    throw new Error('Expected invalid parcel');
  });
});
