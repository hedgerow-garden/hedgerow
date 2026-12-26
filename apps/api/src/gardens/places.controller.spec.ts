import { describe, expect, it } from 'vitest';
import { PlacesController } from './places.controller';

describe('PlacesController', () => {
  const controller = new PlacesController();

  it('finds a town only when asked for an area, to centre the pin map', async () => {
    await expect(
      controller.lookupPlace({ query: 'Washington, DC', scope: 'street' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    const area = await controller.lookupPlace({ query: 'Washington, DC', scope: 'area' });
    expect(area.candidates[0]?.countryCode).toBe('US');
  });

  it('names a pin after what is around it, or by its point when nothing is', async () => {
    await expect(controller.pinPlace({ latitude: 38.9, longitude: -77.1 })).resolves.toMatchObject({
      formattedAddress: 'Pin near Washington, District of Columbia, United States',
      placeId: 'pin:38.90000,-77.10000',
      postalCode: '20500',
      countryCode: 'US',
    });
    await expect(controller.pinPlace({ latitude: 0, longitude: -30 })).resolves.toMatchObject({
      formattedAddress: 'Pin at 0.00000, -30.00000',
      countryCode: null,
    });
  });
});
