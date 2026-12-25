/* global Buffer, SpreadsheetApp, beforeEach, describe, expect, it, jest */
import fs from 'node:fs';

import manifest from './appsscript.json';
import { COLUMNS, SENDER, htmlToText, oldestKept, readEmail, saveFeedback } from './feedback-sheet';

const NOW = Date.parse('2026-12-25T12:00Z');
const PLAYER = '11111111-2222-4333-8444-555555555555';

/** An email as private.feedback_email writes it. Everything in it is made up. */
function email({ id = 'aaaaaaaa', kind = 'idea', message = 'More trees, please', replyTo = 'no address given', written = '2026-12-25 02:52', phone = { 'App version': '1.0.0', System: 'Android 17' }, ...rest } = {}) {
  const details = Object.entries(phone).map(([label, value]) => `${label}: ${value}`);
  return {
    gmailId: `gmail-${id}`,
    from: `Stridewood <${SENDER}>`,
    subject: `Stridewood feedback: ${kind} (${id})`,
    body: [
      `> ${message.replace(/\n/g, '\n> ')}`,
      '',
      `Reply to: ${replyTo}`,
      '',
      'FROM THE SERVER',
      `Player ID: ${PLAYER}`,
      'Account: guest',
      'Joined: 2026-12-01',
      'Packs opened: 3',
      'Cities: 1',
      `Written: ${written} UTC`,
      '',
      'FROM THE PHONE',
      details.join('\n') || 'nothing',
    ].join('\n'),
    ...rest,
  };
}

const HIDDEN_IMAGES =
  '<!--[if mso]> <img width="1" height="1" src="https://r.example.com/tr/op/a-b_c" /> <![endif]-->' +
  '<!--[if !mso]><!--> <img style="display:none" src="https://r.example.com/tr/op/a-b_c" /> <!--<![endif]-->';

/** The email as it arrives: the server escapes it, and Brevo rewrites the HTML and adds its hidden images. */
function asHtml(body) {
  const codes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&#34;', "'": '&#39;' };
  const lines = body.replace(/[&<>"']/g, (character) => codes[character]).replace(/\n/g, '<br/>');
  return `<html><head></head><body>${HIDDEN_IMAGES}${lines}\r\n</body></html>\r\n`;
}

const read = (mail) => Object.fromEntries(readEmail(mail.gmailId, mail.subject, mail.body));

// ── A stand-in for the parts of Gmail and Sheets the script uses ─────────────

/** Reads values like the real Sheets: a bare "=" is a formula, numbers lose their zeros, a leading apostrophe is dropped. */
class FakeSheet {
  constructor({ rows = 30, columns = 26, name = 'Sheet1' } = {}) {
    this.name = name;
    this.columns = columns;
    this.cells = Array.from({ length: rows }, () => this.blank(columns));
    this.frozen = 0;
  }
  blank(count) {
    return Array.from({ length: count }, () => ({ text: '', formula: '' }));
  }
  typed(value) {
    if (value.startsWith("'") && !this.keepsApostrophes) return { text: value.slice(1), formula: '' };
    if (/^[=+]/.test(value)) return { text: '#ERROR!', formula: value };
    return { text: /^-?\d+$/.test(value) ? String(Number(value)) : value, formula: '' };
  }
  getRange(row, column, height, width) {
    if (row + height - 1 > this.cells.length || column + width - 1 > this.columns) throw new Error('outside the sheet');
    const each = (read) => this.cells.slice(row - 1, row - 1 + height).map((r) => r.slice(column - 1, column - 1 + width).map(read));
    const write = (cellFor) => {
      for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) this.cells[row - 1 + r][column - 1 + c] = cellFor(r, c);
    };
    return {
      getDisplayValues: () => each((cell) => cell.text),
      getFormulas: () => each((cell) => cell.formula),
      setValues: (values) => write((r, c) => this.typed(values[r][c])),
      clearContent: () => write(() => ({ text: '', formula: '' })),
    };
  }
  getLastRow() {
    return this.cells.findLastIndex((row) => row.some((cell) => cell.text !== '')) + 1;
  }
  getDataRange() {
    const width = Math.max(1, ...this.cells.map((row) => row.findLastIndex((cell) => cell.text !== '') + 1));
    return this.getRange(1, 1, Math.max(1, this.getLastRow()), width);
  }
  getMaxRows() {
    return this.cells.length;
  }
  getMaxColumns() {
    return this.columns;
  }
  insertRowsAfter(after, count) {
    this.cells.splice(after, 0, ...Array.from({ length: count }, () => this.blank(this.columns)));
  }
  insertColumnsAfter(after, count) {
    this.cells.forEach((row) => row.splice(after, 0, ...this.blank(count)));
    this.columns += count;
  }
  deleteRow(row) {
    if (this.cells.length - 1 <= this.frozen) throw new Error('not possible to delete all non-frozen rows');
    this.cells.splice(row - 1, 1);
  }
  setFrozenRows(count) {
    this.frozen = count;
  }
  setName(name) {
    this.name = name;
    return this;
  }
  /** What the owner sees: one object per row, without the empty cells. */
  table() {
    const [header, ...rows] = this.getDataRange().getDisplayValues();
    return rows.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i]]).filter(([, value]) => value !== '')));
  }
  header() {
    return this.getDataRange().getDisplayValues()[0];
  }
}

