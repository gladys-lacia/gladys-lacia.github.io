/* Book-a-call mockup logic.
   Availability is defined in UTC+0 and converted to the visitor's timezone.
   MOCK: the timezone comes from the browser. In the full build, the Cloudflare Worker returns the
   visitor's timezone (from IP) and the current UTC time, and D1 + Google Calendar supply booked slots. */
(function () {
  'use strict';

  var SLOT_MIN = 60;
  var BUFFER_MIN = 30;
  var MAX_PER_DAY = 4;
  var MIN_NOTICE_H = 24;
  var MAX_AHEAD_DAYS = 3;

  /* Weekly availability in UTC+0 (the Worker's clock). Each block runs through midnight, so one
     unbroken chain of slots (60 minutes + 30-minute buffer) is laid out from the block's first minute:
     Mon 13:00 to Tue 02:00, Tue 13:00 to Wed 02:00, Wed 13:00 to Thu 02:00,
     Thu 13:00 to Fri 02:00, Fri 13:00 to Sat 02:00. */
  var BLOCK_START_H = 13;
  var BLOCK_LENGTH_H = 13;
  var BLOCK_DAYS = [1, 2, 3, 4, 5]; /* UTC weekdays on which a block starts */

  var ZONES = [
    { m: -600, u: 'UTC-10', n: 'Hawaii Time' },
    { m: -540, u: 'UTC-9', n: 'Alaska Time' },
    { m: -480, u: 'UTC-8', n: 'Pacific Time' },
    { m: -420, u: 'UTC-7', n: 'Mountain Time' },
    { m: -360, u: 'UTC-6', n: 'Central Time' },
    { m: -300, u: 'UTC-5', n: 'Eastern Time' },
    { m: 0, u: 'UTC+0', n: 'Greenwich Mean Time' },
    { m: 480, u: 'UTC+8', n: 'Australian Western Time' },
    { m: 525, u: 'UTC+8:45', n: 'Australian Central Western Time' },
    { m: 570, u: 'UTC+9:30', n: 'Australian Central Time' },
    { m: 600, u: 'UTC+10', n: 'Australian Eastern Time' },
    { m: 630, u: 'UTC+10:30', n: 'Australian Central Daylight Time' },
    { m: 660, u: 'UTC+11', n: 'Australian Eastern Daylight Time' }
  ];

  /* MOCK: match the browser's current offset to the list, else fall back to UTC+0.
     In the full build the Worker picks the zone from the visitor's IP. */
  var browserMin = -new Date().getTimezoneOffset();
  var zone = ZONES.filter(function (z) { return z.m === browserMin; })[0] || ZONES[6];
  var nowUtc = Date.now(); /* MOCK: the Worker's UTC time in the full build */
  var bookedStarts = {};   /* MOCK: slot start times (UTC ms) already booked */
  var slots = [];
  var chosenDay = null;
  var chosenSlot = null;
  var API = 'https://book-a-call-html.2022gladyslacia.workers.dev';
  var serverStarts = []; /* slot start times (UTC ms) booked, from the Worker (D1) */

  var $ = function (id) { return document.getElementById(id); };

  /* Fixed-offset formatting: shift the instant by the zone's offset, then read it as UTC. */
  function fmt(ms, opts) {
    return new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: 'UTC' }, opts)).format(new Date(ms + zone.m * 60000));
  }
  function dayKey(ms) { return fmt(ms, { year: 'numeric', month: '2-digit', day: '2-digit' }); }
  function offsetLabel() { return zone.u; }

  function buildSlots() {
    var list = [];
    var today = new Date(nowUtc); today.setUTCHours(0, 0, 0, 0);
    for (var d = -1; d <= MAX_AHEAD_DAYS + 1; d++) {
      var base = today.getTime() + d * 86400000;
      if (BLOCK_DAYS.indexOf(new Date(base).getUTCDay()) === -1) continue;
      var t = base + BLOCK_START_H * 3600000;
      var end = t + BLOCK_LENGTH_H * 3600000;
      while (t + SLOT_MIN * 60000 <= end) {
        if (t >= nowUtc + MIN_NOTICE_H * 3600000 && t <= nowUtc + MAX_AHEAD_DAYS * 86400000) list.push(t);
        t += (SLOT_MIN + BUFFER_MIN) * 60000;
      }
    }
    return list;
  }

  function mockBookings() {
    /* Slots already booked, from the Worker (D1). */
    bookedStarts = {};
    serverStarts.forEach(function (ms) { bookedStarts[ms] = true; });
  }

  function groupByDay() {
    var map = {}, order = [];
    slots.forEach(function (ms) {
      var k = dayKey(ms);
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(ms);
    });
    return order.map(function (k) { return { key: k, slots: map[k] }; })
      .filter(function (g) { return g.slots.length; });
  }

  function chip(label, sub, selected, disabled, onClick) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', selected ? 'true' : 'false');
    b.textContent = label;
    if (sub) { var s = document.createElement('small'); s.textContent = sub; b.appendChild(s); }
    if (disabled) { b.disabled = true; } else { b.addEventListener('click', onClick); }
    return b;
  }

  function renderDays() {
    var groups = groupByDay(), box = $('days');
    box.innerHTML = '';
    $('empty').hidden = groups.length > 0;
    /* Default: the earliest (soonest) date that still has an open slot */
    if (!chosenDay) {
      var open = groups.filter(function (g) {
        return g.slots.filter(function (ms) { return bookedStarts[ms]; }).length < MAX_PER_DAY;
      });
      if (open.length) chosenDay = open[0].key;
    }
    groups.forEach(function (g) {
      var taken = g.slots.filter(function (ms) { return bookedStarts[ms]; }).length;
      var full = taken >= MAX_PER_DAY;
      var ms = g.slots[0];
      var label = fmt(ms, { weekday: 'short', month: 'short', day: 'numeric' });
      var sub = full ? 'Fully booked' : (g.slots.length - taken) + ' open';
      box.appendChild(chip(label, sub, chosenDay === g.key, full, function () {
        chosenDay = g.key; chosenSlot = null;
        $('details').hidden = true;
        renderDays(); renderTimes();
      }));
    });
    renderTimes();
  }

  function renderTimes() {
    var box = $('times'); box.innerHTML = '';
    if (!chosenDay) { $('times-title').textContent = 'Time'; return; }
    var g = groupByDay().filter(function (x) { return x.key === chosenDay; })[0];
    if (!g) return;
    $('times-title').textContent = 'Time on ' + fmt(g.slots[0], { weekday: 'long', month: 'long', day: 'numeric' });
    g.slots.forEach(function (ms) {
      var label = fmt(ms, { hour: '2-digit', minute: '2-digit' }) + ' – ' + fmt(ms + SLOT_MIN * 60000, { hour: '2-digit', minute: '2-digit' });
      box.appendChild(chip(label, bookedStarts[ms] ? 'Taken' : '', chosenSlot === ms, !!bookedStarts[ms], function () {
        chosenSlot = ms;
        renderTimes();
        $('chosen').textContent = fmt(ms, { weekday: 'long', month: 'long', day: 'numeric' }) + ', ' + label + ' (' + offsetLabel() + ')';
        $('details').hidden = false;
        $('confirmation').hidden = true;
        $('first-name').focus();
      }));
    });
  }

  function setZone(z) {
    zone = z;
    $('tz-name').textContent = zone.n;
    $('tz-offset').textContent = zone.u;
    chosenDay = null; chosenSlot = null;
    $('details').hidden = true;
    slots = buildSlots(); mockBookings(); renderDays();
  }

  /* Timezone dropdown (demo only). A custom listbox, because a native select cannot wrap long text. */
  var ddButton = $('tz-button'), ddList = $('tz-list'), detected = zone, optEls = [];
  function optText(z) { return z.u + ' (' + z.n + ')' + (z === detected ? ' - detected' : ''); }
  ZONES.forEach(function (z, i) {
    var li = document.createElement('li');
    li.setAttribute('role', 'option'); li.tabIndex = -1; li.textContent = optText(z);
    li.setAttribute('aria-selected', z === zone ? 'true' : 'false');
    li.addEventListener('click', function () { pick(i); });
    ddList.appendChild(li); optEls.push(li);
  });
  ddButton.textContent = optText(zone);

  function openList(open) {
    ddList.hidden = !open;
    ddButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { optEls[ZONES.indexOf(zone)].focus(); }
  }
  function pick(i) {
    optEls.forEach(function (el, n) { el.setAttribute('aria-selected', n === i ? 'true' : 'false'); });
    ddButton.textContent = optText(ZONES[i]);
    openList(false); ddButton.focus();
    setZone(ZONES[i]);
  }
  ddButton.addEventListener('click', function () { openList(ddList.hidden); });
  ddList.addEventListener('keydown', function (e) {
    var i = optEls.indexOf(document.activeElement), n = optEls.length;
    if (e.key === 'ArrowDown') { e.preventDefault(); optEls[(i + 1) % n].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); optEls[(i - 1 + n) % n].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); optEls[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); optEls[n - 1].focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i > -1) pick(i); }
    else if (e.key === 'Escape') { openList(false); ddButton.focus(); }
    else if (e.key === 'Tab') { openList(false); }
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.dd')) openList(false);
  });

  /* WhatsApp country code: picked from the detected timezone (UTC-10 to UTC-5: +1, UTC+0: +44, UTC+8 and above: +61).
     MOCK: the detected timezone comes from the browser. The number must be exactly 10 digits for +1 and +44, and 9 for +61. */
  var DIGITS = { '+1': 10, '+44': 10, '+61': 9 };
  var cc = $('country-code'), wa = $('whatsapp');
  function applyCode() {
    var n = DIGITS[cc.value];
    wa.maxLength = n; wa.pattern = '\\d{' + n + '}'; wa.placeholder = n + ' digits';
    wa.value = wa.value.replace(/\D/g, '').slice(0, n);
    wa.setAttribute('aria-invalid', 'false');
    $('whatsapp-error').textContent = 'Enter exactly ' + n + ' digits.'; $('whatsapp-error').hidden = true;
  }
  cc.value = detected.m < 0 ? '+1' : detected.m === 0 ? '+44' : '+61';
  cc.addEventListener('change', applyCode);
  wa.addEventListener('input', function () { wa.value = wa.value.replace(/\D/g, '').slice(0, DIGITS[cc.value]); });
  applyCode();

  /* Form */
  $('booking-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target, ok = true;
    ['first-name', 'last-name', 'email', 'whatsapp'].forEach(function (id) {
      var el = $(id), valid = el.value.trim() !== '' && el.checkValidity();
      el.setAttribute('aria-invalid', valid ? 'false' : 'true');
      if (!valid && ok) { el.focus(); }
      ok = ok && valid;
    });
    $('whatsapp-error').hidden = $('whatsapp').getAttribute('aria-invalid') !== 'true';
    var goals = form.querySelectorAll('input[name="goal"]:checked');
    $('goal-error').hidden = goals.length > 0;
    if (!goals.length && ok) { form.querySelector('input[name="goal"]').focus(); }
    if (!ok || !goals.length) return;

    var btn = form.querySelector('button[type="submit"]'), btnLabel = btn.textContent, bookErr = $('book-error');
    var startMs = chosenSlot;
    btn.disabled = true; btn.textContent = 'Booking...'; bookErr.hidden = true;
    fetch(API + '/api/book', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstName: $('first-name').value.trim(),
        lastName: $('last-name').value.trim(),
        email: $('email').value.trim(),
        countryCode: $('country-code').value,
        whatsapp: $('whatsapp').value,
        goals: Array.prototype.map.call(goals, function (g) { return g.value; }),
        startMs: startMs,
        endMs: startMs + SLOT_MIN * 60000,
        chosen: $('chosen').textContent
      })
    }).then(function (r) {
      return r.json().then(function (d) { return { ok: r.ok, d: d }; });
    }).then(function (res) {
      if (!res.ok || !res.d.ok) { throw new Error(res.d.error || 'Booking failed.'); }
      serverStarts.push(startMs); mockBookings();
      $('confirm-text').textContent = 'Thank you, ' + $('first-name').value.trim() + '. Your call is set for ' +
        $('chosen').textContent + '. A calendar invitation and an email confirmation with the Google Meet link will be sent to ' +
        $('email').value.trim() + '.';
      $('details').hidden = true;
      $('confirmation').hidden = false;
      $('confirmation').scrollIntoView({ block: 'center' });
    }).catch(function (err) {
      bookErr.textContent = err.message; bookErr.hidden = false;
      loadBooked();
    }).then(function () { btn.disabled = false; btn.textContent = btnLabel; });
  });

  setZone(detected);
  function loadBooked() {
    fetch(API + '/api/booked').then(function (r) { return r.json(); }).then(function (d) {
      serverStarts = d.starts || []; mockBookings(); renderDays();
    }).catch(function () {});
  }
  loadBooked();
  setInterval(loadBooked, 120000); /* pick up calendar changes while the page stays open */
})();

