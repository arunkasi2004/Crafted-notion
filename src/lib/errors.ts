/**
 * Translates technical Postgres / PostgREST / Supabase errors into plain, helpful English.
 */
export function humanizeDbError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err ?? '');

  const msg = raw.trim();
  if (!msg) return fallback;

  const lower = msg.toLowerCase();

  if (lower.includes('next follow-up date')) {
    return 'Open leads need a next follow-up date so no enquiry goes cold.';
  }
  if (lower.includes('lost reason is required')) {
    return 'Please select or enter a reason before marking a lead as Lost.';
  }
  if (lower.includes('project size must be set')) {
    return 'Choose a project size (Small, Medium, or Large) before sending a proposal.';
  }
  if (lower.includes('only an owner may reassign') || lower.includes('permission denied')) {
    return 'You do not have permission to perform this action.';
  }
  if (lower.includes('row-level security') || lower.includes('42501')) {
    return 'Your role cannot update this record directly. Ask your Studio Owner or Manager if you need access.';
  }
  if (lower.includes('duplicate key') || lower.includes('23505')) {
    if (lower.includes('sku')) return 'A product with this SKU already exists.';
    if (lower.includes('email')) return 'A record with this email address already exists.';
    if (lower.includes('phone')) return 'A record with this phone number already exists.';
    return 'This record already exists.';
  }
  if (lower.includes('foreign key') || lower.includes('23503')) {
    return 'This item is linked to other studio records and cannot be removed directly.';
  }
  if (lower.includes('leads_require_phone_or_email')) {
    return 'Please provide at least a phone number or an email address.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Connection issue — please check your internet and try again.';
  }

  return msg;
}