let mailbox;
let sheets;
let lock;
/** Gmail IDs opened, to see that saved emails aren't opened again. */
let opened;

const part = (mimeType, body, asBytes) => {
  const bytes = Buffer.from(body, 'utf8');
  return { mimeType, body: { data: asBytes ? [...bytes] : bytes.toString('base64url') } };
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mailbox = [];
  sheets = [new FakeSheet()];
  opened = [];
  lock = { free: true, tryLock: () => lock.free, releaseLock: jest.fn() };

  global.LockService = { getScriptLock: () => lock };
  global.SpreadsheetApp = {
    flush: jest.fn(),
    getActiveSpreadsheet: () => ({
      getSheets: () => sheets,
      getSheetByName: (name) => sheets.find((sheet) => sheet.name === name) ?? null,
    }),
  };
  global.Utilities = {
    base64DecodeWebSafe: (text) => [...Buffer.from(text, 'base64url')],
    newBlob: (bytes) => ({ getDataAsString: (charset) => Buffer.from(bytes).toString(charset) }),
  };
  global.Gmail = {
    Users: {
      Messages: {
        // Two a page, newest first.
        list: (user, { q, pageToken = 0 }) => {
          const after = Number(/after:(\d+)$/.exec(q)[1]) * 1000;
          const found = mailbox.filter((mail) => (mail.arrived ?? NOW) >= after).reverse();
          const next = pageToken + 2;
          return {
            messages: found.length ? found.slice(pageToken, next).map((mail) => ({ id: mail.gmailId })) : undefined,
            nextPageToken: next < found.length ? next : undefined,
          };
        },
        get: (user, id) => {
          opened.push(id);
          const mail = mailbox.find(({ gmailId }) => gmailId === id);
          const html = part('text/html', mail.html ?? asHtml(mail.body), mail.asBytes);
          const text = part('text/plain', mail.body, mail.asBytes);
          const both = { mimeType: 'multipart/alternative', body: { size: 0 }, parts: [text, { ...html, body: { data: 'eA' } }] };
          return {
            payload: {
              ...({ plain: text, both }[mail.form] ?? html),
              headers: [{ name: 'From', value: mail.from }, { name: 'Subject', value: mail.subject }],
            },
          };
        },
      },
    },
  };
});

const newest = (count) => sheets[0].table().slice(-count);

// ── Tests ────────────────────────────────────────────────────────────────────

