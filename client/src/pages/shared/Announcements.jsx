import { useState } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Pin } from 'lucide-react';
import { api, qs, errorMessage, fieldErrors } from '../../lib/api';
import { useAuth } from '../../store/auth';
import {
  PageHeader, Button, Modal, ConfirmDialog, Field, Input, Textarea, Select, Checkbox, Pagination, SearchInput,
  EmptyState, ErrorState, SkeletonLines, Badge, Toolbar, Alert,
} from '../../components/ui';
import { useTableState, useSearchBox } from '../../hooks/useCommon';
import { formatDateTime, ROLE_LABELS } from '../../lib/format';
import { toast } from '../../store/ui';

const AUDIENCE_LABELS = { everyone: 'Everyone', students: 'All students', staff: 'All staff', classes: 'Selected classes' };

function audienceText(a) {
  if (a.audience !== 'classes') return AUDIENCE_LABELS[a.audience];
  return a.classes?.map((c) => c.name).join(', ') || 'Selected classes';
}

function AnnouncementForm({ open, onClose, initial, isAdmin }) {
  const qc = useQueryClient();
  const classes = useQuery({ queryKey: ['classes', 'all'], queryFn: () => api.get('/classes?limit=200').then((r) => r.data.items), enabled: open });
  const [form, setForm] = useState(() => ({
    title: initial?.title || '',
    body: initial?.body || '',
    audience: initial?.audience || (isAdmin ? 'everyone' : 'classes'),
    classes: initial?.classes?.map((c) => c._id || c) || [],
    pinned: initial?.pinned || false,
  }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleClass = (id) => set('classes', form.classes.includes(id) ? form.classes.filter((c) => c !== id) : [...form.classes, id]);

  const save = async (e) => {
    e.preventDefault();
    const local = {};
    if (form.title.trim().length < 3) local.title = 'Enter a title of at least 3 characters.';
    if (form.body.trim().length < 3) local.body = 'Write the announcement.';
    if (form.audience === 'classes' && !form.classes.length) local.classes = 'Choose at least one class.';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const body = { ...form, classes: form.audience === 'classes' ? form.classes : [] };
      if (initial) await api.put(`/announcements/${initial._id}`, body);
      else await api.post('/announcements', body);
      toast.success(initial ? 'The announcement has been updated.' : 'The announcement has been posted.');
      qc.invalidateQueries({ queryKey: ['announcements'] });
      onClose();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? 'Edit announcement' : 'New announcement'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="announcement-form" loading={busy}>
            {initial ? 'Save changes' : 'Post announcement'}
          </Button>
        </>
      }
    >
      <form id="announcement-form" onSubmit={save} noValidate className="space-y-4">
        <Field label="Title" error={errors.title} required>
          <Input value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={150} placeholder="e.g. Mock examination timetable" data-autofocus />
        </Field>
        <Field label="Message" error={errors.body} required>
          <Textarea rows={6} value={form.body} onChange={(e) => set('body', e.target.value)} maxLength={5000} />
        </Field>
        {isAdmin ? (
          <Field label="Who should see it?" required>
            <Select value={form.audience} onChange={(e) => set('audience', e.target.value)}>
              {Object.entries(AUDIENCE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <p className="text-ink-muted">Teachers can post to their own classes only. Students in the classes you choose will be notified.</p>
        )}
        {form.audience === 'classes' && (
          <fieldset>
            <legend className="font-semibold text-[0.9375rem] mb-2">Classes</legend>
            {classes.isLoading && <SkeletonLines lines={2} />}
            {classes.data?.length === 0 && <Alert tone="warning">You have no classes assigned. Ask the administrator to assign your classes.</Alert>}
            <div className="grid sm:grid-cols-2 gap-2">
              {classes.data?.map((c) => (
                <Checkbox key={c._id} label={c.name} checked={form.classes.includes(c._id)} onChange={() => toggleClass(c._id)} />
              ))}
            </div>
            {errors.classes && (
              <p className="text-sm font-medium text-danger mt-1" role="alert">
                {errors.classes}
              </p>
            )}
          </fieldset>
        )}
        {isAdmin && <Checkbox label="Pin to the top" description="Pinned announcements stay above newer ones." checked={form.pinned} onChange={(e) => set('pinned', e.target.checked)} />}
      </form>
    </Modal>
  );
}

export default function Announcements({ manage = false }) {
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const isAdmin = user?.role === 'admin';
  const [state, update] = useTableState();
  const [search, setSearch] = useSearchBox(state.q, update);

  const [editing, setEditing] = useState(null); // null | 'new' | announcement
  const [deleting, setDeleting] = useState(null);
  const q = useQuery({
    queryKey: ['announcements', state],
    queryFn: () => api.get(`/announcements${qs({ page: state.page, q: state.q, limit: 10 })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  const remove = async () => {
    try {
      await api.delete(`/announcements/${deleting._id}`);
      toast.success('The announcement has been deleted.');
      qc.invalidateQueries({ queryKey: ['announcements'] });
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
  };

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Announcements"
        description={manage ? (isAdmin ? 'Post notices to the whole school, to staff or to selected classes.' : 'Post notices to your classes.') : 'Notices from the school.'}
        actions={manage && <Button onClick={() => setEditing('new')}>New announcement</Button>}
      />
      <Toolbar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search announcements" className="sm:w-80" />
      </Toolbar>
      {q.isLoading && <SkeletonLines lines={6} />}
      {q.isError && <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />}
      {q.data && q.data.items.length === 0 && (
        <EmptyState
          title={state.q ? 'No announcements match your search.' : 'No announcements yet.'}
          action={manage && !state.q && <Button onClick={() => setEditing('new')}>Post the first one</Button>}
        />
      )}
      <div className="space-y-4">
        {q.data?.items.map((a) => (
          <article key={a._id} className="bg-surface border border-line rounded px-4 sm:px-5 py-4">
            <header className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg flex items-center gap-2">
                  {a.pinned && <Pin className="h-4 w-4 text-brand-text" aria-label="Pinned" />}
                  {a.title}
                </h2>
                <p className="text-[0.875rem] text-ink-muted">
                  {a.author?.name || 'School office'}
                  {a.author?.role && ` (${ROLE_LABELS[a.author.role]})`} · {formatDateTime(a.createdAt)}
                </p>
              </div>
              {manage && <Badge>{audienceText(a)}</Badge>}
            </header>
            <p className="mt-3 whitespace-pre-line">{a.body}</p>
            {manage && a.canEdit && (
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(a)}>
                  Edit
                </Button>
                <Button size="sm" variant="danger-outline" onClick={() => setDeleting(a)}>
                  Delete
                </Button>
              </div>
            )}
          </article>
        ))}
      </div>
      {q.data && <Pagination {...q.data} onChange={(page) => update({ page })} />}

      {editing && <AnnouncementForm open onClose={() => setEditing(null)} initial={editing === 'new' ? null : editing} isAdmin={isAdmin} />}
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={remove} title="Delete this announcement?" confirmLabel="Delete" danger>
        "{deleting?.title}" will be removed for everyone. This cannot be undone.
      </ConfirmDialog>
    </div>
  );
}
