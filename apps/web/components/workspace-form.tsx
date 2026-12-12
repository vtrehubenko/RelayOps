'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { workspaceSchema, type WorkspaceInput, type WorkspaceSummary } from '@relayops/shared';
import { api } from '../lib/api';

export function WorkspaceForm({
  workspace,
  onSuccess,
}: {
  workspace?: WorkspaceSummary;
  onSuccess?: (value: WorkspaceSummary) => void;
}) {
  const client = useQueryClient();
  const form = useForm<WorkspaceInput>({
    resolver: zodResolver(workspaceSchema),
    defaultValues: { name: workspace?.name ?? '' },
  });
  const mutation = useMutation({
    mutationFn: (values: WorkspaceInput) =>
      api<WorkspaceSummary>(workspace ? `/workspaces/${workspace.id}` : '/workspaces', {
        method: workspace ? 'PATCH' : 'POST',
        body: JSON.stringify(values),
      }),
    onSuccess: async (value) => {
      await client.invalidateQueries({ queryKey: ['workspaces'] });
      onSuccess?.(value);
    },
  });
  return (
    <form
      className="form-stack"
      noValidate
      onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
    >
      <div>
        <label htmlFor="workspace-name">Workspace name</label>
        <input
          id="workspace-name"
          {...form.register('name')}
          placeholder="e.g. Acme Engineering"
          aria-invalid={!!form.formState.errors.name}
          aria-describedby="workspace-name-error"
        />
        <span id="workspace-name-error" className="field-error">
          {form.formState.errors.name?.message}
        </span>
      </div>
      {mutation.isError && (
        <p role="alert" className="error-box">
          {mutation.error.message}
        </p>
      )}
      {mutation.isSuccess && workspace && (
        <p role="status" className="text-sm text-emerald-300">
          Workspace settings saved.
        </p>
      )}
      <button className="button primary" disabled={mutation.isPending}>
        {mutation.isPending ? 'Saving…' : workspace ? 'Save changes' : 'Create workspace'}
        <span aria-hidden="true">↗</span>
      </button>
    </form>
  );
}
