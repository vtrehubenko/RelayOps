'use client';

import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  endpointCreateSchema,
  destinationCreateSchema,
  type EndpointCreateInput,
  type EndpointSummary,
  type DestinationCreateInput,
  type DestinationSummary,
} from '@relayops/shared';
import { api } from '../lib/api';

export function EndpointForm({
  workspaceId,
  endpoint,
  onCreated,
}: {
  workspaceId: string;
  endpoint?: EndpointSummary;
  onCreated?: (value: EndpointSummary) => void;
}) {
  const id = useId();
  const client = useQueryClient();
  const form = useForm<EndpointCreateInput>({
    resolver: zodResolver(endpointCreateSchema),
    defaultValues: { name: endpoint?.name ?? '' },
  });
  const mutation = useMutation({
    mutationFn: (input: EndpointCreateInput) =>
      api<EndpointSummary>(
        `/workspaces/${workspaceId}/endpoints${endpoint ? `/${endpoint.id}` : ''}`,
        {
          method: endpoint ? 'PATCH' : 'POST',
          body: JSON.stringify(input),
        },
      ),
    onSuccess: async (value) => {
      form.reset({ name: endpoint ? value.name : '', signingSecret: undefined });
      form.setValue('signingSecret', '');
      await client.invalidateQueries({ queryKey: ['endpoints', workspaceId] });
      onCreated?.(value);
    },
  });
  return (
    <form
      className="form-stack"
      noValidate
      onSubmit={form.handleSubmit((input) => mutation.mutate(input))}
    >
      <div>
        <label htmlFor={`${id}-name`}>Endpoint name</label>
        <input
          id={`${id}-name`}
          {...form.register('name')}
          placeholder="e.g. Billing webhooks"
          aria-invalid={!!form.formState.errors.name}
          aria-describedby={`${id}-name-error`}
        />
        <span id={`${id}-name-error`} className="field-error">
          {form.formState.errors.name?.message}
        </span>
      </div>
      <div>
        <label htmlFor={`${id}-secret`}>
          {endpoint ? 'Replace signing secret (optional)' : 'Signing secret (optional)'}
        </label>
        <input
          id={`${id}-secret`}
          type="password"
          autoComplete="new-password"
          {...form.register('signingSecret', {
            setValueAs: (value: string) => (value === '' ? undefined : value),
          })}
          aria-invalid={!!form.formState.errors.signingSecret}
          aria-describedby={`${id}-secret-help ${id}-secret-error`}
        />
        <p id={`${id}-secret-help`} className="mt-2 text-xs muted">
          {endpoint ? 'Leave blank to keep the current secret. ' : ''}Use the secret from your
          incoming provider. Saved secrets are never displayed.
        </p>
        <span id={`${id}-secret-error`} className="field-error">
          {form.formState.errors.signingSecret?.message}
        </span>
      </div>
      {mutation.isError && (
        <p role="alert" className="error-box">
          {mutation.error.message}
        </p>
      )}
      {mutation.isSuccess && endpoint && (
        <p role="status" className="text-sm text-emerald-300">
          Endpoint settings saved.
        </p>
      )}
      <button className="button primary self-start" disabled={mutation.isPending}>
        {mutation.isPending ? 'Saving…' : endpoint ? 'Save endpoint' : 'Create endpoint'}
      </button>
    </form>
  );
}

export function DestinationForm({
  workspaceId,
  endpointId,
  destination,
}: {
  workspaceId: string;
  endpointId: string;
  destination?: DestinationSummary;
}) {
  const id = useId();
  const client = useQueryClient();
  const form = useForm<DestinationCreateInput>({
    resolver: zodResolver(destinationCreateSchema),
    defaultValues: { name: destination?.name ?? '', url: destination?.url ?? '' },
  });
  const mutation = useMutation({
    mutationFn: (input: DestinationCreateInput) =>
      api<DestinationSummary>(
        `/workspaces/${workspaceId}/endpoints/${endpointId}/destinations${destination ? `/${destination.id}` : ''}`,
        {
          method: destination ? 'PATCH' : 'POST',
          body: JSON.stringify(input),
        },
      ),
    onSuccess: async (value) => {
      form.reset(destination ? { name: value.name, url: value.url } : { name: '', url: '' });
      await client.invalidateQueries({ queryKey: ['destinations', workspaceId, endpointId] });
    },
  });
  return (
    <form
      className="form-stack"
      noValidate
      onSubmit={form.handleSubmit((input) => mutation.mutate(input))}
    >
      <div>
        <label htmlFor={`${id}-name`}>Destination name</label>
        <input
          id={`${id}-name`}
          {...form.register('name')}
          placeholder="e.g. Billing service"
          aria-invalid={!!form.formState.errors.name}
          aria-describedby={`${id}-name-error`}
        />
        <span id={`${id}-name-error`} className="field-error">
          {form.formState.errors.name?.message}
        </span>
      </div>
      <div>
        <label htmlFor={`${id}-url`}>Destination URL</label>
        <input
          id={`${id}-url`}
          type="url"
          {...form.register('url')}
          placeholder="https://api.your-service.com/webhooks"
          aria-invalid={!!form.formState.errors.url}
          aria-describedby={`${id}-url-help ${id}-url-error`}
        />
        <p id={`${id}-url-help`} className="mt-2 text-xs muted">
          Public HTTPS, port 443. Do not include credentials. Saving does not send a request.
        </p>
        <span id={`${id}-url-error`} className="field-error">
          {form.formState.errors.url?.message}
        </span>
      </div>
      {mutation.isError && (
        <p role="alert" className="error-box">
          {mutation.error.message}
        </p>
      )}
      {mutation.isSuccess && (
        <p role="status" className="text-sm text-emerald-300">
          Destination saved.
        </p>
      )}
      <button className="button primary self-start" disabled={mutation.isPending}>
        {mutation.isPending ? 'Saving…' : destination ? 'Save destination' : 'Add destination'}
      </button>
    </form>
  );
}
