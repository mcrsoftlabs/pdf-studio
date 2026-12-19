import { rewrite } from '../qpdf.js';
import { field } from '../fields.js';
import { requireThat } from '../core.js';
export const fields = [
  field('password', 'New password', 'password', '', { required: true }),
  field('confirm', 'Confirm password', 'password', '', { required: true }),
];
export const note =
  'AES-256 encryption with a random owner password. Keep your password safe. PDF Studio cannot recover it.';
export async function run(job) {
  const { password, confirm } = job.options;
  requireThat(password && password === confirm, 'Enter matching passwords.');
  requireThat(
    new TextEncoder().encode(password).length <= 127,
    'Use a password of 127 UTF-8 bytes or fewer.'
  );
  requireThat(
    !password.startsWith('@') && !password.startsWith('--'),
    'Choose a password that does not start with @ or --.'
  );
  return rewrite(job, 'protect', 'protected');
}
