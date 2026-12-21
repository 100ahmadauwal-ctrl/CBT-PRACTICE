import { Field, Select } from './ui';

/** Years every given subject has a paper for, newest first. */
export function allYears(subjects) {
  return [...new Set(subjects.flatMap((s) => s.years.map((y) => y.year)))].sort((a, b) => b - a);
}

/** The request body form: [{ subject, year }] for the subjects given a year. */
export function yearsPayload(subjects, years) {
  return subjects.filter((s) => years[s._id]).map((s) => ({ subject: s._id, year: Number(years[s._id]) }));
}

/**
 * Past-paper years: one year for every subject at once (e.g. "2018"), and a year for each
 * subject that can be changed on its own. "Mixed years" draws from every year.
 * `years` is { [subjectId]: '2018' | '' }.
 */
export function PaperYears({ subjects, years, onChange, lengthOf }) {
  const options = allYears(subjects);
  const values = subjects.map((s) => years[s._id] || '');
  const has = (s, year) => s.years.some((y) => String(y.year) === year);
  const lacking = (year) => (year ? subjects.filter((s) => !has(s, year)) : []);
  // One year for all: every subject that has that year's paper is set to it (the others mix years)
  const first = values.find(Boolean) || '';
  const same = first && subjects.every((s, i) => values[i] === first || (!values[i] && !has(s, first))) ? first : '';
  const setAll = (year) => onChange(Object.fromEntries(subjects.map((s) => [s._id, year && has(s, year) ? year : ''])));
  const allValue = same || (values.every((v) => !v) ? '' : 'custom');

  return (
    <div className="space-y-4">
      <Field label="Past paper year" hint="Write one year's paper in every subject, or pick a year for each subject below.">
        <Select value={allValue} onChange={(e) => e.target.value !== 'custom' && setAll(e.target.value)}>
          <option value="">Mixed years</option>
          {allValue === 'custom' && <option value="custom">Different year for each subject</option>}
          {options.map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
        </Select>
      </Field>
      {same && lacking(same).length > 0 && (
        <p className="text-[0.875rem] text-ink-muted">
          There is no {same} paper for {lacking(same).map((s) => s.name).join(' and ')}, so mixed years are used for{' '}
          {lacking(same).length === 1 ? 'it' : 'them'}. You can choose another year below.
        </p>
      )}
      <ul className="divide-y divide-line border border-line rounded">
        {subjects.map((s) => (
          <li key={s._id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-medium">{s.name}</p>
              {lengthOf && <p className="text-[0.875rem] text-ink-muted">{lengthOf(s)} questions</p>}
            </div>
            <Select
              aria-label={`Year for ${s.name}`}
              value={years[s._id] || ''}
              onChange={(e) => onChange({ ...years, [s._id]: e.target.value })}
              className="sm:w-48"
            >
              <option value="">Mixed years</option>
              {s.years.map((y) => (
                <option key={y.year} value={String(y.year)}>
                  {y.year}
                </option>
              ))}
            </Select>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * "Mathematics 2018 · Physics 2017" for a finished session, and the names of the subjects whose
 * year was completed with questions from other years (no counts: students are not told bank sizes).
 */
export function paperSummary(papers = [], subjects = []) {
  const nameOf = (id) => subjects.find((s) => String(s._id) === String(id))?.name || 'Subject';
  return {
    text: papers.map((p) => `${nameOf(p.subject)} ${p.year}`).join(' · '),
    completed: papers.filter((p) => p.fromOtherYears > 0).map((p) => `${nameOf(p.subject)} ${p.year}`),
  };
}
