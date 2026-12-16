import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { useBookSiteVisit } from './hooks';
import { bookVisitSchema, type BookVisitInput } from './schemas';

interface BookVisitModalProps {
  open: boolean;
  onClose: () => void;
  leadId: string;
  leadStage: string;
  clientName: string;
  clientEmail: string | null;
  defaultAddress: string;
  ownerId: string | null;
}

export function BookVisitModal({
  open,
  onClose,
  leadId,
  leadStage,
  clientName,
  clientEmail,
  defaultAddress,
  ownerId,
}: BookVisitModalProps) {
  const { user } = useAuth();
  const bookVisit = useBookSiteVisit();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<BookVisitInput>({
    resolver: zodResolver(bookVisitSchema),
    defaultValues: {
      address: defaultAddress,
      scheduled_at: '',
      notes: '',
    },
  });

  const onSubmit = async (values: BookVisitInput) => {
    const attendees = [ownerId ?? user?.id].filter((x): x is string => Boolean(x));
    await bookVisit.mutateAsync({
      leadId,
      leadStage,
      clientEmail,
      clientName,
      scheduledAt: values.scheduled_at,
      address: values.address,
      attendees,
      notes: values.notes,
    });
    reset();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Book site visit"
      description={`Schedule an on-site measurement visit for ${clientName}.`}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <Label htmlFor="sv-when">Date & time *</Label>
          <Input id="sv-when" type="datetime-local" {...register('scheduled_at')} />
          {errors.scheduled_at && (
            <p className="mt-1 text-sm text-destructive">{errors.scheduled_at.message}</p>
          )}
        </div>

        <div>
          <Label htmlFor="sv-addr">Site address *</Label>
          <Input id="sv-addr" placeholder="12th Main, Indiranagar, Bengaluru" {...register('address')} />
          {errors.address && (
            <p className="mt-1 text-sm text-destructive">{errors.address.message}</p>
          )}
        </div>

        <div>
          <Label htmlFor="sv-notes">Visit notes</Label>
          <Textarea id="sv-notes" placeholder="Keys with security, bring laser tape" {...register('notes')} />
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Booking...' : 'Book site visit'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
