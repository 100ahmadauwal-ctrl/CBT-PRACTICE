import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet } from 'lucide-react';
import { api, errorMessage, downloadFile } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { PageHeader, Panel, Button, ButtonLink, Alert, Table, TH, TD, RadioGroup, Field, Select } from '../../components/ui';
import { toast } from '../../store/ui';
import { plural } from '../../lib/format';

const COLUMNS = [
  ['subject', 'Subject name or code, e.g. Mathematics or MTH', true],
  ['topic', 'Topic name. A new topic is created if it does not exist yet.', false],
  ['year', 'JAMB year, e.g. 2019', false],
  ['difficulty', 'easy, medium or hard (medium if left empty)', false],
  ['question', 'The question text', true],
  ['option_a … option_d', 'The four options', true],
  ['answer', 'A, B, C or D', true],
  ['explanation', 'Short working shown after answering', false],
  ['exam_only', 'Leave empty to use the choice in step 2. Write yes for a live-exam question or no for a practice question.', false],
  ['bank', 'Exam bank name for this row, e.g. SS3 First Term 2026. Leave empty to use the bank chosen in step 2. The bank must already exist.', false],
];

export default function QuestionImport() {
  const user = useAuth((s) => s.user);
  const isAdmin = user.role === 'admin';
  const base = isAdmin ? '/admin/questions' : '/staff/questions';
  const qc = useQueryClient();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);
  const [pool, setPool] = useState('exam');
  const [bank, setBank] = useState('');
  const banks = useQuery({ queryKey: ['question-banks'], queryFn: () => api.get('/question-banks').then((r) => r.data.items) });

  const choose = (f) => {
    setReport(null);
    setError('');
    if (!f) return setFile(null);
    if (!/\.(csv|xlsx)$/i.test(f.name)) {
      setFile(null);
      return setError('Choose a .csv or .xlsx file. Save your spreadsheet in one of these formats first.');
    }
    if (f.size > 5 * 1024 * 1024) {
      setFile(null);
      return setError('The file is larger than 5 MB. Split it into smaller files.');
    }
    setFile(f);
  };

  const upload = async () => {
    if (!file) return setError('Choose a file first.');
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      body.append('pool', pool); // text fields go before the file so the server reads them
      if (pool === 'exam' && bank) body.append('bank', bank);
      body.append('file', file);
      const { data } = await api.post('/questions/import', body, { timeout: 120000 });
      setReport(data);
      qc.invalidateQueries({ queryKey: ['questions'] });
      qc.invalidateQueries({ queryKey: ['subjects'] });
      qc.invalidateQueries({ queryKey: ['question-banks'] });
      qc.invalidateQueries({ queryKey: ['exam-pool'] });
      if (data.created) toast.success(`${plural(data.created, 'question')} added.`);
      setFile(null);
      if (input.current) input.current.value = '';
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const template = async () => {
    try {
      await downloadFile('/questions/import/template', 'question-import-template.csv');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Upload questions from a file"
        breadcrumbs={[{ label: isAdmin ? 'Question bank' : 'My questions', to: base }, { label: 'Upload from a file' }]}
        description={
          isAdmin
            ? 'Add many questions at once from a spreadsheet. Questions you upload are approved straight away.'
            : 'Add many questions at once from a spreadsheet. They will wait for the administrator to approve them.'
        }
      />

      <Panel title="1. Download the template">
        <p className="mb-3">Fill in one question per row. Keep the first row (the column names) as it is. Up to 2,000 rows per file.</p>
        <Button variant="secondary" icon={Download} onClick={template}>
          Download template (CSV)
        </Button>
        <Table caption="Template columns" className="mt-4">
          <thead>
            <tr>
              <TH>Column</TH>
              <TH>What to put in it</TH>
              <TH>Needed?</TH>
            </tr>
          </thead>
          <tbody>
            {COLUMNS.map(([name, help, req]) => (
              <tr key={name}>
                <TD className="font-mono text-[0.9375rem]">{name}</TD>
                <TD>{help}</TD>
                <TD>{req ? 'Yes' : 'No'}</TD>
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="text-[0.9375rem] text-ink-muted mt-3">
          For maths, write formulas between \( and \), for example <code>\(x^2 - 4 = 0\)</code>. Pictures cannot be uploaded from a file; add them afterwards by editing the question.
        </p>
      </Panel>

      <Panel title="2. Upload your file">
        <RadioGroup
          className="mb-4"
          name="pool"
          legend="What are these questions for?"
          value={pool}
          onChange={setPool}
          options={[
            { value: 'exam', label: 'Live exams', description: 'Used only in exams set by the school. Students never see them in practice.' },
            { value: 'practice', label: 'Practice', description: 'Added to the study bank for practice and mock exams. Never used in live exams.' },
          ]}
        />
        {pool === 'exam' && (
          <Field className="mb-4 sm:max-w-md" label="Exam bank" hint="Every exam question in the file goes into this bank, unless its row names another bank in the bank column.">
            <Select value={bank} onChange={(e) => setBank(e.target.value)}>
              <option value="">General pool (no bank)</option>
              {banks.data?.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <input ref={input} id="question-file" type="file" accept=".csv,.xlsx" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" icon={FileSpreadsheet} onClick={() => input.current?.click()}>
            {file ? 'Choose a different file' : 'Choose file'}
          </Button>
          <span className={file ? 'font-semibold' : 'text-ink-muted'}>{file ? file.name : 'No file chosen'}</span>
        </div>
        {error && (
          <Alert tone="danger" className="mt-3">
            {error}
          </Alert>
        )}
        <Button className="mt-4" loading={busy} disabled={!file} onClick={upload}>
          Upload questions
        </Button>
      </Panel>

      {report && (
        <Panel title="Upload report">
          <Alert tone={report.failed.length ? 'warning' : 'success'}>
            {plural(report.created, 'question')} added out of {plural(report.total, 'row')}.
            {report.topicsCreated > 0 && ` ${plural(report.topicsCreated, 'new topic')} created.`}
            {report.created > 0 && report.status === 'pending' && ' They are waiting for approval.'}
            {report.failed.length > 0 && ` ${plural(report.failed.length, 'row')} could not be added. Fix them in your file and upload only those rows again.`}
          </Alert>
          {report.failed.length > 0 && (
            <Table caption="Rows that were not added" className="mt-4">
              <thead>
                <tr>
                  <TH>Row</TH>
                  <TH>Question</TH>
                  <TH>Problem</TH>
                </tr>
              </thead>
              <tbody>
                {report.failed.map((f) => (
                  <tr key={f.row}>
                    <TD className="tabular-nums">{f.row}</TD>
                    <TD>{f.question || '—'}</TD>
                    <TD className="text-danger">{f.message}</TD>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <ButtonLink to={base} variant="secondary" className="mt-4">
            Go to {isAdmin ? 'the question bank' : 'my questions'}
          </ButtonLink>
        </Panel>
      )}
    </div>
  );
}
