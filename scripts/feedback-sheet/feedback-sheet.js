/* global Gmail, LockService, SpreadsheetApp, Utilities */

/**
 * Saves every feedback email as a row in the Google Sheet this script is pasted into (#286).
 * This file is the original: change it here, then paste it into the Sheet again. Setup and the
 * owner's yearly jobs: AGENTS.md §5 "Feedback".
 *
 * The emails are written by private.feedback_email (supabase/migrations): change both together.
 *
 * Errors end up in Google's logs and failure emails, so they never quote an email.
 */

const SENDER = 'no-reply@bryllemutia.online';
const SUBJECT_START = 'Stridewood feedback';
const SUBJECT = /^Stridewood feedback: ([a-z]+) \(([0-9a-f]{8})\)$/;

const TAB = 'Feedback';
/** The columns of a new Sheet. Later ones are added at the end, when an email brings a new detail. */
const COLUMNS = [
  'ID', 'Written', 'Type', 'Message', 'Reply to',
  'Player ID', 'Account', 'Joined', 'Packs opened', 'Cities',
  'App version', 'App build', 'System', 'Phone', 'Screen', 'Font size', 'Sync', 'Step sensor', 'Notifications', 'Error',
  'Gmail ID',
];
/** Found by name, so columns can be moved. Without these, rows would be saved twice or never deleted. */
const NEEDED = ['ID', 'Written', 'Gmail ID'];

/** Opening an email takes a fraction of a second and Google stops a run after 6 minutes. The next run takes the rest. */
const EMAILS_PER_RUN = 500;

// ── Reading an email ─────────────────────────────────────────────────────────

/** Milliseconds for "2026-12-25 02:52 UTC", NaN for anything else. */
function writtenAt(text) {
  const parts = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC$/.exec(text);
  return parts ? Date.parse(`${parts[1]}T${parts[2]}Z`) : NaN;
}

/** The privacy page promises deletion within 12 months. Deciding what to add by the same date keeps deleted rows away. */
function oldestKept(now) {
  const date = new Date(now);
  date.setUTCFullYear(date.getUTCFullYear() - 1);
  return date.getTime();
}

/**
 * Column name → value. Only the lines starting with ">" are the player's message, so nothing in it
 * can be taken for a detail. Anything unexpected throws: a wrong row would go unnoticed.
 */
function readEmail(gmailId, subject, body) {
  const named = SUBJECT.exec(subject);
  if (!named) throw new Error('its subject has a new form');

  const lines = body.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  const quoted = lines.findIndex((line) => !line.startsWith('>'));
  if (quoted < 1) throw new Error('its message was not found');

  const facts = /^\nReply to: ([^\n]+)\n\nFROM THE SERVER\n([^]+?)\n\nFROM THE PHONE\n([^]+)$/.exec(
    lines.slice(quoted).join('\n'),
  );
  if (!facts) throw new Error('its layout has changed');
  const [, replyTo, server, phone] = facts;

  const row = new Map([
    ['ID', named[2]],
    ['Type', named[1]],
    ['Message', lines.slice(0, quoted).map((line) => line.replace(/^> ?/, '')).join('\n')],
    ['Reply to', replyTo === 'no address given' ? '' : replyTo],
    ['Gmail ID', gmailId],
  ]);
  const details = phone === 'nothing' ? server : `${server}\n${phone}`;
  for (const line of details.split('\n')) {
    const detail = /^([^:]+): ?([^]*)$/.exec(line);
    if (!detail) throw new Error('one of its details is not "name: value"');
    if (row.has(detail[1])) throw new Error('two of its details have the same name');
    row.set(detail[1], detail[2]);
  }
  if (Number.isNaN(writtenAt(row.get('Written')))) throw new Error('its date was not found');
  return row;
}

/**
 * The lines of an email sent as HTML, which is all Brevo sends. The server escapes what players
 * write, so real tags are Brevo's: hidden images that record opening the email, some in comments.
 * Unknown HTML throws, because it could hide or change part of a message.
 */
