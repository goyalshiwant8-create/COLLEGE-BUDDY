(function () {
  'use strict';

  const path = window.location.pathname.toLowerCase();
  const isDashboard =
    path.includes('student.html') ||
    path.includes('faculty.html') ||
    path.includes('admin.html');

  // Never block portal scroll with fullscreen splash overlay; keep crisp intro only on landing/login
  if (isDashboard) return;

  const style = document.createElement('style');
  style.id = 'cb-splash-style';
  style.textContent = `
    #cb-splash {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      background: radial-gradient(circle at 20% 20%, #0b1120 0%, #111827 55%, #0f172a 100%);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1rem;
      transition: opacity 0.35s ease, visibility 0.35s ease;
      font-family: 'Plus Jakarta Sans', 'Inter', system-ui, sans-serif;
    }

    #cb-splash.cb-hide {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }

    .cb-logo-wrap {
      display: inline-flex;
      align-items: flex-start;
      gap: clamp(8px, 2vw, 18px);
      user-select: none;
      padding: 0 1rem;
    }

    .cb-word {
      position: relative;
      display: inline-flex;
      padding-top: clamp(6px, 0.9vw, 10px);
    }

    .cb-bar {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: clamp(4px, 0.7vw, 7px);
      border-radius: 999px;
      background: #1664ff;
      transform-origin: left center;
      transform: scaleX(0);
      animation: cbBarIn 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    .cb-word-2 .cb-bar {
      animation-delay: 0.14s;
    }

    .cb-char {
      display: inline-block;
      color: #ffffff;
      font-size: clamp(2rem, 6.5vw, 4.2rem);
      font-weight: 800;
      line-height: 0.96;
      letter-spacing: -0.04em;
      opacity: 0;
      transform: translateY(16px);
      animation: cbCharIn 0.34s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    .cb-dot {
      width: clamp(10px, 1.6vw, 16px);
      height: clamp(10px, 1.6vw, 16px);
      border-radius: 50%;
      background: #1664ff;
      box-shadow: 0 4px 16px rgba(22, 100, 255, 0.55);
      margin-left: clamp(3px, 0.6vw, 6px);
      margin-top: clamp(4px, 0.4vw, 6px);
      opacity: 0;
      transform: translateY(-48px) scale(0.7);
      animation: cbDotDrop 0.48s cubic-bezier(0.34, 1.56, 0.64, 1) 0.85s forwards;
    }

    .cb-tagline {
      font-size: clamp(0.68rem, 1.3vw, 0.8rem);
      font-weight: 700;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: #cbd5e1;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
      padding: 0.34rem 0.88rem;
      border-radius: 999px;
      opacity: 0;
      animation: cbTagIn 0.35s ease 0.85s forwards;
    }

    @keyframes cbBarIn { from { transform: scaleX(0); } to { transform: scaleX(1); } }
    @keyframes cbCharIn {
      from { opacity: 0; transform: translateY(16px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes cbDotDrop {
      0% { opacity: 0; transform: translateY(-48px) scale(0.7); }
      100% { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes cbTagIn {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
  `;
  document.head.appendChild(style);

  function buildWord(text, startDelay, extraClass) {
    const wordEl = document.createElement('span');
    wordEl.className = 'cb-word ' + (extraClass || '');
    const bar = document.createElement('span');
    bar.className = 'cb-bar';
    wordEl.appendChild(bar);

    text.split('').forEach((ch, idx) => {
      const span = document.createElement('span');
      span.className = 'cb-char';
      span.textContent = ch;
      span.style.animationDelay = (startDelay + idx * 0.055).toFixed(2) + 's';
      wordEl.appendChild(span);
    });
    return wordEl;
  }

  function mountSplash() {
    if (document.getElementById('cb-splash')) return;
    const overlay = document.createElement('div');
    overlay.id = 'cb-splash';

    const wrap = document.createElement('div');
    wrap.className = 'cb-logo-wrap';
    wrap.appendChild(buildWord('college', 0.15, 'cb-word-1'));
    wrap.appendChild(buildWord('buddy', 0.55, 'cb-word-2'));

    const dot = document.createElement('span');
    dot.className = 'cb-dot';
    wrap.appendChild(dot);

    const tagline = document.createElement('div');
    tagline.className = 'cb-tagline';
    tagline.textContent = 'BVIMR CLOUD CONSOLE';

    overlay.appendChild(wrap);
    overlay.appendChild(tagline);
    document.documentElement.appendChild(overlay);

    setTimeout(() => {
      overlay.classList.add('cb-hide');
      setTimeout(() => {
        overlay.remove();
        style.remove();
      }, 360);
    }, 1550);
  }

  mountSplash();
})();
