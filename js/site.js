/* Page behaviour: which section is being read, the scenes beside the research, and the videos. The 3D island is in world.js. */
(function () {
  'use strict';
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches, body = document.body, world = window.world;
  var parts = Array.prototype.slice.call(document.querySelectorAll('main > [data-act]')), links = document.querySelectorAll('nav a');
  var ids = ['research', 'projects', 'background'], current = null;
  var scenes = [{ act: 'carry', sky: 'noon', seconds: 9.5 }, { act: 'table', sky: 'dawn', seconds: 7.5 }, { act: 'cover', sky: 'glacier', seconds: 20 }, { act: 'cable', sky: 'rose', seconds: 12 }, { act: 'cameras', sky: 'iris', seconds: 18 }, { act: 'map', sky: 'lake', seconds: 13 }, { act: 'crowd', sky: 'orchid', seconds: 18 }], turn = 0, hold = document.querySelector('.hold'), acts = document.querySelectorAll('.act');

  /* a new sky also brings a new label colour (style.css); the trail sign on the island gets the same one */
  function sky(name) { body.dataset.sky = name; if (world) world.sign(getComputedStyle(body).getPropertyValue('--sign').trim()); }

  /* the section that crosses the reading line sets the sky and tells the island what to act out */
  function read() {
    var line = innerHeight * (matchMedia('(max-width: 52rem)').matches ? 0.68 : 0.5), now = parts[0], nav = '';
    parts.forEach(function (p) {
      if (p.getBoundingClientRect().top <= line) { now = p; if (ids.indexOf(p.id) >= 0) nav = p.id; if (p.tagName === 'FOOTER') nav = ''; }
    });
    if (now === current) return;
    current = now;
    if (now.id === 'research') play(turn); else { sky(now.dataset.sky); if (world) world.act(now.dataset.act); }
    links.forEach(function (a) { if (a.hash === '#' + nav) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  }
  var queued = false;
  function soon() { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; read(); }); } }
  addEventListener('scroll', soon, { passive: true }); addEventListener('resize', soon); read();

  /* beside the research the island plays the scenes in turn, however far the text is scrolled. Each lasts `seconds` of the island's own time, so pausing it also holds the turn */
  function play(i) { var s = scenes[turn = i]; sky(s.sky); if (world) world.act(s.act); mark(); }
  if (world && !calm) setInterval(function () { var s = scenes[turn]; if (current.id === 'research' && world.time(s.act) > s.seconds) play((turn + 1) % scenes.length); }, 250);

  /* the button after a paper's title: plays its scene, or pauses it when it is already playing. The turn goes on from there */
  function held() { return hold.getAttribute('aria-pressed') === 'true'; }
  function mark() { acts.forEach(function (b) { var on = b.dataset.act === scenes[turn].act; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on && !held()); b.classList.toggle('playing', on && !held() && !calm); }); }
  acts.forEach(function (b) {
    b.addEventListener('click', function () {
      var same = b.dataset.act === scenes[turn].act; if (!calm && (same || held())) hold.click();
      if (!same) scenes.forEach(function (s, i) { if (s.act === b.dataset.act) play(i); });
    });
  });
  hold.addEventListener('click', function () { if (!world) return; var p = world.pause(); hold.textContent = p ? 'Play' : 'Pause'; hold.setAttribute('aria-pressed', p); mark(); });
  if (calm) hold.hidden = true;

  /* videos play only while they are on screen, each with its own button */
  if (!calm && 'IntersectionObserver' in window) {
    var watch = new IntersectionObserver(function (es) {
      es.forEach(function (e) { var v = e.target; if (e.isIntersecting && !v.dataset.held) v.play().catch(function () {}); else v.pause(); });
    }, { threshold: 0.4 });
    document.querySelectorAll('.clip video').forEach(function (v) {
      var b = document.createElement('button'); v.controls = false; b.type = 'button'; b.className = 'play';
      function label() { b.textContent = v.dataset.held ? 'Play' : 'Pause'; b.setAttribute('aria-label', b.textContent + ' video'); }
      b.addEventListener('click', function () { if (v.dataset.held) { delete v.dataset.held; v.play(); } else { v.dataset.held = '1'; v.pause(); } label(); });
      label(); v.after(b); watch.observe(v);
    });
  }
})();
