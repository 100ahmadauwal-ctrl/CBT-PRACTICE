import { describe, it, expect } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { formatClock, formatDuration, plural, naira } from '../lib/format';
import { qs } from '../lib/api';
import { SubjectPicker } from '../components/SubjectPicker';
import { passwordRules } from '../pages/auth/PasswordFields';
import { sanitize } from '../components/MathText';

describe('format helpers', () => {
  it('formats the exam clock', () => {
    expect(formatClock(5400)).toBe('1:30:00');
    expect(formatClock(125)).toBe('02:05');
    expect(formatClock(-4)).toBe('00:00');
  });
  it('formats durations and counts in plain English', () => {
    expect(formatDuration(90)).toBe('1 hour 30 minutes');
    expect(formatDuration(120)).toBe('2 hours');
    expect(plural(1, 'question')).toBe('1 question');
    expect(plural(3, 'class', 'classes')).toBe('3 classes');
    expect(naira(250000)).toBe('₦2,500');
  });
  it('builds query strings without empty values', () => {
    expect(qs({ page: 2, q: '', subject: undefined, status: 'pending' })).toBe('?page=2&status=pending');
    expect(qs({})).toBe('');
  });
});

describe('password rules', () => {
  it('needs 8 characters with a letter and a number', () => {
    expect(passwordRules('short1').every((r) => r.ok)).toBe(false);
    expect(passwordRules('longpassword').every((r) => r.ok)).toBe(false);
    expect(passwordRules('Mango4821').every((r) => r.ok)).toBe(true);
  });
});

describe('sanitize', () => {
  it('removes scripts and event handlers from question HTML', () => {
    const out = sanitize('<p onclick="alert(1)">Hi</p><script>alert(2)</script><img src=x onerror=alert(3)>');
    expect(out).not.toMatch(/script|onclick|onerror/);
    expect(out).toContain('Hi');
  });
});

describe('<SubjectPicker />', () => {
  const subjects = [
    { _id: 'eng', name: 'Use of English', code: 'ENG', isCompulsory: true },
    { _id: 'mth', name: 'Mathematics', code: 'MTH' },
    { _id: 'phy', name: 'Physics', code: 'PHY' },
    { _id: 'chm', name: 'Chemistry', code: 'CHM' },
    { _id: 'bio', name: 'Biology', code: 'BIO' },
  ];
  function Harness() {
    const [value, setValue] = useState([]);
    return <SubjectPicker subjects={subjects} value={value} onChange={setValue} />;
  }

  it('keeps English fixed and allows exactly three more subjects', () => {
    render(<Harness />);
    expect(screen.getByRole('checkbox', { name: /Use of English/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Mathematics/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Physics/ }));
    expect(screen.getByText(/Choose 1 more/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Chemistry/ }));
    expect(screen.getByText('Three subjects chosen.', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Biology/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Physics/ }));
    expect(screen.getByRole('checkbox', { name: /Biology/ })).toBeEnabled();
  });
});
