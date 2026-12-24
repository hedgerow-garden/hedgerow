import { describe, expect, it } from 'vitest';
import { gardenCreateSchema, placeLookupBodySchema, placePinBodySchema } from './garden.schemas';

const firstMessage = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message;

describe('place request schemas', () => {
  it('asks for an address when a search is blank, and searches streets by default', () => {
    expect(firstMessage(placeLookupBodySchema.safeParse({ query: '  ' }))).toBe(
      'A garden address is required',
    );
    expect(firstMessage(placeLookupBodySchema.safeParse({}))).toBe('A garden address is required');
    expect(placeLookupBodySchema.parse({ query: 'Main St' }).scope).toBe('street');
  });

  it('asks for a point on the map when a pin is off the globe', () => {
    expect(firstMessage(placePinBodySchema.safeParse({ latitude: 91, longitude: 0 }))).toBe(
      'Pin a point on the map',
    );
  });

  it('lets a property be created without a place', () => {
    expect(gardenCreateSchema.safeParse({ name: 'Off the map' }).success).toBe(true);
  });
});
