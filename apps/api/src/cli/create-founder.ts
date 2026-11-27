// Creates THE founder account. Run once, on your own computer:
//
//   pnpm create-founder
//
// It asks for your email, name and password (password typing is hidden), then prints
// the authenticator-app setup link and 10 one-time recovery codes. These are shown ONCE.
// If a founder already exists it refuses to run again (no second founder, no signup).
//
// Non-interactive use (e.g. a scripted local setup) can set FOUNDER_EMAIL, FOUNDER_NAME
// and FOUNDER_PASSWORD in the environment instead. Never put these in a committed file.

import { createInterface } from 'node:readline';
import { loadConfig } from '@aibos/config';
import { createPool } from '@aibos/database';
import {
  FounderAlreadyExistsError,
  InvalidUserInputError,
  MIN_PASSWORD_LENGTH,
  confirmMfaEnrolment,
  createFounder,
  founderExists,
  verifyTotp,
} from '@aibos/auth';

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Print the question, then hide every typed character.
      const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
      process.stdout.write(question);
      out._writeToOutput = () => undefined;
    }
    rl.question(hidden ? '' : question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.DATABASE_URL, { connectionLimit: 2 });
  try {
    if (await founderExists(pool)) throw new FounderAlreadyExistsError();

    const interactive = process.stdin.isTTY === true;
    const email = process.env.FOUNDER_EMAIL || (interactive ? await ask('Founder email: ') : '');
    const displayName = process.env.FOUNDER_NAME || (interactive ? await ask('Your name (shown in AI-BOS): ') : '');
    let password = process.env.FOUNDER_PASSWORD || '';
    if (!password && interactive) {
      password = await ask(`Password (at least ${MIN_PASSWORD_LENGTH} characters, typing is hidden): `, true);
      const again = await ask('Type the password again: ', true);
      if (again !== password) throw new InvalidUserInputError('The two passwords do not match');
    }
    if (!email || !displayName || !password) {
      throw new InvalidUserInputError('Email, name and password are all required');
    }

    const founder = await createFounder(pool, config, { email, displayName, password });

    console.log('\nFounder account created.\n');
    console.log('STEP 1 - Add AI-BOS to your authenticator app (e.g. Google Authenticator, Microsoft Authenticator, 1Password).');
    console.log('  Choose "enter a setup key" and type this key:');
    console.log(`    ${founder.totpSecret.replace(/(.{4})/g, '$1 ').trim()}`);
    console.log('  Or open/scan this link with the app:');
    console.log(`    ${founder.otpauthUrl}\n`);
    console.log('STEP 2 - Save these one-time recovery codes OFFLINE (paper or password manager).');
    console.log('  Each works once, instead of an app code, if you lose your phone:');
    for (const c of founder.recoveryCodes) console.log(`    ${c}`);
    console.log('\nThis key and these codes are shown ONLY NOW. Clear your terminal afterwards.\n');

    if (interactive) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        const code = await ask('Type the 6-digit code your app shows now to confirm (or press Enter to skip): ');
        if (!code) break;
        if (verifyTotp(founder.totpSecret, code)) {
          await confirmMfaEnrolment(pool, founder.userId);
          console.log('Authenticator confirmed. You can now log in at the web app.');
          break;
        }
        console.log('That code did not match. Check the key and your phone clock, then try again.');
      }
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  if (err instanceof FounderAlreadyExistsError || err instanceof InvalidUserInputError) {
    console.error(`Not created: ${err.message}`);
  } else {
    console.error(`create-founder failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  process.exit(1);
});
