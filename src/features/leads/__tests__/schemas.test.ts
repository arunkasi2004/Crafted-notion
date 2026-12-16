import { describe, expect, it } from 'vitest';
import { formatDuration, publicEnquirySchema, quickLeadSchema } from '../schemas';

describe('Lead Zod Schemas & Duration Formatting', () => {
  it('requires at least phone or email on quickLeadSchema', () => {
    const missingContact = quickLeadSchema.safeParse({
      name: 'Rohan Nair',
      phone: '',
      email: '',
      source: 'Website',
      project_type: 'Full Home Interior',
      next_follow_up: '2026-12-20T10:00',
    });
    expect(missingContact.success).toBe(false);
  });

  it('requires next_follow_up on open quick leads', () => {
    const missingFollowUp = quickLeadSchema.safeParse({
      name: 'Rohan Nair',
      phone: '9876543210',
      source: 'Website',
      project_type: 'Full Home Interior',
      next_follow_up: '',
    });
    expect(missingFollowUp.success).toBe(false);
  });

  it('accepts valid public enquiry payload', () => {
    const valid = publicEnquirySchema.safeParse({
      name: 'Aarav Kapoor',
      email: 'aarav@example.com',
      projectType: 'Kitchen & Wardrobe',
      website_hp: '',
    });
    expect(valid.success).toBe(true);
  });

  it('formats duration seconds clearly', () => {
    expect(formatDuration(null)).toBe('In progress');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(125)).toBe('2m 5s');
    expect(formatDuration(3720)).toBe('1h 2m');
  });
});
