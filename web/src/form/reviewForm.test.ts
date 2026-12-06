import { describe, expect, it } from 'vitest';
import contract from '../../../contracts/api.v1.openapi.json';
import { MAX_LENGTH } from './reviewForm';

// The longest text of each field is the `maxLength` of the contract. A test keeps the two equal.
type Schemas = Record<string, { properties: Record<string, { maxLength?: number }> }>;
const schemas = contract.components.schemas as unknown as Schemas;
const maxLengthOf = (schema: string, property: string) =>
  schemas[schema]?.properties[property]?.maxLength;

describe('MAX_LENGTH', () => {
  it.each([
    ['name', 'EnteredResult', 'name'],
    ['value', 'Correction', 'value'],
    ['value', 'EnteredResult', 'value'],
    ['unit', 'Correction', 'unit'],
    ['unit', 'EnteredResult', 'unit'],
    ['rangeText', 'Range', 'text'],
    ['rangeLow', 'Range', 'low'],
    ['rangeHigh', 'Range', 'high'],
  ] as const)('%s is the maxLength of %s.%s', (field, schema, property) => {
    expect(MAX_LENGTH[field]).toBe(maxLengthOf(schema, property));
  });
});