function htmlToText(html) {
  const body = /<body[^>]*>([^]*)<\/body>/.exec(html);
  if (!body) throw new Error('its HTML has a new form');
  const text = body[1].replace(/<!--[^]*?-->|<img [^<>]*>/g, '').replace(/<br ?\/?>/g, '\n').trim();
  if (/[<>]/.test(text)) throw new Error('its HTML has a new form');

  const named = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' };
  // All in one pass: a typed "&gt;" arrives as "&amp;gt;" and must not become ">".
  return text.replace(/&(?:#(\d{1,6});|[a-z]+;)?/gi, (code, number) => {
    if (number) return String.fromCodePoint(Number(number));
    if (!(code in named)) throw new Error('its HTML has an unknown character code');
    return named[code];
  });
}

function isFeedback(from, subject) {
  const address = /<([^<>]*)>\s*$/.exec(from);
  return (address ? address[1] : from).trim().toLowerCase() === SENDER && subject.startsWith(SUBJECT_START);
}

// ── Gmail ────────────────────────────────────────────────────────────────────

/** Gmail's IDs of the feedback emails since then, oldest first. Spam and trash are left out. */
function findEmails(since) {
  const ids = [];
  let pageToken;
  do {
    const page = Gmail.Users.Messages.list('me', {
      // In seconds, because Gmail reads a plain date in California's time zone.
      q: `from:${SENDER} subject:"${SUBJECT_START}" after:${Math.floor(since / 1000)}`,
      maxResults: 500,
      pageToken,
    });
    ids.push(...(page.messages || []).map((message) => message.id));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return ids.reverse();
}

/** The first part of an email with this type, which can be nested when it has both text and HTML. */
function findPart(part, mimeType) {
  if (part.mimeType === mimeType && part.body && part.body.data) {
    const { data } = part.body;
    // The Gmail API sends base64. Apps Script may already have turned it into bytes.
    const bytes = typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data;
    return Utilities.newBlob(bytes).getDataAsString('UTF-8');
  }
  for (const child of part.parts || []) {
    const text = findPart(child, mimeType);
    if (text !== null) return text;
  }
  return null;
}

/** The email as a row, or null when it isn't feedback: Gmail's search is looser than isFeedback. */
function openEmail(gmailId) {
  const { payload } = Gmail.Users.Messages.get('me', gmailId, { format: 'full' });
  const header = (name) => (payload.headers.find((h) => h.name.toLowerCase() === name) || { value: '' }).value;
  if (!isFeedback(header('from'), header('subject'))) return null;
  const text = findPart(payload, 'text/plain');
  if (text !== null) return readEmail(gmailId, header('subject'), text);
  const html = findPart(payload, 'text/html');
  if (html === null) throw new Error('it has no text');
  return readEmail(gmailId, header('subject'), htmlToText(html));
}

// ── The Sheet ────────────────────────────────────────────────────────────────

/**
 * Writes every value as text. Sheets reads a value as if it were typed, and an apostrophe in front
 * means "this is text": it isn't part of the value, and "=1+1" stays "=1+1".
 */
function writeText(sheet, row, column, rows) {
  const range = sheet.getRange(row, column, rows.length, rows[0].length);
  range.setValues(rows.map((values) => values.map((value) => (value === '' ? '' : `'${value}`))));
  return range;
}

/** Google's docs don't promise what writeText relies on, so a new Sheet proves it with harmless values first. */
function checkText(sheet) {
  const samples = [['=1+1', '+1+1', '-1+1', '@now', "'quoted'", '2026-12-25', '007', 'TRUE']];
  const range = writeText(sheet, 1, 1, samples);
  SpreadsheetApp.flush();
  const kept = JSON.stringify(range.getDisplayValues()) === JSON.stringify(samples);
  const formulas = range.getFormulas()[0].some((formula) => formula !== '');
  range.clearContent();
  if (!kept || formulas) throw new Error('This Sheet does not keep every value as text. No feedback was saved.');
}

function openSheet() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = book.getSheetByName(TAB);
  if (sheet) return sheet;
  const sheets = book.getSheets();
  // Starting a second table would leave the rows in the first one without anything that deletes them.
  if (sheets.length > 1 || sheets[0].getLastRow() > 0) {
    throw new Error(`There is no tab named "${TAB}". Give the tab with the feedback that name again.`);
  }
  return sheets[0].setName(TAB);
}

