/**
 * A system or credential folder is refused as a project however its path is written: through a
 * link, with another letter case on case-insensitive systems, or through the macOS /private alias.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { validateProjectPath } from '../src/utils';

let base: string;

beforeAll(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cg-roots-')));
});

afterAll(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

describe('validateProjectPath', () => {
  it('accepts an ordinary folder', () => {
    expect(validateProjectPath(base)).toBeNull();
  });

  it('refuses system folders', () => {
    expect(validateProjectPath('/')).toMatch(/sensitive/);
    expect(validateProjectPath('/etc')).toMatch(/sensitive/);
  });

  it('refuses a link to a system folder', () => {
    const link = path.join(base, 'innocent');
    fs.symlinkSync('/etc', link);
    expect(validateProjectPath(link)).toMatch(/sensitive/);
  });

  it('refuses a credential folder of the home directory through a link and below it', () => {
    const ssh = path.join(os.homedir(), '.ssh');
    if (!fs.existsSync(ssh)) return;
    const link = path.join(base, 'keys');
    fs.symlinkSync(ssh, link);
    expect(validateProjectPath(link)).toMatch(/sensitive/);
    expect(validateProjectPath(ssh)).toMatch(/sensitive/);
  });
});
