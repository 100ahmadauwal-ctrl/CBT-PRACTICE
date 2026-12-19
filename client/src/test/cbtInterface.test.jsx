import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { CbtInterface } from '../components/CbtInterface';

const subjects = [
  { _id: 'eng', name: 'Use of English' },
  { _id: 'mth', name: 'Mathematics' },
];
const opts = (prefix) => ['A', 'B', 'C', 'D'].map((k) => ({ key: k, text: `<p>${prefix} option ${k}</p>` }));
const questions = [
  { _id: 'q1', subject: 'eng', text: '<p>Choose the word nearest in meaning to RAPID.</p>', options: opts('e1') },
  { _id: 'q2', subject: 'eng', text: '<p>Pick the correctly spelt word.</p>', options: opts('e2') },
  { _id: 'q3', subject: 'mth', text: '<p>Solve 2x + 3 = 11.</p>', options: opts('m1') },
];

function Harness({ onAnswer = () => {}, onSubmit = async () => {}, onTimeUp, expiresAt }) {
  const [answers, setAnswers] = useState({});
  const [flagged, setFlagged] = useState([]);
  return (
    <CbtInterface
      schoolName="JAMB CBT Practice"
      title="Mock UTME"
      candidate={{ name: 'Aisha Bello', regNumber: 'CBT/2026/001' }}
      subjects={subjects}
      questions={questions}
      answers={answers}
      flagged={flagged}
      expiresAt={expiresAt || new Date(Date.now() + 3600 * 1000).toISOString()}
      onAnswer={(id, key) => {
        onAnswer(id, key);
        setAnswers((a) => ({ ...a, [id]: key }));
      }}
      onToggleFlag={(id) => setFlagged((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]))}
      onSubmit={onSubmit}
      onTimeUp={onTimeUp}
      saveStatus="saved"
    />
  );
}

describe('<CbtInterface />', () => {
  it('shows the first question with per-subject numbering and the timer', () => {
    render(<Harness />);
    expect(screen.getByRole('heading', { name: 'Use of English: Question 1 of 2' })).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveAccessibleName(/Time left 59:5\d|Time left 1:00:00/);
  });

  it('answers with the A-D keys and marks the grid as answered', () => {
    const onAnswer = vi.fn();
    render(<Harness onAnswer={onAnswer} />);
    fireEvent.keyDown(window, { key: 'b' });
    expect(onAnswer).toHaveBeenCalledWith('q1', 'B');
    expect(screen.getByRole('button', { name: 'Question 1, answered' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Option B/ })).toBeChecked();
  });

  it('moves with N and P and flags with F', () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: 'n' });
    expect(screen.getByRole('heading', { name: 'Use of English: Question 2 of 2' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'f' });
    expect(screen.getByRole('button', { name: 'Question 2, not answered, flagged' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'p' });
    expect(screen.getByRole('heading', { name: 'Use of English: Question 1 of 2' })).toBeInTheDocument();
  });

  it('switches subject with the subject tabs', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('tab', { name: /Mathematics/ }));
    expect(screen.getByRole('heading', { name: 'Mathematics: Question 1 of 1' })).toBeInTheDocument();
  });

  it('asks for confirmation before submitting and lists unanswered questions', async () => {
    const onSubmit = vi.fn().mockResolvedValue();
    render(<Harness onSubmit={onSubmit} />);
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.keyDown(window, { key: 's' });
    const dialog = await screen.findByRole('dialog', { name: 'Submit your exam?' });
    expect(within(dialog).getByText(/Use of English/)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('calls onTimeUp when the time has already run out', () => {
    const onTimeUp = vi.fn();
    render(<Harness onTimeUp={onTimeUp} expiresAt={new Date(Date.now() - 1000).toISOString()} />);
    expect(onTimeUp).toHaveBeenCalledTimes(1);
  });
});