function readTable(sheet) {
  const [header, ...rows] = sheet.getDataRange().getDisplayValues();
  const missing = NEEDED.filter((name) => !header.includes(name));
  if (missing.length > 0) throw new Error(`Row 1 has no column named "${missing.join('" or "')}". Name it that again.`);
  return { header, rows };
}

/** Deletes the rows written before then. Returns the problems it found. */
function deleteOldRows(sheet, since) {
  const { header, rows } = readTable(sheet);
  const problems = [];
  // Sheets refuses to delete the last row under a frozen header.
  if (sheet.getMaxRows() === rows.length + 1) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].every((value) => value === '')) continue;
    const written = writtenAt(rows[i][header.indexOf('Written')]);
    if (Number.isNaN(written)) {
      problems.push(`Sheet row with ID "${rows[i][header.indexOf('ID')]}": its date can't be read, so it is never deleted.`);
    } else if (written < since) {
      sheet.deleteRow(i + 2);
    }
  }
  return problems;
}

/** Adds the emails that aren't in the Sheet yet. Returns the problems it found. */
function addNewRows(sheet, since) {
  const { header, rows } = readTable(sheet);
  const problems = [];
  const idColumn = header.indexOf('ID');
  const gmailColumn = header.indexOf('Gmail ID');
  const opened = new Set(rows.flatMap((row) => row[gmailColumn].split(' ')));
  const added = new Map();

  for (const gmailId of findEmails(since).filter((id) => !opened.has(id)).slice(0, EMAILS_PER_RUN)) {
    try {
      const row = openEmail(gmailId);
      if (!row || writtenAt(row.get('Written')) < since) continue;
      const id = row.get('ID');
      const savedAt = rows.findIndex((saved) => saved[idColumn] === id);
      // Sent twice: the row remembers both emails, so the second isn't opened again on every run.
      if (savedAt >= 0) {
        rows[savedAt][gmailColumn] += ` ${gmailId}`;
        writeText(sheet, savedAt + 2, gmailColumn + 1, [[rows[savedAt][gmailColumn].trim()]]);
      } else if (added.has(id)) {
        added.get(id).set('Gmail ID', `${added.get(id).get('Gmail ID')} ${gmailId}`);
      } else {
        added.set(id, row);
      }
    } catch (error) {
      problems.push(`Email with Gmail ID ${gmailId}: ${error.message}.`);
    }
  }
  if (added.size === 0) return problems;

  const newRows = [...added.values()];
  const newColumns = [...new Set(newRows.flatMap((row) => [...row.keys()]))].filter((name) => !header.includes(name));
  const columns = [...header, ...newColumns];
  const lastRow = rows.length + 1;
  const missingColumns = columns.length - sheet.getMaxColumns();
  if (missingColumns > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), missingColumns);
  const missingRows = lastRow + newRows.length - sheet.getMaxRows();
  if (missingRows > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missingRows);

  if (newColumns.length > 0) writeText(sheet, 1, header.length + 1, [newColumns]);
  writeText(sheet, lastRow + 1, 1, newRows.map((row) => columns.map((name) => row.get(name) || '')));
  return problems;
}

/** Run by the timer. Fails after saving what it could, because Google only emails the owner about failed runs. */
function saveFeedback() {
  const lock = LockService.getScriptLock();
  // Another run is still busy; the next one picks up what it leaves.
  if (!lock.tryLock(1000)) return;
  let problems;
  try {
    const since = oldestKept(Date.now());
    const sheet = openSheet();
    if (sheet.getLastRow() === 0) {
      checkText(sheet);
      writeText(sheet, 1, 1, [COLUMNS]);
      sheet.setFrozenRows(1);
    }
    problems = [...deleteOldRows(sheet, since), ...addNewRows(sheet, since)];
  } finally {
    // Before the lock goes: the next run must see these rows.
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
}

// Apps Script has no modules; the unit tests do.
if (typeof module !== 'undefined') module.exports = { COLUMNS, SENDER, htmlToText, oldestKept, readEmail, saveFeedback };
