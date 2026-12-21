import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Trash2 } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { PageHeader, Panel, Field, Select, Input, Button, Checkbox, RadioGroup, Alert, SkeletonLines, ErrorState, Modal } from '../../components/ui';
import { RichTextEditor } from '../../components/RichTextEditor';
import { MathText } from '../../components/MathText';
import { toast } from '../../store/ui';
import { cn } from '../../lib/format';

const KEYS = ['A', 'B', 'C', 'D'];
const EMPTY = {
  subject: '',
  topic: '',
  year: '',
  difficulty: 'medium',
  // Questions added here are for live exams unless marked for practice
  examOnly: true,
  bank: '',
  text: '',
  options: { A: '', B: '', C: '', D: '' },
  correctAnswer: '',
  explanation: '',
  image: null,
};

const isBlank = (html) => !String(html || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() && !/<img|<table/i.test(html || '');

function validate(form) {
  const e = {};
  if (!form.subject) e.subject = 'Choose a subject.';
  if (isBlank(form.text) && !form.image) e.text = 'Type the question.';
  KEYS.forEach((k) => {
    if (isBlank(form.options[k])) e[`options.${k}`] = `Type option ${k}.`;
  });
  if (!form.correctAnswer) e.correctAnswer = 'Choose the correct option.';
  if (form.year && (Number(form.year) < 1978 || Number(form.year) > 2100)) e.year = 'Enter a year from 1978, e.g. 2019.';
  const texts = KEYS.map((k) => form.options[k].replace(/<[^>]*>/g, '').trim().toLowerCase()).filter(Boolean);
  if (new Set(texts).size !== texts.length) e.options = 'Two options are the same. Each option should be different.';
  return e;
}

function NewTopic({ subjectId, onCreated }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (name.trim().length < 2) return setError('Enter the topic name.');
    setBusy(true);
    try {
      const { data } = await api.post('/topics', { subject: subjectId, name: name.trim() });
      onCreated(data);
      setOpen(false);
      setName('');
      toast.success(`Topic "${data.name}" added.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="text-[0.9375rem] font-semibold text-brand-text underline disabled:opacity-50 disabled:no-underline" disabled={!subjectId} onClick={() => setOpen(true)}>
        Add a new topic
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add a topic"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={busy} onClick={save}>
              Add topic
            </Button>
          </>
        }
      >
        <Field label="Topic name" error={error} required>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Quadratic equations" data-autofocus onKeyDown={(e) => e.key === 'Enter' && save()} />
        </Field>
      </Modal>
    </>
  );
}

export default function QuestionEditor() {
  const { id } = useParams();
  const editing = Boolean(id);
  const user = useAuth((s) => s.user);
  const isAdmin = user.role === 'admin';
  const base = isAdmin ? '/admin/questions' : '/staff/questions';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fileInput = useRef(null);
  const [params] = useSearchParams();

  // Opened from a bank (?bank=<id>): new questions go into that bank
  const [form, setForm] = useState(() => ({ ...EMPTY, bank: params.get('bank') || '' }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(false);

  const existing = useQuery({ queryKey: ['question', id], queryFn: () => api.get(`/questions/${id}`).then((r) => r.data), enabled: editing });
  const subjects = useQuery({ queryKey: ['subjects', 'all'], queryFn: () => api.get('/subjects').then((r) => r.data.items) });
  const banks = useQuery({ queryKey: ['question-banks'], queryFn: () => api.get('/question-banks').then((r) => r.data.items) });
  const topics = useQuery({
    queryKey: ['topics', form.subject],
    queryFn: () => api.get(`/topics?subject=${form.subject}`).then((r) => r.data.items),
    enabled: Boolean(form.subject),
  });

  useEffect(() => {
    const q = existing.data;
    if (!q) return;
    setForm({
      subject: q.subject?._id || q.subject || '',
      topic: q.topic?._id || q.topic || '',
      year: q.year ? String(q.year) : '',
      difficulty: q.difficulty || 'medium',
      examOnly: Boolean(q.examOnly),
      bank: q.bank?._id || q.bank || '',
      text: q.text || '',
      options: { A: q.options.A, B: q.options.B, C: q.options.C, D: q.options.D },
      correctAnswer: q.correctAnswer || '',
      explanation: q.explanation || '',
      image: q.image?.url ? q.image : null,
    });
  }, [existing.data]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setOption = (k, v) => setForm((f) => ({ ...f, options: { ...f.options, [k]: v } }));

  const subjectOptions =
    isAdmin || !user.staffSubjects?.length ? subjects.data : subjects.data?.filter((s) => user.staffSubjects.some((m) => (m._id || m) === s._id));

  const uploadImage = async (file) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) return toast.error('Choose a JPG, PNG, WebP or GIF image.');
    if (file.size > 2 * 1024 * 1024) return toast.error('The image is too large. Choose one smaller than 2 MB.');
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const { data } = await api.post('/questions/image', body);
      set('image', data);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const save = async (addAnother) => {
    const local = validate(form);
    setErrors(local);
    if (Object.keys(local).length) {
      toast.error('Please fix the highlighted fields.');
      return;
    }
    setBusy(true);
    const body = {
      subject: form.subject,
      topic: form.topic || null,
      year: form.year || null,
      difficulty: form.difficulty,
      examOnly: form.examOnly,
      bank: form.examOnly ? form.bank || null : null,
      text: form.text || '<p></p>',
      options: form.options,
      correctAnswer: form.correctAnswer,
      explanation: form.explanation,
      image: form.image || null,
    };
    try {
      if (editing) await api.put(`/questions/${id}`, body);
      else await api.post('/questions', body);
      qc.invalidateQueries({ queryKey: ['questions'] });
      qc.invalidateQueries({ queryKey: ['subjects'] });
      qc.invalidateQueries({ queryKey: ['question', id] });
      qc.invalidateQueries({ queryKey: ['question-banks'] });
      qc.invalidateQueries({ queryKey: ['exam-pool'] });
      toast.success(isAdmin ? 'The question has been saved.' : 'Saved. It will be checked by the administrator before students see it.');
      if (addAnother) {
        // Keep subject, topic, year and level for the next question
        setForm((f) => ({ ...EMPTY, subject: f.subject, topic: f.topic, year: f.year, difficulty: f.difficulty, examOnly: f.examOnly, bank: f.bank }));
        setErrors({});
        window.scrollTo({ top: 0 });
      } else {
        navigate(base);
      }
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (editing && existing.isLoading) return <SkeletonLines lines={10} />;
  if (editing && existing.isError) return <ErrorState message={errorMessage(existing.error)} onRetry={existing.refetch} />;
  const q = existing.data;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={editing ? 'Edit question' : 'Add a question'}
        breadcrumbs={[{ label: isAdmin ? 'Question bank' : 'My questions', to: base }, { label: editing ? 'Edit question' : 'Add a question' }]}
      />

      {q?.status === 'rejected' && (
        <Alert tone="danger" className="mb-4" title="This question was sent back">
          {q.rejectionReason || 'The administrator asked for changes.'} Make the changes and save to send it for approval again.
        </Alert>
      )}
      {!isAdmin && q?.status === 'approved' && (
        <Alert tone="warning" className="mb-4">
          This question is already approved. If you change it, it will be hidden from students until the administrator approves it again.
        </Alert>
      )}

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save(false);
        }}
        className="space-y-5"
      >
        <Panel title="Subject and topic">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Subject" error={errors.subject} required>
              <Select value={form.subject} onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value, topic: '' }))} placeholder="Choose a subject">
                {subjectOptions?.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="space-y-1.5">
              <Field label="Topic" error={errors.topic}>
                <Select value={form.topic} onChange={(e) => set('topic', e.target.value)} disabled={!form.subject}>
                  <option value="">{form.subject ? 'No topic' : 'Choose a subject first'}</option>
                  {topics.data?.map((t) => (
                    <option key={t._id} value={t._id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <NewTopic
                subjectId={form.subject}
                onCreated={(t) => {
                  qc.invalidateQueries({ queryKey: ['topics', form.subject] });
                  set('topic', t._id);
                }}
              />
            </div>
            <Field label="JAMB year" hint="The year it appeared in a past paper, if any." error={errors.year}>
              <Input inputMode="numeric" value={form.year} onChange={(e) => set('year', e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="e.g. 2019" />
            </Field>
            <Field label="Level" required>
              <Select value={form.difficulty} onChange={(e) => set('difficulty', e.target.value)}>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </Select>
            </Field>
          </div>
          <RadioGroup
            className="mt-4"
            name="pool"
            legend="Where is this question used?"
            value={form.examOnly ? 'exam' : 'practice'}
            onChange={(v) => set('examOnly', v === 'exam')}
            options={[
              { value: 'exam', label: 'Live exams', description: 'Used only in exams set by the school. Students never see it in practice or mock exams.' },
              { value: 'practice', label: 'Practice', description: 'Added to the study bank for practice and mock exams. Never used in live exams.' },
            ]}
          />
          {form.examOnly && (
            <Field
              className="mt-4 sm:max-w-md"
              label="Exam bank"
              error={errors.bank}
              hint={
                <>
                  Keep exam questions in separate banks, e.g. one per term. When an exam is set, the admin chooses the bank and topics to draw from.
                  {isAdmin && (
                    <>
                      {' '}
                      <Link to="/admin/exam-banks">Manage exam banks</Link>
                    </>
                  )}
                </>
              }
            >
              <Select value={form.bank} onChange={(e) => set('bank', e.target.value)}>
                <option value="">General pool (no bank)</option>
                {banks.data?.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </Panel>

        <Panel title="Question" description="Use the Formula button for maths, e.g. \(x^2 + 3x - 4 = 0\).">
          <Field label="Question text" error={errors.text} required>
            <RichTextEditor value={form.text} onChange={(v) => set('text', v)} minHeight={120} label="Question text" />
          </Field>
          <div className="mt-4">
            <p className="font-semibold text-[0.9375rem] mb-1.5">
              Diagram or picture <span className="font-normal text-ink-muted">(optional)</span>
            </p>
            {form.image ? (
              <div className="flex flex-wrap items-start gap-3">
                <img src={form.image.url} alt="Diagram for this question" className="max-h-56 border border-line rounded" />
                <Button variant="danger-outline" size="sm" icon={Trash2} onClick={() => set('image', null)}>
                  Remove picture
                </Button>
              </div>
            ) : (
              <>
                <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => uploadImage(e.target.files?.[0])} />
                <Button variant="secondary" icon={ImagePlus} loading={uploading} onClick={() => fileInput.current?.click()}>
                  Add a picture
                </Button>
                <p className="text-[0.875rem] text-ink-muted mt-1">JPG, PNG, WebP or GIF, up to 2 MB. Keep diagrams small so they load quickly on phones.</p>
              </>
            )}
          </div>
        </Panel>

        <Panel title="Options" description="Type the four options, then choose the correct one.">
          {errors.options && (
            <Alert tone="danger" className="mb-4">
              {errors.options}
            </Alert>
          )}
          <div className="space-y-4">
            {KEYS.map((k) => (
              <div key={k} className={cn('rounded border p-3', form.correctAnswer === k ? 'border-success bg-success-soft/50' : 'border-line')}>
                <Field label={`Option ${k}`} error={errors[`options.${k}`]} required>
                  <RichTextEditor value={form.options[k]} onChange={(v) => setOption(k, v)} minHeight={48} label={`Option ${k}`} />
                </Field>
                <label className="mt-2 inline-flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="radio"
                    name="correctAnswer"
                    value={k}
                    checked={form.correctAnswer === k}
                    onChange={() => set('correctAnswer', k)}
                    className="h-5 w-5 accent-[rgb(var(--success))]"
                  />
                  {form.correctAnswer === k ? `${k} is the correct answer` : `Mark ${k} as correct`}
                </label>
              </div>
            ))}
          </div>
          {errors.correctAnswer && (
            <p className="text-sm font-medium text-danger mt-3" role="alert">
              {errors.correctAnswer}
            </p>
          )}
        </Panel>

        <Panel title="Explanation" description="Shown to students after they answer. A short working helps them learn.">
          <Field label="Explanation" error={errors.explanation}>
            <RichTextEditor value={form.explanation} onChange={(v) => set('explanation', v)} minHeight={80} label="Explanation" />
          </Field>
        </Panel>

        <div className="flex flex-wrap gap-2 pb-6">
          <Button type="submit" loading={busy} size="lg">
            {editing ? 'Save changes' : isAdmin ? 'Save question' : 'Save and send for approval'}
          </Button>
          {!editing && (
            <Button variant="secondary" size="lg" disabled={busy} onClick={() => save(true)}>
              Save and add another
            </Button>
          )}
          <Button variant="ghost" size="lg" onClick={() => setPreview(true)}>
            Preview as a student
          </Button>
          <Button variant="ghost" size="lg" onClick={() => navigate(base)}>
            Cancel
          </Button>
        </div>
      </form>

      <Modal open={preview} onClose={() => setPreview(false)} title="How students will see it" size="lg">
        <MathText html={form.text} className="text-[1.0625rem]" />
        {form.image && <img src={form.image.url} alt="Diagram for this question" className="mt-3 max-h-72 border border-line rounded" />}
        <ul className="mt-4 space-y-2">
          {KEYS.map((k) => (
            <li key={k} className="flex gap-3 rounded border border-line px-3 py-2.5">
              <span className="font-bold w-5">{k}.</span>
              <MathText html={form.options[k]} as="span" className="flex-1" />
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}
