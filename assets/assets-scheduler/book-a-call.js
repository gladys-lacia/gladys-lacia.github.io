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
    /* Two pretend bookings so the "taken" state is visible. */
    bookedStarts = {};
    if (slots[1]) bookedStarts[slots[1]] = true;
    if (slots[4]) bookedStarts[slots[4]] = true;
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
    var goals = form.querySelectorAll('input[name="goal"]:checked');
    $('goal-error').hidden = goals.length > 0;
    if (!goals.length && ok) { form.querySelector('input[name="goal"]').focus(); }
    if (!ok || !goals.length) return;

    $('confirm-text').textContent = 'Thank you, ' + $('first-name').value.trim() + '. Your call is set for ' +
      $('chosen').textContent + '. A calendar invitation and an email confirmation with the Google Meet link will be sent to ' +
      $('email').value.trim() + '.';
    $('details').hidden = true;
    $('confirmation').hidden = false;
    $('confirmation').scrollIntoView({ block: 'center' });
  });

  setZone(detected);
})();

/* Private shift schedule (book-a-call.html#shift).
   MOCK: the login and the clients live in the browser. In the full build, the Cloudflare Worker checks the
   username and password against D1 and reads and writes clients there. Mock login: user-admin / adminpass. */
(function () {
  'use strict';

  var MOCK_USER = 'user-admin', MOCK_PASS = 'adminpass';
  var DAY = 86400000, HOUR_PX = 48;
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

  /* MOCK: seed clients so the layout is visible. */
  var clients = [
    { id: 1, name: 'Sample Client A', shift: 14, active: true },
    { id: 2, name: 'Sample Client B', shift: 6, active: true }
  ];
  var seq = 2, editing = null, popShift = -1;

  var browserMin = -new Date().getTimezoneOffset();
  var detected = ZONES.filter(function (z) { return z.m === browserMin; })[0] || ZONES[6];
  var zone = detected;
  var loggedIn = false;
  var weekStart = mondayOf(Date.now()); /* the Worker's date, UTC+0 */

  var $ = function (id) { return document.getElementById(id); };

  function mondayOf(ms) {
    var d = new Date(ms), day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return day - ((d.getUTCDay() + 6) % 7) * DAY;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hm(min) {
    var m = ((min % 1440) + 1440) % 1440, h = Math.floor(m / 60);
    return pad(h % 12 || 12) + ':' + pad(m % 60) + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function shiftText(i) { return hm(SHIFTS[i][0] + zone.m) + ' – ' + hm(SHIFTS[i][1] + zone.m); }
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
    btn.addEventListener('click', function () { open(list.hidden); });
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

  var shiftDD = makeDD($('shift-button'), $('shift-list'), function (i) { popShift = i; });
  var tzDD = makeDD($('shift-tz-button'), $('shift-tz-list'), function (i) { zone = ZONES[i]; refreshZone(); });

  function shiftOptions() {
    shiftDD.set(SHIFTS.map(function (s, i) { return shiftText(i) + ' ' + zone.u; }), popShift, 'Select a shift schedule');
  }
  function refreshZone() {
    $('shift-tz-name').textContent = zone.n;
    $('shift-tz-offset').textContent = zone.u;
    shiftOptions();
    renderCal();
  }

  /* ---------- Confirmation popup ---------- */
  var expected = '', onConfirm = null;
  function ask(text, word, ok) {
    expected = word; onConfirm = ok;
    $('confirm-message').textContent = text;
    $('confirm-input').value = '';
    $('confirm-ok').disabled = true;
    $('confirm').hidden = false;
    $('confirm-input').focus();
  }
  function closeAsk() { $('confirm').hidden = true; onConfirm = null; }
  $('confirm-input').addEventListener('input', function () { $('confirm-ok').disabled = this.value.trim() !== expected; });
  $('confirm-cancel').addEventListener('click', closeAsk);
  $('confirm-form').addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('confirm-input').value.trim() !== expected) return;
    var fn = onConfirm; closeAsk(); if (fn) fn();
  });

  /* ---------- Client popover (add and edit) ---------- */
  var pop = $('client-pop'), addBtn = $('client-add');
  function openPop(client) {
    editing = client ? client.id : null;
    $('client-name').value = client ? client.name : '';
    $('client-name').setAttribute('aria-invalid', 'false');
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
    if (!$('confirm').hidden) closeAsk(); else if (!pop.hidden) closePop();
  });

  function lastActive(skip) {
    var idx = -1;
    clients.forEach(function (c, i) { if (c.active && c !== skip) idx = i; });
    return idx;
  }
  pop.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('client-name').value.trim(), ok = name !== '' && popShift > -1;
    $('client-name').setAttribute('aria-invalid', name ? 'false' : 'true');
    $('client-error').hidden = ok;
    if (!ok) return;
    if (editing !== null) {
      clients.forEach(function (c) { if (c.id === editing) { c.name = name; c.shift = popShift; } });
    } else {
      clients.splice(lastActive() + 1, 0, { id: ++seq, name: name, shift: popShift, active: true });
    }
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

  function renderTabs() {
    var ul = $('tabs'); ul.innerHTML = '';
    clients.forEach(function (c) {
      var li = document.createElement('li');
      li.className = 'tab' + (c.active ? '' : ' is-inactive');
      var name = document.createElement('span'); name.className = 'tab-name'; name.textContent = c.name;
      var st = button('tab-status', 'Status of ' + c.name + ': ' + (c.active ? 'Active' : 'Inactive'), c.active ? 'Active' : 'Inactive', function () {
        if (c.active) {
          ask('Type INACTIVE to confirm.', 'INACTIVE', function () {
            clients.splice(clients.indexOf(c), 1); clients.push(c); c.active = false; renderTabs(); renderCal();
          });
        } else {
          ask('Type "I am currently working with this client." to confirm.', 'I am currently working with this client.', function () {
            clients.splice(clients.indexOf(c), 1); c.active = true; clients.splice(lastActive(c) + 1, 0, c); renderTabs(); renderCal();
          });
        }
      });
      st.className = 'tab-status'; st.title = '';
      var del = button('icon-btn tab-icon tab-del', 'Delete: ' + c.name, ICON_DEL, function () {
        ask('Type DELETE to confirm.', 'DELETE', function () {
          clients.splice(clients.indexOf(c), 1); renderTabs(); renderCal();
        });
      });
      var edit = button('icon-btn tab-icon tab-edit', 'Edit: ' + c.name, ICON_EDIT, function () { openPop(c); });
      [name, st, del, edit].forEach(function (el) { li.appendChild(el); });
      ul.appendChild(li);
    });
  }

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

  function renderCal() {
    var heads = $('cal-heads'), grid = $('cal-grid'), gutter = $('cal-gutter');
    heads.innerHTML = ''; grid.innerHTML = '';
    if (!gutter.firstChild) {
      for (var h = 0; h < 24; h++) { var g = document.createElement('div'); g.className = 'cal-hour'; g.textContent = hm(h * 60).replace(':00', ''); gutter.appendChild(g); }
    }
    var t = new Date(Date.now() + zone.m * 60000), today = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
    var cols = [];
    for (var i = 0; i < 7; i++) {
      var ds = weekStart + i * DAY;
      var head = document.createElement('div'); head.className = 'cal-dayhead' + (ds === today ? ' is-today' : '');
      [['dow', fmtDay(ds, { weekday: 'short' }).toUpperCase()], ['md', fmtDay(ds, { month: 'short', day: 'numeric' })], ['yr', fmtDay(ds, { year: 'numeric' })]].forEach(function (p) {
        var s = document.createElement('span'); s.className = p[0]; s.textContent = p[1]; head.appendChild(s);
      });
      heads.appendChild(head);
      var col = document.createElement('div'); col.className = 'cal-col'; grid.appendChild(col); cols.push([]);
    }
    /* Each active client's shift starts on UTC Monday to Friday; place it in the shown timezone. */
    clients.forEach(function (c) {
      if (!c.active) return;
      var sh = SHIFTS[c.shift], dur = ((sh[1] - sh[0]) + 1440) % 1440 || 1440;
      for (var k = -2; k <= 8; k++) {
        var base = weekStart + k * DAY, dow = new Date(base).getUTCDay();
        if (dow < 1 || dow > 5) continue;
        var s0 = base + (sh[0] + zone.m) * 60000, e0 = s0 + dur * 60000;
        for (var d = 0; d < 7; d++) {
          var ds2 = weekStart + d * DAY, a = Math.max(s0, ds2), b = Math.min(e0, ds2 + DAY);
          if (b > a) cols[d].push({ s: (a - ds2) / 60000, e: (b - ds2) / 60000, c: c });
        }
      }
    });
    cols.forEach(function (list, d) {
      layoutLanes(list);
      list.forEach(function (ev) {
        var el = document.createElement('div');
        el.className = 'cal-event ev-' + (ev.c.id % 4);
        el.style.top = (ev.s / 60 * HOUR_PX) + 'px';
        el.style.height = Math.max(20, (ev.e - ev.s) / 60 * HOUR_PX - 2) + 'px';
        el.style.left = (ev.lane / ev.lanes * 100) + '%';
        el.style.width = (100 / ev.lanes) + '%';
        el.innerHTML = '<strong></strong><span></span>';
        el.firstChild.textContent = ev.c.name;
        el.lastChild.textContent = hm(ev.s) + ' – ' + hm(ev.e);
        grid.children[d].appendChild(el);
      });
    });
    $('cal-prev').disabled = weekStart <= mondayOf(MIN_DATE);
    $('cal-next').disabled = weekStart >= mondayOf(MAX_DATE);
  }
  $('cal-prev').addEventListener('click', function () { weekStart -= 7 * DAY; renderCal(); });
  $('cal-next').addEventListener('click', function () { weekStart += 7 * DAY; renderCal(); });
  $('cal-today').addEventListener('click', function () { weekStart = mondayOf(Date.now()); renderCal(); });

  /* ---------- Login and routing ---------- */
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var u = $('login-user'), p = $('login-pass'), ok = u.value.trim() === MOCK_USER && p.value === MOCK_PASS;
    [u, p].forEach(function (el) { el.setAttribute('aria-invalid', ok ? 'false' : 'true'); });
    $('login-error').hidden = ok;
    if (!ok) { u.focus(); return; }
    loggedIn = true; p.value = '';
    $('side-user').textContent = u.value.trim();
    $('shift-login').hidden = true; $('shift-dash').hidden = false;
    renderTabs(); refreshZone();
    $('cal-scroll').scrollTop = 7 * HOUR_PX;
  });

  $('logout').addEventListener('click', function () {
    loggedIn = false;
    closePop(); closeAsk();
    $('shift-dash').hidden = true; $('shift-login').hidden = false;
    $('login-user').value = ''; $('login-pass').value = '';
    $('login-error').hidden = true;
    $('side-user').textContent = '';
    $('login-user').focus();
  });

  function route() {
    var on = location.hash === '#shift';
    document.querySelector('main.document').hidden = on;
    $('shift-link').hidden = on;
    $('shift-page').hidden = !on;
    document.title = on ? 'Gladys Lacia : Private Shift Schedule' : TITLE;
    if (on && !loggedIn) $('login-user').focus();
  }
  tzDD.set(ZONES.map(function (z) { return z.u + ' (' + z.n + ')' + (z === detected ? ' - detected' : ''); }), ZONES.indexOf(zone));
  window.addEventListener('hashchange', route);
  route();
})();
