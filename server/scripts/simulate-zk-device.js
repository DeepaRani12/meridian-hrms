#!/usr/bin/env node
function optionsFrom(argv) {
  const options = { duplicate: false, lateBatch: false, allowRemote: false, timeZone: 'Asia/Kolkata' };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--duplicate') options.duplicate = true;
    else if (argument === '--late-batch') options.lateBatch = true;
    else if (argument === '--allow-remote') options.allowRemote = true;
    else if (['--url', '--serial', '--user-id', '--time-zone'].includes(argument)) {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${argument}.`);
      index += 1;
      if (argument === '--url') options.url = value;
      if (argument === '--serial') options.serial = value;
      if (argument === '--user-id') options.userId = value;
      if (argument === '--time-zone') options.timeZone = value;
    } else throw new Error(`Unknown option: ${argument}`);
  }
  if (!options.url || !options.serial || !options.userId) throw new Error('Provide --url, --serial and --user-id.');
  return options;
}

function deviceDateTime(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function deviceClock(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.hour}:${values.minute}:${values.second}`;
}

function deviceTimestamp(date, timeZone) {
  return `${deviceDateTime(date, timeZone)} ${deviceClock(date, timeZone)}`;
}

async function main() {
  const options = optionsFrom(process.argv.slice(2));
  const baseUrl = new URL(options.url);
  if (!['http:', 'https:'].includes(baseUrl.protocol)) throw new Error('The receiver URL must use HTTP or HTTPS.');
  const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  if (!options.allowRemote && !localHosts.has(baseUrl.hostname)) {
    throw new Error('Refusing to send attendance data to a non-local URL without --allow-remote.');
  }
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(options.serial)) throw new Error('Serial number has invalid characters.');
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(options.userId)) throw new Error('Device user ID has invalid characters.');
  try { new Intl.DateTimeFormat('en', { timeZone: options.timeZone }); }
  catch { throw new Error('Enter a valid IANA time zone with --time-zone.'); }

  const now = new Date();
  const start = deviceTimestamp(new Date(now.getTime() - 60_000), options.timeZone);
  const end = deviceTimestamp(now, options.timeZone);
  const rows = [
    `${options.userId}\t${start}\t0\t15\t0\t0`,
    `${options.userId}\t${end}\t1\t2\t0\t0`,
  ];
  if (options.lateBatch) rows.reverse();
  if (options.duplicate) rows.push(rows[options.lateBatch ? 1 : 0]);

  const handshakeUrl = new URL('/iclock/cdata', baseUrl);
  handshakeUrl.searchParams.set('SN', options.serial);
  const handshake = await fetch(handshakeUrl);
  const handshakeBody = await handshake.text();
  if (!handshake.ok) throw new Error(`Handshake rejected with HTTP ${handshake.status}: ${handshakeBody}`);

  const attendanceUrl = new URL('/iclock/cdata', baseUrl);
  attendanceUrl.searchParams.set('SN', options.serial);
  attendanceUrl.searchParams.set('table', 'ATTLOG');
  const response = await fetch(attendanceUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: rows.join('\r\n'),
  });
  const responseBody = await response.text();
  if (!response.ok) throw new Error(`ATTLOG rejected with HTTP ${response.status}: ${responseBody}`);
  console.log(`Handshake: ${handshake.status} (${handshakeBody})`);
  console.log(`ATTLOG: ${response.status} (${responseBody}), rows=${rows.length}, duplicate=${options.duplicate}, reverse-order=${options.lateBatch}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Simulator failed.');
  process.exitCode = 1;
});
