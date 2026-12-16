import { describe, expect, it } from 'vitest';
import { productFormSchema, vendorFormSchema } from '../schemas';

describe('Vendor & Product Zod Schemas', () => {
  it('validates vendor details', () => {
    const valid = vendorFormSchema.safeParse({
      name: 'Kajaria Surfaces',
      email: 'orders@kajaria.com',
      default_lead_time_days: 10,
    });
    expect(valid.success).toBe(true);
  });

  it('requires positive coverage_per_unit on products', () => {
    const invalid = productFormSchema.safeParse({
      sku: 'CN-01',
      name: 'Oak Plank',
      price_unit: 'box',
      coverage_per_unit: 0,
      waste_percent: 10,
    });
    expect(invalid.success).toBe(false);
  });
});
