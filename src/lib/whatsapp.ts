export interface WhatsAppTemplateVars {
  name?: string | null;
  company_name?: string | null;
  project_type?: string | null;
}

/**
 * Replaces {{name}}, {{company_name}}, and {{project_type}} placeholders in a saved template.
 */
export function renderWhatsAppMessage(
  template: string,
  vars: WhatsAppTemplateVars
): string {
  return template
    .replace(/\{\{\s*name\s*\}\}/gi, vars.name?.trim() || 'there')
    .replace(/\{\{\s*company_name\s*\}\}/gi, vars.company_name?.trim() || 'Crafted Notion')
    .replace(/\{\{\s*project_type\s*\}\}/gi, vars.project_type?.trim() || 'interior design project');
}

/**
 * Builds a wa.me click-to-chat URL. Defaults 10-digit Indian numbers to +91 if no country code.
 */
export function buildWhatsAppUrl(phone: string | null | undefined, message: string): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D+/g, '');
  if (!digits) return null;
  if (digits.length === 10) {
    digits = `91${digits}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
