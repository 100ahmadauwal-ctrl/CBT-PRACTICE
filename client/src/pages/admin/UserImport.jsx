import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet } from 'lucide-react';
import { api, errorMessage, fieldErrors, downloadFile } from '../../lib/api';
import { PageHeader, Panel, Button, ButtonLink, Alert, Field, Input, Select, Table, TH, TD } from '../../components/ui';
import { suggestPassword } from '../../components/SubjectPicker';
import { plural } from '../../lib/format';
import { toast } from '../../store/ui';

const COLUMNS = {
  student: [
    ['name', 'Full name', true],
    ['reg_number', 'Registration number used to log in, e.g. CBT/2026/101', true],
    ['class', 'Class name exactly as on the Classes page. Can be left empty if you choose a class below.', false],
    ['subjects', 'Three subjects besides Use of English, separated by ; e.g. Mathematics; Physics; Chemistry (names or codes)', false],
    ['email', 'Email address', false],
    ['phone', 'Phone number', false],
    ['password', 'Starting password. Leave empty to use the default password below.', false],
  ],
  staff: [
    ['name', 'Full name', true],
    ['username', 'Username used to log in, e.g. STF010', true],
    ['email', 'Email address', false],
    ['phone', 'Phone number', false],
    ['classes', 'Classes they teach, separated by ;', false],
    ['subjects', 'Subjects they teach, separated by ;', false],
    ['password', 'Starting password. Leave empty to use the default password below.', false],
  ],
};

export default function UserImport({ role }) {
  const qc = useQueryClient();
  const input = useRef(null);
  const label = role === 'student' ? 'students' : 'staff';
  const listPath = role === 'student' ? '/admin/students' : '/admin/staff';
  const classes = useQuery({ queryKey: ['classes', 'all'], queryFn: () => api.get('/classes?limit=200').then((r) => r.data.items), enabled: role === 'student' });
  const [file, setFile] = useState(null);
  const [defaultPassword, setDefaultPassword] = useState(suggestPassword);
  const [classId, setClassId] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);

  const choose = (f) => {
    setReport(null);
    setError('');
    if (!f) return setFile(null);
    if (!/\.(csv|xlsx)$/i.test(f.name)) {
      setFile(null);
      return setError('Choose a .csv or .xlsx file.');
    }
    setFile(f);
  };

  const upload = async () => {
    const local = {};
    if (!(defaultPassword.length >= 8 && /[A-Za-z]/.test(defaultPassword) && /\d/.test(defaultPassword))) local.defaultPassword = 'Use at least 8 characters with letters and numbers.';
    if (!file) local.file = 'Choose a file first.';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      body.append('file', file);
      body.append('role', role);
      body.append('defaultPassword', defaultPassword);
      if (classId) body.append('classId', classId);
      const { data } = await api.post('/users/import', body, { timeout: 180000 });
      setReport({ ...data, defaultPassword });
      qc.invalidateQueries({ queryKey: ['users'] });
      qc.invalidateQueries({ queryKey: ['classes'] });
      qc.invalidateQueries({ queryKey: ['combinations'] });
      if (data.created) toast.success(`${plural(data.created, 'account')} created.`);
      setFile(null);
      if (input.current) input.current.value = '';
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const template = () => downloadFile(`/users/import/template?role=${role}`, `${role}-import-template.csv`).catch((err) => toast.error(errorMessage(err)));

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title={`Upload a list of ${label}`}
        breadcrumbs={[{ label: 'Overview', to: '/admin' }, { label: role === 'student' ? 'Students' : 'Staff', to: listPath }, { label: 'Upload a list' }]}
        description="Create many accounts at once from a spreadsheet. Everyone will be asked to choose their own password at first login."
      />

      <Panel title="1. Prepare the file">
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
            {COLUMNS[role].map(([name, help, req]) => (
              <tr key={name}>
                <TD className="font-mono text-[0.9375rem]">{name}</TD>
                <TD>{help}</TD>
                <TD>{req ? 'Yes' : 'No'}</TD>
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="text-[0.9375rem] text-ink-muted mt-3">You can save the template in Excel as .xlsx or keep it as .csv. Up to 2,000 rows per file.</p>
      </Panel>

      <Panel title="2. Choose options and upload">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Default password" hint="Used for rows with an empty password column." error={errors.defaultPassword} required>
            <Input value={defaultPassword} onChange={(e) => setDefaultPassword(e.target.value)} className="font-mono" autoComplete="off" />
          </Field>
          {role === 'student' && (
            <Field label="Class for rows without a class" error={errors.classId}>
              <Select value={classId} onChange={(e) => setClassId(e.target.value)}>
                <option value="">Use the class column</option>
                {classes.data?.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <input ref={input} type="file" accept=".csv,.xlsx" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
        <div className="flex flex-wrap items-center gap-3 mt-4">
          <Button variant="secondary" icon={FileSpreadsheet} onClick={() => input.current?.click()}>
            {file ? 'Choose a different file' : 'Choose file'}
          </Button>
          <span className={file ? 'font-semibold' : 'text-ink-muted'}>{file ? file.name : 'No file chosen'}</span>
        </div>
        {errors.file && (
          <p className="text-sm font-medium text-danger mt-1" role="alert">
            {errors.file}
          </p>
        )}
        {error && (
          <Alert tone="danger" className="mt-3">
            {error}
          </Alert>
        )}
        <Button className="mt-4" loading={busy} onClick={upload}>
          Create accounts
        </Button>
      </Panel>

      {report && (
        <Panel title="Upload report">
          <Alert tone={report.failed.length ? 'warning' : 'success'}>
            {plural(report.created, 'account')} created out of {plural(report.total, 'row')}.
            {report.created > 0 && ` Rows without a password use the default password ${report.defaultPassword}.`}
            {report.failed.length > 0 && ` ${plural(report.failed.length, 'row')} could not be added. Fix them and upload only those rows again.`}
          </Alert>
          {report.failed.length > 0 && (
            <Table caption="Rows that were not added" className="mt-4">
              <thead>
                <tr>
                  <TH>Row</TH>
                  <TH>Name</TH>
                  <TH>{role === 'student' ? 'Reg. number' : 'Username'}</TH>
                  <TH>Problem</TH>
                </tr>
              </thead>
              <tbody>
                {report.failed.map((f) => (
                  <tr key={f.row}>
                    <TD className="tabular-nums">{f.row}</TD>
                    <TD>{f.name || '—'}</TD>
                    <TD className="font-mono text-[0.9375rem]">{f.regNumber || '—'}</TD>
                    <TD className="text-danger">{f.message}</TD>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <ButtonLink to={listPath} variant="secondary" className="mt-4">
            Go to {label}
          </ButtonLink>
        </Panel>
      )}
    </div>
  );
}
