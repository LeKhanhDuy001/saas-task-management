import { isSequentialTaskTransition, isTerminalList, taskBusinessDay, validateDueDate } from './task-workflow.js';

describe('task workflow date and terminal rules', () => {
  it('recognizes completion independently of column position', () => {
    expect(isTerminalList('Hoàn thành')).toBe(true);
    expect(isTerminalList(' Done ')).toBe(true);
    expect(isTerminalList('Chờ duyệt')).toBe(false);
  });

  it('allows only adjacent status transitions and never leaves completion', () => {
    const columns = [
      { id: 'todo', name: 'Cần làm' },
      { id: 'doing', name: 'Đang làm' },
      { id: 'review', name: 'Chờ duyệt' },
      { id: 'done', name: 'Hoàn thành' },
    ];
    for (const [from, to] of [['todo', 'doing'], ['doing', 'review'], ['review', 'done'], ['review', 'doing'], ['doing', 'todo']]) {
      expect(isSequentialTaskTransition(columns, from, to)).toBe(true);
    }
    for (const [from, to] of [['todo', 'review'], ['todo', 'done'], ['doing', 'done'], ['review', 'todo'], ['done', 'review'], ['todo', 'todo'], ['missing', 'todo']]) {
      expect(isSequentialTaskTransition(columns, from, to)).toBe(false);
    }
  });

  it('uses the Vietnam calendar at UTC day boundaries', () => {
    expect(taskBusinessDay(new Date('2026-12-18T16:59:59Z'))).toBe('2026-12-18');
    expect(taskBusinessDay(new Date('2026-12-18T17:00:00Z'))).toBe('2026-12-19');
  });

  it('rejects missing, current, past and invalid dates on creation', () => {
    expect(() => validateDueDate(undefined)).toThrow();
    expect(() => validateDueDate(taskBusinessDay() + 'T00:00:00Z')).toThrow();
    expect(() => validateDueDate('2000-01-01T00:00:00Z')).toThrow();
    expect(() => validateDueDate('2099-02-31T00:00:00Z')).toThrow();
    expect(validateDueDate(new Date(Date.now() + 3 * 86400000).toISOString())).toBeInstanceOf(Date);
  });

  it('allows editing existing overdue work without changing the deadline', () => {
    const old = new Date('2000-01-01T12:00:00Z');
    expect(validateDueDate(undefined, old)).toBeUndefined();
    expect(validateDueDate('2000-01-01T00:00:00Z', old)).toEqual(old);
    expect(validateDueDate(null, null)).toBeNull();
    expect(() => validateDueDate(null, old)).toThrow();
  });
});
