import { describe, expect, it } from 'vitest';
import { buildWhatsAppUrl, renderWhatsAppMessage } from '../whatsapp';

describe('WhatsApp helpers', () => {
  it('interpolates template placeholders', () => {
    const msg = renderWhatsAppMessage(
      'Hi {{name}}, welcome to {{company_name}} for {{project_type}}.',
      { name: 'Aarav', company_name: 'Crafted Notion', project_type: 'Full Home Interior' }
    );
    expect(msg).toBe('Hi Aarav, welcome to Crafted Notion for Full Home Interior.');
  });

  it('builds a wa.me link with default 91 country code for 10-digit numbers', () => {
    const url = buildWhatsAppUrl('98765 43210', 'Hello');
    expect(url).toBe('https://wa.me/919876543210?text=Hello');
  });

  it('returns null when phone is missing', () => {
    expect(buildWhatsAppUrl('', 'Hello')).toBeNull();
  });
});
