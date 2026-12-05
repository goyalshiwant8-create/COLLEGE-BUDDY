(function () {
  'use strict';

  const path = window.location.pathname.toLowerCase();
  const isDashboard =
    path.includes('student.html') ||
    path.includes('faculty.html') ||
    path.includes('admin.html');
  const isLoginPage = path.includes('login.html');

  // Jab bhi user login page par aaye, dashboard splash reset kar do taaki login ke baad pakka chale
  if (isLoginPage) {
    sessionStorage.removeItem('cb_dashboard_splash_done');
  }

  // Decide karo ki splash chalana hai ya nahi
  let shouldPlay = false;

  if (isDashboard) {
    // Student/Faculty/Admin login karke aaye to ek baar zaroor chalega
    if (!sessionStorage.getItem('cb_dashboard_splash_done')) {
      sessionStorage.setItem('cb_dashboard_splash_done', '1');
      shouldPlay = true;
    }
  } else {
    // App pehli baar open hone par chalega
    if (!sessionStorage.getItem('cb_app_opened')) {
      sessionStorage.setItem('cb_app_opened', '1');
      shouldPlay = true;
    }
  }

  if (!shouldPlay) return;

  const style = document.createElement('style');
  style.id = 'cb-splash-style';
  style.textContent = `
    html.cb-splashing, html.cb-splashing body {
      overflow: hidden !important;
      background: #f4f8f3 !important;
    }

    #cb-splash {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      background: radial-gradient(circle at 20% 20%, #f8faf6 0%, #edf4ec 52%, #e4efe3 100%);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1.15rem;
      transition: opacity 0.45s ease, visibility 0.45s ease;
      font-family: 'Fraunces', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
    }

    #cb-splash.cb-hide {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }

    .cb-logo-wrap {
      display: inline-flex;
      align-items: flex-start;
      gap: clamp(10px, 2.2vw, 22px);
      user-select: none;
      padding: 0 1rem;
    }

    .cb-word {
      position: relative;
      display: inline-flex;
      padding-top: clamp(7px, 1vw, 11px);
    }

    .cb-bar {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: clamp(5px, 0.85vw, 8px);
      border-radius: 999px;
      background: #1e3a2b;
      transform-origin: left center;
      transform: scaleX(0);
      animation: cbBarIn 0.52s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    .cb-word-2 .cb-bar {
      animation-delay: 0.2s;
    }

    .cb-char {
      display: inline-block;
      color: #1e3a2b;
      font-size: clamp(2.1rem, 7vw, 4.7rem);
      font-weight: 800;
      line-height: 0.94;
      letter-spacing: -0.04em;
      opacity: 0;
      transform: translateY(22px) rotate(-7deg);
      animation: cbCharIn 0.4s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    .cb-dot {
      width: clamp(11px, 1.8vw, 18px);
      height: clamp(11px, 1.8vw, 18px);
      border-radius: 50%;
      background: #e05a2b;
      box-shadow: 0 4px 14px rgba(224, 90, 43, 0.35);
      margin-left: clamp(3px, 0.7vw, 7px);
      margin-top: clamp(3px, 0.4vw, 6px);
      opacity: 0;
      transform: translateY(-72px) scale(0.7);
      animation: cbDotDrop 0.62s cubic-bezier(0.34, 1.56, 0.64, 1) 1.45s forwards;
    }

    .cb-tagline {
      font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
      font-size: clamp(0.7rem, 1.4vw, 0.85rem);
      font-weight: 700;
      letter-spacing: 0.24em;
      text-transform: uppercase;
      color: #3f624d;
      background: rgba(30, 58, 43, 0.06);
      border: 1px solid rgba(30, 58, 43, 0.14);
      padding: 0.38rem 0.95rem;
      border-radius: 999px;
      opacity: 0;
      transform: translateY(10px);
      animation: cbTagIn 0.45s ease 1.25s forwards;
    }

    /* Exit Animations */
    #cb-splash.cb-exit .cb-char {
      animation: cbCharOut 0.32s ease-in forwards;
    }
    #cb-splash.cb-exit .cb-bar {
      transform-origin: right center;
      animation: cbBarOut 0.42s cubic-bezier(0.55, 0, 1, 0.45) 0.12s forwards;
    }
    #cb-splash.cb-exit .cb-dot {
      animation: cbDotOut 0.28s ease-in forwards;
    }
    #cb-splash.cb-exit .cb-tagline {
      animation: cbTagOut 0.28s ease-in forwards;
    }

    @keyframes cbBarIn  { from { transform: scaleX(0); } to { transform: scaleX(1); } }
    @keyframes cbBarOut { from { transform: scaleX(1); } to { transform: scaleX(0); } }
    @keyframes cbCharIn {
      from { opacity: 0; transform: translateY(22px) rotate(-7deg); }
      to   { opacity: 1; transform: translateY(0) rotate(0deg); }
    }
    @keyframes cbCharOut {
      from { opacity: 1; transform: translateY(0) rotate(0deg); }
      to   { opacity: 0; transform: translateY(16px) rotate(5deg); }
    }
    @keyframes cbDotDrop {
      0%   { opacity: 0; transform: translateY(-72px) scale(0.7); }
      45%  { opacity: 1; transform: translateY(4px) scale(1.1); }
      70%  { opacity: 1; transform: translateY(-9px) scale(0.95); }
      100% { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes cbDotOut {
      from { opacity: 1; transform: scale(1); }
      to   { opacity: 0; transform: translateY(-14px) scale(0.5); }
    }
    @keyframes cbTagIn {
      from { opacity: 0; transform: translateY(10px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    @keyframes cbTagOut {
      from { opacity: 1; transform: translateY(0); }
      to   { opacity: 0; transform: translateY(8px); }
    }
  `;
  document.documentElement.classList.add('cb-splashing');
  document.head.appendChild(style);

  function buildWord(text, startDelay, extraClass) {
    const wordEl = document.createElement('span');
    wordEl.className = `cb-word ${extraClass || ''}`;
    const bar = document.createElement('span');
    bar.className = 'cb-bar';
    wordEl.appendChild(bar);

    text.split('').forEach((ch, idx) => {
      const span = document.createElement('span');
      span.className = 'cb-char';
      span.textContent = ch;
      span.style.animationDelay = `${(startDelay + idx * 0.075).toFixed(2)}s`;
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
    wrap.appendChild(buildWord('college', 0.3, 'cb-word-1'));
    wrap.appendChild(buildWord('buddy', 0.85, 'cb-word-2'));

    const dot = document.createElement('span');
    dot.className = 'cb-dot';
    wrap.appendChild(dot);

    const tagline = document.createElement('div');
    tagline.className = 'cb-tagline';
    tagline.textContent = isDashboard ? 'LOADING YOUR WORKSPACE' : 'BVIMR CAMPUS PORTAL';

    overlay.appendChild(wrap);
    overlay.appendChild(tagline);
    document.documentElement.appendChild(overlay);

    setTimeout(() => {
      overlay.querySelectorAll('.cb-char').forEach((c, i) => {
        c.style.animationDelay = `${(i * 0.03).toFixed(2)}s`;
      });
      overlay.classList.add('cb-exit');
    }, 2450);

    setTimeout(() => {
      overlay.classList.add('cb-hide');
      document.documentElement.classList.remove('cb-splashing');
      setTimeout(() => {
        overlay.remove();
        style.remove();
      }, 480);
    }, 3100);
  }

  mountSplash();
})();