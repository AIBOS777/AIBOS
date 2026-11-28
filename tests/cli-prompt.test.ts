// create-founder's terminal questions: the question text must be visible, hidden answers must not echo.

import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { ask } from '../apps/api/src/cli/prompt';

function streams() {
  const input = new PassThrough();
  const output = new PassThrough();
  let printed = '';
  output.on('data', (d) => (printed += d.toString()));
  return { input, output, printed: () => printed };
}

describe('create-founder prompts', () => {
  it('prints the password question and hides what is typed', async () => {
    const s = streams();
    const p = ask('Password (at least 12 characters, typing is hidden): ', true, s);
    s.input.write('very-secret-pass\r');
    expect(await p).toBe('very-secret-pass');
    expect(s.printed()).toContain('Password (at least 12 characters, typing is hidden): ');
    expect(s.printed()).not.toContain('very-secret-pass');
    expect(s.printed()).not.toContain('very');
  });

  it('prints "Type the password again: " and hides it too', async () => {
    const s = streams();
    const p = ask('Type the password again: ', true, s);
    s.input.write('abc123xyz\n');
    expect(await p).toBe('abc123xyz');
    expect(s.printed()).toContain('Type the password again: ');
    expect(s.printed()).not.toContain('abc123xyz');
  });

  it('normal questions show the question and the typed answer', async () => {
    const s = streams();
    const p = ask('Founder email: ', false, s);
    s.input.write('founder@example.test\n');
    expect(await p).toBe('founder@example.test');
    expect(s.printed()).toContain('Founder email: ');
    expect(s.printed()).toContain('founder@example.test');
  });
});
