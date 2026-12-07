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
