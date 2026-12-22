import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { api, qs, errorMessage, fieldErrors } from '../../lib/api';
import {
  PageHeader, Steps, Panel, Field, Input, Textarea, Select, Checkbox, RadioGroup, Button, Alert, Modal, Pagination,
  SearchInput, SkeletonLines, ErrorState, Table, TH, TD, Badge,
} from '../../components/ui';
import { plainText } from '../../components/MathText';
import { useDebounce } from '../../hooks/useCommon';
import { toLocalInput, formatDateTime, formatDuration, plural, cn } from '../../lib/format';
import { toast } from '../../store/ui';

const STEPS = ['Subjects and questions', 'Time and candidates', 'Rules and results', 'Check and publish'];

const DELAYS = [
  [0, 'Straight after the exam ends'],
  [30, '30 minutes after it ends'],
  [60, '1 hour after it ends'],
  [180, '3 hours after it ends'],
  [1440, 'The next day (24 hours)'],
  [4320, '3 days after it ends'],
  [10080, 'One week after it ends'],
];

// JAMB UTME format: 60 Use of English questions, 40 for every other subject; each subject scored out of 100
const jambCount = (s) => (s && (s.isCompulsory || s.code === 'ENG') ? 60 : 40);
// The opening time may be this far in the past when publishing (clock differences)
const START_GRACE_MS = 5 * 60000;

function nextHour(offsetHours = 24) {
  const d = new Date(Date.now() + offsetHours * 3600000);
  d.setMinutes(0, 0, 0);
  return d;
}

function blankForm(defaults) {
  const start = nextHour(24);
  start.setHours(9);
  const duration = defaults?.durationMinutes || 120;
  return {
    title: '',
    instructions: '',
    subjects: {}, // subjectId -> { questionCount, questions: [], bank: '' (all exam questions) or a bank id, topics: [] (all) }
    questionSource: 'random',
    durationMinutes: duration,
    startAt: toLocalInput(start),
    endAt: toLocalInput(new Date(start.getTime() + Math.max(duration, 180) * 60000)),
    classes: [],
    students: [], // [{ _id, name, regNumber }]
    shuffleQuestions: true,
    shuffleOptions: true,
    releaseMode: 'auto',
    releaseDelayMinutes: defaults?.releaseDelayMinutes ?? 60,
    allowReview: true,
    maxViolations: 5,
    requireFullscreen: true,
    requireCamera: true,
    monitorNoise: true,
    accessCode: '',
  };
}

function formFromExam(exam) {
  return {
    title: exam.title,
    instructions: exam.instructions || '',
    subjects: Object.fromEntries(
      exam.subjects.map((s) => [
        s.subject._id,
        {
          questionCount: s.questionCount,
          questions: (s.questions || []).map((q) => q._id || q),
          bank: s.bank?._id || s.bank || '',
          topics: (s.topics || []).map((t) => t._id || t),
        },
      ])
    ),
    questionSource: exam.questionSource,
    durationMinutes: exam.durationMinutes,
    startAt: toLocalInput(exam.startAt),
    endAt: toLocalInput(exam.endAt),
    classes: exam.targets.classes.map((c) => c._id),
    students: exam.targets.students,
    shuffleQuestions: exam.shuffleQuestions,
    shuffleOptions: exam.shuffleOptions,
    releaseMode: exam.releaseMode,
    releaseDelayMinutes: exam.releaseDelayMinutes,
    allowReview: exam.allowReview,
    maxViolations: exam.maxViolations ?? 5,
    requireFullscreen: exam.requireFullscreen ?? true,
    requireCamera: exam.requireCamera ?? true,
    monitorNoise: exam.monitorNoise ?? true,
    accessCode: exam.accessCode || '',
  };
}

/* ------------------------------- Validation ------------------------------- */

function validateStep(step, form, subjectList, { checkStart = true, pool } = {}) {
  const e = {};
  if (step === 0) {
    if (form.title.trim().length < 3) e.title = 'Enter a title, e.g. "Second Term Mock UTME".';
    const chosen = Object.entries(form.subjects);
    if (!chosen.length) e.subjects = 'Choose at least one subject.';
    chosen.forEach(([id, cfg]) => {
      const s = subjectList.find((x) => x._id === id);
      const name = s?.name || 'A subject';
      const need = jambCount(s);
      const available = pool ? poolCount(pool.rows, id, cfg.bank, cfg.topics) : (s?.questions.exam ?? 0);
      const narrowed = cfg.bank || cfg.topics?.length;
      if (form.questionSource === 'random') {
        if (s && available < need) {
          e[`count.${id}`] = narrowed
            ? `Only ${available} exam question${available === 1 ? '' : 's'} match this bank and these topics. Choose more topics or another bank (the exam needs ${need}).`
            : `${name} has ${available} exam question${available === 1 ? '' : 's'}. Add at least ${need} first.`;
        }
      } else if (cfg.questions.length !== need) {
        e[`count.${id}`] = `Pick exactly ${need} questions (${cfg.questions.length} picked).`;
      }
    });
  }
  if (step === 1) {
    const start = new Date(form.startAt);
    const end = new Date(form.endAt);
    if (!form.startAt || Number.isNaN(start.getTime())) e.startAt = 'Choose when the exam opens.';
    if (!form.endAt || Number.isNaN(end.getTime())) e.endAt = 'Choose when the exam closes.';
    if (!e.startAt && checkStart && start.getTime() < Date.now() - START_GRACE_MS) {
      e.startAt = 'This time has already passed, so students could start straight away. Choose when the exam should really start.';
    }
    if (!(form.durationMinutes >= 5 && form.durationMinutes <= 360)) e.durationMinutes = 'Enter a length from 5 to 360 minutes.';
    if (!e.startAt && !e.endAt) {
      if (end <= start) e.endAt = 'The closing time must be after the opening time.';
      else if (end - start < form.durationMinutes * 60000) {
        e.endAt = `The exam is open for less time than its length (${formatDuration(form.durationMinutes)}). Close it later or shorten the exam.`;
      } else if (end <= new Date()) e.endAt = 'The closing time is already in the past.';
    }
    if (!form.classes.length && !form.students.length) e.targets = 'Choose at least one class or student.';
  }
  return e;
}

