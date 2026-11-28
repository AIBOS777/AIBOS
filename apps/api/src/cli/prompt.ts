// Terminal questions for the command-line tools (create-founder).
//
// Hidden answers (passwords): the question is printed normally, THEN the output is muted so the
// typed characters are not echoed. Earlier versions printed the question themselves and muted
// readline completely; readline's own line refresh (move to column 0 + clear) then erased the
// question, so in a real terminal (e.g. GitHub Codespaces) the cursor sat on a blank line.

import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

export interface PromptStreams {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
}

const defaultStreams = (): PromptStreams => ({ input: process.stdin, output: process.stdout });

export function ask(question: string, hidden = false, streams: PromptStreams = defaultStreams()): Promise<string> {
  return new Promise((resolve) => {
    let muted = false;
    // Everything readline writes goes through here; after the question is shown, keystroke echo is dropped.
    const gate = new Writable({
      write(chunk, encoding, callback) {
        if (!muted) streams.output.write(chunk, encoding as BufferEncoding);
        callback();
      },
    });
    const columns = (streams.output as NodeJS.WriteStream).columns;
    if (columns) (gate as unknown as { columns: number }).columns = columns;

    const rl = createInterface({ input: streams.input, output: gate, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) streams.output.write('\n'); // the Enter key was not echoed
      resolve(answer.trim());
    });
    // rl.question() has written the question synchronously; from now on hide what is typed.
    if (hidden) muted = true;
  });
}
