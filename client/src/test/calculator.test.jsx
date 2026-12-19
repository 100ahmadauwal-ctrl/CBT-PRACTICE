import { describe, it, expect } from 'vitest';
import { renderHook, act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useCalculator, Calculator } from '../components/Calculator';

const pressAll = (result, keys) => keys.forEach((k) => act(() => result.current.press(k)));

describe('useCalculator', () => {
  it('works left to right like a basic calculator', () => {
    const { result } = renderHook(() => useCalculator());
    pressAll(result, ['1', '2', '+', '3', '×', '2', '=']);
    expect(result.current.display).toBe('30');
  });

  it('handles decimals without floating point noise', () => {
    const { result } = renderHook(() => useCalculator());
    pressAll(result, ['0', '.', '1', '+', '0', '.', '2', '=']);
    expect(result.current.display).toBe('0.3');
  });

  it('shows Error for division by zero and recovers with C', () => {
    const { result } = renderHook(() => useCalculator());
    pressAll(result, ['8', '÷', '0', '=']);
    expect(result.current.display).toBe('Error');
    pressAll(result, ['5']);
    expect(result.current.display).toBe('Error');
    pressAll(result, ['C', '5']);
    expect(result.current.display).toBe('5');
  });

  it('supports square root, square and backspace', () => {
    const { result } = renderHook(() => useCalculator());
    pressAll(result, ['1', '4', '4', '√']);
    expect(result.current.display).toBe('12');
    pressAll(result, ['C', '9', 'x²']);
    expect(result.current.display).toBe('81');
    pressAll(result, ['C', '1', '2', '3', '⌫']);
    expect(result.current.display).toBe('12');
  });

  it('ignores a second decimal point', () => {
    const { result } = renderHook(() => useCalculator());
    pressAll(result, ['1', '.', '5', '.', '2']);
    expect(result.current.display).toBe('1.52');
  });
});

describe('<Calculator />', () => {
  it('can be used with the mouse', async () => {
    const user = userEvent.setup();
    render(<Calculator onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: '7' }));
    await user.click(screen.getByRole('button', { name: '×' }));
    await user.click(screen.getByRole('button', { name: '6' }));
    await user.click(screen.getByRole('button', { name: '=' }));
    expect(screen.getByRole('status')).toHaveTextContent('42');
  });
});