/* Private shift schedule (book-a-call.html#shift).
   MOCK: the login and the clients live in the browser. In the full build, the Cloudflare Worker checks the
   username and password against D1 and reads and writes clients there. Mock login: user-admin / adminpass. */
(function () {
  'use strict';

  var API = 'https://book-a-call-html.2022gladyslacia.workers.dev', token = '';
  var DAY = 86400000, HOUR_PX = 48, MAX_HOURS = 12;
  var MIN_DATE = Date.UTC(2022, 0, 1), MAX_DATE = Date.UTC(2052, 0, 1);
  var TITLE = document.title;

  var ZONES = [
    { m: -600, u: 'UTC-10', n: 'Hawaii Time' },
    { m: -540, u: 'UTC-9', n: 'Alaska Time' },
    { m: -480, u: 'UTC-8', n: 'Pacific Time' },
    { m: -420, u: 'UTC-7', n: 'Mountain Time' },
    { m: -360, u: 'UTC-6', n: 'Central Time' },
    { m: -300, u: 'UTC-5', n: 'Eastern Time' },
    { m: 0, u: 'UTC+0', n: 'Greenwich Mean Time' },
    { m: 480, u: 'UTC+8', n: 'Australian Western Time' },
    { m: 525, u: 'UTC+8:45', n: 'Australian Central Western Time' },
    { m: 570, u: 'UTC+9:30', n: 'Australian Central Time' },
    { m: 600, u: 'UTC+10', n: 'Australian Eastern Time' },
    { m: 630, u: 'UTC+10:30', n: 'Australian Central Daylight Time' },
    { m: 660, u: 'UTC+11', n: 'Australian Eastern Daylight Time' }
  ];

  /* The 17 shift intervals in UTC+0, as [start, end] in minutes after midnight. */
  var SHIFTS = [
    [960, 1200], [1020, 1260], [1080, 1320], [1140, 1380], [1200, 0], [1260, 60], [1320, 120], [1320, 360],
    [1350, 390], [1380, 180], [1380, 420], [1410, 450], [15, 495], [60, 540], [780, 1020], [840, 1080], [900, 1140]
  ];

  /* Clients, events and sleep are saved in the Cloudflare D1 database; see loadData() below. */
  var RATES = ['Hourly', 'Daily - 4 hours', 'Weekly - 16 hours', 'Every 15 days - 80 hours full time', 'Monthly - 173.33 hours full time'];
  var clients = [];
  var seq = 0, editing = null, popShift = -1, popRate = -1, moving = null;

  var browserMin = -new Date().getTimezoneOffset();
  var detected = ZONES.filter(function (z) { return z.m === browserMin; })[0] || ZONES[6];
  var zone = detected;     /* the calendar's preview timezone */
  var popZone = detected;  /* the client form's own timezone */
  var loggedIn = false;
  var pre = ''; /* element id prefix of the calendar being drawn: '' for the private page, 'pub-' for the public view */
  var weekStart = mondayOf(Date.now()); /* the Worker's date, UTC+0 */

  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Saved data (D1, through the Worker) and the login session (localStorage) ---------- */
  var SESSION_KEY = 'bac-shift-session-v1';
  var dataVersion = 0, dataReady = false, lastSaved = '', saveTimer = null, pushing = false;
  var CAL_DAYS = 60, syncSig = '', syncing = false, syncQueued = false;
  function serialize() {
    return JSON.stringify({ clients: clients, seq: seq, items: items, itemSeq: itemSeq },
      function (k, v) { return k === '_m' ? undefined : v; }); /* _m is a cache that is rebuilt */
  }
  function resetData() {
    clearTimeout(saveTimer); clients = []; items = []; seq = 0; itemSeq = 0;
    dataVersion = 0; dataReady = false; lastSaved = ''; syncSig = '';
  }
  function sessionExpired() {
    loggedIn = false; token = ''; storeSession(null); resetData();
    closePop(); closeAsk(); closeBubbles(); moving = null;
    $('shift-dash').hidden = true; $('shift-login').hidden = false;
  }
  function applyData(d) {
    clients = (d.clients || []).filter(function (c) {
      return c && typeof c.name === 'string' && SHIFTS[c.shift] && RATES[c.rate] && validDate(c.start);
    }).map(function (c) { c.moves = c.moves || {}; c.state = c.state || {}; return c; });
    items = (d.items || []).filter(function (it) { return it && isFinite(it.s) && isFinite(it.e) && (it.type === 'sleep' || it.type === 'event'); });
    seq = Number(d.seq) || 0; itemSeq = Number(d.itemSeq) || 0;
  }
  /* Nothing is saved until the data has been loaded, so an empty page can never overwrite the saved data. */
  function loadData() {
    var mine = token;
    fetch(API + '/api/shift-data', { headers: { 'Authorization': 'Bearer ' + mine } }).then(function (r) {
      if (r.status === 401) { sessionExpired(); throw new Error('expired'); }
      return r.json();
    }).then(function (res) {
      if (token !== mine) return;
      resetData();
      if (res.data) applyData(res.data);
      dataVersion = res.version || 0; dataReady = true; lastSaved = serialize();
      renderTabs(); renderCal(); syncCalendar();
    }).catch(function () {});
  }
  function saveData() {
    if (!dataReady || !token || serialize() === lastSaved) return;
    clearTimeout(saveTimer); saveTimer = setTimeout(pushData, 700);
  }
  function pushData() {
    if (!dataReady || !token) return;
    var body = serialize();
    if (body === lastSaved) return;
    if (pushing) { saveTimer = setTimeout(pushData, 700); return; }
    pushing = true;
    fetch(API + '/api/shift-data', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ version: dataVersion, data: JSON.parse(body) })
    }).then(function (r) {
      return r.json().then(function (d) { return { status: r.status, d: d }; });
    }).then(function (res) {
      pushing = false;
      if (res.status === 200 && res.d.ok) { dataVersion = res.d.version; lastSaved = body; saveData(); syncCalendar(); }
      else if (res.status === 401) { sessionExpired(); }
      else if (res.status === 409) { loadData(); } /* another browser saved newer data: load it */
      else { saveTimer = setTimeout(pushData, 5000); }
    }).catch(function () { pushing = false; saveTimer = setTimeout(pushData, 5000); });
  }
  /* ---------- Google Calendar sync of the time blocks (onbizgladyslacia@gmail.com) ----------
     Every active client's block from today (UTC) through the next 60 days becomes a calendar event.
     Blocks marked Absent or Rest are left out, so they are removed from the calendar. */
  function blockTitle(c, ctz) { return c.name + ' (' + ctz.u + ') ' + RATES[c.rate]; } /* [Client name](timezone)[Rate Option] */
  function blockList(from, to) {
    var out = [];
    clients.forEach(function (c) {
      if (!c.active) return;
      var sh = SHIFTS[c.shift], dur = ((sh[1] - sh[0]) + 1440) % 1440 || 1440;
      var ctz = ZONES.filter(function (z) { return z.m === (c.tz !== undefined ? c.tz : detected.m); })[0] || detected;
      occurrences(c, from - 2 * DAY, to).forEach(function (o) {
        var st = stateOf(c, o.base, false) || {};
        if (st.absent || st.rest) return;
        var s0 = o.base + sh[0] * 60000, e0 = s0 + dur * 60000;
        if (e0 <= from || s0 >= to) return;
        out.push({ key: c.id + '-' + o.orig, startMs: s0, endMs: e0, title: blockTitle(c, ctz) });
      });
    });
    out.sort(function (a, b) { return a.startMs - b.startMs || (a.key < b.key ? -1 : 1); });
    return out;
  }
  function syncCalendar() {
    if (!dataReady || !token) return; /* never before the saved data has loaded */
    var now = Date.now(), from = now - (((now % DAY) + DAY) % DAY);
    var blocks = blockList(from, from + CAL_DAYS * DAY), sig = JSON.stringify([from, blocks]);
    if (sig === syncSig) return;
    if (syncing) { syncQueued = true; return; }
    syncing = true;
    fetch(API + '/api/calendar-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ fromMs: from, blocks: blocks })
    }).then(function (r) {
      return r.json().then(function (d) { return { status: r.status, d: d }; });
    }).then(function (res) {
      syncing = false;
      if (res.status === 401) { sessionExpired(); return; }
      var done = res.status === 200 && res.d.ok;
      if (done && res.d.complete) syncSig = sig;
      /* unfinished (large first sync) or changed while syncing: go again; a failure is retried by the 1-minute timer */
      if (syncQueued || (done && !res.d.complete)) { syncQueued = false; setTimeout(syncCalendar, 1000); }
    }).catch(function () { syncing = false; });
  }

  /* The public schedule shows busy time only. */
  function loadPublic() {
    fetch(API + '/api/shift-public').then(function (r) { return r.json(); }).then(function (d) {
      if (loggedIn) return;
      clients = (d.clients || []).map(function (c) { c.moves = c.moves || {}; c.state = {}; return c; });
      items = d.items || [];
      renderCal();
    }).catch(function () {});
  }
  function tokenExp(t) {
    try {
      var p = String(t).split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      while (p.length % 4) p += '=';
      return JSON.parse(atob(p)).exp || 0;
    } catch (e) { return 0; }
  }
  function storeSession(t, user) {
    try {
      if (t) localStorage.setItem(SESSION_KEY, JSON.stringify({ token: t, user: user })); else localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }
  /* A refresh keeps you logged in until the session token expires (12 hours). */
  function restoreSession() {
    try {
      var st = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (!st || !st.token || tokenExp(st.token) <= Date.now()) { storeSession(null); return; }
      token = st.token; loggedIn = true;
      $('side-user').textContent = st.user || '';
      $('shift-login').hidden = true; $('shift-dash').hidden = false;
      renderTabs(); refreshZone(); loadData();
      fetch(API + '/api/login-status').then(function (r) { return r.json(); }).then(function (d) {
        if (!d.multiple) return; /* more than one user exists: end the session and disable the login */
        sessionExpired(); lockLogin();
      }).catch(function () {});
    } catch (e) {}
  }

  /* Activity log: the Worker records it in tab2-shift-schedule, only for the user gladyslacia. */
  function logAct(event, detail) {
    if (!token) return;
    fetch(API + '/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ event: event, detail: detail || '' })
    }).catch(function () {});
  }

  function mondayOf(ms) {
    var d = new Date(ms), day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return day - ((d.getUTCDay() + 6) % 7) * DAY;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hm(min) {
    var m = ((min % 1440) + 1440) % 1440, h = Math.floor(m / 60);
    return pad(h % 12 || 12) + ':' + pad(m % 60) + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function shiftText(i, z) { z = z || zone; return hm(SHIFTS[i][0] + z.m) + ' – ' + hm(SHIFTS[i][1] + z.m); }
  function fmtDay(ms, opts) { return new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: 'UTC' }, opts)).format(new Date(ms)); }

  /* ---------- Dropdown (same behavior as the timezone dropdown above) ---------- */
  function makeDD(btn, list, onPick) {
    var opts = [], cur = -1;
    function mark() { opts.forEach(function (el, n) { el.setAttribute('aria-selected', n === cur ? 'true' : 'false'); }); }
    function open(o) {
      list.hidden = !o; btn.setAttribute('aria-expanded', o ? 'true' : 'false');
      if (o && opts.length) { opts[cur > -1 ? cur : 0].focus(); }
    }
    function pick(i) { cur = i; mark(); btn.textContent = opts[i].textContent; open(false); btn.focus(); onPick(i); }
    btn.addEventListener('click', function () { if (list.hidden && !opts.length) return; open(list.hidden); });
    list.addEventListener('keydown', function (e) {
      var i = opts.indexOf(document.activeElement), n = opts.length;
      if (e.key === 'ArrowDown') { e.preventDefault(); opts[(i + 1) % n].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); opts[(i - 1 + n) % n].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); opts[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); opts[n - 1].focus(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i > -1) pick(i); }
      else if (e.key === 'Escape') { e.stopPropagation(); open(false); btn.focus(); }
      else if (e.key === 'Tab') { open(false); }
    });
    document.addEventListener('click', function (e) { if (!btn.parentNode.contains(e.target)) open(false); });
    return {
      set: function (texts, idx, placeholder) {
        list.innerHTML = '';
        opts = texts.map(function (t, i) {
          var li = document.createElement('li');
          li.setAttribute('role', 'option'); li.tabIndex = -1; li.textContent = t;
          li.addEventListener('click', function () { pick(i); });
          list.appendChild(li); return li;
        });
        cur = idx; mark();
        btn.textContent = idx > -1 ? texts[idx] : (placeholder || '');
      }
    };
  }

  var shiftChoices = [];
  var shiftDD = makeDD($('shift-button'), $('shift-list'), function (i) { popShift = shiftChoices[i]; });
  var rateDD = makeDD($('rate-button'), $('rate-list'), function (i) { popRate = i; shiftOptions(); });
  var ptzDD = makeDD($('client-tz-button'), $('client-tz-list'), function (i) { popZone = ZONES[i]; shiftOptions(); });
  function zoneTexts() { return ZONES.map(function (z) { return z.u + ' (' + z.n + ')' + (z === detected ? ' - detected' : ''); }); }
  var pubDD = makeDD($('pub-tz-button'), $('pub-tz-list'), function (i) { zone = ZONES[i]; refreshZone(); });
  var tzDD = makeDD($('shift-tz-button'), $('shift-tz-list'), function (i) { zone = ZONES[i]; refreshZone(); });

  function shiftOptions() {
    /* Rates of 15 days or a month take only 8-hour shifts; every other rate takes only the shorter ones. */
    var full = popRate === 3 || popRate === 4;
    /* Once the dates are set, only shifts that fit the free time are offered: no overlap with the other active
       clients' time blocks, events or sleep on any day the new shift would repeat. */
    var sd = $('client-start').value, ed = $('client-end').value, ongoing = $('client-ongoing').checked;
    var known = validDate(sd) && (ongoing || (validDate(ed) && ed >= sd)), buckets = {};
    function put(a, b) { for (var k = Math.floor(a / DAY); k <= Math.floor((b - 1) / DAY); k++) (buckets[k] = buckets[k] || []).push([a, b]); }
    if (known) {
      var lo = baseOf(sd) - 3 * DAY, hi = (ongoing ? MAX_DATE : baseOf(ed)) + 3 * DAY;
      clients.forEach(function (c2) {
        if (!c2.active || c2.id === editing) return;
        var s2 = SHIFTS[c2.shift], d2 = ((s2[1] - s2[0]) + 1440) % 1440 || 1440;
        occurrences(c2, lo, hi).forEach(function (o) { put(o.base + s2[0] * 60000, o.base + s2[0] * 60000 + d2 * 60000); });
      });
      items.forEach(function (it) { put(it.s, it.e); });
    }
    function fits(i) {
      var sh = SHIFTS[i], dur = ((sh[1] - sh[0]) + 1440) % 1440 || 1440;
      var temp = { shift: i, rate: popRate < 0 ? 0 : popRate, start: sd, end: ongoing ? '' : ed, tz: popZone.m, moves: {} };
      return occurrences(temp, startOf(temp), endOf(temp)).every(function (o) {
        var a = o.base + sh[0] * 60000, b = a + dur * 60000;
        for (var k = Math.floor(a / DAY); k <= Math.floor((b - 1) / DAY); k++) {
          var l = buckets[k];
          if (l && l.some(function (x) { return x[0] < b && x[1] > a; })) return false;
        }
        return true;
      });
    }
    shiftChoices = [];
    SHIFTS.forEach(function (s, i) {
      var is8 = (((s[1] - s[0]) + 1440) % 1440 || 1440) === 480;
      if ((popRate < 0 || is8 === full) && (!known || fits(i))) shiftChoices.push(i);
    });
    if (shiftChoices.indexOf(popShift) < 0) popShift = -1;
    shiftDD.set(shiftChoices.map(function (i) { return shiftText(i, popZone) + ' ' + popZone.u; }), shiftChoices.indexOf(popShift), known && !shiftChoices.length ? 'No available shift schedules' : 'Select a shift schedule');
  }
  function refreshZone() {
    closeBubbles();
    $('shift-tz-name').textContent = zone.n;
    $('shift-tz-offset').textContent = zone.u;
    $('pub-tz-name').textContent = zone.n;
    $('pub-tz-offset').textContent = zone.u;
    renderCal();
  }

  /* ---------- Confirmation popup ---------- */
  var expected = '', onConfirm = null, needReason = false;
  function confirmReady() {
    return (!needReason || $('confirm-reason').value.trim() !== '') && (!expected || $('confirm-input').value.trim() === expected);
  }
  function ask(text, word, ok, opts) {
    expected = word; onConfirm = ok; needReason = !!(opts && opts.reason);
    $('confirm-message').textContent = text;
    $('confirm-reason').value = ''; $('confirm-reason').hidden = !needReason;
    $('confirm-input').value = ''; $('confirm-input').hidden = !word;
    $('confirm-ok').disabled = true;
    $('confirm').hidden = false;
    (needReason ? $('confirm-reason') : $('confirm-input')).focus();
  }
  function closeAsk() { $('confirm').hidden = true; onConfirm = null; }
  $('confirm-input').addEventListener('input', function () { $('confirm-ok').disabled = !confirmReady(); });
  $('confirm-reason').addEventListener('input', function () { $('confirm-ok').disabled = !confirmReady(); });
  $('confirm-cancel').addEventListener('click', closeAsk);
  $('confirm-form').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!confirmReady()) return;
    var fn = onConfirm, reason = $('confirm-reason').value.trim(); closeAsk(); if (fn) fn(reason);
  });

  /* ---------- Client popover (add and edit) ---------- */
  var pop = $('client-pop'), addBtn = $('client-add');
  function isWeekend(ds) { var w = baseOfDate(ds).getUTCDay(); return w === 0 || w === 6; }
  function baseOfDate(ds) { var p = ds.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  /* Date picker for the client form: Saturdays and Sundays cannot be clicked (a native date input cannot do this). */
  function makeDatePicker(id, getMin) {
    var inp = $(id), btn = $(id + '-button'), dp = $(id + '-picker'), vy = 0, vm = 0;
    function sync() {
      btn.textContent = inp.value ? fmtDay(baseOfDate(inp.value).getTime(), { month: '2-digit', day: '2-digit', year: 'numeric' }) : 'mm/dd/yyyy';
    }
    function close() { dp.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    function nav(label, text, delta, disabled) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'dp-nav'; b.textContent = text; b.setAttribute('aria-label', label); b.disabled = disabled;
      b.addEventListener('click', function () { vm += delta; if (vm < 0) { vm = 11; vy--; } if (vm > 11) { vm = 0; vy++; } render(); });
      return b;
    }
    function render() {
      var t = new Date(Date.now() + detected.m * 60000), todayStr = t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
      var lead = (new Date(Date.UTC(vy, vm, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(vy, vm + 1, 0)).getUTCDate(), idx = vy * 12 + vm, min = getMin();
      dp.innerHTML = '';
      var head = document.createElement('div'); head.className = 'dp-head';
      var title = document.createElement('span'); title.className = 'dp-title'; title.textContent = fmtDay(Date.UTC(vy, vm, 1), { month: 'long', year: 'numeric' });
      head.appendChild(nav('Previous month', '\u2039', -1, idx <= 2022 * 12));
      head.appendChild(title);
      head.appendChild(nav('Next month', '\u203A', 1, idx >= 2052 * 12));
      dp.appendChild(head);
      var grid = document.createElement('div'); grid.className = 'dp-grid';
      ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].forEach(function (w) { var s = document.createElement('span'); s.className = 'dp-wd'; s.textContent = w; grid.appendChild(s); });
      for (var i = 0; i < lead; i++) grid.appendChild(document.createElement('span'));
      for (var d = 1; d <= days; d++) {
        var ds = vy + '-' + pad(vm + 1) + '-' + pad(d), wk = isWeekend(ds);
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = d;
        b.className = 'dp-day' + (ds === inp.value ? ' is-selected' : '') + (ds === todayStr ? ' is-today' : '');
        b.disabled = wk || ds < min || ds > '2052-01-01';
        b.setAttribute('aria-label', fmtDay(Date.UTC(vy, vm, d), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }));
        (function (val) { b.addEventListener('click', function () {
          inp.value = val; sync(); close(); btn.focus(); inp.dispatchEvent(new Event('input'));
        }); })(ds);
        grid.appendChild(b);
      }
      dp.appendChild(grid);
    }
    btn.addEventListener('click', function () {
      if (!dp.hidden) { close(); return; }
      var base = inp.value ? inp.value.split('-') : null, t = new Date(Date.now() + detected.m * 60000);
      vy = base ? +base[0] : t.getUTCFullYear(); vm = base ? +base[1] - 1 : t.getUTCMonth();
      render(); dp.hidden = false; btn.setAttribute('aria-expanded', 'true');
    });
    dp.addEventListener('click', function (e) { e.stopPropagation(); }); /* the grid is rebuilt on every click */
    document.addEventListener('click', function (e) { if (!dp.hidden && !btn.parentNode.contains(e.target)) close(); });
    return { sync: sync, close: close, btn: btn };
  }
  var dpStart = makeDatePicker('client-start', function () { return '2022-01-01'; });
  var dpEnd = makeDatePicker('client-end', function () { return $('client-start').value || '2022-01-01'; });
  function syncEndMin() {
    var s = $('client-start').value, e = $('client-end').value;
    if (s && e && e < s) { $('client-end').value = ''; dpEnd.sync(); }
  }
  $('client-start').addEventListener('input', syncEndMin);
  ['client-start', 'client-end'].forEach(function (id) { $(id).addEventListener('input', shiftOptions); });
  $('client-ongoing').addEventListener('change', shiftOptions);
  function syncOngoing() {
    var on = $('client-ongoing').checked;
    $('client-end').parentNode.hidden = on;
    $('date-pair').classList.toggle('is-single', on);
    $('dates-label').textContent = on ? 'Start Date' : 'Start Date - End Date';
  }
  $('client-ongoing').addEventListener('change', syncOngoing);
  function openPop(client) {
    editing = client ? client.id : null;
    $('client-name').value = client ? client.name : '';
    $('client-name').setAttribute('aria-invalid', 'false');
    popRate = client ? client.rate : -1;
    rateDD.set(RATES, popRate, 'Select a rate option');
    popZone = ZONES.filter(function (z) { return z.m === (client && client.tz !== undefined ? client.tz : detected.m); })[0] || detected;
    ptzDD.set(zoneTexts(), ZONES.indexOf(popZone));
    $('client-start').value = client ? client.start : '';
    $('client-end').value = client ? client.end : '';
    $('client-ongoing').checked = !!(client && client.ongoing);
    syncOngoing();
    dpStart.sync(); dpEnd.sync(); dpStart.close(); dpEnd.close();
    $('client-start').setAttribute('aria-invalid', 'false'); dpStart.btn.setAttribute('aria-invalid', 'false');
    $('client-end').setAttribute('aria-invalid', 'false'); dpEnd.btn.setAttribute('aria-invalid', 'false');
    ['rate-button', 'client-tz-button', 'shift-button'].forEach(function (id) { $(id).setAttribute('aria-invalid', 'false'); });
    popShift = client ? client.shift : -1;
    shiftOptions();
    $('client-error').hidden = true;
    pop.hidden = false; addBtn.setAttribute('aria-expanded', 'true');
    $('client-name').focus();
  }
    function closePop() { pop.hidden = true; addBtn.setAttribute('aria-expanded', 'false'); }
  addBtn.addEventListener('click', function () { if (pop.hidden || editing !== null) { openPop(null); } else { closePop(); } });
  document.addEventListener('click', function (e) {
    if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('#client-add') && !e.target.closest('.tab-edit')) closePop();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!$('confirm').hidden) closeAsk(); else if (!pop.hidden) closePop(); else if (moving) { moving = null; renderCal(); }
  });

  function lastActive(skip) {
    var idx = -1;
    clients.forEach(function (c, i) { if (c.active && c !== skip) idx = i; });
    return idx;
  }
  function validDate(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2022-01-01' && v <= '2052-01-01'; }
  pop.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('client-name').value.trim(), s = $('client-start').value, en = $('client-end').value;
    var ongoing = $('client-ongoing').checked, okS = validDate(s) && !isWeekend(s), okE = ongoing || (validDate(en) && !isWeekend(en) && okS && en >= s);
    if (ongoing) en = '';
    var ok = name !== '' && popShift > -1 && popRate > -1 && okS && okE;
    $('client-name').setAttribute('aria-invalid', name ? 'false' : 'true');
    $('client-start').setAttribute('aria-invalid', okS ? 'false' : 'true');
    $('client-end').setAttribute('aria-invalid', okE ? 'false' : 'true');
    dpStart.btn.setAttribute('aria-invalid', okS ? 'false' : 'true'); dpEnd.btn.setAttribute('aria-invalid', okE ? 'false' : 'true');
    $('rate-button').setAttribute('aria-invalid', popRate > -1 ? 'false' : 'true');
    $('client-tz-button').setAttribute('aria-invalid', popZone ? 'false' : 'true');
    $('shift-button').setAttribute('aria-invalid', popShift > -1 ? 'false' : 'true');
    var missing = [];
    if (!name) missing.push('Client');
    if (popRate < 0) missing.push('Rate Option');
    if (!popZone) missing.push('Timezone');
    if (!okS) missing.push(validDate(s) ? 'Start Date (not a Saturday or Sunday)' : 'Start Date');
    if (!okE) missing.push(validDate(en) && okS && en < s ? 'End Date (not earlier than the Start Date)' : 'End Date');
    if (popShift < 0) missing.push('Shift Schedule');
    $('client-error').textContent = 'Required: ' + missing.join(', ') + '.';
    ok = ok && !!popZone;
    $('client-error').hidden = ok;
    if (!ok) return;
    if (editing !== null) {
      clients.forEach(function (c) {
        if (c.id !== editing) return;
        if (c.rate !== popRate || c.start !== s || c.end !== en || c.shift !== popShift || (c.tz !== undefined ? c.tz : detected.m) !== popZone.m) { c.moves = {}; c.tz = popZone.m; }
        c.name = name; c.shift = popShift; c.rate = popRate; c.start = s; c.end = en; c.ongoing = ongoing;
      });
    } else {
      clients.splice(lastActive() + 1, 0, { id: ++seq, name: name, shift: popShift, rate: popRate, start: s, end: en, ongoing: ongoing, tz: popZone.m, active: true, moves: {}, state: {} });
    }
    logAct(editing !== null ? 'Edit client' : 'Add client', name + ' | ' + RATES[popRate] + ' | ' + s + (en ? ' to ' + en : ' (ongoing)') + ' | ' + shiftText(popShift, popZone) + ' ' + popZone.u);
    closePop(); renderTabs(); renderCal();
  });

  /* ---------- Sidebar tabs ---------- */
  var ICON_EDIT = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"></path></svg>';
  var ICON_DEL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path></svg>';

  function button(cls, label, html, onClick) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.setAttribute('aria-label', label); b.title = label.split(':')[0];
    b.innerHTML = html; b.addEventListener('click', onClick);
    return b;
  }

  function hoursOf(c) { var sh = SHIFTS[c.shift]; return (((sh[1] - sh[0]) + 1440) % 1440 || 1440) / 60; }

  /* ---------- Rate options: which days carry a time block ---------- */
  var RATE_CAP = { 0: 20, 1: 20, 2: 16, 3: 80, 4: 40 }; /* hours per week / per 15 days */
  var ICON_MOVE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"></path></svg>';
  var ICON_REST = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17 8h1a4 4 0 0 1 0 8h-1"></path><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"></path><path d="M6 2v3M10 2v3M14 2v3"></path></svg>';
  var ICON_DND = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"></circle><path d="M4.9 4.9l14.2 14.2"></path></svg>';
  var ICON_CHECK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6L9 17l-5-5"></path></svg>';
  var ICON_X = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6L6 18M6 6l12 12"></path></svg>';

  /* The start and end dates are dates in the user's own timezone, as entered. A shift is stored by the UTC day it starts on,
     so shift that day back or forward until it matches the entered local date. */
  function shiftDay(c) { return Math.floor((SHIFTS[c.shift][0] + (c.tz !== undefined ? c.tz : detected.m)) / 1440); } /* c.tz: the timezone the dates were entered in */
  function startOf(c) { return baseOf(c.start) - shiftDay(c) * DAY; }
  function endOf(c) { return c.end ? baseOf(c.end) - shiftDay(c) * DAY : MAX_DATE; } /* no end date: still working with this client */
  function baseOf(str) { var p = str.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function periodOf(c, base) {
    var sd = shiftDay(c) * DAY;
    if (c.rate <= 2 || c.rate === 4) { var m = mondayOf(base + sd) - sd; return { lo: m, hi: m + 6 * DAY }; }
    if (c.rate === 3) { var sb = startOf(c), lo = sb + Math.floor((base - sb) / (15 * DAY)) * 15 * DAY; return { lo: lo, hi: lo + 14 * DAY }; }
    return null;
  }
  /* Days (UTC Monday to Friday, as before) inside the client's start and end dates. */
  function eligible(c, lo, hi) {
    var list = [], sd = shiftDay(c) * DAY, a = Math.max(lo, startOf(c)), b = Math.min(hi, endOf(c));
    for (var d = a; d <= b; d += DAY) {
      var w = new Date(d + sd).getUTCDay(); /* every rate except Weekly takes Monday to Friday only */
      if (c.rate === 2 || (w >= 1 && w <= 5)) list.push(d);
    }
    return list;
  }
  /* Every 15 days: at most 40 hours in any week and 80 hours in any 15-day window. Windows are built in order from the
     start date, because a week can straddle two windows; the result is kept on the client until its settings change. */
  function windowDays(c, idx) {
    var sig = [c.rate, c.shift, c.start, c.end, c.tz].join('|');
    if (!c._m || c._m.sig !== sig) c._m = { sig: sig, list: [], wk: {} };
    var h = hoursOf(c), capWeek = Math.floor(40 / h), capWin = Math.floor(80 / h), sd = shiftDay(c) * DAY;
    while (c._m.list.length <= idx) {
      var lo = startOf(c) + c._m.list.length * 15 * DAY, picks = [];
      eligible(c, lo, lo + 14 * DAY).forEach(function (d) {
        var wkey = mondayOf(d + sd) - sd, n = c._m.wk[wkey] || 0;
        if (picks.length < capWin && n < capWeek) { picks.push(d); c._m.wk[wkey] = n + 1; }
      });
      c._m.list.push(picks);
    }
    return c._m.list[idx];
  }
  function periodOccs(c, p) {
    if (c.rate === 3) {
      return windowDays(c, Math.round((p.lo - startOf(c)) / (15 * DAY))).map(function (o) { return { orig: o, base: c.moves[o] !== undefined ? c.moves[o] : o }; });
    }
    var cap = Math.floor(RATE_CAP[c.rate] / hoursOf(c));
    return eligible(c, p.lo, p.hi).slice(0, cap).map(function (o) { return { orig: o, base: c.moves[o] !== undefined ? c.moves[o] : o }; });
  }
  function occurrences(c, from, to) {
    var out = [], seen = {}, sd = shiftDay(c) * DAY, a = Math.max(from, startOf(c)), b = Math.min(to, endOf(c));
    for (var d = a; d <= b; d += DAY) {
      var p = periodOf(c, d);
      if (!p) { out.push({ orig: d, base: d }); continue; }
      if (seen[p.lo]) continue;
      seen[p.lo] = true;
      periodOccs(c, p).forEach(function (o) { if (o.base >= from && o.base <= to) out.push(o); });
    }
    return out;
  }
  function vacantDays(c, base) {
    var p = periodOf(c, base), taken = periodOccs(c, p).map(function (o) { return o.base; });
    return eligible(c, p.lo, p.hi).filter(function (d) { return taken.indexOf(d) < 0; });
  }
  function moveBlock(c, o, to) {
    logAct('Move block', c.name + ' | ' + fmtDay(o.base, { month: 'short', day: 'numeric', year: 'numeric' }) + ' -> ' + fmtDay(to, { month: 'short', day: 'numeric', year: 'numeric' }));
    if (to === o.orig) delete c.moves[o.orig]; else c.moves[o.orig] = to;
    if (c.state[o.base]) { c.state[to] = c.state[o.base]; delete c.state[o.base]; }
    moving = null; renderCal();
  }
  function stateOf(c, base, make) { var s = c.state[base]; if (!s && make) s = c.state[base] = {}; return s; }
  function addReason(el, text) { var p = document.createElement('p'); p.className = 'blk-reason'; p.textContent = text; el.appendChild(p); }

  function renderTabs() {
    var ul = $('tabs'), total = 0; ul.innerHTML = ''; moving = null;
    clients.forEach(function (c) {
      var excess = 0;
      if (c.active) { var h = hoursOf(c); total += h; excess = Math.max(0, Math.min(h, total - MAX_HOURS)); }
      var li = document.createElement('li');
      li.className = 'tab' + (c.active ? '' : ' is-inactive');
      var rate = document.createElement('span'); rate.className = 'tab-rate'; rate.textContent = RATES[c.rate];
      li.appendChild(rate);
      var name = document.createElement('span'); name.className = 'tab-name';
      var ctz = ZONES.filter(function (z) { return z.m === (c.tz !== undefined ? c.tz : detected.m); })[0] || detected;
      name.textContent = c.name + ' (' + ctz.u + ')';
      li.appendChild(name);
      if (excess > 0) {
        var load = document.createElement('span'); load.className = 'tab-load';
        load.textContent = 'High Load Client: ' + excess + ' hours'; li.appendChild(load);
      }
      var st = button('tab-status', 'Status of ' + c.name + ': ' + (c.active ? 'Active' : 'Inactive'), c.active ? 'Active' : 'Inactive', function () {
        if (c.active) {
          ask('Type INACTIVE to confirm.', 'INACTIVE', function () {
            logAct('Set client inactive', c.name); clients.splice(clients.indexOf(c), 1); clients.push(c); c.active = false; renderTabs(); renderCal();
          });
        } else {
          ask('Type "I am currently working with this client." to confirm.', 'I am currently working with this client.', function () {
            logAct('Set client active', c.name); clients.splice(clients.indexOf(c), 1); c.active = true; clients.splice(lastActive(c) + 1, 0, c); renderTabs(); renderCal();
          });
        }
      });
      st.className = 'tab-status'; st.title = '';
      li.appendChild(st);
      if (c.active) {
        li.appendChild(button('icon-btn tab-icon tab-del', 'Delete: ' + c.name, ICON_DEL, function () {
          ask('Type DELETE to confirm.', 'DELETE', function () {
            logAct('Delete client', c.name); clients.splice(clients.indexOf(c), 1); renderTabs(); renderCal();
          });
        }));
        li.appendChild(button('icon-btn tab-icon tab-edit', 'Edit: ' + c.name, ICON_EDIT, function () { openPop(c); }));
      }
      ul.appendChild(li);
    });
    $('side-total').textContent = 'Total hours: ' + total + ' hours';
    addBtn.hidden = total >= MAX_HOURS;
  }

  /* ---------- Add sleep / Add event bubbles ---------- */
  var items = [], itemSeq = 0, B = {}, TIMES = [];
  for (var q = 0; q < 96; q++) TIMES.push(hm(q * 15));

  function localDate(utc) {
    var d = new Date(utc + zone.m * 60000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function localMin(utc) { return (((Math.floor((utc + zone.m * 60000) / 60000) % 1440) + 1440) % 1440); }
  function toUtc(dateStr, minutes) {
    var p = dateStr.split('-');
    return Date.UTC(+p[0], +p[1] - 1, +p[2]) + minutes * 60000 - zone.m * 60000;
  }
  function durText(min) { var h = Math.floor(min / 60), m = min % 60; return h + 'h' + (m ? ' ' + m + 'm' : ''); }

  /* Busy time (UTC ms) near a date: active clients' shifts plus other events and sleep. */
  function busyNear(dayStartUtc, skipId) {
    var list = [], first = new Date(dayStartUtc - 2 * DAY); first.setUTCHours(0, 0, 0, 0);
    clients.forEach(function (c) {
      if (!c.active) return;
      var sh = SHIFTS[c.shift], dur = ((sh[1] - sh[0]) + 1440) % 1440 || 1440;
      occurrences(c, first.getTime(), first.getTime() + 6 * DAY).forEach(function (o) {
        list.push([o.base + sh[0] * 60000, o.base + sh[0] * 60000 + dur * 60000]);
      });
    });
    items.forEach(function (it) { if (it.id !== skipId) list.push([it.s, it.e]); });
    return list;
  }
  function isFree(s, e, skipId) {
    return busyNear(s, skipId).every(function (b) { return b[0] >= e || b[1] <= s; });
  }
  function refreshFrom(S) {
    var d = S.date.value, texts = [];
    S.fromQs = [];
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d >= '2022-01-01' && d <= '2052-01-01') {
      var day = toUtc(d, 0), busy = busyNear(day, S.editing);
      for (var q = 0; q < 96; q++) {
        var a = day + q * 900000, b = a + 900000;
        if (busy.every(function (x) { return x[0] >= b || x[1] <= a; })) { S.fromQs.push(q); texts.push(TIMES[q]); }
      }
    }
    var idx = S.fromQs.indexOf(S.from);
    if (idx < 0) S.from = -1;
    S.ddFrom.set(texts, idx, texts.length ? 'Select a time' : (d ? 'No available times' : 'Choose a date first'));
    refreshTo(S);
  }
  function refreshTo(S) {
    var texts = [];
    S.toDurs = [];
    if (S.from > -1) {
      var s0 = toUtc(S.date.value, S.from * 15), busy = busyNear(s0, S.editing);
      var cap = S.kind === 'sleep' ? SLEEP_MAX - sleepMinutes(S.date.value, S.editing) : 1440;
      for (var n = 1; n <= 96 && n * 15 <= cap; n++) {
        var a = s0 + (n - 1) * 900000, b = a + 900000;
        if (!busy.every(function (x) { return x[0] >= b || x[1] <= a; })) break;
        S.toDurs.push(n * 15);
        texts.push(hm(S.from * 15 + n * 15) + (S.from * 15 + n * 15 >= 1440 ? ' (next day)' : ''));
      }
    }
    var idx = S.toDurs.indexOf(S.dur);
    if (idx < 0) S.dur = 0;
    S.ddTo.set(texts, idx, S.from < 0 ? 'Select a From time first' : 'Select a time');
  }

  var SLEEP_MAX = 480; /* minutes of sleep allowed per date (8 hours) */
  /* Sleep already logged under a date (counted by the date a sleep starts, in the shown timezone). */
  function sleepMinutes(dateStr, skipId) {
    var total = 0;
    items.forEach(function (it) { if (it.type === 'sleep' && it.id !== skipId && localDate(it.s) === dateStr) total += (it.e - it.s) / 60000; });
    return total;
  }

  function dateField(k) {
    if (k !== 'sleep') {
      return '<div class="field"><label for="' + k + '-date">Date</label><input id="' + k + '-date" type="date" min="2022-01-01" max="2052-01-01" required /></div>';
    }
    return '<div class="field"><span class="lbl" id="sleep-date-label">Date</span><div class="dd"><input id="sleep-date" type="hidden" />' +
      '<button type="button" id="sleep-date-button" class="dd-button" aria-haspopup="dialog" aria-expanded="false" aria-labelledby="sleep-date-label sleep-date-button"></button>' +
      '<div id="sleep-date-picker" class="dp" role="dialog" aria-label="Choose a date" hidden></div></div></div>';
  }

  /* Date picker for Add sleep: dates that already hold 8 hours of sleep cannot be clicked. */
  function buildPicker(S) {
    var dp = S.form.querySelector('#sleep-date-picker'), btn = S.form.querySelector('#sleep-date-button'), vy = 0, vm = 0;
    S.dp = dp; S.dateBtn = btn;
    S.syncDate = function () {
      var p = S.date.value.split('-');
      btn.textContent = S.date.value ? fmtDay(Date.UTC(+p[0], +p[1] - 1, +p[2]), { month: 'long', day: 'numeric', year: 'numeric' }) : 'Select a date';
    };
    function nav(label, text, delta, disabled) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'dp-nav'; b.textContent = text; b.setAttribute('aria-label', label); b.disabled = disabled;
      b.addEventListener('click', function () { vm += delta; if (vm < 0) { vm = 11; vy--; } if (vm > 11) { vm = 0; vy++; } render(); });
      return b;
    }
    function render() {
      var t = new Date(Date.now() + zone.m * 60000), todayStr = t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
      var lead = (new Date(Date.UTC(vy, vm, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(vy, vm + 1, 0)).getUTCDate(), idx = vy * 12 + vm;
      dp.innerHTML = '';
      var head = document.createElement('div'); head.className = 'dp-head';
      var title = document.createElement('span'); title.className = 'dp-title'; title.textContent = fmtDay(Date.UTC(vy, vm, 1), { month: 'long', year: 'numeric' });
      head.appendChild(nav('Previous month', '\u2039', -1, idx <= 2022 * 12));
      head.appendChild(title);
      head.appendChild(nav('Next month', '\u203A', 1, idx >= 2052 * 12));
      dp.appendChild(head);
      var grid = document.createElement('div'); grid.className = 'dp-grid';
      ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].forEach(function (w) { var c = document.createElement('span'); c.className = 'dp-wd'; c.textContent = w; grid.appendChild(c); });
      for (var i = 0; i < lead; i++) grid.appendChild(document.createElement('span'));
      for (var d = 1; d <= days; d++) {
        var ds = vy + '-' + pad(vm + 1) + '-' + pad(d), full = sleepMinutes(ds, S.editing) >= SLEEP_MAX;
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = d;
        b.className = 'dp-day' + (ds === S.date.value ? ' is-selected' : '') + (ds === todayStr ? ' is-today' : '');
        b.disabled = ds < '2022-01-01' || ds > '2052-01-01' || full;
        if (full) { b.title = '8 hours of sleep already logged'; }
        b.setAttribute('aria-label', fmtDay(Date.UTC(vy, vm, d), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) + (full ? ', 8 hours of sleep already logged' : ''));
        (function (val) { b.addEventListener('click', function () {
          S.date.value = val; S.syncDate(); dp.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus();
          S.date.dispatchEvent(new Event('input'));
        }); })(ds);
        grid.appendChild(b);
      }
      dp.appendChild(grid);
    }
    btn.addEventListener('click', function () {
      if (!dp.hidden) { dp.hidden = true; btn.setAttribute('aria-expanded', 'false'); return; }
      var base = S.date.value ? S.date.value.split('-') : null, t = new Date(Date.now() + zone.m * 60000);
      vy = base ? +base[0] : t.getUTCFullYear(); vm = base ? +base[1] - 1 : t.getUTCMonth();
      render(); dp.hidden = false; btn.setAttribute('aria-expanded', 'true');
    });
    dp.addEventListener('click', function (e) { e.stopPropagation(); }); /* the grid is rebuilt on every click */
    document.addEventListener('click', function (e) {
      if (!dp.hidden && !btn.parentNode.contains(e.target)) { dp.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    });
  }

  function ddField(k, which, label) {
    var id = k + '-' + which;
    return '<div class="field"><span class="lbl" id="' + id + '-label">' + label + '</span><div class="dd">' +
      '<button type="button" id="' + id + '-button" class="dd-button" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="' + id + '-label ' + id + '-button"></button>' +
      '<ul id="' + id + '-list" class="dd-list" role="listbox" aria-labelledby="' + id + '-label" hidden></ul></div></div>';
  }

  function buildBubble(k) {
    var wrap = document.querySelector('.bubble-wrap[data-kind="' + k + '"]');
    var f = document.createElement('form');
    f.className = 'bubble'; f.noValidate = true; f.hidden = true;
    f.setAttribute('role', 'dialog'); f.setAttribute('aria-label', k === 'event' ? 'Add event' : 'Add sleep');
    f.innerHTML =
      (k === 'event' ? '<div class="field"><label for="event-name">Event</label><input id="event-name" type="text" autocomplete="off" required /></div>' : '') +
      dateField(k) +
      ddField(k, 'from', 'From') + ddField(k, 'to', 'To') +
      '<p class="form-note"></p><p class="error" role="alert" hidden></p><button type="submit" class="button-set-1">Save</button>';
    wrap.appendChild(f);
    var S = { kind: k, wrap: wrap, btn: wrap.querySelector('button'), form: f, from: -1, dur: 0, fromQs: [], toDurs: [], editing: null,
      name: f.querySelector('#event-name'), date: f.querySelector('#' + k + '-date'),
      note: f.querySelector('.form-note'), err: f.querySelector('.error') };
    S.ddFrom = makeDD(f.querySelector('#' + k + '-from-button'), f.querySelector('#' + k + '-from-list'), function (i) { S.from = S.fromQs[i]; refreshTo(S); });
    S.ddTo = makeDD(f.querySelector('#' + k + '-to-button'), f.querySelector('#' + k + '-to-list'), function (i) { S.dur = S.toDurs[i]; });
    S.date.addEventListener('input', function () { refreshFrom(S); });
    if (k === 'sleep') buildPicker(S);
    S.btn.addEventListener('click', function () {
      var wasOpen = !f.hidden && S.editing === null; closeBubbles(); closePop();
      if (!wasOpen) openBubble(k, null);
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var nm = k === 'event' ? S.name.value.trim() : 'Sleep', d = S.date.value, msg = '';
      var okDate = /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= '2022-01-01' && d <= '2052-01-01';
      if (!nm) msg = 'Enter the event name.';
      else if (!okDate) msg = 'Choose a date from January 1, 2022 to January 1, 2052.';
      else if (S.from < 0 || !S.dur) msg = 'Choose the From and To times.';
      else if (k === 'sleep' && sleepMinutes(d, S.editing) + S.dur > SLEEP_MAX) msg = 'Sleep for one day can total 8 hours at most.';
      else if (!isFree(toUtc(d, S.from * 15), toUtc(d, S.from * 15) + S.dur * 60000, S.editing)) msg = 'That time is no longer available.';
      if (S.name) S.name.setAttribute('aria-invalid', nm ? 'false' : 'true');
      S.date.setAttribute('aria-invalid', okDate ? 'false' : 'true');
      if (S.dateBtn) S.dateBtn.setAttribute('aria-invalid', okDate ? 'false' : 'true');
      S.err.textContent = msg; S.err.hidden = !msg;
      if (msg) return;
      var s0 = toUtc(d, S.from * 15), e0 = s0 + S.dur * 60000;
      logAct((S.editing !== null ? 'Edit ' : 'Add ') + k, nm + ' | ' + d + ' ' + hm(S.from * 15) + ' - ' + hm(S.from * 15 + S.dur) + ' ' + zone.u);
      if (S.editing !== null) {
        items.forEach(function (it) { if (it.id === S.editing) { it.name = nm; it.s = s0; it.e = e0; } });
      } else {
        items.push({ id: ++itemSeq, type: k, name: nm, s: s0, e: e0 });
      }
      closeBubbles(); renderCal();
    });
    return S;
  }
  ['sleep', 'event'].forEach(function (k) { B[k] = buildBubble(k); });

  function openBubble(k, it) {
    closeBubbles(); closePop();
    var S = B[k], t = new Date(Date.now() + zone.m * 60000);
    S.editing = it ? it.id : null;
    if (S.name) { S.name.value = it ? it.name : ''; S.name.setAttribute('aria-invalid', 'false'); }
    var dv = it ? localDate(it.s) : t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
    if (k === 'sleep' && !it && sleepMinutes(dv, null) >= SLEEP_MAX) dv = ''; /* today is already full */
    S.date.value = dv;
    S.date.setAttribute('aria-invalid', 'false');
    if (S.syncDate) { S.syncDate(); S.dp.hidden = true; S.dateBtn.setAttribute('aria-expanded', 'false'); S.dateBtn.setAttribute('aria-invalid', 'false'); }
    S.from = it ? localMin(it.s) / 15 : -1; S.dur = it ? (it.e - it.s) / 60000 : 0;
    refreshFrom(S);
    S.note.textContent = 'Times are in ' + zone.n + ' (' + zone.u + ').';
    S.err.hidden = true;
    S.form.hidden = false; S.btn.setAttribute('aria-expanded', 'true');
    var ar = S.wrap.parentNode.getBoundingClientRect(), br = S.btn.getBoundingClientRect();
    S.form.style.setProperty('--arrow', Math.round(ar.right - (br.left + br.width / 2)) - 6 + 'px');
    (S.name || S.dateBtn || S.date).focus();
  }
  function closeBubbles() {
    Object.keys(B).forEach(function (k) { B[k].form.hidden = true; B[k].btn.setAttribute('aria-expanded', 'false'); B[k].editing = null; if (B[k].dp) B[k].dp.hidden = true; });
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.bubble-wrap') && !e.target.closest('.blk-btn')) closeBubbles();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('confirm').hidden) closeBubbles(); });

  /* ---------- Week calendar ---------- */
  function layoutLanes(list) {
    var cluster = [], end = 0;
    function flush() {
      var lanes = [];
      cluster.forEach(function (ev) {
        var l = 0; while (lanes[l] !== undefined && lanes[l] > ev.s) l++;
        lanes[l] = ev.e; ev.lane = l;
      });
      cluster.forEach(function (ev) { ev.lanes = lanes.length; });
      cluster = [];
    }
    list.sort(function (a, b) { return a.s - b.s || b.e - a.e; });
    list.forEach(function (ev) {
      if (cluster.length && ev.s >= end) flush();
      end = cluster.length ? Math.max(end, ev.e) : ev.e;
      cluster.push(ev);
    });
    flush();
  }

  function weekNo(mon) {
    var y = new Date(mon + 6 * DAY).getUTCFullYear();
    return Math.round((mon - mondayOf(Date.UTC(y, 0, 1))) / (7 * DAY)) + 1;
  }

  function renderCal() {
    if (pre !== 'pub-') saveData();
    var isPub = pre === 'pub-', heads = $(pre + 'cal-heads'), grid = $(pre + 'cal-grid'), gutter = $(pre + 'cal-gutter');
    heads.innerHTML = ''; grid.innerHTML = '';
    if (!gutter.firstChild) {
      for (var h = 0; h < 24; h++) { var g = document.createElement('div'); g.className = 'cal-hour'; g.textContent = hm(h * 60).replace(':00', ''); gutter.appendChild(g); }
    }
    var nowShift = Date.now() + zone.m * 60000, today = nowShift - (((nowShift % DAY) + DAY) % DAY);
    var cols = [], ghosts = [];
    for (var i = 0; i < 7; i++) {
      var ds = weekStart + i * DAY;
      var head = document.createElement('div'); head.className = 'cal-dayhead' + (ds === today ? ' is-today' : '');
      [['dow', fmtDay(ds, { weekday: 'short' }).toUpperCase()], ['md', fmtDay(ds, { month: 'short', day: 'numeric' })], ['yr', fmtDay(ds, { year: 'numeric' })]].forEach(function (p) {
        var s = document.createElement('span'); s.className = p[0]; s.textContent = p[1]; head.appendChild(s);
      });
      heads.appendChild(head);
      var col = document.createElement('div'); col.className = 'cal-col'; grid.appendChild(col); cols.push([]); ghosts.push([]);
    }
    function addSegments(s0, e0, extra, into) {
      var target = into || cols;
      for (var d = 0; d < 7; d++) {
        var ds2 = weekStart + d * DAY, a = Math.max(s0, ds2), b = Math.min(e0, ds2 + DAY);
        if (b > a) { var seg = { s: (a - ds2) / 60000, e: (b - ds2) / 60000 }; Object.keys(extra).forEach(function (key) { seg[key] = extra[key]; }); target[d].push(seg); }
      }
    }
    /* Each active client's shift starts on UTC Monday to Friday; place it in the shown timezone. */
    clients.forEach(function (c) {
      if (isPub && !c.active) return;
      var sh = SHIFTS[c.shift], dur = ((sh[1] - sh[0]) + 1440) % 1440 || 1440;
      occurrences(c, weekStart - 2 * DAY, weekStart + 8 * DAY).forEach(function (o) {
        var s0 = o.base + (sh[0] + zone.m) * 60000;
        addSegments(s0, s0 + dur * 60000, { c: c, o: o });
      });
      if (moving && moving.c === c) {
        vacantDays(c, moving.o.base).forEach(function (v) {
          var g0 = v + (sh[0] + zone.m) * 60000;
          addSegments(g0, g0 + dur * 60000, { c: c, ghost: v }, ghosts);
        });
      }
    });
    items.forEach(function (it) { addSegments(it.s + zone.m * 60000, it.e + zone.m * 60000, { it: it }); });
    cols.forEach(function (list, d) {
      layoutLanes(list);
      list.forEach(function (ev) {
        var el = document.createElement('div'), hPx = Math.max(20, (ev.e - ev.s) / 60 * HOUR_PX - 2);
        el.style.top = (ev.s / 60 * HOUR_PX) + 'px';
        el.style.height = hPx + 'px';
        el.style.left = (ev.lane / ev.lanes * 100) + '%';
        el.style.width = (100 / ev.lanes) + '%';
        if (isPub) { /* public view: busy time only, with no names or buttons */
          el.className = 'cal-event is-client';
          el.innerHTML = '<strong></strong><span></span>';
          el.firstChild.textContent = 'Busy';
          el.lastChild.textContent = hm(ev.s) + ' – ' + hm(ev.e);
        } else if (ev.c) {
          var cl = ev.c, oc = ev.o, st = stateOf(cl, oc.base, false) || {}, rated = cl.rate === 2;
          el.className = 'cal-event is-client' + (cl.active ? '' : ' is-inactive') + (st.absent ? ' is-absent' : '') + (st.rest ? ' is-resting' : '');
          el.innerHTML = '<strong></strong><span></span>';
          el.firstChild.textContent = cl.name;
          el.lastChild.textContent = hm(ev.s) + ' – ' + hm(ev.e);
          if (cl.rate === 3) {
            var wn = Math.round((periodOf(cl, oc.base).lo - startOf(cl)) / (15 * DAY)) + 1, wr = wn % 100;
            addReason(el, wn + ((wr >= 11 && wr <= 13) ? 'th' : ['th', 'st', 'nd', 'rd'][wn % 10] || 'th') + ' 15-day window');
          }
          if (st.absent) addReason(el, 'Absent: ' + st.absent);
          if (st.rest) addReason(el, 'Rest: ' + st.rest);
          if (cl.active) {
            el.classList.add('has-actions');
            if (rated && !st.rest && !st.absent) { /* Move goes away while resting or absent */
              el.appendChild(button('icon-btn blk-btn blk-move', 'Move: ' + cl.name, ICON_MOVE, function () {
                moving = (moving && moving.c === cl && moving.o.base === oc.base) ? null : { c: cl, o: oc };
                renderCal();
              }));
            }
            if (st.rest) {
              el.appendChild(button('icon-btn blk-btn blk-rest', 'Do Not Disturb: ' + cl.name, ICON_DND, function () {
                ask('Type UNREST to confirm.', 'UNREST', function () { logAct('Unrest', cl.name); delete stateOf(cl, oc.base, true).rest; renderCal(); });
              }));
            } else {
              if (!st.absent) el.appendChild(button('icon-btn blk-btn blk-rest', 'Rest: ' + cl.name, ICON_REST, function () {
                ask('Enter the reason for resting.', '', function (r) { logAct('Rest', cl.name + ' | ' + r); stateOf(cl, oc.base, true).rest = r; moving = null; renderCal(); }, { reason: true });
              }));
              if (st.absent) {
                el.appendChild(button('icon-btn blk-btn blk-att', 'Absent, mark present: ' + cl.name, ICON_X, function () {
                  ask('Type PRESENT to confirm.', 'PRESENT', function () { logAct('Present', cl.name); delete stateOf(cl, oc.base, true).absent; renderCal(); });
                }));
              } else {
                el.appendChild(button('icon-btn blk-btn blk-att', 'Present, mark absent: ' + cl.name, ICON_CHECK, function () {
                  ask('Type ABSENT to confirm.', 'ABSENT', function (r) { logAct('Absent', cl.name + ' | ' + r); stateOf(cl, oc.base, true).absent = r; moving = null; renderCal(); }, { reason: true });
                }));
              }
            }
          }
        } else {
          var it = ev.it, sleep = it.type === 'sleep', label = sleep ? 'Sleep' : it.name;
          el.className = 'cal-event has-actions ' + (sleep ? 'is-sleep' : 'is-event');
          if (sleep) {
            var ic = document.createElement('span'); ic.className = 'sleep-icon'; ic.innerHTML = '&#128164;'; el.appendChild(ic);
            if (hPx >= 64) { var du = document.createElement('span'); du.textContent = durText((it.e - it.s) / 60000); el.appendChild(du); }
          } else {
            var nm = document.createElement('strong'); nm.textContent = it.name; el.appendChild(nm);
            if (hPx >= 72) { var tm = document.createElement('span'); tm.textContent = hm(ev.s) + ' – ' + hm(ev.e); el.appendChild(tm); }
          }
          el.appendChild(button('icon-btn blk-btn blk-del', 'Delete: ' + label, ICON_DEL, function () {
            var word = sleep ? 'DELETE SLEEP' : 'DELETE EVENT';
            ask('Type ' + word + ' to confirm.', word, function () {
              logAct('Delete ' + (sleep ? 'sleep' : 'event'), label); items = items.filter(function (x) { return x.id !== it.id; }); renderCal();
            });
          }));
          el.appendChild(button('icon-btn blk-btn blk-edit', 'Edit: ' + label, ICON_EDIT, function () { openBubble(it.type, it); }));
        }
        grid.children[d].appendChild(el);
      });
    });
    ghosts.forEach(function (list, d) {
      list.forEach(function (g) {
        var gb = document.createElement('button');
        gb.type = 'button'; gb.className = 'cal-ghost';
        gb.style.top = (g.s / 60 * HOUR_PX) + 'px';
        gb.style.height = Math.max(20, (g.e - g.s) / 60 * HOUR_PX - 2) + 'px';
        gb.setAttribute('aria-label', 'Move ' + g.c.name + ' here'); gb.title = 'Move here'; gb.textContent = 'Move here';
        gb.addEventListener('click', function () { if (moving) moveBlock(g.c, moving.o, g.ghost); });
        grid.children[d].appendChild(gb);
      });
    });
    /* Current-time line across today's column (the Worker's UTC time, shown in the selected timezone) */
    var ti = (today - weekStart) / DAY;
    if (ti >= 0 && ti < 7) {
      var line = document.createElement('div'); line.className = 'cal-now'; line.setAttribute('aria-hidden', 'true');
      line.style.top = ((nowShift - today) / 3600000 * HOUR_PX) + 'px';
      grid.children[ti].appendChild(line);
    }
    $(pre + 'week-no').textContent = 'Week ' + weekNo(weekStart);
    $(pre + 'cal-prev').disabled = weekStart <= mondayOf(MIN_DATE);
    $(pre + 'cal-next').disabled = weekStart >= mondayOf(MAX_DATE);
  }
  $('cal-prev').addEventListener('click', function () { weekStart -= 7 * DAY; renderCal(); });
  $('cal-next').addEventListener('click', function () { weekStart += 7 * DAY; renderCal(); });
  $('cal-today').addEventListener('click', function () { weekStart = mondayOf(Date.now()); renderCal(); });
  $('pub-cal-prev').addEventListener('click', function () { weekStart -= 7 * DAY; renderCal(); });
  $('pub-cal-next').addEventListener('click', function () { weekStart += 7 * DAY; renderCal(); });
  $('pub-cal-today').addEventListener('click', function () { weekStart = mondayOf(Date.now()); renderCal(); });

  /* ---------- Login and routing ---------- */
  var LOGIN_ERR = $('login-error').textContent;
  function lockLogin() {
    $('login-user').disabled = true; $('login-pass').disabled = true;
    $('login-form').querySelector('button[type="submit"]').disabled = true;
    $('login-error').textContent = 'Login is disabled.'; $('login-error').hidden = false;
  }
  /* More than one user in the credentials table: the username and password fields are disabled. */
  function checkLogin() {
    fetch(API + '/api/login-status').then(function (r) { return r.json(); }).then(function (d) {
      if (d.multiple) lockLogin();
    }).catch(function () {});
  }
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var u = $('login-user'), p = $('login-pass');
    if (u.disabled) return;
    fetch(API + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u.value.trim(), password: p.value })
    }).then(function (r) {
      return r.json().then(function (d) { return { ok: r.ok, d: d }; });
    }).then(function (res) {
      if (res.d.locked) { lockLogin(); return; }
      var ok = res.ok && !!res.d.token;
      [u, p].forEach(function (el) { el.setAttribute('aria-invalid', ok ? 'false' : 'true'); });
      $('login-error').textContent = LOGIN_ERR;
      $('login-error').hidden = ok;
      if (!ok) { u.focus(); return; }
      token = res.d.token; loggedIn = true; p.value = ''; storeSession(token, u.value.trim()); loadData();
      $('side-user').textContent = u.value.trim();
      $('shift-login').hidden = true; $('shift-dash').hidden = false;
      renderTabs(); refreshZone();
      $('cal-scroll').scrollTop = 7 * HOUR_PX;
    }).catch(function () {
      $('login-error').textContent = 'Could not reach the server.'; $('login-error').hidden = false;
    });
  });

  $('logout').addEventListener('click', function () {
    loggedIn = false;
    pushData(); logAct('Log out', ''); token = ''; storeSession(null); resetData();
    closePop(); closeAsk(); closeBubbles(); moving = null;
    $('shift-dash').hidden = true; $('shift-login').hidden = false;
    $('login-user').value = ''; $('login-pass').value = '';
    $('login-error').hidden = true;
    $('side-user').textContent = '';
    $('login-user').focus();
  });

  setInterval(function () { if (loggedIn || pre) renderCal(); if (loggedIn) syncCalendar(); }, 60000);

  function route() {
    var priv = location.hash === '#shift', pub = location.hash === '#shift-schedule', on = priv || pub;
    document.querySelector('main.document').hidden = on;
    $('shift-link').hidden = on;
    $('public-link').hidden = on;
    $('shift-page').hidden = !priv;
    $('public-page').hidden = !pub;
    pre = pub ? 'pub-' : '';
    document.title = priv ? 'Gladys Lacia : Private Shift Schedule' : pub ? 'Gladys Lacia : Shift Schedule' : TITLE;
    if (priv && !loggedIn) $('login-user').focus();
    if (priv && !loggedIn) checkLogin();
    if (pub) { refreshZone(); $('pub-cal-scroll').scrollTop = 7 * HOUR_PX; }
    if (pub && !loggedIn) loadPublic();
  }
  tzDD.set(ZONES.map(function (z) { return z.u + ' (' + z.n + ')' + (z === detected ? ' - detected' : ''); }), ZONES.indexOf(zone));
  pubDD.set(zoneTexts(), ZONES.indexOf(zone));
  restoreSession();
  window.addEventListener('hashchange', route);
  route();
  if (loggedIn) $('cal-scroll').scrollTop = 7 * HOUR_PX;
})();
