'use client';
import { useState, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  keyCreateSchema,
  keyScopes,
  slackWebhookSchema,
  type CreatedKey,
  type KeySummary,
  type NotificationPreferences,
  type NotificationUpdate,
} from '@relayops/shared';
import { api } from '../lib/api';

type Props = { workspaceId: string; base: string };
export function KeyManager({ workspaceId, base }: Props) {
  const client = useQueryClient();
  const path = base + '/api-keys';
  const queryKey = ['api-keys', workspaceId];
  const keys = useQuery({ queryKey, queryFn: () => api<KeySummary[]>(path), retry: false });
  const [issued, setIssued] = useState<CreatedKey>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  const revoke = useMutation({
    mutationFn: (id: string) => api<void>(path + '/' + id + '/revoke', { method: 'POST' }),
    onSuccess: async (_, id) => {
      setConfirm(undefined);
      setIssued((current) => (current?.id === id ? undefined : current));
      await client.invalidateQueries({ queryKey });
    },
  });
  async function create(form: HTMLFormElement) {
    const fields = new FormData(form);
    const input = keyCreateSchema.safeParse({
      name: fields.get('name'),
      scopes: fields.getAll('scope'),
    });
    if (!input.success) {
      setProblem('Enter a name of 2–80 characters and select at least one scope.');
      return;
    }
    setProblem('');
    setBusy(true);
    try {
      // The one-time token stays out of query and mutation caches.
      const key = await api<CreatedKey>(path, { method: 'POST', body: JSON.stringify(input.data) });
      setIssued(key);
      form.reset();
      await client.invalidateQueries({ queryKey });
    } catch {
      setProblem('Key creation could not be confirmed. Refresh the list before trying again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>API keys</h2>
      <p className="muted text-sm mt-2">
        Read-only access for 90 days. Send the key as a Bearer token to the API.
      </p>
      <code className="text-xs break-all block mt-2">
        /v1{base}/{'{resource}'}
      </code>
      {issued ? (
        <div className="mt-6">
          <h3>Save your key now</h3>
          <p className="muted text-sm mt-2">You cannot reveal it again after closing this panel.</p>
          <input
            aria-label="New API key"
            readOnly
            value={issued.token}
            onFocus={(event) => event.target.select()}
          />
          <button className="button secondary mt-3" onClick={() => setIssued(undefined)}>
            Hide key
          </button>
        </div>
      ) : (
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void create(event.currentTarget);
          }}
        >
          <label>
            Key name
            <input name="name" maxLength={80} placeholder="Reporting service" autoComplete="off" />
          </label>
          <fieldset>
            <legend className="text-sm">Allowed scopes</legend>
            <div className="flex flex-wrap gap-3 mt-2">
              {keyScopes.map((scope) => (
                <label key={scope} className="flex items-center gap-2">
                  <input type="checkbox" className="w-4 min-h-0 mt-0" name="scope" value={scope} />
                  <code className="text-xs">{scope}</code>
                </label>
              ))}
            </div>
          </fieldset>
          {problem && (
            <p role="alert" className="error-box">
              {problem}
            </p>
          )}
          <button disabled={busy} className="button primary self-start">
            {busy ? 'Creating…' : 'Create key'}
          </button>
        </form>
      )}
      <div className="mt-5">
        {keys.isPending ? (
          <p role="status">Loading keys…</p>
        ) : keys.isError ? (
          <button className="button secondary" onClick={() => void keys.refetch()}>
            Retry loading keys
          </button>
        ) : !keys.data.length ? (
          <p className="muted text-sm">No keys yet.</p>
        ) : (
          keys.data.map((key) => (
            <div key={key.id} className="directory-row">
              <div className="min-w-0">
                <b className="break-all">{key.name}</b>
                <p className="muted text-xs mt-1 break-all">{key.scopes.join(' · ')}</p>
                <p className="muted text-xs mt-1">
                  Created {new Date(key.createdAt).toLocaleDateString()} · {key.id.slice(0, 8)}
                  {key.expiresAt
                    ? ' · Expires ' + new Date(key.expiresAt).toLocaleDateString()
                    : ' · No expiration'}
                </p>
              </div>
              {key.revokedAt ? (
                <span className="badge">Revoked</span>
              ) : confirm === key.id ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={revoke.isPending}
                    className="button secondary"
                    onClick={() => revoke.mutate(key.id)}
                  >
                    Confirm revoke
                  </button>
                  <button disabled={revoke.isPending} onClick={() => setConfirm(undefined)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  className="button secondary"
                  disabled={revoke.isPending}
                  onClick={() => setConfirm(key.id)}
                >
                  Revoke
                </button>
              )}
            </div>
          ))
        )}
        {revoke.isError && (
          <p className="error-box" role="alert">
            {revoke.error.message}
          </p>
        )}
      </div>
    </section>
  );
}

