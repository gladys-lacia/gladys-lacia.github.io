// JavaScript intentionally minimal


// Rates tabs
(function () {
  var tablist = document.querySelector('.rates-tabs');
  if (!tablist) return;
  var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
  var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });

  function select(index, focus) {
    tabs.forEach(function (t, i) {
      var on = i === index;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      if (panels[i]) panels[i].hidden = !on;
    });
    if (focus) tabs[index].focus();
  }

  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { select(i, false); });
    t.addEventListener('keydown', function (e) {
      var n = tabs.length, next = null;
      if (e.key === 'ArrowRight') next = (i + 1) % n;
      else if (e.key === 'ArrowLeft') next = (i - 1 + n) % n;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = n - 1;
      if (next !== null) { e.preventDefault(); select(next, true); }
    });
  });

  tablist.hidden = false;
  select(0, false);
})();

// Collapsible "Niches & Capabilities"
(function () {
  var section = document.querySelector('.collapsible');
  if (!section) return;
  var toggle = section.querySelector('.collapse-toggle');
  var heading = section.querySelector('.collapsible-heading');
  var list = document.getElementById(toggle.getAttribute('aria-controls'));
  if (!toggle || !list) return;

  function setOpen(open) {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    list.hidden = !open;
    section.classList.toggle('is-collapsed', !open);
  }
  function flip() { setOpen(toggle.getAttribute('aria-expanded') !== 'true'); }

  toggle.addEventListener('click', function (e) { e.stopPropagation(); flip(); });
  heading.style.cursor = 'pointer';
  heading.addEventListener('click', flip);

  toggle.hidden = false;
  setOpen(false);
})();