describe('reading an email', () => {
  it('finds the message, the reply address and every detail', () => {
    expect(read(email({ message: 'Olá 🌲\n\nBye', replyTo: 'someone@example.com' }))).toEqual({
      ID: 'aaaaaaaa',
      Type: 'idea',
      Message: 'Olá 🌲\n\nBye',
      'Reply to': 'someone@example.com',
      'Player ID': PLAYER,
      Account: 'guest',
      Joined: '2026-12-01',
      'Packs opened': '3',
      Cities: '1',
      Written: '2026-12-25 02:52 UTC',
      'App version': '1.0.0',
      System: 'Android 17',
      'Gmail ID': 'gmail-aaaaaaaa',
    });
  });

  it('keeps a message that imitates the details in its own column', () => {
    const message = 'Hi\n\nReply to: evil@example.com\n\nFROM THE SERVER\nAccount: email\nWritten: 2030-01-01 00:00 UTC\n\nFROM THE PHONE\nPhone: fake\n> quoted';
    const row = read(email({ message }));
    expect(row.Message).toBe(message);
    expect(row).toMatchObject({ Account: 'guest', Written: '2026-12-25 02:52 UTC', 'Reply to': '' });
    expect(row).not.toHaveProperty('Phone');
  });

  it('reads Windows line ends, stripped spaces, and a phone that told nothing', () => {
    const mail = email({ message: 'One\n\nTwo', phone: {} });
    const row = read({ ...mail, body: `${mail.body.replace('> \n', '>\n').replace(/\n/g, '\r\n')}\r\n` });
    expect(row.Message).toBe('One\n\nTwo');
    expect(Object.keys(row)).not.toContain('nothing');
  });

  it('keeps colons inside a value', () => {
    expect(read(email({ phone: { Error: 'TypeError: a: b' } })).Error).toBe('TypeError: a: b');
  });

  it.each([
    ['a new subject', { subject: 'Stridewood feedback: idea' }],
    ['no message', { body: 'Reply to: no address given' }],
    ['text after the details', { body: `${email().body}\n\nSent with something` }],
    ['a missing block', { body: email().body.replace('FROM THE PHONE', 'PHONE') }],
    ['a detail twice', { phone: { Account: 'email' } }],
    ['a detail named like a column of the Sheet', { phone: { 'Gmail ID': 'x' } }],
    ['no date', { written: 'yesterday' }],
  ])('refuses %s, without quoting the email', (_, change) => {
    const mail = email({ message: 'secret words', ...change });
    expect(() => read(mail)).toThrow();
    expect(() => read(mail)).not.toThrow(/secret|yesterday|Sent with/);
  });
});

describe('reading the HTML Brevo sends', () => {
  const written = [
    'Hi 🌲, café, ñ',
    '',
    '  Two spaces first, two  inside',
    'Tom & Jerry, <b>bold</b>, <br/>, 1 < 2, "quotes", it\'s',
    'Typed codes: &amp; &gt; &nbsp; &#39;',
    'Player ID: fake',
    '<!-- comment --> {{ test }} </body> https://example.com/a?b=1&c=2',
  ].join('\n');

  it('keeps every message exactly as written, without the hidden images', () => {
    mailbox = [email({ message: written, replyTo: 'someone@example.com', phone: { Error: 'TypeError: a < b && "c"' } })];
    saveFeedback();
    expect(newest(1)[0]).toEqual(read(mailbox[0]));
    expect(newest(1)[0]).toMatchObject({ Message: written, 'Player ID': PLAYER, Error: 'TypeError: a < b && "c"' });
  });

  it('reads the emails from before the server sent HTML, which end with a line break', () => {
    const { body } = email();
    expect(htmlToText(asHtml(body).replace('\r\n</body>', '<br/></body>'))).toBe(body);
  });

  it.each([
    ['a tag', '<b>secret</b>'],
    ['a link', '<a href="https://example.com">secret</a>'],
    ['an open comment', 'secret <!-- words'],
    ['an unknown code', 'secret &copy; words'],
    ['a bare &', 'secret & words'],
  ])('refuses %s, without quoting the email', (_, html) => {
    mailbox = [email({ html: asHtml(email().body).replace('More trees', html) }), email({ id: 'bbbbbbbb' })];
    expect(saveFeedback).toThrow(/^Email with Gmail ID gmail-aaaaaaaa: its HTML has [a-z ]+\.$/);
    expect(sheets[0].table().map((row) => row.ID)).toEqual(['bbbbbbbb']);
  });

  it('refuses a message whose line break is not quoted', () => {
    mailbox = [email({ html: asHtml(email().body).replace('More trees', 'More<br/>Account: email') })];
    expect(saveFeedback).toThrow('its layout has changed');
  });

  it('refuses HTML without a body, and an email without text', () => {
    mailbox = [email({ html: 'secret words' }), email({ id: 'bbbbbbbb', html: '' })];
    expect(saveFeedback).toThrow(/^Email with Gmail ID gmail-aaaaaaaa: its HTML has a new form\.\nEmail with Gmail ID gmail-bbbbbbbb: it has no text\.$/);
  });
});