export function AlertSettings({ workspaceId, base }: Props) {
  const client = useQueryClient();
  const path = base + '/notifications';
  const queryKey = ['notifications', workspaceId];
  const settings = useQuery({
    queryKey,
    queryFn: () => api<NotificationPreferences>(path),
    retry: false,
  });
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState(false);
  async function update(input: NotificationUpdate) {
    setProblem('');
    setSaved(false);
    setBusy(true);
    try {
      const data = await api<NotificationPreferences>(path, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, data);
      setSaved(true);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Unable to update notifications.');
    } finally {
      if (field.current) field.current.value = '';
      setBusy(false);
    }
  }
  const prefs = settings.data;
  return (
    <section className="panel">
      <h2>Failure alerts</h2>
      <p className="text-sm muted mt-2">
        Notify the workspace when a delivery fails permanently or runs out of retries.
      </p>
      {settings.isPending ? (
        <p role="status">Loading preferences…</p>
      ) : settings.isError ? (
        <button className="button secondary mt-5" onClick={() => void settings.refetch()}>
          Retry loading preferences
        </button>
      ) : (
        prefs && (
          <>
            <label className="flex gap-2 items-center mt-6">
              <input
                type="checkbox"
                className="mt-0 w-4 min-h-0"
                checked={prefs.inApp}
                disabled={busy}
                onChange={(e) => void update({ inApp: e.target.checked })}
              />
              In-app notifications
            </label>
            <div className="section-title mt-7">
              <h3>Slack</h3>
              <span className="badge">{prefs.slackConfigured ? 'Configured' : 'Optional'}</span>
            </div>
            <p className="text-sm muted mt-2">
              Send delivery, event and workspace IDs and the attempt number to one channel. Payloads
              stay private.
            </p>
            <form
              className="form-stack"
              onSubmit={(event) => {
                event.preventDefault();
                const parsed = slackWebhookSchema.safeParse(field.current?.value.trim());
                if (!parsed.success) {
                  setSaved(false);
                  setProblem('Enter a valid Slack incoming webhook URL.');
                  return;
                }
                void update({ slackWebhook: parsed.data });
              }}
            >
              <label>
                Slack webhook URL
                <input
                  ref={field}
                  type="password"
                  autoComplete="new-password"
                  disabled={busy}
                  placeholder="https://hooks.slack.com/…"
                  onChange={() => setSaved(false)}
                />
              </label>
              <button className="button secondary" disabled={busy}>
                {prefs.slackConfigured ? 'Replace webhook' : 'Connect Slack'}
              </button>
              {prefs.slackConfigured && (
                <button
                  type="button"
                  className="text-sm muted"
                  disabled={busy}
                  onClick={() => void update({ slackWebhook: null })}
                >
                  Disconnect Slack
                </button>
              )}
            </form>
            {saved && (
              <p className="text-sm mt-3" role="status">
                Preferences saved.
              </p>
            )}
            {problem && (
              <p className="error-box mt-3" role="alert">
                {problem}
              </p>
            )}
          </>
        )
      )}
    </section>
  );
}
