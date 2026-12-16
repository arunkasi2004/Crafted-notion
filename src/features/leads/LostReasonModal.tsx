import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Select } from '@/components/ui/select';
import { useLookupValues } from '@/features/settings/hooks';

interface LostReasonModalProps {
  open: boolean;
  leadName: string;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

export function LostReasonModal({ open, leadName, onCancel, onConfirm }: LostReasonModalProps) {
  const { data: reasons = [] } = useLookupValues('lost_reason');
  const options =
    reasons.length > 0
      ? reasons.map((r) => r.label)
      : ['Budget mismatch', 'Timeline too tight', 'Went with competitor', 'Project postponed', 'Unresponsive'];
  const [selectedReason, setSelectedReason] = useState(options[0]);

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Mark lead as Lost"
      description={`Select why ${leadName} did not move forward.`}
    >
      <div className="space-y-4">
        <div>
          <Label htmlFor="lost-reason-select">Lost reason *</Label>
          <Select
            id="lost-reason-select"
            value={selectedReason}
            onChange={(e) => setSelectedReason(e.target.value)}
          >
            {options.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" onClick={() => onConfirm(selectedReason)}>
            Confirm Lost
          </Button>
        </div>
      </div>
    </Modal>
  );
}
