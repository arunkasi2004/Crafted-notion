import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';

interface TemplateRow {
  id: string;
  name: string;
  project_size: 'Small' | 'Medium' | 'Large';
  default_terms: string | null;
  is_default: boolean;
}

export function ProposalTemplatesCard() {
  const { profile } = useAuth();
  const isOwner = profile?.role === 'owner';
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, { name: string; default_terms: string }>>({});

  const { data: templates = [] } = useQuery({
    queryKey: ['proposal_templates'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('proposal_templates')
        .select('id, name, project_size, default_terms, is_default')
        .is('archived_at', null)
        .order('project_size', { ascending: true });
      if (error) throw error;
      return (data ?? []) as TemplateRow[];
    },
    enabled: Boolean(isOwner && isSupabaseConfigured),
  });

  const saveTemplate = useMutation({
    mutationFn: async (tpl: TemplateRow) => {
      const patch = drafts[tpl.id];
      const { error } = await supabase
        .from('proposal_templates')
        .update({
          name: (patch?.name ?? tpl.name).trim(),
          default_terms: (patch?.default_terms ?? tpl.default_terms ?? '').trim() || null,
        })
        .eq('id', tpl.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['proposal_templates'] });
      toast.success('Proposal template saved');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (!isOwner) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-primary" />
          <span>Proposal Templates (by Size)</span>
        </CardTitle>
        <CardDescription>
          Default terms and titles applied automatically when creating a proposal for Small, Medium, or Large projects.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">No proposal templates seeded yet.</p>
        ) : (
          templates.map((tpl) => {
            const cur = drafts[tpl.id] ?? {
              name: tpl.name,
              default_terms: tpl.default_terms ?? '',
            };
            return (
              <div key={tpl.id} className="rounded-xl border border-border p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge>{tpl.project_size}</Badge>
                    {tpl.is_default && <Badge variant="outline">Default</Badge>}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={saveTemplate.isPending}
                    onClick={() => saveTemplate.mutate(tpl)}
                  >
                    Save template
                  </Button>
                </div>
                <div>
                  <Label htmlFor={`tpl-name-${tpl.id}`} className="text-xs">
                    Template title
                  </Label>
                  <Input
                    id={`tpl-name-${tpl.id}`}
                    value={cur.name}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [tpl.id]: { ...cur, name: e.target.value },
                      }))
                    }
                  />
                </div>
                <div>
                  <Label htmlFor={`tpl-terms-${tpl.id}`} className="text-xs">
                    Default terms &amp; conditions
                  </Label>
                  <Textarea
                    id={`tpl-terms-${tpl.id}`}
                    rows={3}
                    value={cur.default_terms}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [tpl.id]: { ...cur, default_terms: e.target.value },
                      }))
                    }
                  />
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
