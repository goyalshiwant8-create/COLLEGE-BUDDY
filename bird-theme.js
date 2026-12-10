/**
 * College Buddy — Bird on a Branch Interactive Motif
 * Lightweight progressive enhancement for the botanical scroll indicator,
 * perched songbird animation, cheerful click chirp, and canopy return button.
 */
(function () {
  'use strict';

  function playCheerfulChirp() {
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      var ctx = new AudioCtx();
      var now = ctx.currentTime;

      var notes = [1480, 1980, 1760];
      notes.forEach(function (freq, idx) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.085);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + idx * 0.085 + 0.065);

        gain.gain.setValueAtTime(0.001, now + idx * 0.085);
        gain.gain.exponentialRampToValueAtTime(0.075, now + idx * 0.085 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.085 + 0.08);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.085);
        osc.stop(now + idx * 0.085 + 0.09);
      });

      setTimeout(function () {
        if (ctx && typeof ctx.close === 'function') {
          ctx.close().catch(function () {});
        }
      }, 600);
    } catch (_) {
      // Ignore audio errors when browser policy blocks Web Audio
    }
  }

  function createBranchSvg(isBottom) {
    return (
      '<svg viewBox="0 0 185 82" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '  <path d="M185 52 C145 50, 96 44, 42 29" stroke="#6B4423" stroke-width="7.5" stroke-linecap="round"/>' +
      '  <path d="M126 46 C108 55, 92 61, 74 64" stroke="#7A502C" stroke-width="4" stroke-linecap="round"/>' +
      '  <path d="M74 37 C58 29, 44 21, 30 14" stroke="#7A502C" stroke-width="3.2" stroke-linecap="round"/>' +
      '  <ellipse cx="26" cy="14" rx="10" ry="5" transform="rotate(-24 26 14)" fill="#5F8D6D"/>' +
      '  <ellipse cx="44" cy="40" rx="8.5" ry="4.5" transform="rotate(18 44 40)" fill="#447555"/>' +
      '  <ellipse cx="76" cy="64" rx="9" ry="4.5" transform="rotate(-12 76 64)" fill="#5F8D6D"/>' +
      '  <ellipse cx="140" cy="37" rx="8" ry="4" transform="rotate(28 140 37)" fill="#447555"/>' +
      (isBottom
        ? '<circle cx="88" cy="59" r="3" fill="#DFA24B"/><circle cx="152" cy="47" r="2.8" fill="#DFA24B"/>'
        : '<circle cx="60" cy="31" r="2.8" fill="#DFA24B"/>') +
      '</svg>'
    );
  }

  function createBirdSvg() {
    return (
      '<svg viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '  <!-- Legs -->' +
      '  <line x1="33" y1="53" x2="31" y2="62" stroke="#6B4423" stroke-width="2.4" stroke-linecap="round"/>' +
      '  <line x1="41" y1="53" x2="43" y2="62" stroke="#6B4423" stroke-width="2.4" stroke-linecap="round"/>' +
      '  <path d="M27 62 H34 M39 62 H46" stroke="#6B4423" stroke-width="2" stroke-linecap="round"/>' +
      '  <!-- Tail -->' +
      '  <path d="M46 42 L66 33 L62 43 L66 47 L46 47 Z" fill="#1C4B42"/>' +
      '  <!-- Body -->' +
      '  <ellipse cx="36" cy="40" rx="16" ry="14" fill="#235B50"/>' +
      '  <!-- Warm Golden Belly -->' +
      '  <path d="M20 39 C20 49, 30 54, 41 52 C44 47, 42 38, 33 35 C26 33, 21 35, 20 39 Z" fill="#E6A63E"/>' +
      '  <path d="M22 41 C23 48, 31 51, 38 50 C39 45, 36 40, 30 39 C25 38, 22 39, 22 41 Z" fill="#F4C76A"/>' +
      '  <!-- Head -->' +
      '  <circle cx="30" cy="24" r="11" fill="#1E5248"/>' +
      '  <!-- Cheeks & Eye -->' +
      '  <circle cx="26" cy="24" r="3" fill="#F9EFE1"/>' +
      '  <circle cx="25.5" cy="23.5" r="1.7" fill="#152620"/>' +
      '  <circle cx="25" cy="22.8" r="0.6" fill="#FFFFFF"/>' +
      '  <!-- Beak -->' +
      '  <path d="M20 23 L10 26.5 L20.5 29.5 Z" fill="#DF8C24"/>' +
      '  <!-- Wing -->' +
      '  <g class="cb-bird-wing">' +
      '    <path d="M32 34 C42 31, 52 35, 55 44 C45 48, 36 45, 31 39 Z" fill="#184139"/>' +
      '    <path d="M36 37 C43 36, 49 38, 51 43" stroke="#76A888" stroke-width="1.8" stroke-linecap="round"/>' +
      '  </g>' +
      '</svg>'
    );
  }

  window.flyBackToCanopy = function flyBackToCanopy() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  function initBirdTheme() {
    if (document.body.dataset.birdMounted) return;
    document.body.dataset.birdMounted = '1';

    // Top-right branch
    var topBranch = document.createElement('div');
    topBranch.className = 'cb-top-branch-art';
    topBranch.innerHTML = createBranchSvg(false);
    document.body.appendChild(topBranch);

    // Attach lower branch inside footer if present
    var footer = document.querySelector('footer');
    if (footer) {
      footer.classList.add('cb-branch-anchor');
      if (getComputedStyle(footer).position === 'static') {
        footer.style.position = 'relative';
      }
      var bottomBranch = document.createElement('div');
      bottomBranch.className = 'cb-bottom-branch-art';
      bottomBranch.innerHTML = createBranchSvg(true);
      footer.appendChild(bottomBranch);
    }

    // Floating clickable songbird
    var birdBtn = document.createElement('button');
    birdBtn.type = 'button';
    birdBtn.className = 'cb-scroll-bird';
    birdBtn.title = 'Click me to chirp!';
    birdBtn.setAttribute('aria-label', 'Scroll progress songbird — click to chirp and hop');
    birdBtn.innerHTML = createBirdSvg();
    document.body.appendChild(birdBtn);

    // Bottom-left scroll status pill (tap to return smoothly when scrolled down)
    var statusPill = document.createElement('button');
    statusPill.type = 'button';
    statusPill.className = 'cb-scroll-status-pill';
    statusPill.setAttribute('aria-label', 'Scroll progress — click to return to top');
    statusPill.innerHTML =
      '<span class="cb-scroll-status-dot"></span>' +
      '<span class="cb-scroll-status-label">Perched on Top Branch</span>' +
      '<span style="opacity:0.45;">•</span>' +
      '<span class="cb-scroll-status-pct">0%</span>';
    statusPill.addEventListener('click', function () {
      if ((window.scrollY || window.pageYOffset || 0) > 120) {
        window.flyBackToCanopy();
      } else {
        birdBtn.click();
      }
    });
    document.body.appendChild(statusPill);

    var labelEl = statusPill.querySelector('.cb-scroll-status-label');
    var pctEl = statusPill.querySelector('.cb-scroll-status-pct');
    var flyTimer = null;

    function updateBirdPosition() {
      var docHeight = Math.max(
        document.body.scrollHeight,
        document.documentElement.scrollHeight
      );
      var maxScroll = Math.max(0, docHeight - window.innerHeight);
      var scrollY = window.scrollY || window.pageYOffset || 0;
      var ratio = maxScroll > 0 ? Math.min(1, Math.max(0, scrollY / maxScroll)) : 0;
      var pct = Math.round(ratio * 100);

      // Compute bird vertical travel between top branch and footer branch
      var isNarrow = window.innerWidth <= 768;
      var topY = window.innerWidth <= 640 ? 64 : 66;
      var bottomY = Math.max(topY + 40, window.innerHeight - 108);
      var birdY = topY + ratio * (bottomY - topY);
      birdBtn.style.top = Math.round(birdY) + 'px';

      // Fade top branch nicely when scrolling down
      topBranch.style.opacity = scrollY > 120 ? '0.16' : (isNarrow ? '0.68' : '0.96');

      pctEl.textContent = pct + '%';
      if (isNarrow && pct <= 8) {
        statusPill.classList.add('is-compact-hidden');
      } else {
        statusPill.classList.remove('is-compact-hidden');
      }

      if (pct <= 4) {
        labelEl.textContent = isNarrow ? 'Top' : 'Perched on Top Branch';
        birdBtn.classList.remove('is-flying');
      } else if (pct >= 96) {
        labelEl.textContent = isNarrow ? 'Back to Top ↑' : 'Sitting on Branch';
        birdBtn.classList.remove('is-flying');
      } else {
        labelEl.textContent = isNarrow ? 'Back to Top ↑' : 'Flying Down...';
        birdBtn.classList.add('is-flying');
      }
    }

    window.addEventListener(
      'scroll',
      function () {
        updateBirdPosition();
        clearTimeout(flyTimer);
        flyTimer = setTimeout(function () {
          birdBtn.classList.remove('is-flying');
        }, 280);
      },
      { passive: true }
    );

    window.addEventListener('resize', updateBirdPosition, { passive: true });

    birdBtn.addEventListener('click', function () {
      birdBtn.classList.remove('is-hopping');
      void birdBtn.offsetWidth;
      birdBtn.classList.add('is-hopping');
      playCheerfulChirp();
    });

    updateBirdPosition();
  }

  /**
   * Wires [data-cb-drawer-toggle] buttons to frosted mobile navigation drawers
   * across landing, login, student, faculty, and admin pages.
   */
  function initResponsiveDrawers() {
    var toggles = document.querySelectorAll('[data-cb-drawer-toggle]');
    toggles.forEach(function (btn) {
      var drawerId = btn.getAttribute('data-cb-drawer-toggle');
      var drawer = drawerId ? document.getElementById(drawerId) : null;
      if (!drawer || btn.dataset.cbDrawerBound) return;
      btn.dataset.cbDrawerBound = '1';

      function setDrawerOpen(open) {
        drawer.classList.toggle('is-open', open);
        drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.classList.toggle('is-open', open);
      }

      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        setDrawerOpen(!drawer.classList.contains('is-open'));
      });

      drawer.querySelectorAll('a, button').forEach(function (item) {
        item.addEventListener('click', function () {
          setDrawerOpen(false);
        });
      });

      document.addEventListener('click', function (e) {
        if (
          drawer.classList.contains('is-open') &&
          !drawer.contains(e.target) &&
          !btn.contains(e.target)
        ) {
          setDrawerOpen(false);
        }
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && drawer.classList.contains('is-open')) {
          setDrawerOpen(false);
        }
      });
    });
  }

  /**
   * Gently reveals .cb-reveal sections/cards as they enter the viewport.
   */
  function initBotanicalReveal() {
    var nodes = document.querySelectorAll('.cb-reveal');
    if (!nodes.length) return;
    if (
      typeof IntersectionObserver !== 'function' ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      nodes.forEach(function (el) { el.classList.add('is-visible'); });
      return;
    }

    var obs = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
    );

    nodes.forEach(function (el) { obs.observe(el); });
  }

  function bootstrapBotanicalUI() {
    initBirdTheme();
    initResponsiveDrawers();
    initBotanicalReveal();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapBotanicalUI);
  } else {
    bootstrapBotanicalUI();
  }
})();
