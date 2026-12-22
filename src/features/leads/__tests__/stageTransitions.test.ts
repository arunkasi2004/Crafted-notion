import { describe, expect, it } from 'vitest';
import { humanizeDbError } from '@/lib/errors';
import { evaluateLeadStageTransition } from '../stageTransitions';

describe('evaluateLeadStageTransition', () => {
  it('blocks moving a converted Won lead back to New enquiry with clear reason & project link', () => {
    const res = evaluateLeadStageTransition(
      { stage: 'Won', project_size: 'Medium', project_id: 'proj-123' },
      'New enquiry'
    );
    expect(res.kind).toBe('converted_won');
    if (res.kind === 'converted_won') {
      expect(res.projectId).toBe('proj-123');
      expect(res.message).toMatch(/already marked Won/i);
    }
  });

  it('requires a reason and follow-up when reopening an unconverted Won or Lost lead', () => {
    const fromWon = evaluateLeadStageTransition(
      { stage: 'Won', project_size: 'Small', project_id: null },
      'New enquiry'
    );
    expect(fromWon).toEqual({
      kind: 'needs_reopen_reason',
      fromStage: 'Won',
      toStage: 'New enquiry',
    });

    const fromLost = evaluateLeadStageTransition(
      { stage: 'Lost', project_size: null, project_id: null },
      'Contacted'
    );
    expect(fromLost).toEqual({
      kind: 'needs_reopen_reason',
      fromStage: 'Lost',
      toStage: 'Contacted',
    });
  });

  it('requires project size before moving to Proposal sent', () => {
    const res = evaluateLeadStageTransition(
      { stage: 'Site visit done', project_size: null, project_id: null },
      'Proposal sent'
    );
    expect(res.kind).toBe('needs_size');
  });

  it('prompts to convert into a Project when moving an unconverted lead to Won', () => {
    const res = evaluateLeadStageTransition(
      { stage: 'Proposal sent', project_size: 'Medium', project_id: null },
      'Won'
    );
    expect(res.kind).toBe('needs_won_convert');

    const alreadyLinked = evaluateLeadStageTransition(
      { stage: 'Proposal sent', project_size: 'Medium', project_id: 'proj-1' },
      'Won'
    );
    expect(alreadyLinked.kind).toBe('allow');
  });

  it('translates Postgres errors into friendly English', () => {
    expect(
      humanizeDbError(new Error('Every open lead requires a next follow-up date'))
    ).toMatch(/no enquiry goes cold/i);
    expect(humanizeDbError(new Error('duplicate key value violates unique constraint'))).toMatch(
      /already exists/i
    );
  });
});