/* ------------------------------- Question sources ------------------------------- */

/** Approved exam questions of a subject for a choice of bank ('' = every bank) and topics ([] = all). */
function poolCount(rows, subjectId, bank, topics = []) {
  return (rows || [])
    .filter((r) => r.subject === subjectId && (!bank || r.bank === bank) && (!topics.length || topics.includes(r.topic)))
    .reduce((n, r) => n + r.count, 0);
}

function listNames(names) {
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "the bank First Term, topics Algebra and Calculus" for messages and the summary. */
function sourceText(cfg, bankName, topicNames) {
  const parts = [];
  if (cfg.bank) parts.push(`the bank "${bankName(cfg.bank)}"`);
  if (cfg.topics?.length) parts.push(`${cfg.topics.length === 1 ? 'the topic' : 'the topics'} ${listNames(cfg.topics.map(topicNames))}`);
  return parts.join(', ');
}

function TopicChooser({ subject, bank, bankLabel, selected, rows, topics, onChange, onClose }) {
  const [picked, setPicked] = useState(selected);
  // Topics with questions in this bank first, each group in name order
  const list = (topics || [])
    .map((t) => ({ ...t, available: poolCount(rows, subject._id, bank, [t._id]) }))
    .sort((x, y) => Number(y.available > 0) - Number(x.available > 0) || x.name.localeCompare(y.name));
  const total = poolCount(rows, subject._id, bank, picked);
  const need = jambCount(subject);
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${subject.name}: choose topics`}
      description={`Questions from ${bankLabel}. Tick the topics this exam should test; the ${need} questions are spread evenly across them. Tick none to use every topic.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onChange(picked);
              onClose();
            }}
          >
            {picked.length ? `Use ${plural(picked.length, 'topic')}` : 'Use all topics'}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
        <p className={cn('font-semibold', picked.length && total < need ? 'text-danger' : '')}>
          {picked.length ? `${plural(total, 'question')} in the chosen topics` : `All topics: ${plural(poolCount(rows, subject._id, bank), 'question')}`}
          {picked.length > 0 && total < need && ` (the exam needs ${need})`}
        </p>
        <button type="button" className="font-semibold text-brand-text underline" onClick={() => setPicked(list.filter((t) => t.available > 0).map((t) => t._id))}>
          Tick all with questions
        </button>
        {picked.length > 0 && (
          <button type="button" className="font-semibold text-brand-text underline" onClick={() => setPicked([])}>
            Clear
          </button>
        )}
      </div>
      {list.length === 0 && <p className="text-ink-muted">This subject has no topics yet. Add topics under Subjects and topics.</p>}
      <ul className="divide-y divide-line border border-line rounded max-h-[55vh] overflow-y-auto">
        {list.map((t) => (
          <li key={t._id}>
            <label className={cn('flex items-center gap-3 px-3 py-2.5 cursor-pointer', picked.includes(t._id) && 'bg-brand-soft', !t.available && 'text-ink-muted')}>
              <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--brand))]" checked={picked.includes(t._id)} onChange={() => toggle(t._id)} />
              <span className="flex-1 min-w-0">{t.name}</span>
              <span className="tabular-nums text-[0.9375rem]">{t.available}</span>
            </label>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function QuestionPicker({ subject, bank, topics, sourceLabel, selected, need, onChange, onClose }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const q = useDebounce(search);
  const [picked, setPicked] = useState(selected);
  const params = { subject: subject._id, status: 'approved', pool: 'exam', bank: bank || undefined, topics: topics.length ? topics.join(',') : undefined, page, q, limit: 20 };
  const list = useQuery({
    queryKey: ['questions', 'picker', params],
    queryFn: () => api.get(`/questions${qs(params)}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  useEffect(() => setPage(1), [q]);
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= need ? p : [...p, id]));

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={`Pick ${subject.name} questions`}
      description={`${picked.length} of ${need} picked, from ${sourceLabel}. Only approved exam questions are shown; practice questions are never used in exams.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={picked.length !== need}
            onClick={() => {
              onChange(picked);
              onClose();
            }}
          >
            Use {plural(picked.length, 'question')}
          </Button>
        </>
      }
    >
      <SearchInput value={search} onChange={setSearch} placeholder="Search question text" className="mb-3" />
      {list.isLoading && <SkeletonLines lines={6} />}
      {list.data && list.data.items.length === 0 && <p className="text-ink-muted">No approved exam questions here. Choose another bank or other topics, or add exam questions first.</p>}
      <ul className="divide-y divide-line border border-line rounded">
        {list.data?.items.map((item) => (
          <li key={item._id}>
            <label className={cn('flex items-start gap-3 px-3 py-2.5 cursor-pointer', picked.includes(item._id) && 'bg-brand-soft')}>
              <input type="checkbox" className="mt-1 h-5 w-5 accent-[rgb(var(--brand))]" checked={picked.includes(item._id)} onChange={() => toggle(item._id)} />
              <span className="min-w-0">
                <span className="block">{plainText(item.text, 160) || '(image question)'}</span>
                <span className="block text-[0.875rem] text-ink-muted">
                  {[item.topic?.name, item.bank?.name, item.year, item.difficulty].filter(Boolean).join(' · ')} · Answer {item.correctAnswer}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {list.data && <Pagination {...list.data} onChange={setPage} />}
    </Modal>
  );
}

/* ------------------------------- Steps ------------------------------- */

function SubjectSource({ subject, cfg, pool, topicsOf, bankName, topicName, error, locked, manual, onChange, onPick }) {
  const [choosing, setChoosing] = useState(false);
  const need = jambCount(subject);
  const rows = pool?.rows;
  const available = poolCount(rows, subject._id, cfg.bank, cfg.topics);
  const banksHere = (pool?.banks || []).map((b) => ({ ...b, count: poolCount(rows, subject._id, b._id) }));
  const bankLabel = cfg.bank ? `the bank "${bankName(cfg.bank)}"` : 'all exam questions';
  const short = !manual && available < need;

  return (
    <li className={cn('border rounded p-4', error ? 'border-danger' : 'border-line')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h3 className="font-semibold text-[1.0625rem]">{subject.name}</h3>
        <span className="text-[0.9375rem] text-ink-muted">{need} questions</span>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Exam bank" filter>
          <Select value={cfg.bank} disabled={locked} onChange={(e) => onChange({ bank: e.target.value, questions: [] })}>
            <option value="">All exam questions ({poolCount(rows, subject._id, '')})</option>
            {banksHere.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name} ({b.count})
              </option>
            ))}
          </Select>
        </Field>
        <div className="space-y-1.5">
          <span className="block font-semibold text-[0.9375rem]">Topics</span>
          <Button variant="secondary" block disabled={locked} onClick={() => setChoosing(true)} className="justify-between text-left">
            <span className="truncate">{cfg.topics.length ? `${plural(cfg.topics.length, 'topic')}: ${listNames(cfg.topics.map(topicName))}` : 'All topics'}</span>
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
        <p className={cn('text-[0.9375rem]', short ? 'text-danger font-medium' : 'text-ink-muted')}>
          {plural(available, 'approved question')} available
          {cfg.topics.length > 1 && !manual && '; spread evenly over the topics'}
          {short && `. The exam needs ${need}.`}
        </p>
        {manual && (
          <Button size="sm" variant="secondary" disabled={locked} onClick={onPick}>
            {cfg.questions.length ? `${cfg.questions.length} of ${need} picked · change` : `Pick ${need} questions`}
          </Button>
        )}
      </div>
      {error && <p className="text-sm text-danger font-medium mt-1">{error}</p>}
      {choosing && (
        <TopicChooser
          subject={subject}
          bank={cfg.bank}
          bankLabel={bankLabel}
          selected={cfg.topics}
          rows={rows}
          topics={topicsOf(subject._id)}
          onChange={(topics) => onChange({ topics, questions: [] })}
          onClose={() => setChoosing(false)}
        />
      )}
    </li>
  );
}

function StepSubjects({ form, setForm, subjectList, errors, locked, pool, topicsOf, bankName, topicName }) {
  const [picking, setPicking] = useState(null);
  const active = subjectList.filter((s) => s.active !== false || form.subjects[s._id]);
  const chosen = active.filter((s) => form.subjects[s._id]);
  const manual = form.questionSource === 'manual';
  // The bank every chosen subject uses ('' = all exam questions), or null when the subjects use different banks
  const banksInUse = [...new Set(chosen.map((s) => form.subjects[s._id].bank || ''))];
  const sharedBank = banksInUse.length === 1 ? banksInUse[0] : chosen.length ? null : '';

  const toggle = (s) =>
    setForm((f) => {
      const next = { ...f.subjects };
      if (next[s._id]) delete next[s._id];
      // A subject added later uses the bank the others share
      else next[s._id] = { questionCount: jambCount(s), questions: [], bank: sharedBank || '', topics: [] };
      return { ...f, subjects: next };
    });
  // One bank for every subject of the exam; the topic and question choices start again
  const applyBankToAll = (bank) =>
    setForm((f) => ({
      ...f,
      subjects: Object.fromEntries(Object.entries(f.subjects).map(([id, cfg]) => [id, { ...cfg, bank, topics: [], questions: [] }])),
    }));
  const patch = (id, changes) => setForm((f) => ({ ...f, subjects: { ...f.subjects, [id]: { ...f.subjects[id], ...changes } } }));
  const pickingCfg = picking && form.subjects[picking._id];

  return (
    <div className="space-y-5">
      <Panel title="About the exam">
        <div className="space-y-4">
          <Field label="Exam title" error={errors.title} required>
            <Input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="e.g. Second Term Mock UTME 2026" maxLength={150} />
          </Field>
          <Field label="Instructions for students" hint="Shown before the exam starts. Leave empty to use the standard JAMB-style instructions.">
            <Textarea rows={3} value={form.instructions} onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))} maxLength={3000} />
          </Field>
        </div>
      </Panel>

      <Panel title="Subjects" description="Each student only writes the subjects in their own combination. Choose every subject any candidate may need.">
        {locked && <Alert tone="warning" className="mb-4">Students have started this exam, so subjects and questions can no longer change.</Alert>}
        {errors.subjects && (
          <Alert tone="danger" className="mb-3">
            {errors.subjects}
          </Alert>
        )}
        <Table caption="Subjects in this exam">
          <thead>
            <tr>
              <TH>Subject</TH>
              <TH>Exam questions</TH>
              <TH>In the exam</TH>
            </tr>
          </thead>
          <tbody>
            {active.map((s) => {
              const cfg = form.subjects[s._id];
              return (
                <tr key={s._id} className={cfg ? 'bg-brand-soft/40' : ''}>
                  <TD>
                    <Checkbox label={s.name} description={s.isCompulsory ? 'Compulsory for every student' : undefined} checked={Boolean(cfg)} onChange={() => toggle(s)} disabled={locked} />
                  </TD>
                  <TD className="tabular-nums">
                    {s.questions.exam ?? 0}
                    {(s.questions.exam ?? 0) < jambCount(s) && <span className="block text-[0.875rem] text-danger">Needs {jambCount(s)}</span>}
                  </TD>
                  <TD className="tabular-nums font-semibold">{cfg ? jambCount(s) : '—'}</TD>
                </tr>
              );
            })}
          </tbody>
        </Table>
        <p className="text-[0.9375rem] text-ink-muted mt-3">
          Every exam follows the JAMB UTME format: 60 Use of English questions and 40 for each other subject, each subject scored out of 100 (400 for four
          subjects). Questions come only from the exam questions that staff and the admin add, never from the practice bank.
        </p>
      </Panel>

      {chosen.length > 0 && (
        <Panel
          title="Where the questions come from"
          description="Choose the exam bank for the whole exam (e.g. Week One Examination), or a bank and topics for each subject. Leave them as they are to use every exam question of the subject."
        >
          <RadioGroup
            name="questionSource"
            legend="How should questions be chosen?"
            value={form.questionSource}
            onChange={(v) => !locked && setForm((f) => ({ ...f, questionSource: v }))}
            options={[
              { value: 'random', label: 'Pick at random from the chosen bank and topics', description: 'One set is drawn when you publish, spread evenly over the topics. Every student gets the same questions in a different order.' },
              { value: 'manual', label: 'I will choose the questions', description: 'Pick the exact questions for each subject from the chosen bank and topics.' },
            ]}
            className="mb-5"
          />
          {!pool && <SkeletonLines lines={4} />}
          {pool && pool.banks.length > 0 && (
            <div className="mb-5 max-w-md">
              <Field label="Exam bank for all subjects" hint="Sets the bank of every subject below. You can still change one subject on its own.">
                <Select value={sharedBank ?? 'mixed'} disabled={locked} onChange={(e) => e.target.value !== 'mixed' && applyBankToAll(e.target.value)}>
                  {sharedBank === null && (
                    <option value="mixed" disabled>
                      Different banks for different subjects
                    </option>
                  )}
                  <option value="">All exam questions (every bank)</option>
                  {pool.banks.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          {pool && (
            <ul className="space-y-3">
              {chosen.map((s) => (
                <SubjectSource
                  key={s._id}
                  subject={s}
                  cfg={form.subjects[s._id]}
                  pool={pool}
                  topicsOf={topicsOf}
                  bankName={bankName}
                  topicName={topicName}
                  error={errors[`count.${s._id}`]}
                  locked={locked}
                  manual={manual}
                  onChange={(changes) => patch(s._id, changes)}
                  onPick={() => setPicking(s)}
                />
              ))}
            </ul>
          )}
          {pool && pool.banks.length === 0 && (
            <p className="text-[0.9375rem] text-ink-muted mt-3">
              You have no exam banks yet. <Link to="/admin/exam-banks">Create exam banks</Link> to keep questions for different exams apart.
            </p>
          )}
        </Panel>
      )}
      {picking && pickingCfg && (
        <QuestionPicker
          subject={picking}
          bank={pickingCfg.bank}
          topics={pickingCfg.topics}
          sourceLabel={sourceText(pickingCfg, bankName, topicName) || 'all exam questions'}
          need={jambCount(picking)}
          selected={pickingCfg.questions || []}
          onChange={(questions) => patch(picking._id, { questions })}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}

function StudentSearch({ value, onChange }) {
  const [search, setSearch] = useState('');
  const q = useDebounce(search);
  const results = useQuery({
    queryKey: ['users', 'student-search', q],
    queryFn: () => api.get(`/users${qs({ role: 'student', q, limit: 8, status: 'active' })}`).then((r) => r.data.items),
    enabled: q.trim().length >= 2,
  });
  const add = (s) => {
    if (!value.some((v) => v._id === s._id)) onChange([...value, { _id: s._id, name: s.name, regNumber: s.regNumber }]);
    setSearch('');
  };
  return (
    <div>
      <SearchInput value={search} onChange={setSearch} placeholder="Type a name or reg. number" label="Find a student" />
      {q.trim().length >= 2 && (
        <ul className="border border-line rounded mt-1 divide-y divide-line max-h-60 overflow-y-auto">
          {results.isLoading && <li className="px-3 py-2 text-ink-muted">Searching…</li>}
          {results.data?.length === 0 && <li className="px-3 py-2 text-ink-muted">No student found.</li>}
          {results.data?.map((s) => (
            <li key={s._id}>
              <button type="button" className="w-full text-left px-3 py-2 hover:bg-subtle" onClick={() => add(s)}>
                <span className="font-medium">{s.name}</span> <span className="text-ink-muted">{s.regNumber} · {s.class?.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2 mt-3">
          {value.map((s) => (
            <li key={s._id} className="inline-flex items-center gap-1 border border-line rounded pl-2.5 pr-1 py-1 bg-subtle">
              {s.name}
              <button type="button" aria-label={`Remove ${s.name}`} className="p-1 rounded hover:bg-surface" onClick={() => onChange(value.filter((v) => v._id !== s._id))}>
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StepSchedule({ form, setForm, classes, errors, locked }) {
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleClass = (id) => set('classes', form.classes.includes(id) ? form.classes.filter((c) => c !== id) : [...form.classes, id]);
  const candidates = classes.filter((c) => form.classes.includes(c._id)).reduce((n, c) => n + c.studentCount, 0) + form.students.length;
  return (
    <div className="space-y-5">
      <Panel title="When" description="Students can start at any time while the exam is open. Each student gets the full length, but must finish before it closes.">
        {locked && <Alert tone="warning" className="mb-4">Students have started, so only the closing time can change.</Alert>}
        <div className="grid sm:grid-cols-3 gap-4">
          <Field label="Opens" error={errors.startAt} required>
            <Input type="datetime-local" value={form.startAt} onChange={(e) => set('startAt', e.target.value)} disabled={locked} />
          </Field>
          <Field label="Closes" error={errors.endAt} required>
            <Input type="datetime-local" value={form.endAt} onChange={(e) => set('endAt', e.target.value)} />
          </Field>
          <Field label="Length (minutes)" hint={formatDuration(form.durationMinutes || 0)} error={errors.durationMinutes} required>
            <Input type="number" min={5} max={360} inputMode="numeric" value={form.durationMinutes} onChange={(e) => set('durationMinutes', Number(e.target.value))} disabled={locked} />
          </Field>
        </div>
      </Panel>
      <Panel title="Who writes it" description={candidates ? `About ${plural(candidates, 'student')} will be able to write this exam.` : undefined}>
        {errors.targets && (
          <Alert tone="danger" className="mb-3">
            {errors.targets}
          </Alert>
        )}
        <fieldset disabled={locked}>
          <legend className="font-semibold text-[0.9375rem] mb-2">Classes</legend>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {classes.map((c) => (
              <Checkbox key={c._id} label={c.name} description={`${c.studentCount} students`} checked={form.classes.includes(c._id)} onChange={() => toggleClass(c._id)} />
            ))}
          </div>
        </fieldset>
        {!locked && (
          <div className="mt-5">
            <p className="font-semibold text-[0.9375rem] mb-2">Individual students (optional)</p>
            <p className="text-[0.9375rem] text-ink-muted mb-2">For students outside the chosen classes, e.g. someone writing a missed exam.</p>
            <StudentSearch value={form.students} onChange={(v) => set('students', v)} />
          </div>
        )}
      </Panel>
    </div>
  );
}

function StepRules({ form, setForm, locked }) {
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <div className="space-y-5">
      <Panel title="Question order">
        <div className="space-y-3">
          <Checkbox label="Shuffle the questions for each student" description="Neighbours will not see the same question number at the same time." checked={form.shuffleQuestions} onChange={(e) => set('shuffleQuestions', e.target.checked)} disabled={locked} />
          <Checkbox label="Shuffle the options A to D" description="The correct letter changes from student to student." checked={form.shuffleOptions} onChange={(e) => set('shuffleOptions', e.target.checked)} disabled={locked} />
        </div>
      </Panel>
      <Panel
        title="Malpractice rules"
        description="Every exam already hides the questions when a student leaves the screen, blocks copying, pasting, printing, screenshots and developer tools, records each attempt as a warning, and marks the screen with the student's name."
      >
        <div className="space-y-4">
          <Field label="Submit the exam automatically after" hint="Leaving the screen, copying, printing and similar actions each count as one warning." required className="sm:w-80">
            <Select value={form.maxViolations} onChange={(e) => set('maxViolations', Number(e.target.value))}>
              {[3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n} warnings
                </option>
              ))}
              {![0, 3, 5, 10].includes(form.maxViolations) && <option value={form.maxViolations}>{form.maxViolations} warnings</option>}
              <option value={0}>Never (only record warnings)</option>
            </Select>
          </Field>
          <Checkbox
            label="Require full screen"
            description="The questions stay hidden unless the browser is in full screen. Phones that cannot go full screen (such as iPhones) are not blocked."
            checked={form.requireFullscreen}
            onChange={(e) => set('requireFullscreen', e.target.checked)}
          />
          <Checkbox
            label="Watch through the camera"
            description="Students must turn on their camera before they start. Photos are taken at the start, at random times and after every warning, and you can see the latest photo of each student while they write. Turning the camera off hides the questions and counts as a warning."
            checked={form.requireCamera}
            onChange={(e) => set('requireCamera', e.target.checked)}
          />
          <Checkbox
            label="Listen for talking and noise"
            description="The microphone must stay on. When talking or noise is heard, it is flagged with a photo and an 8-second recording for you to check. Noise is not counted as a warning, so a noisy hall never submits a script on its own: use Submit now if you confirm malpractice."
            checked={form.monitorNoise}
            onChange={(e) => set('monitorNoise', e.target.checked)}
          />
          <div>
            <Field
              label="Access code (optional)"
              hint="For exams written at a venue. The invigilator reads the code out at the start; without it the exam cannot be started or resumed elsewhere."
              className="sm:w-80"
            >
              <Input
                value={form.accessCode}
                onChange={(e) => set('accessCode', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20))}
                placeholder="No code"
                autoComplete="off"
              />
            </Field>
            <div className="flex flex-wrap gap-2 mt-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  // No 0/O or 1/I so the code is easy to read out
                  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                  const pick = crypto.getRandomValues(new Uint32Array(6));
                  set('accessCode', Array.from(pick, (n) => chars[n % chars.length]).join(''));
                }}
              >
                Make a code
              </Button>
              {form.accessCode && (
                <Button size="sm" variant="ghost" onClick={() => set('accessCode', '')}>
                  Remove code
                </Button>
              )}
            </div>
          </div>
        </div>
      </Panel>
      <Panel title="Results">
        <RadioGroup
          name="releaseMode"
          legend="When should students see their results?"
          value={form.releaseMode}
          onChange={(v) => set('releaseMode', v)}
          options={[
            { value: 'auto', label: 'Automatically, at a set time', description: 'Results appear on their own after the exam closes.' },
            { value: 'manual', label: 'When I release them', description: 'Check the results first, then release them for all or one class at a time.' },
          ]}
        />
        {form.releaseMode === 'auto' && (
          <Field label="Release results" className="mt-4 sm:w-80" required>
            <Select value={form.releaseDelayMinutes} onChange={(e) => set('releaseDelayMinutes', Number(e.target.value))}>
              {DELAYS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
              {!DELAYS.some(([v]) => v === form.releaseDelayMinutes) && <option value={form.releaseDelayMinutes}>{formatDuration(form.releaseDelayMinutes)} after it ends</option>}
            </Select>
          </Field>
        )}
        <Checkbox
          className="mt-4"
          label="Let students review their answers after release"
          description="They see each question, their answer, the correct answer and the explanation."
          checked={form.allowReview}
          onChange={(e) => set('allowReview', e.target.checked)}
        />
      </Panel>
    </div>
  );
}

function StepReview({ form, subjectList, classes, problems, nameOf }) {
  const start = new Date(form.startAt);
  const end = new Date(form.endAt);
  const chosen = subjectList.filter((s) => form.subjects[s._id]);
  const total = chosen.reduce((n, s) => n + (jambCount(s)), 0);
  const release = form.releaseMode === 'auto' ? `Automatically, ${formatDateTime(new Date(end.getTime() + form.releaseDelayMinutes * 60000))}` : 'When you release them';
  const rows = [
    ['Title', form.title],
    ['Subjects', chosen.map((s) => `${s.name} (${jambCount(s)})`).join(', ')],
    ['Questions', `${total} in all, ${form.questionSource === 'random' ? 'picked at random' : 'chosen by hand'}. Each student answers only their own four subjects.`],
    ['Drawn from', chosen.map((s) => `${s.name}: ${sourceText(form.subjects[s._id], nameOf, nameOf) || 'all exam questions'}`).join('; ')],
    ['Opens', formatDateTime(start)],
    ['Closes', formatDateTime(end)],
    ['Length', formatDuration(form.durationMinutes)],
    ['Classes', classes.filter((c) => form.classes.includes(c._id)).map((c) => c.name).join(', ') || 'None'],
    ['Individual students', form.students.length ? form.students.map((s) => s.name).join(', ') : 'None'],
    ['Shuffling', [form.shuffleQuestions && 'questions', form.shuffleOptions && 'options'].filter(Boolean).join(' and ') || 'Off'],
    ['Results', release],
    ['Answer review', form.allowReview ? 'Allowed after release' : 'Not allowed'],
    ['Malpractice', [
      form.maxViolations > 0 ? `Submitted automatically after ${form.maxViolations} warnings` : 'Warnings recorded, never submitted automatically',
      form.requireFullscreen ? 'full screen required' : 'full screen not required',
      form.requireCamera ? 'camera on' : 'no camera',
      form.monitorNoise ? 'noise monitored' : 'noise not monitored',
      form.accessCode ? `access code ${form.accessCode.toUpperCase()}` : 'no access code',
    ].join('; ')],
  ];
  return (
    <Panel title="Check the details">
      {problems && (
        <Alert tone="danger" title="The exam could not be published" className="mb-4">
          <ul className="list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      )}
      <dl className="divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="py-2.5 grid sm:grid-cols-[200px_1fr] gap-1">
            <dt className="text-ink-muted">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-[0.9375rem] text-ink-muted">
        Publishing makes the exam visible to the students straight away (as "Upcoming" until it opens) and sends them a notification. Saving as a draft keeps it hidden.
      </p>
    </Panel>
  );
}

/* ------------------------------- Page ------------------------------- */

export default function ExamWizard() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [problems, setProblems] = useState(null);
  const [busy, setBusy] = useState('');

  const settings = useQuery({ queryKey: ['settings', 'admin'], queryFn: () => api.get('/settings').then((r) => r.data) });
  const subjects = useQuery({ queryKey: ['subjects', 'all'], queryFn: () => api.get('/subjects').then((r) => r.data.items) });
  const classes = useQuery({ queryKey: ['classes', 'all'], queryFn: () => api.get('/classes?limit=200').then((r) => r.data.items) });
  const exam = useQuery({ queryKey: ['exam', id], queryFn: () => api.get(`/exams/${id}`).then((r) => r.data), enabled: editing });
  // Approved exam questions by subject, bank and topic, and every topic, for the bank and topic choices
  const pool = useQuery({ queryKey: ['exam-pool'], queryFn: () => api.get('/exams/question-pool').then((r) => r.data) });
  const allTopics = useQuery({ queryKey: ['topics', 'all'], queryFn: () => api.get('/topics').then((r) => r.data.items) });
  const topicsBySubject = useMemo(() => {
    const m = new Map();
    (allTopics.data || []).forEach((t) => {
      const sid = t.subject?._id || t.subject;
      if (!m.has(sid)) m.set(sid, []);
      m.get(sid).push(t);
    });
    return m;
  }, [allTopics.data]);
  const names = useMemo(() => {
    const m = new Map();
    (exam.data?.subjects || []).forEach((x) => {
      if (x.bank?._id) m.set(x.bank._id, x.bank.name);
      (x.topics || []).forEach((t) => t?._id && m.set(t._id, t.name));
    });
    (pool.data?.banks || []).forEach((b) => m.set(b._id, b.name));
    (allTopics.data || []).forEach((t) => m.set(t._id, t.name));
    return m;
  }, [exam.data, pool.data, allTopics.data]);
  const nameOf = (idValue) => names.get(idValue) || 'a deleted item';
  const topicsOf = (sid) => topicsBySubject.get(sid) || [];

  useEffect(() => {
    if (form) return;
    if (editing && exam.data) setForm(formFromExam(exam.data));
    if (!editing && settings.data) setForm(blankForm(settings.data.examDefaults));
  }, [editing, exam.data, settings.data, form]);

  const subjectList = useMemo(() => subjects.data || [], [subjects.data]);
  const locked = editing && exam.data?.attemptCount > 0;
  const published = editing && exam.data?.status === 'published';
  // The opening time must be in the future, unless the exam is already published and its opening time is unchanged
  const checkStart = Boolean(form) && !locked && !(published && exam.data && new Date(form.startAt).getTime() === new Date(exam.data.startAt).setSeconds(0, 0));

  if ((editing && exam.isError) || settings.isError || subjects.isError) {
    const err = exam.error || settings.error || subjects.error;
    return <ErrorState message={errorMessage(err)} onRetry={() => { exam.refetch(); settings.refetch(); subjects.refetch(); }} />;
  }
  if (!form || subjects.isLoading || classes.isLoading) return <SkeletonLines lines={10} />;

  const next = () => {
    const e = validateStep(step, form, subjectList, { checkStart, pool: pool.data });
    setErrors(e);
    if (Object.keys(e).length) {
      toast.error('Please fix the highlighted items before you continue.');
      return;
    }
    setStep((s) => s + 1);
    window.scrollTo({ top: 0 });
  };

  const submit = async (publish) => {
    for (let s = 0; s < 2; s += 1) {
      const e = validateStep(s, form, subjectList, { checkStart, pool: pool.data });
      if (Object.keys(e).length) {
        setErrors(e);
        setStep(s);
        toast.error('Some details need fixing.');
        return;
      }
    }
    setBusy(publish ? 'publish' : 'draft');
    setProblems(null);
    const order = subjectList.map((s) => s._id);
    const body = {
      title: form.title.trim(),
      instructions: form.instructions.trim(),
      subjects: Object.entries(form.subjects)
        .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
        .map(([subject, cfg]) => ({
          subject,
          questionCount: jambCount(subjectList.find((s) => s._id === subject)),
          questions: form.questionSource === 'manual' ? cfg.questions : [],
          bank: cfg.bank || null,
          topics: cfg.topics || [],
        })),
      durationMinutes: form.durationMinutes,
      startAt: new Date(form.startAt).toISOString(),
      endAt: new Date(form.endAt).toISOString(),
      targets: { classes: form.classes, students: form.students.map((s) => s._id) },
      questionSource: form.questionSource,
      shuffleQuestions: form.shuffleQuestions,
      shuffleOptions: form.shuffleOptions,
      releaseMode: form.releaseMode,
      releaseDelayMinutes: form.releaseDelayMinutes,
      allowReview: form.allowReview,
      maxViolations: form.maxViolations,
      requireFullscreen: form.requireFullscreen,
      requireCamera: form.requireCamera,
      monitorNoise: form.monitorNoise,
      accessCode: form.accessCode.trim().toUpperCase(),
      publish,
    };
    try {
      const { data } = editing ? await api.put(`/exams/${id}`, body) : await api.post('/exams', body);
      qc.invalidateQueries({ queryKey: ['exams'] });
      qc.invalidateQueries({ queryKey: ['exam', id] });
      qc.invalidateQueries({ queryKey: ['analytics', 'admin'] });
      toast.success(data.status === 'published' ? 'The exam is published. Students have been told about it.' : 'Saved as a draft.');
      navigate(`/admin/exams/${data._id}`);
    } catch (err) {
      const res = err.response?.data;
      if (res?.code === 'NOT_ENOUGH_QUESTIONS') setProblems(res.details || [res.message]);
      else if (res?.code === 'START_IN_PAST') {
        setErrors({ startAt: res.message });
        setStep(1);
        toast.error(res.message);
      }
      else {
        const fe = fieldErrors(err);
        if (Object.keys(fe).length) setErrors(fe);
        toast.error(errorMessage(err));
      }
    } finally {
      setBusy('');
    }
  };

  const stepProps = { form, setForm, errors, locked };

  return (
    <div className="max-w-5xl">
      <PageHeader
        title={editing ? `Edit ${exam.data.title}` : 'Create an exam'}
        breadcrumbs={[
          { label: 'Exams', to: '/admin/exams' },
          ...(editing ? [{ label: exam.data.title, to: `/admin/exams/${id}` }] : []),
          { label: editing ? 'Edit' : 'Create an exam' },
        ]}
        actions={published && <Badge tone="brand">Published</Badge>}
      />
      {locked && (
        <Alert tone="warning" className="mb-5">
          {plural(exam.data.attemptCount, 'student has', 'students have')} already started this exam. You can still change the title, instructions, closing time and result
          settings.
        </Alert>
      )}
      <Steps steps={STEPS} current={step} onSelect={setStep} />

      {step === 0 && (
        <StepSubjects {...stepProps} subjectList={subjectList} pool={pool.data} topicsOf={topicsOf} bankName={nameOf} topicName={nameOf} />
      )}
      {step === 1 && <StepSchedule {...stepProps} classes={classes.data || []} />}
      {step === 2 && <StepRules {...stepProps} />}
      {step === 3 && <StepReview form={form} subjectList={subjectList} classes={classes.data || []} problems={problems} nameOf={nameOf} />}

      <div className="flex flex-wrap items-center gap-2 mt-6 pb-6">
        {step > 0 && (
          <Button variant="secondary" onClick={() => setStep((s) => s - 1)}>
            Back
          </Button>
        )}
        {step < STEPS.length - 1 ? (
          <Button onClick={next}>Continue</Button>
        ) : (
          <>
            <Button loading={busy === 'publish'} disabled={Boolean(busy)} onClick={() => submit(true)}>
              {published ? 'Save changes' : 'Publish exam'}
            </Button>
            {!published && (
              <Button variant="secondary" loading={busy === 'draft'} disabled={Boolean(busy)} onClick={() => submit(false)}>
                Save as draft
              </Button>
            )}
          </>
        )}
        <Button variant="ghost" className="sm:ml-auto" onClick={() => navigate(editing ? `/admin/exams/${id}` : '/admin/exams')}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