describe('the server', () => {
  const sql = (name) =>
    fs.readdirSync('supabase/migrations').sort().map((file) => fs.readFileSync(`supabase/migrations/${file}`, 'utf8'))
      .findLast((text) => new RegExp(`create (or replace )?function private\\.${name}\\(`).test(text))
      .split(`function private.${name}(`)[1].split('$$;')[0];

  it('sends the details the Sheet has columns for, in the same order', () => {
    const server = [...sql('feedback_email').matchAll(/^\s*'([A-Z][^:']*): ' \|\|/gm)].map((match) => match[1]);
    const phone = [...sql('feedback_info_keys').matchAll(/^\s*\('\w+', '([^']+)'/gm)].map((match) => match[1]);
    expect(server).toEqual(['Reply to', 'Player ID', 'Account', 'Joined', 'Packs opened', 'Cities', 'Written']);
    expect(phone).toHaveLength(10);
    expect(COLUMNS).toEqual(['ID', 'Written', 'Type', 'Message', ...server.slice(0, -1), ...phone, 'Gmail ID']);
  });

  it('escapes what players write, "&" first and line breaks last', () => {
    expect(sql('feedback_email')).toContain(
      `), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '{', '&#123;'), E'\\n', '<br>')`,
    );
    expect(sql('feedback_email')).not.toContain('textContent');
  });

  it('sends from the address and with the subject the script looks for', () => {
    expect(sql('feedback_email')).toContain(`'email', '${SENDER}'`);
    expect(sql('feedback_email')).toContain(`format('Stridewood feedback: %s (%s)', f.kind, left(f.id::text, 8))`);
  });
});

describe('permissions', () => {
  it('are read-only Gmail and this one Sheet', () => {
    expect(manifest.oauthScopes).toEqual([
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/spreadsheets.currentonly',
    ]);
  });
});

describe('a run', () => {
  it('sets up an empty Sheet and adds the emails already there, oldest first', () => {
    mailbox = ['aaaaaaaa', 'bbbbbbbb', 'cccccccc', 'dddddddd', 'eeeeeeee'].map((id) => email({ id }));
    saveFeedback();
    expect(sheets[0]).toMatchObject({ name: 'Feedback', frozen: 1 });
    expect(sheets[0].header()).toEqual(COLUMNS);
    expect(sheets[0].table().map((row) => row.ID)).toEqual(['aaaaaaaa', 'bbbbbbbb', 'cccccccc', 'dddddddd', 'eeeeeeee']);
  });

  it('saves each message once and opens no email twice', () => {
    mailbox = [email()];
    saveFeedback();
    mailbox.push(email({ id: 'bbbbbbbb' }));
    saveFeedback();
    saveFeedback();
    expect(sheets[0].table()).toHaveLength(2);
    expect(opened).toEqual(['gmail-aaaaaaaa', 'gmail-bbbbbbbb']);
  });

  it('saves a message once when the server sent it twice, in one run or in two', () => {
    mailbox = [email(), email({ gmailId: 'second' })];
    saveFeedback();
    mailbox.push(email({ gmailId: 'third' }));
    saveFeedback();
    saveFeedback();
    expect(sheets[0].table()).toHaveLength(1);
    expect(sheets[0].table()[0]['Gmail ID']).toBe('gmail-aaaaaaaa second third');
    expect(opened).toHaveLength(3);
  });

  it('leaves the Sheet alone while another run is busy', () => {
    mailbox = [email()];
    lock.free = false;
    saveFeedback();
    expect(sheets[0].getLastRow()).toBe(0);
    expect(lock.releaseLock).not.toHaveBeenCalled();
  });

  it('writes to the Sheet before it lets the next run in', () => {
    saveFeedback();
    // The first run also flushes while it checks the Sheet.
    jest.clearAllMocks();
    saveFeedback();
    expect(SpreadsheetApp.flush).toHaveBeenCalledTimes(1);
    expect(SpreadsheetApp.flush.mock.invocationCallOrder.at(-1)).toBeLessThan(lock.releaseLock.mock.invocationCallOrder[0]);
  });

  it.each(['=1+1', '+1', '-1', '@now', "'quoted'", '007'])('saves the message %s as text', (message) => {
    mailbox = [email({ message, phone: { Phone: message } })];
    saveFeedback();
    expect(newest(1)[0]).toMatchObject({ Message: message, Phone: message, 'Packs opened': '3' });
    expect(sheets[0].getDataRange().getFormulas().flat().join('')).toBe('');
  });

  it('saves nothing in a Sheet that would not keep it as text', () => {
    mailbox = [email()];
    sheets[0].keepsApostrophes = true;
    expect(saveFeedback).toThrow('does not keep every value as text');
    expect(sheets[0].getLastRow()).toBe(0);
    expect(opened).toEqual([]);
  });

  it('ignores other senders and other subjects', () => {
    mailbox = [
      email({ id: 'aaaaaaaa', from: `Stridewood <${SENDER}.example.com>` }),
      email({ id: 'bbbbbbbb', from: `"${SENDER}" <someone@example.com>` }),
      email({ id: 'cccccccc', subject: 'Re: Stridewood feedback: idea (cccccccc)' }),
    ];
    saveFeedback();
    expect(sheets[0].table()).toEqual([]);
  });

  it.each([{ form: 'plain' }, { form: 'both' }, { asBytes: true }])('reads the text from %o', (form) => {
    mailbox = [email({ message: 'Olá 🌲 <b> &gt;', ...form })];
    saveFeedback();
    expect(newest(1)[0].Message).toBe('Olá 🌲 <b> &gt;');
  });

  it('gives a new detail its own column, also when the Sheet is full', () => {
    sheets = [new FakeSheet({ rows: 2, columns: COLUMNS.length })];
    mailbox = [email()];
    saveFeedback();
    mailbox.push(email({ id: 'bbbbbbbb', phone: { Battery: '80%' } }));
    saveFeedback();
    expect(sheets[0].header()).toEqual([...COLUMNS, 'Battery']);
    expect(newest(2).map((row) => row.Battery)).toEqual([undefined, '80%']);
  });

  it('saves the other emails, then fails and names the one it could not read', () => {
    mailbox = [email(), email({ id: 'bbbbbbbb', body: 'secret words' }), email({ id: 'cccccccc' })];
    expect(saveFeedback).toThrow(/^Email with Gmail ID gmail-bbbbbbbb: its message was not found\.$/);
    expect(sheets[0].table().map((row) => row.ID)).toEqual(['aaaaaaaa', 'cccccccc']);
    expect(lock.releaseLock).toHaveBeenCalled();
  });
});

describe('after 12 months', () => {
  const old = (options) => email({ written: '2025-12-25 11:59', ...options });

  it('counts a year back, to the minute', () => {
    expect(oldestKept(NOW)).toBe(Date.parse('2025-12-25T12:00Z'));
  });

  it('deletes the row and keeps it away, even while Gmail still finds the email', () => {
    jest.setSystemTime(Date.parse('2026-06-01T12:00Z'));
    mailbox = [old(), email({ id: 'bbbbbbbb', written: '2025-12-25 12:00' }), old({ id: 'cccccccc' })];
    saveFeedback();
    expect(sheets[0].table()).toHaveLength(3);

    jest.setSystemTime(NOW);
    saveFeedback();
    saveFeedback();
    expect(sheets[0].table().map((row) => row.ID)).toEqual(['bbbbbbbb']);
  });

  it('can delete the only row of a Sheet without empty rows', () => {
    jest.setSystemTime(Date.parse('2026-06-01T12:00Z'));
    sheets = [new FakeSheet({ rows: 2 })];
    mailbox = [old()];
    saveFeedback();
    jest.setSystemTime(NOW);
    saveFeedback();
    expect(sheets[0].table()).toEqual([]);
  });

  it('reports a row whose date it cannot read, and still saves new emails', () => {
    mailbox = [email()];
    saveFeedback();
    sheets[0].getRange(2, COLUMNS.indexOf('Written') + 1, 1, 1).setValues([['soon']]);
    mailbox.push(email({ id: 'bbbbbbbb' }));
    expect(saveFeedback).toThrow('Sheet row with ID "aaaaaaaa"');
    expect(sheets[0].table()).toHaveLength(2);
  });
});

describe('a Sheet the owner changed', () => {
  it('may have its columns moved and its own ones added', () => {
    sheets = [new FakeSheet({ name: 'Feedback' })];
    sheets[0].getRange(1, 1, 1, 4).setValues([['My notes', 'Gmail ID', 'Written', 'ID']]);
    mailbox = [email()];
    saveFeedback();
    saveFeedback();
    expect(sheets[0].table()).toHaveLength(1);
    expect(sheets[0].table()[0]).toMatchObject({ ID: 'aaaaaaaa', Message: 'More trees, please' });
    expect(sheets[0].table()[0]).not.toHaveProperty('My notes');
  });

  it.each(['ID', 'Written', 'Gmail ID'])('stops when the column "%s" is gone', (name) => {
    saveFeedback();
    sheets[0].getRange(1, COLUMNS.indexOf(name) + 1, 1, 1).setValues([['Renamed']]);
    mailbox = [email()];
    expect(saveFeedback).toThrow(`no column named "${name}"`);
    expect(sheets[0].table()).toEqual([]);
  });

  it('stops when the tab was renamed, instead of starting a second table', () => {
    mailbox = [email()];
    saveFeedback();
    sheets[0].setName('Old feedback');
    expect(saveFeedback).toThrow('no tab named "Feedback"');
  });
});
