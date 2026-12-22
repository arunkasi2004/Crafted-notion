import type { ProjectSize } from '@/lib/measurements';
import type { LeadRow, LeadStage } from './schemas';

export type StageTransitionCheck =
  | { kind: 'allow' }
  | { kind: 'needs_lost_reason' }
  | { kind: 'needs_size'; message: string }
  | { kind: 'needs_won_convert' }
  | { kind: 'converted_won'; message: string; projectId: string }
  | { kind: 'needs_reopen_reason'; fromStage: LeadStage; toStage: LeadStage };

/**
 * Evaluates human-centric CRM rules before changing a lead's pipeline stage.
 */
export function evaluateLeadStageTransition(
  lead: Pick<LeadRow, 'stage' | 'project_size' | 'project_id'>,
  nextStage: LeadStage
): StageTransitionCheck {
  if (lead.stage === nextStage) {
    return { kind: 'allow' };
  }

  // Already Won & converted into a Project: explain why it stays Won instead of moving back
  if (lead.stage === 'Won' && lead.project_id && nextStage !== 'Won') {
    return {
      kind: 'converted_won',
      projectId: lead.project_id,
      message: `This lead is already marked Won and converted into a studio project. Open the project to manage work, or create a new lead if the client has a new enquiry.`,
    };
  }

  // Reopening a Won (unconverted) or Lost lead back to any active stage requires a reason
  if ((lead.stage === 'Won' || lead.stage === 'Lost') && nextStage !== 'Won' && nextStage !== 'Lost') {
    return {
      kind: 'needs_reopen_reason',
      fromStage: lead.stage,
      toStage: nextStage,
    };
  }

  // Moving to Proposal sent requires project_size so template + pricing band match
  if (nextStage === 'Proposal sent' && !lead.project_size) {
    return {
      kind: 'needs_size',
      message:
        'Choose a project size (Small, Medium, or Large) first so Crafted Notion applies the right proposal template.',
    };
  }

  if (nextStage === 'Lost') {
    return { kind: 'needs_lost_reason' };
  }

  if (nextStage === 'Won' && !lead.project_id) {
    return { kind: 'needs_won_convert' };
  }

  return { kind: 'allow' };
}

export function isValidProjectSize(size: string | null | undefined): size is ProjectSize {
  return size === 'Small' || size === 'Medium' || size === 'Large';
}
